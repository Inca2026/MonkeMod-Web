(function initGorillaChatAndAccounts() {
  "use strict";

  const DEFAULT_SERVER = "https://matrix.org";
  const GENERAL_ROOM_ALIAS = "#stump-network-general:matrix.org";
  const RELAY_ROOM_ALIAS = "#stump-network-random:matrix.org";
  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const ACCOUNT_EVENT_TYPE = "com.gorillaos.account";
  const MOD_CACHE_KEY = "gtag_mod_portal_unlocked";
  const PAGE_BOOT_TIME = Date.now();
  const MQTT_TOPIC_PREFIX = "gorillaos/monkemod/cctv/v1";

  let tokenConfig = { guestRelayUser: "@meebo:matrix.org", guestRelayToken: "", modAccessCode: "" };
  let activeServer = DEFAULT_SERVER, activeToken = "", activeUserId = "", isNormalAccount = false, accountUsername = "";
  let generalRoomId = "", relayRoomId = "", dataRoomId = "", currentRoomId = "";
  let joinedRooms = [], syncSinceToken = "", syncAbortCtrl = null, isSyncRunning = false;
  let heartbeatTimer = null, inactivityTimer = null, tempBanInterval = null, mentionBannerTimer = null;
  let modFeaturesUnlocked = localStorage.getItem(MOD_CACHE_KEY) === "1", selectedModTarget = "ALL";
  let cctvStreamActive = false, cctvPublicBroadcast = false;
  const cctvActiveTargets = new Set();
  const cctvLatestFrames = new Map();
  let mqttClient = null, mqttConnected = false, cctvBroadcastTimer = null, cctvSelfTimer = null;
  const cctvSubscribedTopics = new Set();

  window.currentGorillaActiveMenu = "IN-GAME";
  window.currentPhotonTelemetry = { code: "NONE", zone: "STUMP" };

  if (localStorage.getItem("gtag_share_room_status") === null) localStorage.setItem("gtag_share_room_status", "1");
  window.isRoomStatusEnabled = () => localStorage.getItem("gtag_share_room_status") !== "0";
  window.toggleRoomStatusSetting = function () {
    const next = !window.isRoomStatusEnabled();
    localStorage.setItem("gtag_share_room_status", next ? "1" : "0");
    window.syncRoomStatusSettingUI?.();
    sendPresenceHeartbeat();
    window.triggerModToast?.("ROOM STATUS", next ? "SHARING ROOM & MAP ZONE (ON)." : "HIDDEN (OFF).");
  };
  window.syncRoomStatusSettingUI = function () {
    const btn = document.getElementById("btn-room-status-toggle");
    if (!btn) return;
    const on = window.isRoomStatusEnabled();
    btn.textContent = on ? "ON" : "OFF";
    btn.classList.toggle("active", on);
  };

  (function installPhotonTelemetryLogger() {
    let lastHeartbeatAt = 0;
    let lastDebugNote = "";

    function stripRegionSuffix(raw) {
      let code = String(raw || "").trim().toUpperCase();
      if (code.length > 4 && code.endsWith("US")) {
        code = code.slice(0, -2);
      }
      return code;
    }

    function refreshAboutLine() {
      const dbgEl = document.getElementById("about-photon-debug");
      if (!dbgEl) return;
      const base = `ROOM CODE: ${window.currentPhotonTelemetry.code}`;
      dbgEl.textContent = lastDebugNote ? `${base} (${lastDebugNote})` : base;
    }
    function updateTelemetry(newCode, note = "") {
      let changed = false;
      window.currentPhotonTelemetry.zone = "LIVE";
      if (note) lastDebugNote = note;
      if (newCode) {
        const clean = newCode === "NONE" ? "NONE" : stripRegionSuffix(newCode);
        if (clean && window.currentPhotonTelemetry.code !== clean) {
          window.currentPhotonTelemetry.code = clean;
          changed = true;
        }
      }
      refreshAboutLine();
      if (changed && typeof sendPresenceHeartbeat === "function" && Date.now() - lastHeartbeatAt > 1000) {
        lastHeartbeatAt = Date.now();
        sendPresenceHeartbeat();
      }
    }

    function scanUnityLogLine(rawStr) {
      if (!rawStr || typeof rawStr !== "string") return;
      const up = rawStr.toUpperCase();

      if (up.includes("32757") || up.includes("MAX CCU")) {
        updateTelemetry("NONE", "PHOTON SERVER FULL (20 CCU)");
        return;
      }
      const groupMatch = up.match(/GROUP ID TO LOOK UP:\s*([A-Z0-9_-]{1,16})/);
      if (groupMatch && groupMatch[1]) {
        updateTelemetry(groupMatch[1], "CONNECTED");
        return;
      }
      if (/ONLEFTROOM|LEFT ROOM|DISCONNECTED FROM PHOTON|LEAVING ROOM/.test(up)) {
        updateTelemetry("NONE", "LEFT ROOM");
        return;
      }
      const roomMatch = up.match(/(?:JOINSPECIFICROOM|JOINROOM|JOINED ROOM|CURRENT ROOM|ATTEMPTING TO JOIN)[:=\s"']+([A-Z0-9_-]{1,16})/);
      if (roomMatch && !["NONE", "NULL", "ROOM", "CODE", "JOIN", "GAME", "TRUE", "FALSE"].includes(roomMatch[1])) {
        updateTelemetry(roomMatch[1], "CONNECTED");
      }
    }

    ["log", "info", "warn"].forEach((fnName) => {
      const orig = console[fnName];
      if (typeof orig === "function") {
        console[fnName] = function (...args) {
          try {
            const joined = args.map((a) => (typeof a === "string" ? a : "")).join(" ");
            if (joined) scanUnityLogLine(joined);
          } catch (_) {}
          return orig.apply(this, args);
        };
      }
    });
    function parsePhotonBytes(bytes) {
      if (!bytes || bytes.length < 4 || bytes[0] !== 0xF3) return;
      const msgType = bytes[1] & 0x7F;
      const opCode = bytes[2];
      if (opCode === 254 && msgType === 2) { updateTelemetry("NONE", "LEFT ROOM"); return; }

      if ((opCode === 225 || opCode === 226 || opCode === 227) && (msgType === 2 || msgType === 3)) {
        for (let i = 3; i < bytes.length - 4; i++) {
          if (bytes[i] !== 0xFF) continue;
          let roomStr = "";
          if (bytes[i + 1] === 0x73 && i + 4 <= bytes.length) {
            const len = (bytes[i + 2] << 8) | bytes[i + 3];
            if (len >= 1 && len <= 24 && i + 4 + len <= bytes.length) {
              roomStr = new TextDecoder("utf-8").decode(bytes.subarray(i + 4, i + 4 + len));
            }
          } else if (bytes[i + 1] === 0x61 && i + 3 <= bytes.length) {
            const len = bytes[i + 2];
            if (len >= 1 && len <= 24 && i + 3 + len <= bytes.length) {
              roomStr = new TextDecoder("latin1").decode(bytes.subarray(i + 3, i + 3 + len));
            }
          }
          const cleanRoom = roomStr.trim().toUpperCase();
          if (/^[A-Z0-9_-]{1,20}$/.test(cleanRoom)) {
            updateTelemetry(cleanRoom, "CONNECTED");
            return;
          }
        }
      }
    }

    function handlePacketData(data) {
      try {
        if (data instanceof ArrayBuffer) parsePhotonBytes(new Uint8Array(data));
        else if (ArrayBuffer.isView(data)) parsePhotonBytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        else if (data instanceof Blob) data.arrayBuffer().then((b) => parsePhotonBytes(new Uint8Array(b))).catch(() => {});
      } catch (_) {}
    }

    window.setGorillaPhotonStatus = function (code) {
      updateTelemetry(code ? String(code).toUpperCase().slice(0, 12) : "");
    };

    const OrigWS = window.WebSocket;
    if (OrigWS) {
      window.WebSocket = function (...args) {
        const ws = new OrigWS(...args), origSend = ws.send;
        ws.send = function (data) { handlePacketData(data); return origSend.apply(this, arguments); };
        ws.addEventListener("message", (ev) => handlePacketData(ev.data));
        return ws;
      };
      window.WebSocket.prototype = OrigWS.prototype;
    }
  })();
  const onlinePlayers = new Map(), roomSeenEventIds = new Map(), customEmojiMap = new Map();
  let emojiCatalog = [], activeEmojiCategory = "All";
  window.isMatrixConnected = false;

  function getRoomSeenSet(roomId) {
    if (!roomSeenEventIds.has(roomId)) roomSeenEventIds.set(roomId, new Set());
    return roomSeenEventIds.get(roomId);
  }

  window.loadGorillaTokens = async function (forceReload = false) {
    if (!forceReload && window.GorillaTokens?.guestRelayToken) {
      tokenConfig = { ...tokenConfig, ...window.GorillaTokens };
      return tokenConfig;
    }
    try {
      const res = await fetch(`./data/tokens.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        tokenConfig = {
          guestRelayUser: (data.guestRelayUser || "@meebo:matrix.org").trim(),
          guestRelayToken: (data.guestRelayToken || "").trim(),
          modAccessCode: (data.modAccessCode || "").trim()
        };
        window.GorillaTokens = tokenConfig;
      }
    } catch (_) {}
    return tokenConfig;
  };

  function canUseCustomEmoji(name) {
    const entry = emojiCatalog.find((e) => e.name === name);
    if (!entry) return false;
    if (entry.shop === "no" || modFeaturesUnlocked) return true;
    try {
      const owned = JSON.parse(localStorage.getItem("gtag_owned_items") || "[]");
      return Array.isArray(owned) && owned.includes(`emoji_${name}`);
    } catch (_) { return false; }
  }

  window.loadGorillaEmojis = async function () {
    try {
      const res = await fetch(`./emoji/emojis.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const list = await res.json();
      if (!Array.isArray(list)) return;
      customEmojiMap.clear(); emojiCatalog = [];
      list.forEach((item) => {
        const cleanName = String(item?.name || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
        const cleanFile = String(item?.file || "").replace(/[^a-zA-Z0-9._-]/g, "");
        const category = String(item?.category || "General").trim() || "General";
        const shop = String(item?.shop ?? "no").trim().toLowerCase();
        if (cleanName && cleanFile) {
          customEmojiMap.set(cleanName, `emoji/${cleanFile}`);
          emojiCatalog.push({ name: cleanName, src: `emoji/${cleanFile}`, category, shop });
        }
      });
      renderEmojiPickerInto("chat-emoji-picker", "chat-input");
    } catch (_) {}
  };
  function renderEmojiPickerInto(pickerId, inputId) {
    const picker = document.getElementById(pickerId);
    if (!picker) return;
    picker.innerHTML = "";
    if (emojiCatalog.length === 0) {
      picker.innerHTML = `<span style="font-size:6.5px; color:#6b8e6b;">NO EMOJIS IN emoji/emojis.json</span>`;
      return;
    }
    const categories = ["All", ...new Set(emojiCatalog.map((e) => e.category))];
    if (!categories.includes(activeEmojiCategory)) activeEmojiCategory = "All";
    const catBar = document.createElement("div");
    catBar.className = "chat-emoji-cats";
    categories.forEach((cat) => {
      const cBtn = document.createElement("button");
      cBtn.type = "button"; cBtn.className = `chat-emoji-cat-btn ${activeEmojiCategory === cat ? "active" : ""}`;
      cBtn.textContent = cat.toUpperCase();
      cBtn.onclick = () => { activeEmojiCategory = cat; renderEmojiPickerInto(pickerId, inputId); };
      catBar.appendChild(cBtn);
    });
    picker.appendChild(catBar);

    emojiCatalog.filter((e) => activeEmojiCategory === "All" || e.category === activeEmojiCategory).forEach(({ name, src, shop }) => {
      const unlocked = canUseCustomEmoji(name), btn = document.createElement("button");
      btn.type = "button"; btn.className = `chat-emoji-pick-btn ${unlocked ? "" : "locked"}`;
      btn.title = unlocked ? `:${name}:` : (shop === "nfs" ? "OFF-SALE EMOJI" : `UNLOCK IN BN SHOP (${shop} BN)`);
      btn.innerHTML = `<img src="${src}" class="chat-custom-emoji" alt=":${name}:" /><span>:${name}:${unlocked ? "" : " 🔒"}</span>`;
      btn.onclick = () => {
        if (!unlocked) { window.triggerModToast?.("EMOJI LOCKED", shop === "nfs" ? "THIS EMOJI IS OFF-SALE." : `BUY :${name.toUpperCase()}: IN BN SHOP (${shop} BN)!`); return; }
        const input = document.getElementById(inputId);
        if (input && !input.disabled) { input.value = `${input.value}${input.value && !input.value.endsWith(" ") ? " " : ""}:${name}: `; input.focus(); }
      };
      picker.appendChild(btn);
    });
  }

  window.toggleChatEmojiPicker = function () {
    const picker = document.getElementById("chat-emoji-picker");
    if (!picker) return;
    renderEmojiPickerInto("chat-emoji-picker", "chat-input"); picker.classList.toggle("gtag-hidden"); window.playTerminalSfx?.("click");
  };

  window.toggleFlareEmojiPicker = function (kind) {
    const pickerId = kind === "mod" ? "mod-flare-emoji-picker" : "vip-flare-emoji-picker";
    const inputId = kind === "mod" ? "mod-flare-input" : "vip-flare-input";
    const picker = document.getElementById(pickerId);
    if (!picker) return;
    renderEmojiPickerInto(pickerId, inputId); picker.classList.toggle("gtag-hidden"); window.playTerminalSfx?.("click");
  };

  function getMyIdentityAliases() {
    const aliases = new Set(["everyone"]);
    const disp = (window.getMyGorillaName?.() || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const acct = (window.getAccountUsername?.() || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const mxLocal = (activeUserId || "").replace(/^@/, "").split(":")[0].toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (disp) aliases.add(disp);
    if (acct) aliases.add(acct);
    if (mxLocal && !isNormalAccount) aliases.add(mxLocal);
    return aliases;
  }
  function buildRichFragment(text, allowMentions = false) {
    const frag = document.createDocumentFragment(), myAliases = getMyIdentityAliases();
    let mentionedMe = false;
    String(text || "").split(/(:[a-zA-Z0-9_-]+:|@[a-zA-Z0-9_-]+)/g).forEach((part) => {
      if (!part) return;
      const emojiMatch = part.match(/^:([a-zA-Z0-9_-]+):$/);
      if (emojiMatch) {
        const eName = emojiMatch[1].toLowerCase(), src = canUseCustomEmoji(eName) ? customEmojiMap.get(eName) : null;
        if (src) { const img = document.createElement("img"); img.src = src; img.alt = part; img.title = part; img.className = "chat-custom-emoji"; frag.appendChild(img); return; }
      }
      const mentionMatch = allowMentions ? part.match(/^@([a-zA-Z0-9_-]+)$/) : null;
      if (mentionMatch) {
        const isMe = myAliases.has(mentionMatch[1].toLowerCase());
        if (isMe) mentionedMe = true;
        const badge = document.createElement("span"); badge.className = `mc-mention-pill ${isMe ? "mc-mention-me" : ""}`;
        badge.textContent = part; badge.onclick = () => window.insertChatMention?.(part); frag.appendChild(badge); return;
      }
      frag.appendChild(document.createTextNode(part));
    });
    return { frag, mentionedMe };
  }

  window.insertChatMention = function (mentionText) {
    const input = document.getElementById("chat-input");
    if (!input || input.disabled) return;
    const clean = mentionText.startsWith("@") ? mentionText : `@${mentionText}`;
    input.value = `${input.value}${input.value && !input.value.endsWith(" ") ? " " : ""}${clean} `;
    document.getElementById("chat-mention-popup")?.classList.add("gtag-hidden"); input.focus();
  };

  function updateMentionAutocomplete() {
    const input = document.getElementById("chat-input"), popup = document.getElementById("chat-mention-popup");
    if (!input || !popup) return;
    const match = input.value.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
    if (!match) { popup.classList.add("gtag-hidden"); return; }
    const query = match[1].toLowerCase();
    const candidates = ["everyone", ...Array.from(onlinePlayers.values()).map((p) => p.name)].filter((n, i, a) => a.indexOf(n) === i && n.toLowerCase().startsWith(query));
    if (candidates.length === 0) { popup.classList.add("gtag-hidden"); return; }
    popup.innerHTML = "";
    candidates.slice(0, 6).forEach((name) => {
      const btn = document.createElement("button"); btn.type = "button"; btn.className = "mc-mention-opt"; btn.textContent = `@${name}`;
      btn.onclick = () => { input.value = input.value.replace(/@([a-zA-Z0-9_-]*)$/, `@${name} `); popup.classList.add("gtag-hidden"); input.focus(); };
      popup.appendChild(btn);
    });
    popup.classList.remove("gtag-hidden");
  }

  window.getAccountUsername = function () {
    if (isNormalAccount && accountUsername) return accountUsername;
    if (activeUserId) return activeUserId.replace(/^@/, "").split(":")[0];
    return localStorage.getItem("gtag_normal_user") || "MONKE";
  };

  window.getMyGorillaName = function () {
    try {
      const owned = JSON.parse(localStorage.getItem("gtag_owned_items") || "[]");
      const customDisplay = (localStorage.getItem("gtag_premium_displayname") || "").trim();
      if (Array.isArray(owned) && owned.includes("premium_displayname") && customDisplay) return customDisplay;
    } catch (_) {}
    return window.getAccountUsername();
  };

  window.getGorillaSessionAuth = () => ({ server: activeServer, token: activeToken, userId: activeUserId, isNormalAccount, accountUsername: window.getAccountUsername(), displayName: window.getMyGorillaName() });
  async function hashAccountPassword(username, password) {
    const raw = `stump_os_v25_${username.toLowerCase().trim()}:${password}`;
    if (window.crypto?.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    let h = 2166136261;
    for (let i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }

  function getAuthHeaders(json = true, overrideToken = "") {
    const headers = { Authorization: `Bearer ${overrideToken || activeToken}` };
    if (json) headers["Content-Type"] = "application/json";
    return headers;
  }

  function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    if (activeToken) inactivityTimer = setTimeout(() => window.logoutMatrixSession("DISCONNECTED AFTER 10 MIN INACTIVITY."), 10 * 60 * 1000);
  }
  ["pointerdown", "keydown", "mousemove"].forEach((evt) => window.addEventListener(evt, resetInactivityTimer, { passive: true }));

  function setLoginError(msg, isSuccess = false) {
    const el = document.getElementById("matrix-login-error");
    if (el) { el.textContent = msg || ""; el.style.color = !msg ? "#33ff33" : isSuccess ? "#33ff33" : "#ff4444"; }
  }

  function updateAccountStatusUI() {
    const isVip = Boolean(activeToken && !isNormalAccount);
    document.getElementById("vip-locked-view")?.classList.toggle("gtag-hidden", isVip);
    document.getElementById("vip-unlocked-view")?.classList.toggle("gtag-hidden", !isVip);
    let statusText = "SIGNED OUT";
    if (activeToken && isNormalAccount) {
      const disp = window.getMyGorillaName();
      statusText = disp !== accountUsername ? `${disp} (@${accountUsername})` : `STUMP (${accountUsername})`;
    } else if (activeToken) statusText = `[★ VIP] ${activeUserId}`;
    const aboutEl = document.getElementById("about-account-status"), setEl = document.getElementById("settings-account-label");
    if (aboutEl) aboutEl.textContent = statusText;
    if (setEl) setEl.textContent = statusText;
  }

  async function resolveAndJoinRoom(aliasOrId, overrideToken = "") {
    const tok = overrideToken || activeToken;
    if (!tok || !aliasOrId) return "";
    let roomId = aliasOrId;
    if (aliasOrId.startsWith("#")) {
      const lookup = await fetch(`${activeServer}/_matrix/client/v3/directory/room/${encodeURIComponent(aliasOrId)}`, { headers: getAuthHeaders(false, tok) });
      if (!lookup.ok) return "";
      roomId = (await lookup.json()).room_id || "";
    }
    if (!roomId) return "";
    await fetch(`${activeServer}/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, { method: "POST", headers: getAuthHeaders(true, tok), body: "{}" }).catch(() => {});
    return roomId;
  }

  async function sendRoomText(roomId, body) {
    if (!activeToken || !roomId || !body) return false;
    const txnId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const res = await fetch(`${activeServer}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${txnId}`, {
      method: "PUT", headers: getAuthHeaders(true), body: JSON.stringify({ msgtype: "m.text", body })
    });
    return res.ok;
  }

  function updateChatInputLockState() {
    const input = document.getElementById("chat-input"), sendBtn = document.getElementById("chat-send-btn"), emojiBtn = document.getElementById("chat-emoji-btn");
    const activeRoom = joinedRooms.find((r) => r.id === currentRoomId), locked = Boolean(activeRoom?.readOnly && !modFeaturesUnlocked);
    if (input) { input.disabled = locked; input.placeholder = locked ? `MOD ONLY // ${activeRoom?.name || "#ROOM"}` : `Message ${activeRoom?.name?.toLowerCase() || "#general"} (@user, @everyone)...`; }
    if (sendBtn) sendBtn.disabled = locked;
    if (emojiBtn) emojiBtn.disabled = locked;
    if (locked) document.getElementById("chat-emoji-picker")?.classList.add("gtag-hidden");
  }
  async function loadRoomHistory(roomId, limit = 100) {
    if (!activeToken || !roomId) return;
    const chatBox = document.getElementById("chat-messages");
    if (chatBox && roomId === currentRoomId) chatBox.innerHTML = `<div class="chat-time" style="padding:4px;">LOADING MONKECORD HISTORY...</div>`;
    try {
      const res = await fetch(`${activeServer}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages?dir=b&limit=${limit}`, { headers: getAuthHeaders(false) });
      if (!res.ok) { if (chatBox && roomId === currentRoomId) chatBox.innerHTML = ""; return; }
      const events = ((await res.json()).chunk || []).slice().reverse();
      if (roomId !== currentRoomId) return;
      if (chatBox) chatBox.innerHTML = "";
      getRoomSeenSet(roomId).clear();
      events.forEach((ev) => processTimelineEvent(roomId, ev, true));
    } catch (_) { if (chatBox && roomId === currentRoomId) chatBox.innerHTML = ""; }
  }

  function renderRoomSidebar() {
    const list = document.getElementById("room-sidebar-list"), label = document.getElementById("matrix-room-label");
    if (!list) return;
    list.innerHTML = "";
    joinedRooms.forEach((room) => {
      const btn = document.createElement("button");
      btn.className = `gtag-room-item mc-channel-item ${room.id === currentRoomId ? "active" : ""}`;
      btn.textContent = room.name;
      btn.onclick = () => { currentRoomId = room.id; if (label) label.textContent = room.name; renderRoomSidebar(); updateChatInputLockState(); loadRoomHistory(room.id, 100); };
      list.appendChild(btn);
    });
    updateChatInputLockState();
  }

  function formatChatTimestamp(tsMs) {
    const d = new Date(tsMs || Date.now());
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function triggerMentionNotification(sender, roomId, text) {
    const roomObj = joinedRooms.find((r) => r.id === roomId), roomLabel = roomObj ? roomObj.name : "MONKECORD";
    const preview = text.length > 95 ? `${text.slice(0, 92)}...` : text, title = `@${sender.toUpperCase()} IN ${roomLabel}`;
    window.playTerminalSfx?.("open"); window.triggerModToast?.(title, preview);
    const banner = document.getElementById("gtag-mention-banner"), senderEl = document.getElementById("mention-banner-sender"), msgEl = document.getElementById("mention-banner-msg");
    if (banner && senderEl && msgEl) {
      senderEl.textContent = `🔔 ${title}`; msgEl.textContent = preview; banner.classList.remove("gtag-hidden");
      clearTimeout(mentionBannerTimer); mentionBannerTimer = setTimeout(() => banner.classList.add("gtag-hidden"), 6500);
    }
  }

  function appendChatLine(sender, text, isVip = false, nameColor = "", tsMs = Date.now(), flareType = "", isHistory = false, isMod = false) {
    const box = document.getElementById("chat-messages");
    if (!box) return;
    const line = document.createElement("div"); line.className = "chat-line mc-msg-card";
    if (flareType === "vip") line.classList.add("chat-flare-vip");
    if (flareType === "mod") line.classList.add("chat-flare-mod");

    const header = document.createElement("div"); header.className = "mc-msg-header";
    const userSpan = document.createElement("span"); userSpan.className = "chat-user";
    if (flareType === "vip") { userSpan.style.color = "#ffaa00"; userSpan.textContent = `[★ VIP FLARE] ${sender}`; }
    else if (flareType === "mod") { userSpan.style.color = "#ff4444"; userSpan.textContent = `[🛡️ DEV FLARE] ${sender}`; }
    else {
      if (nameColor && /^#[0-9a-fA-F]{6}$/.test(nameColor)) userSpan.style.color = nameColor;
      userSpan.textContent = `${isMod ? "[🛡️] " : ""}${isVip ? "[★] " : ""}${sender}`;
    }
    userSpan.style.cursor = "pointer"; userSpan.onclick = () => window.insertChatMention?.(`@${sender}`);
    const timeSpan = document.createElement("span"); timeSpan.className = "chat-time"; timeSpan.textContent = formatChatTimestamp(tsMs);
    header.append(userSpan, timeSpan);

    const msgSpan = document.createElement("div"); msgSpan.className = "mc-msg-body";
    const { frag, mentionedMe } = buildRichFragment(text, true);
    msgSpan.appendChild(frag);
    if (mentionedMe) {
      line.classList.add("mc-mentioned-line");
      const isFresh = !isHistory && (Date.now() - tsMs < 15000);
      const isNotSelf = sender.toLowerCase() !== window.getMyGorillaName().toLowerCase() && sender.toLowerCase() !== window.getAccountUsername().toLowerCase();
      if (isFresh && isNotSelf) triggerMentionNotification(sender, currentRoomId, text);
    }
    line.append(header, msgSpan); box.appendChild(line); box.scrollTop = box.scrollHeight;
    if (!isHistory && window.gtagMods?.chatnotify && typeof playTerminalSfx === "function") playTerminalSfx("click");
  }
  function appendSharedHudCard(sender, hudTitle, encodedPayload, isVip = false, nameColor = "", tsMs = Date.now(), isMod = false) {
    const box = document.getElementById("chat-messages");
    if (!box) return;
    const card = document.createElement("div"); card.className = "chat-hud-share-card";
    const header = document.createElement("div"); header.className = "chat-hud-share-header";
    const senderSpan = document.createElement("span"); senderSpan.className = "chat-user";
    if (nameColor && /^#[0-9a-fA-F]{6}$/.test(nameColor)) senderSpan.style.color = nameColor;
    senderSpan.textContent = `${isMod ? "[🛡️] " : ""}${isVip ? "[★] " : ""}${sender} • ${formatChatTimestamp(tsMs)}`;
    const tagSpan = document.createElement("span"); tagSpan.className = "chat-hud-share-badge"; tagSpan.textContent = "HUD STUDIO";
    header.append(senderSpan, tagSpan);
    const bodyRow = document.createElement("div"); bodyRow.className = "chat-hud-share-body";
    const titleEl = document.createElement("span"); titleEl.className = "chat-hud-share-title"; titleEl.textContent = hudTitle;
    const installBtn = document.createElement("button"); installBtn.className = "gtag-btn chat-hud-install-btn"; installBtn.textContent = "INSTALL HUD";
    installBtn.onclick = () => { window.playTerminalSfx?.("open"); if (window.importSharedHudMenu?.(encodedPayload)) window.openGorillaApp?.("hudstudio"); };
    bodyRow.append(titleEl, installBtn); card.append(header, bodyRow); box.appendChild(card); box.scrollTop = box.scrollHeight;
  }

  function getMyTelemetryPayload() {
    const menu = window.currentGorillaActiveMenu || "IN-GAME";
    if (!window.isRoomStatusEnabled()) return { menu, room: "HIDDEN", zone: "HIDDEN" };
    return { menu, room: window.currentPhotonTelemetry?.code || "NONE", zone: window.currentPhotonTelemetry?.zone || "STUMP" };
  }

  function refreshLeaderboardAndTargets() {
    const now = Date.now(), me = window.getMyGorillaName(), myTel = getMyTelemetryPayload();
    onlinePlayers.set(me.toLowerCase(), {
      name: me, isVip: Boolean(activeToken && !isNormalAccount), isMod: Boolean(modFeaturesUnlocked),
      menu: myTel.menu, room: myTel.room, zone: myTel.zone, lastSeen: now
    });
    for (const [key, info] of onlinePlayers.entries()) { if (now - info.lastSeen > 65000 && key !== me.toLowerCase()) onlinePlayers.delete(key); }
    const lbList = document.getElementById("lb-list"), lbCount = document.getElementById("lb-count");
    if (lbCount) lbCount.textContent = `${onlinePlayers.size} ONLINE`;
    if (lbList) {
      lbList.innerHTML = "";
      onlinePlayers.forEach((info) => {
        const row = document.createElement("div"), isSelf = info.name.toLowerCase() === me.toLowerCase();
        row.className = `lb-row ${isSelf ? "self-entry" : ""}`;
        const statusTag = (info.room && info.room !== "HIDDEN") ? `${info.room} • ${info.zone}` : (isSelf ? "YOU" : "ONLINE");
        row.innerHTML = `<span>${info.isMod ? "[🛡️] " : ""}${info.isVip ? "[★] " : ""}${info.name}</span><span style="font-size:6.5px;color:#9cff9c;">${statusTag}</span>`;
        lbList.appendChild(row);
      });
    }
    const mentionList = document.getElementById("mc-mention-users");
    if (mentionList) {
      mentionList.innerHTML = "";
      onlinePlayers.forEach((info) => {
        const btn = document.createElement("button"); btn.type = "button"; btn.className = "gtag-room-item"; btn.style.fontSize = "6.5px";
        btn.textContent = `${info.isMod ? "🛡️ " : ""}@${info.name}`; btn.onclick = () => window.insertChatMention(`@${info.name}`);
        mentionList.appendChild(btn);
      });
    }
    window.renderModFeaturesTargetList?.(); window.renderFriendsList?.();
  }

  function sendPresenceHeartbeat() {
    if (!activeToken || !relayRoomId) return;
    const t = getMyTelemetryPayload();
    sendRoomText(relayRoomId, `[PRESENCE|${window.getMyGorillaName()}|${!isNormalAccount ? "1" : "0"}|${modFeaturesUnlocked ? "1" : "0"}|${t.menu}|${t.room}|${t.zone}]`).catch(() => {});
    refreshLeaderboardAndTargets();
  }
  const cctvCaptureCanvas = document.createElement("canvas");
  cctvCaptureCanvas.width = 320;
  cctvCaptureCanvas.height = 180;
  const cctvCaptureCtx = cctvCaptureCanvas.getContext("2d");

  function captureCctvWebpFrame() {
    const unityCanvas = document.getElementById("unity-canvas");
    cctvCaptureCtx.fillStyle = "#081208";
    cctvCaptureCtx.fillRect(0, 0, cctvCaptureCanvas.width, cctvCaptureCanvas.height);
    if (!window.gorillaOsOnlyMode && unityCanvas && unityCanvas.width > 0) {
      try { cctvCaptureCtx.drawImage(unityCanvas, 0, 0, cctvCaptureCanvas.width, cctvCaptureCanvas.height); } catch (_) {}
    } else {
      cctvCaptureCtx.fillStyle = "#33ff33";
      cctvCaptureCtx.font = "12px monospace";
      cctvCaptureCtx.fillText(`PLAYER: ${window.getMyGorillaName()}`, 10, 28);
      cctvCaptureCtx.fillText(`MENU: ${window.currentGorillaActiveMenu || "IN-GAME"}`, 10, 48);
      cctvCaptureCtx.fillText(`ROOM: ${window.currentPhotonTelemetry?.code || "NONE"}`, 10, 68);
      cctvCaptureCtx.fillText(`BANANAS: ${localStorage.getItem("gtag_bananas") || 0} BN`, 10, 88);
    }
    return cctvCaptureCanvas.toDataURL("image/webp", 0.45);
  }

  const cctvLocalBus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("gorilla_os_mqtt_bus") : null;
  if (cctvLocalBus) {
    cctvLocalBus.onmessage = (ev) => {
      const msg = ev.data || {};
      const myLow = window.getMyGorillaName().toLowerCase();
      if (msg.cmd === "START" && String(msg.target || "").toLowerCase() === myLow) {
        startLocalBusCctvBroadcast(msg.from);
      } else if (msg.cmd === "FRAME" && cctvActiveTargets.has(String(msg.player || "").toLowerCase())) {
        cctvLatestFrames.set(msg.player.toLowerCase(), {
          player: msg.player, imgData: msg.imgData,
          menu: msg.menu || "LIVE", room: msg.room || "NONE", zone: msg.zone || "STUMP",
          time: new Date().toLocaleTimeString()
        });
        window.renderCctvGrid();
      } else if (msg.cmd === "STOP") {
        stopHiveMqCctvBroadcast();
      }
    };
  }

  function startLocalBusCctvBroadcast(requesterName) {
    if (!cctvLocalBus) return;
    cctvStreamActive = true;
    clearInterval(cctvBroadcastTimer);
    cctvBroadcastTimer = setInterval(() => {
      if (!cctvStreamActive) { clearInterval(cctvBroadcastTimer); return; }
      const t = getMyTelemetryPayload();
      cctvLocalBus.postMessage({
        cmd: "FRAME", player: window.getMyGorillaName(), to: requesterName,
        menu: t.menu, room: t.room, zone: t.zone, imgData: captureCctvWebpFrame()
      });
    }, 50);
  }
  function ensureMqttBroker(onStatus) {
    return new Promise((resolve) => {
      if (mqttClient && mqttConnected) { resolve(mqttClient); return; }
      if (!window.mqtt?.connect) { onStatus?.("MQTT CDN BLOCKED BY NETWORK"); resolve(null); return; }
      if (mqttClient) { try { mqttClient.end(true); } catch (_) {} mqttClient = null; }
      const brokers = [
        ["wss://", "broker.", "hivemq", ".com:8884/mqtt"].join(""),
        ["wss://", "mqtt.", "eclipseprojects", ".io:443/mqtt"].join(""),
        ["wss://", "broker.", "emqx", ".io:8084/mqtt"].join("")
      ];
      let idx = 0, settled = false;
      function tryConnect() {
        if (idx >= brokers.length) { if (!settled) { settled = true; resolve(null); } return; }
        onStatus?.(`TRYING BROKER ${idx + 1}/${brokers.length}...`);
        const clientId = `gorillaos_${window.getMyGorillaName().toLowerCase()}_${Math.random().toString(36).slice(2, 8)}`;
        const client = window.mqtt.connect(brokers[idx], { clientId, clean: true, connectTimeout: 3000, reconnectPeriod: 0 });
        mqttClient = client;
        const guard = setTimeout(() => { try { client.end(true); } catch (_) {} idx += 1; tryConnect(); }, 3500);
        client.on("connect", () => {
          clearTimeout(guard); mqttConnected = true;
          const myNames = new Set([window.getMyGorillaName().toLowerCase(), window.getAccountUsername().toLowerCase()]);
          myNames.forEach((n) => client.subscribe(`${MQTT_TOPIC_PREFIX}/ctrl/${n}`));
          cctvSubscribedTopics.forEach((t) => client.subscribe(t));
          if (!settled) { settled = true; resolve(client); }
        });
        client.on("message", (topic, payloadBuf) => {
          try {
            const msg = JSON.parse(new TextDecoder().decode(payloadBuf));
            if (topic.includes("/ctrl/")) {
              if (msg.cmd === "START") startHiveMqCctvBroadcast(msg.from);
              else if (msg.cmd === "STOP") stopHiveMqCctvBroadcast();
            } else if (topic.includes("/frame/")) {
              const senderLow = String(msg.player || "").toLowerCase();
              if (senderLow && cctvActiveTargets.has(senderLow) && msg.imgData) {
                cctvLatestFrames.set(senderLow, {
                  player: msg.player, imgData: msg.imgData,
                  menu: msg.menu || "LIVE", room: msg.room || "NONE", zone: msg.zone || "STUMP",
                  time: new Date().toLocaleTimeString()
                });
                window.renderCctvGrid();
              }
            }
          } catch (_) {}
        });
        client.on("error", () => { clearTimeout(guard); mqttConnected = false; try { client.end(true); } catch (_) {} idx += 1; tryConnect(); });
      }
      tryConnect();
    });
  }

  async function startHiveMqCctvBroadcast(requesterName) {
    const client = await ensureMqttBroker();
    if (!client || !mqttConnected) return;
    cctvStreamActive = true;
    clearInterval(cctvBroadcastTimer);
    const myLow = window.getMyGorillaName().toLowerCase();
    const frameTopic = `${MQTT_TOPIC_PREFIX}/frame/${myLow}`;
    const startedAt = Date.now();
    cctvBroadcastTimer = setInterval(() => {
      if (!cctvStreamActive || !mqttConnected || Date.now() - startedAt > 120000) {
        stopHiveMqCctvBroadcast();
        return;
      }
      const t = getMyTelemetryPayload();
      const payload = JSON.stringify({
        player: window.getMyGorillaName(),
        to: cctvPublicBroadcast ? "PUBLIC" : requesterName,
        menu: t.menu, room: t.room, zone: t.zone,
        imgData: captureCctvWebpFrame()
      });
      client.publish(frameTopic, payload, { qos: 0 });
    }, 50);
  }
  function stopHiveMqCctvBroadcast() {
    cctvStreamActive = false;
    clearInterval(cctvBroadcastTimer);
    cctvBroadcastTimer = null;
  }

  window.renderCctvGrid = function () {
    const grid = document.getElementById("cctv-multi-grid"), phEl = document.getElementById("cctv-placeholder");
    const lbl = document.getElementById("cctv-feed-label");
    const entries = Array.from(cctvLatestFrames.values());
    if (lbl) lbl.textContent = entries.length ? `● REC // ${entries.length} CAM(S) LIVE` : "● REC // STANDBY";
    if (!grid) return;
    if (!entries.length) {
      grid.classList.add("gtag-hidden"); grid.innerHTML = ""; phEl?.classList.remove("gtag-hidden");
      const mi = document.getElementById("cctv-mini-img"), mp = document.getElementById("cctv-mini-placeholder");
      if (mi) { mi.src = ""; mi.classList.add("gtag-hidden"); }
      mp?.classList.remove("gtag-hidden");
      return;
    }
    phEl?.classList.add("gtag-hidden"); grid.classList.remove("gtag-hidden");
    grid.classList.toggle("single-cam", entries.length === 1);
    grid.innerHTML = "";
    entries.forEach((cam) => {
      const cell = document.createElement("div"); cell.className = "cctv-grid-cell";
      const roomTxt = cam.room && cam.room !== "HIDDEN" ? `${cam.room} • ${cam.zone}` : "PRIVATE";
      cell.innerHTML = `<img src="${cam.imgData}" alt="CAM-${cam.player}" /><div class="cctv-forced-crt"></div><div class="cctv-cell-top"><span>CAM-${cam.player.toUpperCase()}</span><span class="cctv-menu-pill">${cam.menu}</span></div><div class="cctv-hud-stamp">${roomTxt} // ${cam.time}</div>`;
      grid.appendChild(cell);
    });
    const latest = entries[entries.length - 1];
    const miniImg = document.getElementById("cctv-mini-img"), miniPh = document.getElementById("cctv-mini-placeholder");
    const miniTitle = document.getElementById("cctv-mini-title"), miniStamp = document.getElementById("cctv-mini-stamp");
    if (miniImg && latest) { miniImg.src = latest.imgData; miniImg.classList.remove("gtag-hidden"); }
    miniPh?.classList.add("gtag-hidden");
    if (miniTitle && latest) miniTitle.textContent = `● CCTV // ${latest.player.toUpperCase()} (${latest.menu})`;
    if (miniStamp && latest) miniStamp.textContent = `${latest.room} • ${latest.zone} // ${latest.time}`;
  };

  function applyTempBanState() {
    const screen = document.getElementById("gtag-tempban-screen"), timerText = document.getElementById("tempban-timer-text"), reasonText = document.getElementById("tempban-reason-text");
    const banUntil = parseInt(localStorage.getItem("gtag_tempban_until") || "0", 10);
    if (!banUntil || Date.now() >= banUntil) {
      localStorage.removeItem("gtag_tempban_until"); localStorage.removeItem("gtag_tempban_by"); localStorage.removeItem("gtag_tempban_reason");
      screen?.classList.add("gtag-hidden"); if (tempBanInterval) { clearInterval(tempBanInterval); tempBanInterval = null; } return;
    }
    if (document.pointerLockElement) document.exitPointerLock();
    screen?.classList.remove("gtag-hidden");
    const bannedBy = localStorage.getItem("gtag_tempban_by") || "MODERATOR", banReason = localStorage.getItem("gtag_tempban_reason") || "";
    if (reasonText) reasonText.textContent = banReason ? `BANNED BY ${bannedBy.toUpperCase()} // REASON: ${banReason}` : `TEMPORARILY BANNED BY ${bannedBy.toUpperCase()}.`;
    const remSec = Math.max(0, Math.ceil((banUntil - Date.now()) / 1000)), hrs = Math.floor(remSec / 3600);
    const mins = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0"), secs = String(remSec % 60).padStart(2, "0");
    if (timerText) timerText.textContent = hrs > 0 ? `TIME REMAINING: ${String(hrs).padStart(2, "0")}:${mins}:${secs}` : `TIME REMAINING: ${mins}:${secs}`;
  }

  function startTempBanWatchdog() { applyTempBanState(); if (!tempBanInterval) tempBanInterval = setInterval(applyTempBanState, 1000); }
  function handleRelayPacket(senderUserId, body, tsMs = Date.now()) {
    const isStalePacket = (tsMs && tsMs < PAGE_BOOT_TIME - 2000) || (Date.now() - tsMs > 12000);
    const me = window.getMyGorillaName().toLowerCase(), rawUser = window.getAccountUsername().toLowerCase();
    const isMeTarget = (t) => { const low = (t || "").toLowerCase(); return low === me || low === rawUser; };

    if (body.startsWith("[PRESENCE|") && body.endsWith("]")) {
      const [name, vipFlag, modFlag, menu, room, zone] = body.slice(10, -1).split("|");
      if (name) {
        onlinePlayers.set(name.toLowerCase(), {
          name, isVip: vipFlag === "1", isMod: modFlag === "1",
          menu: menu || "IN-GAME", room: room || "NONE", zone: zone || "STUMP", lastSeen: tsMs || Date.now()
        });
        refreshLeaderboardAndTargets();
      }
      return;
    }
    if (isStalePacket) return;

    if (body.startsWith("[SFX|") && body.endsWith("]")) { const s = body.slice(5, -1).trim(); if (s) window.playMonkeSound?.(s, true); return; }
    if (body.startsWith("[FRIEND_REQ|") && body.endsWith("]")) { const [f, t] = body.slice(12, -1).split("|"); if (f && isMeTarget(t)) window.receiveFriendRequest?.(f); return; }
    if (body.startsWith("[FRIEND_ACC|") && body.endsWith("]")) { const [f, t] = body.slice(12, -1).split("|"); if (f && isMeTarget(t)) window.receiveFriendAccept?.(f); return; }
    if (body.startsWith("[CCTV_REQ|") && body.endsWith("]")) { const [req, t] = body.slice(10, -1).split("|"); if (t && isMeTarget(t)) startHiveMqCctvBroadcast(req); return; }
    if (body.startsWith("[CCTV_STOP|") && body.endsWith("]")) {
      const t = body.slice(11, -1);
      if (t === "PUBLIC") { stopHiveMqCctvBroadcast(); window.toggleCctvMiniplayer(false); }
      else if (t && isMeTarget(t)) stopHiveMqCctvBroadcast();
      return;
    }
    if (body.startsWith("[MOD_ACT|") && body.endsWith("]")) {
      const [act, t, modName] = body.slice(9, -1).split("|");
      if (t && (t === "ALL" || isMeTarget(t))) {
        if (act === "toast") { window.playTerminalSfx?.("open"); window.triggerModToast?.("MOD ALERT", `PINGED BY ${modName.toUpperCase()}`); }
        else if (act === "jumpscare") { window.playMonkeSound?.("banshee", true); window.triggerModToast?.("! WATCH OUT !", "BOOOOOO!"); }
        else if (act === "flashbang") window.triggerCodFlashbang?.(1.0);
        else if (act === "freeze") { const c = document.getElementById("unity-canvas"); if (c) c.style.pointerEvents = c.style.pointerEvents === "none" ? "auto" : "none"; window.triggerModToast?.("MOD ACTION", "INPUT FREEZE TOGGLED"); }
        else if (act === "kick") window.location.reload();
      }
      return;
    }
    if (body.startsWith("[VIP_FLARE|") && body.endsWith("]")) {
      const [sName, ...rest] = body.slice(11, -1).split("|"), msg = rest.join("|"), b = document.getElementById("gtag-vip-flare-banner"), mEl = document.getElementById("vip-flare-msg");
      if (b && mEl && msg) { document.getElementById("vip-flare-sender").textContent = `[★] VIP BROADCAST // ${sName}`; mEl.innerHTML = ""; mEl.appendChild(buildRichFragment(msg, false).frag); b.classList.remove("gtag-hidden"); setTimeout(() => b.classList.add("gtag-hidden"), 6500); }
      return;
    }
    if (body.startsWith("[MOD_FLARE|") && body.endsWith("]")) {
      const [sName, ...rest] = body.slice(11, -1).split("|"), msg = rest.join("|"), b = document.getElementById("gtag-mod-flare-banner"), mEl = document.getElementById("mod-flare-msg");
      if (b && mEl && msg) { document.getElementById("mod-flare-sender").textContent = `[🛡️] DEV BROADCAST // ${sName}`; mEl.innerHTML = ""; mEl.appendChild(buildRichFragment(msg, false).frag); b.classList.remove("gtag-hidden"); window.playTerminalSfx?.("error"); setTimeout(() => b.classList.add("gtag-hidden"), 8000); }
      return;
    }
    if (body.startsWith("[TEMPBAN|") && body.endsWith("]")) {
      const [t, rawDur, modName, ...rParts] = body.slice(9, -1).split("|");
      const durMs = String(rawDur || "").endsWith("ms") ? Math.max(1000, parseInt(rawDur, 10) || 60000) : Math.max(1, parseInt(rawDur, 10) || 5) * 60000;
      if (t && (isMeTarget(t) || (t === "ALL" && (modName || "").toLowerCase() !== me))) {
        localStorage.setItem("gtag_tempban_until", String(Date.now() + durMs)); localStorage.setItem("gtag_tempban_by", modName || "MODERATOR"); localStorage.setItem("gtag_tempban_reason", rParts.join("|").trim()); startTempBanWatchdog();
      }
      return;
    }
    if (body.startsWith("[TEMPUNBAN|") && body.endsWith("]")) {
      const t = body.slice(11, -1).trim();
      if (t && (t === "ALL" || isMeTarget(t))) { localStorage.removeItem("gtag_tempban_until"); localStorage.removeItem("gtag_tempban_by"); localStorage.removeItem("gtag_tempban_reason"); applyTempBanState(); window.triggerModToast?.("TEMP BAN LIFTED", "ACCESS RESTORED."); }
      return;
    }
    if (body.startsWith("[BANANA_SET|")) window.handleBananaRelayPacket?.(body);
  }
  function processTimelineEvent(roomId, ev, isHistory = false) {
    if (!ev || ev.type !== "m.room.message" || !ev.content?.body) return;
    const seen = getRoomSeenSet(roomId);
    if (ev.event_id && seen.has(ev.event_id)) return;
    if (ev.event_id) seen.add(ev.event_id);

    const rawBody = String(ev.content.body), senderId = ev.sender || "", tsMs = ev.origin_server_ts || Date.now();
    if (roomId === relayRoomId) { if (!isHistory) handleRelayPacket(senderId, rawBody, tsMs); return; }

    let displaySender = senderId.replace(/^@/, "").split(":")[0], displayText = rawBody, isVip = senderId !== tokenConfig.guestRelayUser, isMod = false, nameColor = "";
    const modMatch = rawBody.match(/^\[MOD\|([^|\]]+)(?:\|([^|\]]*))?\]\s*(.*)$/);
    const stumpMatch = rawBody.match(/^\[STUMP\|([^|\]]+)(?:\|([^|\]]*))?\]\s*(.*)$/);
    const legacyGuestMatch = rawBody.match(/^\[GUEST\|([^\]]+)\]\s*(.*)$/);
    if (modMatch) { displaySender = modMatch[1]; nameColor = modMatch[2] || ""; displayText = modMatch[3]; isMod = true; isVip = false; }
    else if (stumpMatch) { displaySender = stumpMatch[1]; nameColor = stumpMatch[2] || ""; displayText = stumpMatch[3]; isVip = false; }
    else if (legacyGuestMatch) { displaySender = legacyGuestMatch[1]; displayText = legacyGuestMatch[2]; isVip = false; }

    if (roomId !== currentRoomId) {
      const isFresh = !isHistory && (Date.now() - tsMs < 15000);
      const isNotSelf = displaySender.toLowerCase() !== window.getMyGorillaName().toLowerCase() && displaySender.toLowerCase() !== window.getAccountUsername().toLowerCase();
      if (isFresh && isNotSelf && buildRichFragment(displayText, true).mentionedMe) triggerMentionNotification(displaySender, roomId, displayText);
      return;
    }
    if (!isHistory) {
      const prev = onlinePlayers.get(displaySender.toLowerCase());
      onlinePlayers.set(displaySender.toLowerCase(), {
        name: displaySender, isVip: isVip || Boolean(prev?.isVip), isMod: isMod || Boolean(prev?.isMod),
        menu: prev?.menu || "IN-GAME", room: prev?.room || "NONE", zone: prev?.zone || "STUMP", lastSeen: Date.now()
      });
      refreshLeaderboardAndTargets();
    }
    const flareMatch = displayText.match(/^\[FLARE\|(vip|mod)\|([^|\]]+)\|(.*)\]$/);
    if (flareMatch) { const [, fType, fSender, fMsg] = flareMatch; appendChatLine(fSender, fMsg, fType === "vip", fType === "vip" ? "#ffaa00" : "#ff4444", tsMs, fType, isHistory, fType === "mod"); return; }
    const hudShareMatch = displayText.match(/^\[HUD_SHARE\|([^|\]]+)\|([A-Za-z0-9+/=]+)\]$/);
    if (hudShareMatch) { appendSharedHudCard(displaySender, hudShareMatch[1], hudShareMatch[2], isVip, nameColor, tsMs, isMod); return; }
    appendChatLine(displaySender, displayText, isVip, nameColor, tsMs, "", isHistory, isMod);
  }

  async function startMatrixSyncLoop() {
    if (isSyncRunning || !activeToken) return;
    isSyncRunning = true;
    while (isSyncRunning && activeToken) {
      try {
        syncAbortCtrl = new AbortController();
        const url = syncSinceToken ? `${activeServer}/_matrix/client/v3/sync?since=${encodeURIComponent(syncSinceToken)}&timeout=25000` : `${activeServer}/_matrix/client/v3/sync?timeout=0`;
        const res = await fetch(url, { headers: getAuthHeaders(false), signal: syncAbortCtrl.signal });
        if (!res.ok) { if (res.status === 401) { window.logoutMatrixSession("SESSION EXPIRED."); break; } await new Promise((r) => setTimeout(r, 3000)); continue; }
        const data = await res.json(); syncSinceToken = data.next_batch || syncSinceToken;
        Object.entries(data.rooms?.join || {}).forEach(([rId, rData]) => (rData.timeline?.events || []).forEach((ev) => processTimelineEvent(rId, ev, false)));
      } catch (err) { if (err?.name === "AbortError") break; await new Promise((r) => setTimeout(r, 3000)); }
    }
    isSyncRunning = false;
  }

  async function enterConnectedSession() {
    window.isMatrixConnected = true;
    document.getElementById("matrix-login-box")?.classList.add("gtag-hidden");
    document.getElementById("matrix-chat-box")?.classList.remove("gtag-hidden");
    resetInactivityTimer();
    ensureMqttBroker();
    relayRoomId = await resolveAndJoinRoom(RELAY_ROOM_ALIAS);
    dataRoomId = await resolveAndJoinRoom(DATA_ROOM_ALIAS);
    joinedRooms = [];
    try {
      const rRes = await fetch(`./data/rooms.json?t=${Date.now()}`, { cache: "no-store" });
      for (const r of (rRes.ok ? await rRes.json() : [])) {
        const rId = await resolveAndJoinRoom(r.alias || r.roomId);
        if (rId) {
          if (r.id === "general" || !generalRoomId) generalRoomId = rId;
          joinedRooms.push({ id: rId, name: String(r.name || "#ROOM").toUpperCase(), readOnly: Boolean(r.modOnly) });
        }
      }
    } catch (_) {}
    if (joinedRooms.length === 0) {
      generalRoomId = await resolveAndJoinRoom(GENERAL_ROOM_ALIAS);
      if (generalRoomId) joinedRooms.push({ id: generalRoomId, name: "#GENERAL", readOnly: false });
    }
    currentRoomId = generalRoomId; renderRoomSidebar(); await loadRoomHistory(currentRoomId, 100);
    await window.GorillaStorage?.pullFromCloud?.();
    updateAccountStatusUI(); window.renderFriendsList?.(); sendPresenceHeartbeat();
    clearInterval(heartbeatTimer); heartbeatTimer = setInterval(sendPresenceHeartbeat, 20000); startMatrixSyncLoop();
  }
  window.sendVipBroadcastFlare = async () => {
    if (!isNormalAccount && activeToken && relayRoomId) {
      const i = document.getElementById("vip-flare-input"), m = (i?.value || "").trim(); if (!m) return;
      i.value = ""; document.getElementById("vip-flare-emoji-picker")?.classList.add("gtag-hidden");
      await sendRoomText(relayRoomId, `[VIP_FLARE|${window.getMyGorillaName()}|${m}]`);
      if (generalRoomId) await sendRoomText(generalRoomId, `[FLARE|vip|${window.getMyGorillaName()}|${m}]`);
    }
  };

  window.sendModBroadcastFlare = async () => {
    if (modFeaturesUnlocked && relayRoomId) {
      const i = document.getElementById("mod-flare-input"), m = (i?.value || "").trim(); if (!m) return;
      i.value = ""; document.getElementById("mod-flare-emoji-picker")?.classList.add("gtag-hidden");
      await sendRoomText(relayRoomId, `[MOD_FLARE|${window.getMyGorillaName()}|${m}]`);
      if (generalRoomId) await sendRoomText(generalRoomId, `[FLARE|mod|${window.getMyGorillaName()}|${m}]`);
    }
  };

  window.sendStumpChatInput = async function () {
    const activeRoom = joinedRooms.find((r) => r.id === currentRoomId);
    if (activeRoom?.readOnly && !modFeaturesUnlocked) { window.playTerminalSfx?.("error"); window.triggerModToast?.("MOD ONLY ROOM", `ONLY MODS CAN TYPE IN ${activeRoom.name}.`); return; }
    const input = document.getElementById("chat-input"), raw = (input?.value || "").trim(); if (!raw || !currentRoomId || !activeToken) return;
    input.value = ""; document.getElementById("chat-emoji-picker")?.classList.add("gtag-hidden"); document.getElementById("chat-mention-popup")?.classList.add("gtag-hidden");
    const prefixTag = window.getBananaChatTags?.() || "", formattedMsg = prefixTag ? `${prefixTag} ${raw}` : raw, nameCol = window.getPremiumNameColor?.() || "";
    const outbound = modFeaturesUnlocked ? `[MOD|${window.getMyGorillaName()}|${nameCol}] ${formattedMsg}` : isNormalAccount ? `[STUMP|${window.getMyGorillaName()}|${nameCol}] ${formattedMsg}` : formattedMsg;
    await sendRoomText(currentRoomId, outbound);
  };

  window.registerNormalAccount = async function () {
    await window.loadGorillaTokens();
    const relayToken = tokenConfig.guestRelayToken, relayUser = tokenConfig.guestRelayUser || "@meebo:matrix.org";
    if (!relayToken) { setLoginError("SET guestRelayToken IN data/tokens.json FIRST."); return; }
    const rawUser = (document.getElementById("normal-reg-user")?.value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
    const pass = document.getElementById("normal-reg-pass")?.value || "", confirm = document.getElementById("normal-reg-confirm")?.value || "";
    if (rawUser.length < 3 || pass.length < 4 || pass !== confirm) { setLoginError("CHECK USERNAME (3+) & MATCHING PASSWORDS (4+)."); return; }
    setLoginError("CREATING STUMP ACCOUNT...", true);
    try {
      const dRoom = await resolveAndJoinRoom(DATA_ROOM_ALIAS, relayToken), stateKey = `acct_${rawUser.toLowerCase()}`;
      const checkRes = await fetch(`${DEFAULT_SERVER}/_matrix/client/v3/rooms/${encodeURIComponent(dRoom)}/state/${encodeURIComponent(ACCOUNT_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`, { headers: getAuthHeaders(false, relayToken) });
      if (checkRes.ok) { setLoginError("USERNAME ALREADY TAKEN."); return; }
      const passwordHash = await hashAccountPassword(rawUser, pass);
      const createRes = await fetch(`${DEFAULT_SERVER}/_matrix/client/v3/rooms/${encodeURIComponent(dRoom)}/state/${encodeURIComponent(ACCOUNT_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`, {
        method: "PUT", headers: getAuthHeaders(true, relayToken), body: JSON.stringify({ username: rawUser, passwordHash, createdAt: Date.now() })
      });
      if (!createRes.ok) { setLoginError(`REGISTER FAILED (${createRes.status})`); return; }
      activeServer = DEFAULT_SERVER; activeToken = relayToken; activeUserId = relayUser; isNormalAccount = true; accountUsername = rawUser; dataRoomId = dRoom;
      localStorage.setItem("gtag_normal_user", rawUser); localStorage.setItem("gtag_normal_hash", passwordHash);
      ["gtag_mx_token", "gtag_mx_user", "gtag_mx_device_id"].forEach((k) => localStorage.removeItem(k));
      setLoginError(""); await enterConnectedSession(); await window.GorillaStorage?.pushToCloud?.();
    } catch (_) { setLoginError("NETWORK ERROR."); }
  };
  window.loginNormalAccount = async function (autoUser = "", autoHash = "") {
    await window.loadGorillaTokens();
    const relayToken = tokenConfig.guestRelayToken, relayUser = tokenConfig.guestRelayUser || "@meebo:matrix.org";
    const rawUser = autoUser || (document.getElementById("normal-user-input")?.value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
    const pass = document.getElementById("normal-pass-input")?.value || "";
    if (!relayToken || !rawUser || (!autoHash && !pass)) { if (!autoUser) setLoginError("ENTER USERNAME & PASSWORD."); return false; }
    try {
      const dRoom = await resolveAndJoinRoom(DATA_ROOM_ALIAS, relayToken), stateKey = `acct_${rawUser.toLowerCase()}`;
      const res = await fetch(`${DEFAULT_SERVER}/_matrix/client/v3/rooms/${encodeURIComponent(dRoom)}/state/${encodeURIComponent(ACCOUNT_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`, { headers: getAuthHeaders(false, relayToken) });
      if (!res.ok) { if (!autoUser) setLoginError("ACCOUNT NOT FOUND."); return false; }
      const record = await res.json(), expectedHash = autoHash || (await hashAccountPassword(rawUser, pass));
      if (record?.passwordHash !== expectedHash) { if (!autoUser) setLoginError("INCORRECT PASSWORD."); return false; }
      activeServer = DEFAULT_SERVER; activeToken = relayToken; activeUserId = relayUser; isNormalAccount = true; accountUsername = record.username || rawUser; dataRoomId = dRoom;
      localStorage.setItem("gtag_normal_user", accountUsername); localStorage.setItem("gtag_normal_hash", expectedHash);
      ["gtag_mx_token", "gtag_mx_user", "gtag_mx_device_id"].forEach((k) => localStorage.removeItem(k));
      setLoginError(""); await enterConnectedSession(); return true;
    } catch (_) { return false; }
  };

  window.loginElementAccount = async function () {
    const userInput = (document.getElementById("matrix-user-input")?.value || "").trim(), passInput = document.getElementById("matrix-pass-input")?.value || "";
    if (!userInput || !passInput) { setLoginError("ENTER ELEMENT USERNAME & PASSWORD."); return; }
    const cleanUser = userInput.startsWith("@") ? userInput : `@${userInput}:matrix.org`, domain = cleanUser.split(":")[1] || "matrix.org";
    const serverUrl = domain === "matrix.org" ? DEFAULT_SERVER : `https://${domain}`, savedDeviceId = localStorage.getItem("gtag_mx_device_id") || "";
    const body = { type: "m.login.password", identifier: { type: "m.id.user", user: cleanUser }, password: passInput, initial_device_display_name: "Gorilla OS Web" };
    if (savedDeviceId) body.device_id = savedDeviceId;
    try {
      const res = await fetch(`${serverUrl}/_matrix/client/v3/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok || !data.access_token) { setLoginError((data.error || "INVALID CREDENTIALS.").toUpperCase()); return; }
      activeServer = serverUrl; activeToken = data.access_token; activeUserId = data.user_id || cleanUser; isNormalAccount = false; accountUsername = activeUserId.replace(/^@/, "").split(":")[0];
      localStorage.setItem("gtag_mx_token", activeToken); localStorage.setItem("gtag_mx_user", activeUserId); localStorage.setItem("gtag_mx_server", activeServer);
      if (data.device_id) localStorage.setItem("gtag_mx_device_id", data.device_id);
      localStorage.removeItem("gtag_normal_user"); localStorage.removeItem("gtag_normal_hash");
      setLoginError(""); await enterConnectedSession();
    } catch (_) { setLoginError("NETWORK ERROR."); }
  };

  window.logoutMatrixSession = async function (reason = "") {
    isSyncRunning = false; syncAbortCtrl?.abort(); clearInterval(heartbeatTimer); clearTimeout(inactivityTimer);
    window.stopCctvStream?.(); stopHiveMqCctvBroadcast();
    const tok = activeToken, srv = activeServer, wasVip = Boolean(tok && !isNormalAccount);
    activeToken = ""; activeUserId = ""; isNormalAccount = false; accountUsername = ""; syncSinceToken = ""; roomSeenEventIds.clear(); window.isMatrixConnected = false;
    ["gtag_mx_token", "gtag_mx_user", "gtag_mx_device_id", "gtag_normal_user", "gtag_normal_hash"].forEach((k) => localStorage.removeItem(k));
    if (wasVip) fetch(`${srv}/_matrix/client/v3/logout`, { method: "POST", keepalive: true, headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
    const chatBox = document.getElementById("chat-messages"); if (chatBox) chatBox.innerHTML = "";
    document.getElementById("matrix-chat-box")?.classList.add("gtag-hidden"); document.getElementById("matrix-login-box")?.classList.remove("gtag-hidden");
    updateAccountStatusUI(); if (reason) setLoginError(reason); window.toggleOverlay?.(true, "chat");
  };
  window.sendSharedHudMenuPacket = async function (hudTitle, encodedPayload) {
    const targetRoom = currentRoomId || generalRoomId;
    if (!activeToken || !targetRoom || !encodedPayload) return false;
    const packet = `[HUD_SHARE|${String(hudTitle || "CUSTOM HUD").replace(/[\[\]|]/g, "").trim().slice(0, 22)}|${encodedPayload}]`;
    const outbound = modFeaturesUnlocked ? `[MOD|${window.getMyGorillaName()}|${window.getPremiumNameColor?.() || ""}] ${packet}` : isNormalAccount ? `[STUMP|${window.getMyGorillaName()}|${window.getPremiumNameColor?.() || ""}] ${packet}` : packet;
    return await sendRoomText(targetRoom, outbound);
  };

  function applyCachedModPortalState() {
    modFeaturesUnlocked = localStorage.getItem(MOD_CACHE_KEY) === "1";
    document.getElementById("modfeatures-locked-view")?.classList.toggle("gtag-hidden", modFeaturesUnlocked);
    document.getElementById("modfeatures-unlocked-view")?.classList.toggle("gtag-hidden", !modFeaturesUnlocked);
    updateChatInputLockState();
    if (modFeaturesUnlocked) { window.renderModFeaturesTargetList?.(); sendPresenceHeartbeat(); }
  }

  window.unlockModFeatures = async function () {
    await window.loadGorillaTokens();
    const input = document.getElementById("modfeatures-code-input"), errEl = document.getElementById("modfeatures-code-error");
    if (!tokenConfig.modAccessCode || (input?.value || "").trim() !== tokenConfig.modAccessCode) {
      if (errEl) errEl.textContent = "INVALID MODERATOR CODE.";
      window.playTerminalSfx?.("error");
      return;
    }
    localStorage.setItem(MOD_CACHE_KEY, "1");
    if (errEl) errEl.textContent = "";
    if (input) input.value = "";
    applyCachedModPortalState();
    window.playTerminalSfx?.("open");
    window.triggerModToast?.("PORTAL UNLOCKED", "MOD STATUS & [🛡️] BADGE ACTIVE.");
  };

  window.lockModFeatures = function () {
    localStorage.removeItem(MOD_CACHE_KEY);
    window.stopCctvStream?.();
    applyCachedModPortalState();
    sendPresenceHeartbeat();
  };

  window.renderModFeaturesTargetList = function () {
    const list = document.getElementById("modfeatures-target-list"), label = document.getElementById("modfeatures-selected-label");
    if (!list) return;
    list.innerHTML = "";
    ["ALL", ...Array.from(onlinePlayers.values()).map((p) => p.name)].forEach((targetName) => {
      const info = onlinePlayers.get(targetName.toLowerCase()), isCam = cctvActiveTargets.has(targetName.toLowerCase());
      const btn = document.createElement("button");
      btn.className = `gtag-room-item ${selectedModTarget === targetName ? "active" : ""}`;
      btn.innerHTML = `<div>${isCam ? "📹 " : ""}${targetName}</div>${info ? `<div style="font-size:5px;color:#ffaaaa;margin-top:2px;">${info.menu} • ${info.room} (${info.zone})</div>` : ""}`;
      btn.onclick = () => { selectedModTarget = targetName; if (label) label.textContent = `TARGET: ${selectedModTarget.toUpperCase()}`; window.renderModFeaturesTargetList(); };
      list.appendChild(btn);
    });
  };
  window.toggleCctvMiniplayer = function (forceShow = null) {
    const mini = document.getElementById("gtag-cctv-miniplayer");
    if (!mini) return;
    const show = forceShow !== null ? forceShow : mini.classList.contains("gtag-hidden");
    mini.classList.toggle("gtag-hidden", !show);
    const btn = document.getElementById("mp-cctv-mini-btn");
    if (btn) { btn.textContent = show ? "MINIPLAYER: ON" : "MINIPLAYER: OFF"; btn.classList.toggle("active", show); }
  };

  window.toggleCctvPublicBroadcast = async function () {
    cctvPublicBroadcast = !cctvPublicBroadcast;
    const btn1 = document.getElementById("mp-cctv-pub-btn"), btn2 = document.getElementById("cctv-mini-pub-btn");
    if (btn1) { btn1.textContent = `PUBLIC: ${cctvPublicBroadcast ? "ON" : "OFF"}`; btn1.classList.toggle("active", cctvPublicBroadcast); }
    if (btn2) { btn2.textContent = cctvPublicBroadcast ? "PUB: ON" : "PUB: OFF"; btn2.classList.toggle("active", cctvPublicBroadcast); }
    if (cctvPublicBroadcast) startHiveMqCctvBroadcast("PUBLIC");
    else { stopHiveMqCctvBroadcast(); if (relayRoomId) await sendRoomText(relayRoomId, "[CCTV_STOP|PUBLIC]").catch(() => {}); }
  };

  window.requestCctvStream = async function () {
    if (!modFeaturesUnlocked || !selectedModTarget || selectedModTarget === "ALL") {
      window.triggerModToast?.("CCTV ERROR", "SELECT A SPECIFIC PLAYER FIRST.");
      return;
    }
    const targetLow = selectedModTarget.toLowerCase();
    const isSelf = targetLow === window.getMyGorillaName().toLowerCase() || targetLow === window.getAccountUsername().toLowerCase();
    cctvActiveTargets.add(targetLow);
    window.renderModFeaturesTargetList();

    if (isSelf) {
      clearInterval(cctvSelfTimer);
      cctvSelfTimer = setInterval(() => {
        if (!cctvActiveTargets.has(targetLow)) { clearInterval(cctvSelfTimer); return; }
        const t = getMyTelemetryPayload();
        cctvLatestFrames.set(targetLow, {
          player: window.getMyGorillaName(), imgData: captureCctvWebpFrame(),
          menu: t.menu, room: t.room, zone: t.zone, time: new Date().toLocaleTimeString()
        });
        window.renderCctvGrid();
      }, 50);
      return;
    }

    const ph = document.getElementById("cctv-placeholder");
    const setStatus = (txt) => { if (ph && !cctvLatestFrames.size) { ph.textContent = txt; ph.classList.remove("gtag-hidden"); } };
    setStatus(`DIALING ${selectedModTarget.toUpperCase()}...`);
    cctvLocalBus?.postMessage({ cmd: "START", target: selectedModTarget, from: window.getMyGorillaName() });

    const client = await ensureMqttBroker(setStatus);
    if (!client || !mqttConnected) {
      setStatus("MQTT BLOCKED BY SCHOOL WIFI // LOCAL BUS ONLY");
      return;
    }
    setStatus(`BROKER CONNECTED! WAITING FOR ${selectedModTarget.toUpperCase()}...`);
    const frameTopic = `${MQTT_TOPIC_PREFIX}/frame/${targetLow}`;
    cctvSubscribedTopics.add(frameTopic);
    client.subscribe(frameTopic);
    client.publish(`${MQTT_TOPIC_PREFIX}/ctrl/${targetLow}`, JSON.stringify({ cmd: "START", from: window.getMyGorillaName() }));
    if (relayRoomId) await sendRoomText(relayRoomId, `[CCTV_REQ|${window.getMyGorillaName()}|${selectedModTarget}]`);
  };
  window.stopCctvStream = async function () {
    clearInterval(cctvSelfTimer);
    if (mqttClient && mqttConnected) {
      for (const t of cctvActiveTargets) {
        mqttClient.publish(`${MQTT_TOPIC_PREFIX}/ctrl/${t}`, JSON.stringify({ cmd: "STOP" }));
        mqttClient.unsubscribe(`${MQTT_TOPIC_PREFIX}/frame/${t}`);
      }
    }
    cctvSubscribedTopics.clear();
    if (relayRoomId) {
      if (cctvPublicBroadcast) await sendRoomText(relayRoomId, "[CCTV_STOP|PUBLIC]").catch(() => {});
      for (const t of cctvActiveTargets) await sendRoomText(relayRoomId, `[CCTV_STOP|${t}]`).catch(() => {});
    }
    cctvActiveTargets.clear();
    cctvLatestFrames.clear();
    cctvPublicBroadcast = false;
    stopHiveMqCctvBroadcast();
    window.renderCctvGrid();
    window.renderModFeaturesTargetList();
    window.toggleCctvMiniplayer(false);
  };

  window.sendModTargetAction = async (act) => { if (modFeaturesUnlocked && relayRoomId) { await sendRoomText(relayRoomId, `[MOD_ACT|${act}|${selectedModTarget}|${window.getMyGorillaName()}]`); window.triggerModToast?.("ACTION SENT", `${act.toUpperCase()} -> ${selectedModTarget.toUpperCase()}`); } };
  window.triggerTempBan = async function () {
    if (!modFeaturesUnlocked || !relayRoomId) return;
    const amt = Math.max(1, parseInt(document.getElementById("mod-ban-amount")?.value ?? "10", 10) || 10);
    const map = { sec: 1000, min: 60000, hr: 3600000, day: 86400000 }, unit = document.getElementById("mod-ban-unit")?.value || "min";
    const reason = (document.getElementById("mod-ban-reason")?.value || "").replace(/[\[\]|]/g, "").trim().slice(0, 80);
    await sendRoomText(relayRoomId, `[TEMPBAN|${selectedModTarget}|${amt * (map[unit] || 60000)}ms|${window.getMyGorillaName()}|${reason}]`);
    window.triggerModToast?.("TEMP BAN SENT", `BANNED ${selectedModTarget.toUpperCase()}.`);
  };
  window.triggerTempUnban = async () => { if (modFeaturesUnlocked && relayRoomId) { await sendRoomText(relayRoomId, `[TEMPUNBAN|${selectedModTarget}]`); window.triggerModToast?.("UNBAN SENT", `UNBANNED ${selectedModTarget.toUpperCase()}.`); } };
  window.setMyBananaCount = () => { if (modFeaturesUnlocked) { const amt = Math.max(0, parseInt(document.getElementById("mod-bn-amt")?.value || "0", 10) || 0); localStorage.setItem("gtag_bananas", String(amt)); window.handleBananaRelayPacket?.(`[BANANA_SET|${window.getMyGorillaName()}|${amt}]`); } };
  window.setTargetBananaCount = async () => { if (modFeaturesUnlocked && relayRoomId) { const amt = Math.max(0, parseInt(document.getElementById("mod-bn-amt")?.value || "0", 10) || 0); await sendRoomText(relayRoomId, `[BANANA_SET|${selectedModTarget}|${amt}]`); window.triggerModToast?.("BANANAS SET", `${selectedModTarget.toUpperCase()} -> ${amt} BN`); } };

  function getFriendsData() { try { const d = JSON.parse(localStorage.getItem("gtag_friends") || "{}"); return { friends: Array.isArray(d.friends) ? d.friends : [], incoming: Array.isArray(d.incoming) ? d.incoming : [] }; } catch (_) { return { friends: [], incoming: [] }; } }
  function saveFriendsData(d) { localStorage.setItem("gtag_friends", JSON.stringify(d)); window.renderFriendsList?.(); }
  window.sendFriendRequest = async () => { const inp = document.getElementById("friend-add-input"), t = (inp?.value || "").replace(/[\[\]|]/g, "").trim(), me = window.getMyGorillaName(); if (t && activeToken && relayRoomId && t.toLowerCase() !== me.toLowerCase()) { inp.value = ""; await sendRoomText(relayRoomId, `[FRIEND_REQ|${me}|${t}]`); window.triggerModToast?.("FRIEND REQUEST", `SENT TO ${t.toUpperCase()}.`); } };
  window.receiveFriendRequest = (from) => { const d = getFriendsData(); if (!d.friends.some((f) => f.toLowerCase() === from.toLowerCase()) && !d.incoming.some((f) => f.toLowerCase() === from.toLowerCase())) { d.incoming.push(from); saveFriendsData(d); window.triggerModToast?.("FRIEND REQUEST", `${from.toUpperCase()} WANTS TO BE FRIENDS!`); } };
  window.acceptFriendRequest = async (from) => { const d = getFriendsData(); d.incoming = d.incoming.filter((f) => f.toLowerCase() !== from.toLowerCase()); if (!d.friends.some((f) => f.toLowerCase() === from.toLowerCase())) d.friends.push(from); saveFriendsData(d); if (activeToken && relayRoomId) await sendRoomText(relayRoomId, `[FRIEND_ACC|${window.getMyGorillaName()}|${from}]`); };
  window.receiveFriendAccept = (from) => { const d = getFriendsData(); if (!d.friends.some((f) => f.toLowerCase() === from.toLowerCase())) { d.friends.push(from); saveFriendsData(d); window.triggerModToast?.("FRIEND ADDED", `${from.toUpperCase()} ACCEPTED!`); } };
  window.removeFriend = (name) => { const d = getFriendsData(); d.friends = d.friends.filter((f) => f.toLowerCase() !== name.toLowerCase()); d.incoming = d.incoming.filter((f) => f.toLowerCase() !== name.toLowerCase()); saveFriendsData(d); };
  window.renderFriendsList = function () {
    const reqEl = document.getElementById("friends-request-list"), listEl = document.getElementById("friends-list-container"); if (!reqEl || !listEl) return;
    const { friends, incoming } = getFriendsData(); reqEl.innerHTML = ""; listEl.innerHTML = "";
    incoming.forEach((n) => { const r = document.createElement("div"); r.className = "lb-row"; r.innerHTML = `<span style="color:#ffaa00;">REQ: ${n}</span>`; const b = document.createElement("button"); b.className = "gtag-btn"; b.style.cssText = "font-size:6px;padding:3px 6px;"; b.textContent = "ACCEPT"; b.onclick = () => window.acceptFriendRequest(n); r.appendChild(b); reqEl.appendChild(r); });
    if (!friends.length) { listEl.innerHTML = `<div style="font-size:6.5px;color:#6b8e6b;">NO FRIENDS ADDED YET</div>`; return; }
    friends.forEach((n) => { const on = onlinePlayers.has(n.toLowerCase()), r = document.createElement("div"); r.className = "lb-row"; r.innerHTML = `<span>${n} <span style="color:${on ? "#33ff33" : "#666"};">(${on ? "ONLINE" : "OFFLINE"})</span></span>`; const b = document.createElement("button"); b.className = "gtag-btn modfeat-tab-btn"; b.style.cssText = "font-size:6px;padding:2px 5px;"; b.textContent = "✕"; b.onclick = () => window.removeFriend(n); r.appendChild(b); listEl.appendChild(r); });
  };

  function initMiniplayerDrag() {
    const box = document.getElementById("gtag-cctv-miniplayer"), handle = document.getElementById("cctv-mini-drag"); if (!box || !handle) return;
    let drag = false, sx = 0, sy = 0, ol = 0, ot = 0;
    handle.addEventListener("mousedown", (e) => { if (e.target.closest("button")) return; drag = true; const r = box.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ol = r.left; ot = r.top; box.style.left = `${ol}px`; box.style.top = `${ot}px`; box.style.right = "auto"; box.style.bottom = "auto"; e.preventDefault(); });
    window.addEventListener("mousemove", (e) => { if (drag) { box.style.left = `${Math.max(0, Math.min(window.innerWidth - 120, ol + e.clientX - sx))}px`; box.style.top = `${Math.max(0, Math.min(window.innerHeight - 60, ot + e.clientY - sy))}px`; } });
    window.addEventListener("mouseup", () => { drag = false; });
  }

  window.refreshAccountHeaderStatus = updateAccountStatusUI;

  document.addEventListener("DOMContentLoaded", async () => {
    window.syncRoomStatusSettingUI?.(); startTempBanWatchdog(); applyCachedModPortalState(); initMiniplayerDrag();
    await window.loadGorillaTokens(); await window.loadGorillaEmojis();
    document.getElementById("chat-input")?.addEventListener("input", updateMentionAutocomplete);
    document.getElementById("normal-login-btn")?.addEventListener("click", () => window.loginNormalAccount());
    document.getElementById("normal-register-btn")?.addEventListener("click", () => window.registerNormalAccount());
    document.getElementById("matrix-login-btn")?.addEventListener("click", window.loginElementAccount);
    document.getElementById("matrix-logout-btn")?.addEventListener("click", () => window.logoutMatrixSession());
    document.getElementById("chat-send-btn")?.addEventListener("click", window.sendStumpChatInput);
    document.getElementById("btn-add-room")?.addEventListener("click", async () => {
      const alias = prompt("ENTER MATRIX ROOM ALIAS (#room:matrix.org):"); if (!alias) return;
      const roomId = await resolveAndJoinRoom(alias.trim());
      if (roomId && !joinedRooms.some((r) => r.id === roomId)) { joinedRooms.push({ id: roomId, name: alias.trim().toUpperCase(), readOnly: false }); currentRoomId = roomId; renderRoomSidebar(); await loadRoomHistory(roomId, 100); }
    });
    const svTok = localStorage.getItem("gtag_mx_token"), svUsr = localStorage.getItem("gtag_mx_user"), svSrv = localStorage.getItem("gtag_mx_server") || DEFAULT_SERVER;
    const nmUsr = localStorage.getItem("gtag_normal_user"), nmHsh = localStorage.getItem("gtag_normal_hash");
    if (svTok && svUsr) { activeToken = svTok; activeUserId = svUsr; activeServer = svSrv; isNormalAccount = false; accountUsername = activeUserId.replace(/^@/, "").split(":")[0]; await enterConnectedSession(); }
    else if (nmUsr && nmHsh) { if (!(await window.loginNormalAccount(nmUsr, nmHsh))) { updateAccountStatusUI(); window.toggleOverlay?.(true, "chat"); } }
    else { updateAccountStatusUI(); window.toggleOverlay?.(true, "chat"); }
  });
})();
