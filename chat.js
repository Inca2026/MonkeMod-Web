(function initGorillaChatAndAccounts() {
  "use strict";

  const DEFAULT_SERVER = "https://matrix.org";
  const GENERAL_ROOM_ALIAS = "#stump-network-general:matrix.org";
  const RULES_ROOM_ALIAS = "#stump-network-rules:matrix.org";
  const RELAY_ROOM_ALIAS = "#stump-network-random:matrix.org";
  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const ACCOUNT_EVENT_TYPE = "com.gorillaos.account";

  let tokenConfig = {
    guestRelayUser: "@meebo:matrix.org",
    guestRelayToken: "",
    modAccessCode: ""
  };

  let activeServer = DEFAULT_SERVER;
  let activeToken = "";
  let activeUserId = "";
  let isNormalAccount = false;
  let accountUsername = "";

  let generalRoomId = "";
  let rulesRoomId = "";
  let relayRoomId = "";
  let dataRoomId = "";
  let currentRoomId = "";
  let joinedRooms = [];
  let syncSinceToken = "";
  let syncAbortCtrl = null;
  let isSyncRunning = false;

  let heartbeatTimer = null;
  let inactivityTimer = null;
  let tempBanInterval = null;
  let modFeaturesUnlocked = false;
  let selectedModTarget = "ALL";

  const onlinePlayers = new Map();
  const roomSeenEventIds = new Map();
  const customEmojiMap = new Map();
  let emojiCatalog = [];
  let activeEmojiCategory = "All";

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
      const res = await fetch(`./tokens.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        tokenConfig = {
          guestRelayUser: (data.guestRelayUser || "@meebo:matrix.org").trim(),
          guestRelayToken: (data.guestRelayToken || "").trim(),
          modAccessCode: (data.modAccessCode || "").trim()
        };
        window.GorillaTokens = tokenConfig;
      }
    } catch (err) {
      console.warn("Could not load tokens.json:", err);
    }
    return tokenConfig;
  };
  function canUseCustomEmoji(name) {
    const entry = emojiCatalog.find((e) => e.name === name);
    if (!entry) return false;
    if (entry.shop === "no") return true;
    try {
      const owned = JSON.parse(localStorage.getItem("gtag_owned_items") || "[]");
      return Array.isArray(owned) && owned.includes(`emoji_${name}`);
    } catch (_) {
      return false;
    }
  }

  window.loadGorillaEmojis = async function () {
    try {
      const res = await fetch(`./emoji/emojis.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const list = await res.json();
      if (!Array.isArray(list)) return;

      customEmojiMap.clear();
      emojiCatalog = [];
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
      renderChatEmojiPicker();
    } catch (_) {}
  };

  function renderChatEmojiPicker() {
    const picker = document.getElementById("chat-emoji-picker");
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
      cBtn.type = "button";
      cBtn.className = `chat-emoji-cat-btn ${activeEmojiCategory === cat ? "active" : ""}`;
      cBtn.textContent = cat.toUpperCase();
      cBtn.onclick = () => { activeEmojiCategory = cat; renderChatEmojiPicker(); };
      catBar.appendChild(cBtn);
    });
    picker.appendChild(catBar);

    const visible = emojiCatalog.filter((e) => activeEmojiCategory === "All" || e.category === activeEmojiCategory);
    visible.forEach(({ name, src, shop }) => {
      const unlocked = canUseCustomEmoji(name);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `chat-emoji-pick-btn ${unlocked ? "" : "locked"}`;
      btn.title = unlocked ? `:${name}:` : (shop === "nfs" ? "OFF-SALE EMOJI" : `UNLOCK IN BN SHOP (${shop} BN)`);
      btn.innerHTML = `<img src="${src}" class="chat-custom-emoji" alt=":${name}:" /><span>:${name}:${unlocked ? "" : " 🔒"}</span>`;
      btn.onclick = () => {
        if (!unlocked) {
          window.triggerModToast?.("EMOJI LOCKED", shop === "nfs" ? "THIS EMOJI IS NO LONGER FOR SALE." : `BUY :${name.toUpperCase()}: IN BN SHOP (${shop} BN)!`);
          return;
        }
        const input = document.getElementById("chat-input");
        if (input && !input.disabled) {
          input.value = `${input.value}${input.value && !input.value.endsWith(" ") ? " " : ""}:${name}: `;
          input.focus();
        }
      };
      picker.appendChild(btn);
    });
  }

  window.toggleChatEmojiPicker = function () {
    const picker = document.getElementById("chat-emoji-picker");
    if (!picker) return;
    renderChatEmojiPicker();
    picker.classList.toggle("gtag-hidden");
    window.playTerminalSfx?.("click");
  };
  function buildMessageFragmentWithEmojis(text) {
    const frag = document.createDocumentFragment();
    const parts = String(text || "").split(/(:[a-zA-Z0-9_-]+:)/g);
    parts.forEach((part) => {
      const match = part.match(/^:([a-zA-Z0-9_-]+):$/);
      const eName = match ? match[1].toLowerCase() : "";
      const src = eName && canUseCustomEmoji(eName) ? customEmojiMap.get(eName) : null;
      if (src) {
        const img = document.createElement("img");
        img.src = src;
        img.alt = part;
        img.title = part;
        img.className = "chat-custom-emoji";
        frag.appendChild(img);
      } else if (part) {
        frag.appendChild(document.createTextNode(part));
      }
    });
    return frag;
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

  window.getGorillaSessionAuth = function () {
    return {
      server: activeServer,
      token: activeToken,
      userId: activeUserId,
      isNormalAccount,
      accountUsername: window.getAccountUsername(),
      displayName: window.getMyGorillaName()
    };
  };

  async function hashAccountPassword(username, password) {
    const cleanUser = username.toLowerCase().trim();
    const raw = `stump_os_v25_${cleanUser}:${password}`;
    if (window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(raw);
      const buf = await crypto.subtle.digest("SHA-256", encoded);
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    let h = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  function getAuthHeaders(json = true, overrideToken = "") {
    const tok = overrideToken || activeToken;
    const headers = { Authorization: `Bearer ${tok}` };
    if (json) headers["Content-Type"] = "application/json";
    return headers;
  }

  function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    if (!activeToken) return;
    inactivityTimer = setTimeout(() => {
      window.logoutMatrixSession("DISCONNECTED AFTER 10 MIN INACTIVITY.");
    }, 10 * 60 * 1000);
  }

  ["pointerdown", "keydown", "mousemove"].forEach((evt) => {
    window.addEventListener(evt, resetInactivityTimer, { passive: true });
  });

  function setLoginError(msg, isSuccess = false) {
    const el = document.getElementById("matrix-login-error");
    if (el) {
      el.textContent = msg || "";
      el.style.color = !msg ? "#33ff33" : isSuccess ? "#33ff33" : "#ff4444";
    }
  }
  function updateAccountStatusUI() {
    const vipLocked = document.getElementById("vip-locked-view");
    const vipUnlocked = document.getElementById("vip-unlocked-view");
    const aboutStatus = document.getElementById("about-account-status");
    const settingsUser = document.getElementById("settings-account-label");
    const isVip = Boolean(activeToken && !isNormalAccount);

    vipLocked?.classList.toggle("gtag-hidden", isVip);
    vipUnlocked?.classList.toggle("gtag-hidden", !isVip);

    let statusText = "SIGNED OUT";
    if (activeToken && isNormalAccount) {
      const disp = window.getMyGorillaName();
      statusText = disp !== accountUsername ? `${disp} (@${accountUsername})` : `STUMP (${accountUsername})`;
    } else if (activeToken) {
      statusText = `[★ VIP] ${activeUserId}`;
    }

    if (aboutStatus) aboutStatus.textContent = statusText;
    if (settingsUser) settingsUser.textContent = statusText;
  }

  async function resolveAndJoinRoom(aliasOrId, overrideToken = "") {
    const tok = overrideToken || activeToken;
    if (!tok || !aliasOrId) return "";
    let roomId = aliasOrId;

    if (aliasOrId.startsWith("#")) {
      const lookup = await fetch(
        `${activeServer}/_matrix/client/v3/directory/room/${encodeURIComponent(aliasOrId)}`,
        { headers: getAuthHeaders(false, tok) }
      );
      if (!lookup.ok) return "";
      const data = await lookup.json();
      roomId = data.room_id || "";
    }

    if (!roomId) return "";
    await fetch(`${activeServer}/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, {
      method: "POST",
      headers: getAuthHeaders(true, tok),
      body: "{}"
    }).catch(() => {});

    return roomId;
  }

  async function sendRoomText(roomId, body) {
    if (!activeToken || !roomId || !body) return false;
    const txnId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const res = await fetch(
      `${activeServer}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${txnId}`,
      {
        method: "PUT",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ msgtype: "m.text", body })
      }
    );
    return res.ok;
  }

  function updateChatInputLockState() {
    const input = document.getElementById("chat-input");
    const sendBtn = document.getElementById("chat-send-btn");
    const emojiBtn = document.getElementById("chat-emoji-btn");
    const activeRoom = joinedRooms.find((r) => r.id === currentRoomId);
    const locked = Boolean(activeRoom?.readOnly && !modFeaturesUnlocked);

    if (input) {
      input.disabled = locked;
      input.placeholder = locked ? `MOD ONLY // ${activeRoom?.name || "#ROOM"}` : "TYPE MESSAGE OR :EMOJI:...";
    }
    if (sendBtn) sendBtn.disabled = locked;
    if (emojiBtn) emojiBtn.disabled = locked;
    if (locked) document.getElementById("chat-emoji-picker")?.classList.add("gtag-hidden");
  }

  async function loadRoomHistory(roomId, limit = 100) {
    if (!activeToken || !roomId) return;
    const chatBox = document.getElementById("chat-messages");
    if (chatBox && roomId === currentRoomId) {
      chatBox.innerHTML = `<div class="chat-time" style="padding:4px;">LOADING CHAT HISTORY...</div>`;
    }
    try {
      const url = `${activeServer}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages?dir=b&limit=${limit}`;
      const res = await fetch(url, { headers: getAuthHeaders(false) });
      if (!res.ok) {
        if (chatBox && roomId === currentRoomId) chatBox.innerHTML = "";
        return;
      }
      const data = await res.json();
      const events = (data.chunk || []).slice().reverse();
      if (roomId !== currentRoomId) return;
      if (chatBox) chatBox.innerHTML = "";
      getRoomSeenSet(roomId).clear();
      events.forEach((ev) => processTimelineEvent(roomId, ev, true));
    } catch (_) {
      if (chatBox && roomId === currentRoomId) chatBox.innerHTML = "";
    }
  }
  function renderRoomSidebar() {
    const list = document.getElementById("room-sidebar-list");
    const label = document.getElementById("matrix-room-label");
    if (!list) return;
    list.innerHTML = "";

    joinedRooms.forEach((room) => {
      const btn = document.createElement("button");
      btn.className = `gtag-room-item ${room.id === currentRoomId ? "active" : ""}`;
      btn.textContent = room.name;
      btn.onclick = () => {
        currentRoomId = room.id;
        if (label) label.textContent = `STUMP // ${room.name}`;
        renderRoomSidebar();
        updateChatInputLockState();
        loadRoomHistory(room.id, 100);
      };
      list.appendChild(btn);
    });
    updateChatInputLockState();
  }

  function formatChatTimestamp(tsMs) {
    const d = new Date(tsMs || Date.now());
    return `[${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}]`;
  }

  function appendChatLine(sender, text, isVip = false, nameColor = "", tsMs = Date.now(), flareType = "") {
    const box = document.getElementById("chat-messages");
    if (!box) return;

    const line = document.createElement("div");
    line.className = "chat-line";
    if (flareType === "vip") line.classList.add("chat-flare-vip");
    if (flareType === "mod") line.classList.add("chat-flare-mod");

    const timeSpan = document.createElement("span");
    timeSpan.className = "chat-time";
    timeSpan.textContent = formatChatTimestamp(tsMs);

    const userSpan = document.createElement("span");
    userSpan.className = "chat-user";
    if (flareType === "vip") {
      userSpan.style.color = "#ffaa00";
      userSpan.textContent = `[★ VIP FLARE] ${sender}: `;
    } else if (flareType === "mod") {
      userSpan.style.color = "#ff3333";
      userSpan.textContent = `[! MOD FLARE] ${sender}: `;
    } else {
      if (nameColor && /^#[0-9a-fA-F]{6}$/.test(nameColor)) userSpan.style.color = nameColor;
      userSpan.textContent = isVip ? `[★] ${sender}: ` : `${sender}: `;
    }

    const msgSpan = document.createElement("span");
    msgSpan.appendChild(buildMessageFragmentWithEmojis(text));

    line.append(timeSpan, userSpan, msgSpan);
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;

    if (window.gtagMods?.chatnotify && typeof playTerminalSfx === "function") playTerminalSfx("click");
  }

  function appendSharedHudCard(sender, hudTitle, encodedPayload, isVip = false, nameColor = "", tsMs = Date.now()) {
    const box = document.getElementById("chat-messages");
    if (!box) return;

    const card = document.createElement("div");
    card.className = "chat-hud-share-card";

    const header = document.createElement("div");
    header.className = "chat-hud-share-header";

    const leftWrap = document.createElement("span");
    const timeSpan = document.createElement("span");
    timeSpan.className = "chat-time";
    timeSpan.textContent = formatChatTimestamp(tsMs);

    const senderSpan = document.createElement("span");
    senderSpan.className = "chat-user";
    if (nameColor && /^#[0-9a-fA-F]{6}$/.test(nameColor)) senderSpan.style.color = nameColor;
    senderSpan.textContent = isVip ? `[★] ${sender}` : sender;
    leftWrap.append(timeSpan, senderSpan);

    const tagSpan = document.createElement("span");
    tagSpan.className = "chat-hud-share-badge";
    tagSpan.textContent = "HUD STUDIO LAYOUT";
    header.append(leftWrap, tagSpan);

    const bodyRow = document.createElement("div");
    bodyRow.className = "chat-hud-share-body";

    const titleEl = document.createElement("span");
    titleEl.className = "chat-hud-share-title";
    titleEl.textContent = hudTitle;

    const installBtn = document.createElement("button");
    installBtn.className = "gtag-btn chat-hud-install-btn";
    installBtn.textContent = "INSTALL HUD";
    installBtn.onclick = () => {
      window.playTerminalSfx?.("open");
      if (window.importSharedHudMenu?.(encodedPayload)) window.openGorillaApp?.("hudstudio");
    };

    bodyRow.append(titleEl, installBtn);
    card.append(header, bodyRow);
    box.appendChild(card);
    box.scrollTop = box.scrollHeight;
  }
  function refreshLeaderboardAndTargets() {
    const now = Date.now();
    const me = window.getMyGorillaName();
    onlinePlayers.set(me.toLowerCase(), { name: me, isVip: Boolean(activeToken && !isNormalAccount), lastSeen: now });

    for (const [key, info] of onlinePlayers.entries()) {
      if (now - info.lastSeen > 65000 && key !== me.toLowerCase()) onlinePlayers.delete(key);
    }

    const lbList = document.getElementById("lb-list");
    const lbCount = document.getElementById("lb-count");
    if (lbCount) lbCount.textContent = `${onlinePlayers.size} ONLINE`;

    if (lbList) {
      lbList.innerHTML = "";
      onlinePlayers.forEach((info) => {
        const row = document.createElement("div");
        const isSelf = info.name.toLowerCase() === me.toLowerCase();
        row.className = `lb-row ${isSelf ? "self-entry" : ""}`;
        row.innerHTML = `<span>${info.isVip ? "[★] " : ""}${info.name}</span><span>${isSelf ? "YOU" : "ONLINE"}</span>`;
        lbList.appendChild(row);
      });
    }

    window.renderModFeaturesTargetList?.();
    window.renderFriendsList?.();
  }

  function sendPresenceHeartbeat() {
    if (!activeToken || !relayRoomId) return;
    sendRoomText(relayRoomId, `[PRESENCE|${window.getMyGorillaName()}|${!isNormalAccount ? "1" : "0"}]`).catch(() => {});
    refreshLeaderboardAndTargets();
  }

  function applyTempBanState() {
    const screen = document.getElementById("gtag-tempban-screen");
    const timerText = document.getElementById("tempban-timer-text");
    const reasonText = document.getElementById("tempban-reason-text");
    const banUntil = parseInt(localStorage.getItem("gtag_tempban_until") || "0", 10);
    const bannedBy = localStorage.getItem("gtag_tempban_by") || "MODERATOR";
    const banReason = localStorage.getItem("gtag_tempban_reason") || "";

    if (!banUntil || Date.now() >= banUntil) {
      localStorage.removeItem("gtag_tempban_until");
      localStorage.removeItem("gtag_tempban_by");
      localStorage.removeItem("gtag_tempban_reason");
      screen?.classList.add("gtag-hidden");
      if (tempBanInterval) { clearInterval(tempBanInterval); tempBanInterval = null; }
      return;
    }

    if (document.pointerLockElement) document.exitPointerLock();
    screen?.classList.remove("gtag-hidden");
    if (reasonText) reasonText.textContent = banReason ? `BANNED BY ${bannedBy.toUpperCase()} // REASON: ${banReason}` : `TEMPORARILY BANNED BY ${bannedBy.toUpperCase()}.`;

    const remSec = Math.max(0, Math.ceil((banUntil - Date.now()) / 1000));
    const hrs = Math.floor(remSec / 3600);
    const mins = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
    const secs = String(remSec % 60).padStart(2, "0");
    if (timerText) timerText.textContent = hrs > 0 ? `TIME REMAINING: ${String(hrs).padStart(2, "0")}:${mins}:${secs}` : `TIME REMAINING: ${mins}:${secs}`;
  }

  function startTempBanWatchdog() {
    applyTempBanState();
    if (!tempBanInterval) tempBanInterval = setInterval(applyTempBanState, 1000);
  }

  function handleRelayPacket(senderUserId, body) {
    const me = window.getMyGorillaName().toLowerCase();
    const rawUser = window.getAccountUsername().toLowerCase();

    if (body.startsWith("[PRESENCE|") && body.endsWith("]")) {
      const [name, vipFlag] = body.slice(10, -1).split("|");
      if (name) { onlinePlayers.set(name.toLowerCase(), { name, isVip: vipFlag === "1", lastSeen: Date.now() }); refreshLeaderboardAndTargets(); }
      return;
    }
    if (body.startsWith("[SFX|") && body.endsWith("]")) {
      const soundName = body.slice(5, -1).trim();
      if (soundName && typeof playMonkeSound === "function") playMonkeSound(soundName, true);
      return;
    }
    if (body.startsWith("[FRIEND_REQ|") && body.endsWith("]")) {
      const [fromUser, toUser] = body.slice(12, -1).split("|");
      const toLow = (toUser || "").toLowerCase();
      if (fromUser && (toLow === me || toLow === rawUser)) window.receiveFriendRequest?.(fromUser);
      return;
    }
    if (body.startsWith("[FRIEND_ACC|") && body.endsWith("]")) {
      const [fromUser, toUser] = body.slice(12, -1).split("|");
      const toLow = (toUser || "").toLowerCase();
      if (fromUser && (toLow === me || toLow === rawUser)) window.receiveFriendAccept?.(fromUser);
      return;
    }
    if (body.startsWith("[VIP_FLARE|") && body.endsWith("]")) {
      const [senderName, ...rest] = body.slice(11, -1).split("|");
      const flareMsg = rest.join("|");
      const banner = document.getElementById("gtag-vip-flare-banner");
      if (banner && flareMsg) {
        document.getElementById("vip-flare-sender").textContent = `[★] VIP BROADCAST // ${senderName || senderUserId}`;
        document.getElementById("vip-flare-msg").textContent = flareMsg;
        banner.classList.remove("gtag-hidden");
        setTimeout(() => banner.classList.add("gtag-hidden"), 6500);
      }
      return;
    }

    if (body.startsWith("[MOD_FLARE|") && body.endsWith("]")) {
      const [senderName, ...rest] = body.slice(11, -1).split("|");
      const flareMsg = rest.join("|");
      const banner = document.getElementById("gtag-mod-flare-banner");
      if (banner && flareMsg) {
        document.getElementById("mod-flare-sender").textContent = `[!] MODERATOR BROADCAST // ${senderName || "MOD"}`;
        document.getElementById("mod-flare-msg").textContent = flareMsg;
        banner.classList.remove("gtag-hidden");
        window.playTerminalSfx?.("error");
        setTimeout(() => banner.classList.add("gtag-hidden"), 8000);
      }
      return;
    }

    if (body.startsWith("[TEMPBAN|") && body.endsWith("]")) {
      const [target, rawDur, modName, ...reasonParts] = body.slice(9, -1).split("|");
      const durationMs = String(rawDur || "").endsWith("ms") ? Math.max(1000, parseInt(rawDur, 10) || 60000) : Math.max(1, parseInt(rawDur, 10) || 5) * 60 * 1000;
      const tLow = (target || "").toLowerCase();
      if (target && (tLow === me || tLow === rawUser || (target === "ALL" && (modName || "").toLowerCase() !== me))) {
        localStorage.setItem("gtag_tempban_until", String(Date.now() + durationMs));
        localStorage.setItem("gtag_tempban_by", modName || "MODERATOR");
        localStorage.setItem("gtag_tempban_reason", reasonParts.join("|").trim());
        startTempBanWatchdog();
      }
      return;
    }

    if (body.startsWith("[TEMPUNBAN|") && body.endsWith("]")) {
      const target = body.slice(11, -1).trim();
      const tLow = target.toLowerCase();
      if (target && (target === "ALL" || tLow === me || tLow === rawUser)) {
        localStorage.removeItem("gtag_tempban_until");
        localStorage.removeItem("gtag_tempban_by");
        localStorage.removeItem("gtag_tempban_reason");
        applyTempBanState();
        window.triggerModToast?.("TEMP BAN LIFTED", "YOUR ACCESS HAS BEEN RESTORED.");
      }
      return;
    }

    if (body.startsWith("[BANANA_SET|")) window.handleBananaRelayPacket?.(body);
  }

  function processTimelineEvent(roomId, ev, isHistory = false) {
    if (!ev || ev.type !== "m.room.message" || !ev.content?.body) return;
    const seen = getRoomSeenSet(roomId);
    if (ev.event_id && seen.has(ev.event_id)) return;
    if (ev.event_id) seen.add(ev.event_id);

    const rawBody = String(ev.content.body);
    const senderId = ev.sender || "";
    const tsMs = ev.origin_server_ts || Date.now();

    if (roomId === relayRoomId) {
      if (!isHistory) handleRelayPacket(senderId, rawBody);
      return;
    }
    if (roomId !== currentRoomId) return;

    let displaySender = senderId.replace(/^@/, "").split(":")[0];
    let displayText = rawBody;
    let isVip = senderId !== tokenConfig.guestRelayUser;
    let nameColor = "";

    const stumpMatch = rawBody.match(/^\[STUMP\|([^|\]]+)(?:\|([^|\]]*))?\]\s*(.*)$/);
    const legacyGuestMatch = rawBody.match(/^\[GUEST\|([^\]]+)\]\s*(.*)$/);

    if (stumpMatch) {
      displaySender = stumpMatch[1]; nameColor = stumpMatch[2] || ""; displayText = stumpMatch[3]; isVip = false;
    } else if (legacyGuestMatch) {
      displaySender = legacyGuestMatch[1]; displayText = legacyGuestMatch[2]; isVip = false;
    }

    if (!isHistory) {
      onlinePlayers.set(displaySender.toLowerCase(), { name: displaySender, isVip, lastSeen: Date.now() });
      refreshLeaderboardAndTargets();
    }

    const flareMatch = displayText.match(/^\[FLARE\|(vip|mod)\|([^|\]]+)\|(.*)\]$/);
    if (flareMatch) {
      const [, fType, fSender, fMsg] = flareMatch;
      appendChatLine(fSender, fMsg, fType === "vip", fType === "vip" ? "#ffaa00" : "#ff3333", tsMs, fType);
      return;
    }

    const hudShareMatch = displayText.match(/^\[HUD_SHARE\|([^|\]]+)\|([A-Za-z0-9+/=]+)\]$/);
    if (hudShareMatch) {
      appendSharedHudCard(displaySender, hudShareMatch[1], hudShareMatch[2], isVip, nameColor, tsMs);
      return;
    }

    appendChatLine(displaySender, displayText, isVip, nameColor, tsMs);
  }
  async function startMatrixSyncLoop() {
    if (isSyncRunning || !activeToken) return;
    isSyncRunning = true;
    while (isSyncRunning && activeToken) {
      try {
        syncAbortCtrl = new AbortController();
        const url = syncSinceToken ? `${activeServer}/_matrix/client/v3/sync?since=${encodeURIComponent(syncSinceToken)}&timeout=25000` : `${activeServer}/_matrix/client/v3/sync?timeout=0`;
        const res = await fetch(url, { headers: getAuthHeaders(false), signal: syncAbortCtrl.signal });
        if (!res.ok) {
          if (res.status === 401) { window.logoutMatrixSession("SESSION EXPIRED — PLEASE SIGN IN AGAIN."); break; }
          await new Promise((r) => setTimeout(r, 3000)); continue;
        }
        const data = await res.json();
        syncSinceToken = data.next_batch || syncSinceToken;
        Object.entries(data.rooms?.join || {}).forEach(([rId, rData]) => (rData.timeline?.events || []).forEach((ev) => processTimelineEvent(rId, ev, false)));
      } catch (err) {
        if (err?.name === "AbortError") break;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    isSyncRunning = false;
  }

  async function enterConnectedSession() {
    window.isMatrixConnected = true;
    document.getElementById("matrix-login-box")?.classList.add("gtag-hidden");
    document.getElementById("matrix-chat-box")?.classList.remove("gtag-hidden");
    resetInactivityTimer();

    relayRoomId = await resolveAndJoinRoom(RELAY_ROOM_ALIAS);
    dataRoomId = await resolveAndJoinRoom(DATA_ROOM_ALIAS);
    joinedRooms = [];

    try {
      const rRes = await fetch(`./rooms.json?t=${Date.now()}`, { cache: "no-store" });
      const roomDefs = rRes.ok ? await rRes.json() : [];
      for (const r of roomDefs) {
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

    currentRoomId = generalRoomId;
    renderRoomSidebar();
    await loadRoomHistory(currentRoomId, 100);
    await window.GorillaStorage?.pullFromCloud?.();
    updateAccountStatusUI();
    window.renderFriendsList?.();
    sendPresenceHeartbeat();
    clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(sendPresenceHeartbeat, 25000);
    startMatrixSyncLoop();
  }

  window.sendVipBroadcastFlare = async function () {
    if (isNormalAccount || !activeToken || !relayRoomId) return;
    const input = document.getElementById("vip-flare-input");
    const msg = (input?.value || "").trim();
    if (!msg) return;
    input.value = "";
    const me = window.getMyGorillaName();
    await sendRoomText(relayRoomId, `[VIP_FLARE|${me}|${msg}]`);
    if (generalRoomId) await sendRoomText(generalRoomId, `[FLARE|vip|${me}|${msg}]`);
  };

  window.sendModBroadcastFlare = async function () {
    if (!modFeaturesUnlocked || !relayRoomId) return;
    const input = document.getElementById("mod-flare-input");
    const msg = (input?.value || "").trim();
    if (!msg) return;
    input.value = "";
    const me = window.getMyGorillaName();
    await sendRoomText(relayRoomId, `[MOD_FLARE|${me}|${msg}]`);
    if (generalRoomId) await sendRoomText(generalRoomId, `[FLARE|mod|${me}|${msg}]`);
  };

  window.sendStumpChatInput = async function () {
    const activeRoom = joinedRooms.find((r) => r.id === currentRoomId);
    if (activeRoom?.readOnly && !modFeaturesUnlocked) {
      window.playTerminalSfx?.("error");
      window.triggerModToast?.("MOD ONLY ROOM", `ONLY MODERATORS CAN TYPE IN ${activeRoom.name}.`);
      return;
    }
    const input = document.getElementById("chat-input");
    const raw = (input?.value || "").trim();
    if (!raw || !currentRoomId || !activeToken) return;
    input.value = "";
    document.getElementById("chat-emoji-picker")?.classList.add("gtag-hidden");
    const prefixTag = window.getBananaChatTags?.() || "";
    const formattedMsg = prefixTag ? `${prefixTag} ${raw}` : raw;
    const outbound = isNormalAccount ? `[STUMP|${window.getMyGorillaName()}|${window.getPremiumNameColor?.() || ""}] ${formattedMsg}` : formattedMsg;
    await sendRoomText(currentRoomId, outbound);
  };
  window.registerNormalAccount = async function () {
    await window.loadGorillaTokens();
    const relayToken = tokenConfig.guestRelayToken;
    const relayUser = tokenConfig.guestRelayUser || "@meebo:matrix.org";

    if (!relayToken || relayToken === "PASTE_MEEBO_ACCESS_TOKEN_HERE") {
      setLoginError("SET guestRelayToken IN tokens.json FIRST.");
      return;
    }

    const rawUser = (document.getElementById("normal-reg-user")?.value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
    const pass = document.getElementById("normal-reg-pass")?.value || "";
    const confirm = document.getElementById("normal-reg-confirm")?.value || "";

    if (rawUser.length < 3) { setLoginError("USERNAME MUST BE AT LEAST 3 CHARACTERS."); return; }
    if (pass.length < 4) { setLoginError("PASSWORD MUST BE AT LEAST 4 CHARACTERS."); return; }
    if (pass !== confirm) { setLoginError("PASSWORDS DO NOT MATCH."); return; }

    setLoginError("CHECKING USERNAME AVAILABILITY...", true);

    try {
      const dRoom = await resolveAndJoinRoom(DATA_ROOM_ALIAS, relayToken);
      if (!dRoom) { setLoginError("COULD NOT CONNECT TO SERVER DATA ROOM."); return; }

      const stateKey = `acct_${rawUser.toLowerCase()}`;
      const checkRes = await fetch(
        `${DEFAULT_SERVER}/_matrix/client/v3/rooms/${encodeURIComponent(dRoom)}/state/${encodeURIComponent(ACCOUNT_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`,
        { headers: getAuthHeaders(false, relayToken) }
      );
      if (checkRes.ok) { setLoginError("USERNAME ALREADY TAKEN — CHOOSE ANOTHER."); return; }

      const passwordHash = await hashAccountPassword(rawUser, pass);
      const createRes = await fetch(
        `${DEFAULT_SERVER}/_matrix/client/v3/rooms/${encodeURIComponent(dRoom)}/state/${encodeURIComponent(ACCOUNT_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`,
        {
          method: "PUT",
          headers: getAuthHeaders(true, relayToken),
          body: JSON.stringify({ username: rawUser, passwordHash, createdAt: Date.now() })
        }
      );

      if (!createRes.ok) {
        const errData = await createRes.json().catch(() => ({}));
        setLoginError(createRes.status === 403 ? "RELAY BOT NEEDS MODERATOR (PL 50) IN #STUMP-NETWORK-DATA." : `REGISTER FAILED (${createRes.status}): ${(errData.error || "SERVER ERROR").toUpperCase()}`);
        return;
      }

      activeServer = DEFAULT_SERVER; activeToken = relayToken; activeUserId = relayUser;
      isNormalAccount = true; accountUsername = rawUser; dataRoomId = dRoom;

      localStorage.setItem("gtag_normal_user", rawUser);
      localStorage.setItem("gtag_normal_hash", passwordHash);
      localStorage.removeItem("gtag_mx_token");
      localStorage.removeItem("gtag_mx_user");
      localStorage.removeItem("gtag_mx_device_id");

      setLoginError("");
      await enterConnectedSession();
      await window.GorillaStorage?.pushToCloud?.();
      window.triggerModToast?.("ACCOUNT CREATED", `WELCOME ${rawUser.toUpperCase()}! SAVE SYNCED.`);
    } catch (_) {
      setLoginError("NETWORK ERROR DURING REGISTRATION.");
    }
  };
  window.loginNormalAccount = async function (autoResumeUser = "", autoResumeHash = "") {
    await window.loadGorillaTokens();
    const relayToken = tokenConfig.guestRelayToken;
    const relayUser = tokenConfig.guestRelayUser || "@meebo:matrix.org";

    if (!relayToken || relayToken === "PASTE_MEEBO_ACCESS_TOKEN_HERE") {
      setLoginError("SET guestRelayToken IN tokens.json FIRST.");
      return false;
    }

    const rawUser = autoResumeUser || (document.getElementById("normal-user-input")?.value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
    const pass = document.getElementById("normal-pass-input")?.value || "";

    if (!rawUser || (!autoResumeHash && !pass)) {
      if (!autoResumeUser) setLoginError("ENTER YOUR USERNAME AND PASSWORD.");
      return false;
    }
    if (!autoResumeUser) setLoginError("VERIFYING STUMP ACCOUNT...", true);

    try {
      const dRoom = await resolveAndJoinRoom(DATA_ROOM_ALIAS, relayToken);
      if (!dRoom) { if (!autoResumeUser) setLoginError("COULD NOT CONNECT TO SERVER DATA ROOM."); return false; }

      const stateKey = `acct_${rawUser.toLowerCase()}`;
      const res = await fetch(
        `${DEFAULT_SERVER}/_matrix/client/v3/rooms/${encodeURIComponent(dRoom)}/state/${encodeURIComponent(ACCOUNT_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`,
        { headers: getAuthHeaders(false, relayToken) }
      );

      if (res.status === 404) { if (!autoResumeUser) setLoginError("ACCOUNT NOT FOUND — CLICK REGISTER TO CREATE ONE."); return false; }
      if (!res.ok) { if (!autoResumeUser) setLoginError("SERVER ERROR VERIFYING ACCOUNT."); return false; }

      const record = await res.json();
      const expectedHash = autoResumeHash || (await hashAccountPassword(rawUser, pass));
      if (!record?.passwordHash || record.passwordHash !== expectedHash) {
        if (!autoResumeUser) setLoginError("INCORRECT PASSWORD.");
        return false;
      }

      activeServer = DEFAULT_SERVER; activeToken = relayToken; activeUserId = relayUser;
      isNormalAccount = true; accountUsername = record.username || rawUser; dataRoomId = dRoom;

      localStorage.setItem("gtag_normal_user", accountUsername);
      localStorage.setItem("gtag_normal_hash", expectedHash);
      localStorage.removeItem("gtag_mx_token");
      localStorage.removeItem("gtag_mx_user");
      localStorage.removeItem("gtag_mx_device_id");

      setLoginError("");
      await enterConnectedSession();
      return true;
    } catch (_) {
      if (!autoResumeUser) setLoginError("NETWORK ERROR SIGNING IN.");
      return false;
    }
  };

  async function pruneOldGorillaDevices(serverUrl, token, cleanUser, password, currentDeviceId) {
    try {
      const listRes = await fetch(`${serverUrl}/_matrix/client/v3/devices`, { headers: { Authorization: `Bearer ${token}` } });
      if (!listRes.ok) return;
      const { devices = [] } = await listRes.json();
      const staleIds = devices.filter((d) => d.display_name === "Gorilla OS Web" && d.device_id !== currentDeviceId).map((d) => d.device_id);
      if (staleIds.length === 0) return;

      await fetch(`${serverUrl}/_matrix/client/v3/delete_devices`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ devices: staleIds, auth: { type: "m.login.password", identifier: { type: "m.id.user", user: cleanUser }, password } })
      });
    } catch (_) {}
  }
  window.loginElementAccount = async function () {
    const userInput = (document.getElementById("matrix-user-input")?.value || "").trim();
    const passInput = document.getElementById("matrix-pass-input")?.value || "";
    if (!userInput || !passInput) { setLoginError("ENTER YOUR ELEMENT USERNAME AND PASSWORD."); return; }

    setLoginError("CONNECTING TO MATRIX...", true);
    const cleanUser = userInput.startsWith("@") ? userInput : `@${userInput}:matrix.org`;
    const domain = cleanUser.split(":")[1] || "matrix.org";
    const serverUrl = domain === "matrix.org" ? DEFAULT_SERVER : `https://${domain}`;
    const savedDeviceId = localStorage.getItem("gtag_mx_device_id") || "";

    const loginBody = {
      type: "m.login.password",
      identifier: { type: "m.id.user", user: cleanUser },
      password: passInput,
      initial_device_display_name: "Gorilla OS Web"
    };
    if (savedDeviceId) loginBody.device_id = savedDeviceId;

    try {
      const res = await fetch(`${serverUrl}/_matrix/client/v3/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loginBody)
      });
      const data = await res.json();
      if (!res.ok || !data.access_token) {
        const errMsg = data.error || "INVALID ELEMENT CREDENTIALS.";
        setLoginError(errMsg.toLowerCase().includes("device") ? "DEVICE LIMIT HIT — SIGN OUT OLD SESSIONS IN ELEMENT SETTINGS ONCE." : errMsg.toUpperCase());
        return;
      }

      activeServer = serverUrl; activeToken = data.access_token; activeUserId = data.user_id || cleanUser;
      isNormalAccount = false; accountUsername = activeUserId.replace(/^@/, "").split(":")[0];

      localStorage.setItem("gtag_mx_token", activeToken);
      localStorage.setItem("gtag_mx_user", activeUserId);
      localStorage.setItem("gtag_mx_server", activeServer);
      if (data.device_id) localStorage.setItem("gtag_mx_device_id", data.device_id);
      localStorage.removeItem("gtag_normal_user");
      localStorage.removeItem("gtag_normal_hash");

      pruneOldGorillaDevices(serverUrl, activeToken, cleanUser, passInput, data.device_id);
      setLoginError("");
      await enterConnectedSession();
    } catch (_) {
      setLoginError("NETWORK ERROR CONNECTING TO MATRIX.");
    }
  };

  window.logoutMatrixSession = async function (reason = "") {
    isSyncRunning = false;
    syncAbortCtrl?.abort();
    clearInterval(heartbeatTimer);
    clearTimeout(inactivityTimer);

    const tokenToRevoke = activeToken;
    const serverToRevoke = activeServer;
    const wasVipDevice = Boolean(tokenToRevoke && !isNormalAccount);

    activeToken = ""; activeUserId = ""; isNormalAccount = false; accountUsername = "";
    syncSinceToken = ""; roomSeenEventIds.clear(); window.isMatrixConnected = false;

    localStorage.removeItem("gtag_mx_token");
    localStorage.removeItem("gtag_mx_user");
    localStorage.removeItem("gtag_mx_device_id");
    localStorage.removeItem("gtag_normal_user");
    localStorage.removeItem("gtag_normal_hash");

    if (wasVipDevice) {
      fetch(`${serverToRevoke}/_matrix/client/v3/logout`, {
        method: "POST", keepalive: true,
        headers: { Authorization: `Bearer ${tokenToRevoke}`, "Content-Type": "application/json" },
        body: "{}"
      }).catch(() => {});
    }

    const chatBox = document.getElementById("chat-messages");
    if (chatBox) chatBox.innerHTML = "";
    document.getElementById("matrix-chat-box")?.classList.add("gtag-hidden");
    document.getElementById("matrix-login-box")?.classList.remove("gtag-hidden");
    updateAccountStatusUI();
    window.playTerminalSfx?.("close");
    if (reason) setLoginError(reason);
    window.toggleOverlay?.(true, "chat");
    window.triggerModToast?.("SIGNED OUT", reason || "DEVICE REMOVED & SIGNED OUT.");
  };

  window.sendSharedHudMenuPacket = async function (hudTitle, encodedPayload) {
    const targetRoom = currentRoomId || generalRoomId;
    if (!activeToken || !targetRoom || !encodedPayload) return false;
    const safeTitle = String(hudTitle || "CUSTOM HUD").replace(/[\[\]|]/g, "").trim().slice(0, 22) || "CUSTOM HUD";
    const packet = `[HUD_SHARE|${safeTitle}|${encodedPayload}]`;
    const outbound = isNormalAccount ? `[STUMP|${window.getMyGorillaName()}|${window.getPremiumNameColor?.() || ""}] ${packet}` : packet;
    return await sendRoomText(targetRoom, outbound);
  };
  window.unlockModFeatures = async function () {
    await window.loadGorillaTokens();
    const input = document.getElementById("modfeatures-code-input");
    const errEl = document.getElementById("modfeatures-code-error");
    const entered = (input?.value || "").trim();
    const expectedCode = tokenConfig.modAccessCode;

    if (!expectedCode || expectedCode === "PASTE_MOD_CODE_HERE") { if (errEl) errEl.textContent = "SET modAccessCode IN tokens.json FIRST."; return; }
    if (entered !== expectedCode) { if (errEl) errEl.textContent = "INVALID MODERATOR CODE."; window.playTerminalSfx?.("error"); return; }

    modFeaturesUnlocked = true;
    if (errEl) errEl.textContent = "";
    if (input) input.value = "";
    document.getElementById("modfeatures-locked-view")?.classList.add("gtag-hidden");
    document.getElementById("modfeatures-unlocked-view")?.classList.remove("gtag-hidden");
    updateChatInputLockState();
    window.renderModFeaturesTargetList();
    window.playTerminalSfx?.("open");
  };

  window.renderModFeaturesTargetList = function () {
    const list = document.getElementById("modfeatures-target-list");
    const label = document.getElementById("modfeatures-selected-label");
    if (!list) return;
    list.innerHTML = "";
    ["ALL", ...Array.from(onlinePlayers.values()).map((p) => p.name)].forEach((targetName) => {
      const btn = document.createElement("button");
      btn.className = `gtag-room-item ${selectedModTarget === targetName ? "active" : ""}`;
      btn.textContent = targetName;
      btn.onclick = () => { selectedModTarget = targetName; if (label) label.textContent = `TARGET: ${selectedModTarget.toUpperCase()}`; window.renderModFeaturesTargetList(); };
      list.appendChild(btn);
    });
  };

  window.triggerTempBan = async function () {
    if (!modFeaturesUnlocked || !relayRoomId) return;
    const amt = Math.max(1, parseInt(document.getElementById("mod-ban-amount")?.value ?? "10", 10) || 10);
    const unit = document.getElementById("mod-ban-unit")?.value || "min";
    const unitMsMap = { sec: 1000, min: 60000, hr: 3600000, day: 86400000 };
    const reason = (document.getElementById("mod-ban-reason")?.value || "").replace(/[\[\]|]/g, "").trim().slice(0, 80);
    await sendRoomText(relayRoomId, `[TEMPBAN|${selectedModTarget}|${amt * (unitMsMap[unit] || 60000)}ms|${window.getMyGorillaName()}|${reason}]`);
    window.triggerModToast?.("TEMP BAN SENT", `BANNED ${selectedModTarget.toUpperCase()}.`);
  };

  window.triggerTempUnban = async function () {
    if (!modFeaturesUnlocked || !relayRoomId) return;
    await sendRoomText(relayRoomId, `[TEMPUNBAN|${selectedModTarget}]`);
    window.triggerModToast?.("UNBAN SENT", `LIFTED TEMP BAN FOR ${selectedModTarget.toUpperCase()}.`);
  };

  window.setMyBananaCount = function () {
    if (!modFeaturesUnlocked) return;
    const amt = Math.max(0, parseInt(document.getElementById("mod-bn-amt")?.value || "0", 10) || 0);
    localStorage.setItem("gtag_bananas", String(amt));
    window.handleBananaRelayPacket?.(`[BANANA_SET|${window.getMyGorillaName()}|${amt}]`);
  };

  window.setTargetBananaCount = async function () {
    if (!modFeaturesUnlocked || !relayRoomId) return;
    const amt = Math.max(0, parseInt(document.getElementById("mod-bn-amt")?.value || "0", 10) || 0);
    await sendRoomText(relayRoomId, `[BANANA_SET|${selectedModTarget}|${amt}]`);
    window.triggerModToast?.("BANANAS UPDATED", `SET ${selectedModTarget.toUpperCase()} TO ${amt} BN.`);
  };

  function getFriendsData() {
    try { const d = JSON.parse(localStorage.getItem("gtag_friends") || "{}"); return { friends: Array.isArray(d.friends) ? d.friends : [], incoming: Array.isArray(d.incoming) ? d.incoming : [] }; }
    catch (_) { return { friends: [], incoming: [] }; }
  }
  function saveFriendsData(data) { localStorage.setItem("gtag_friends", JSON.stringify(data)); window.renderFriendsList?.(); }

  window.sendFriendRequest = async function () {
    const inp = document.getElementById("friend-add-input");
    const target = (inp?.value || "").replace(/[\[\]|]/g, "").trim();
    const me = window.getMyGorillaName();
    if (!target || !activeToken || !relayRoomId || target.toLowerCase() === me.toLowerCase()) return;
    inp.value = "";
    await sendRoomText(relayRoomId, `[FRIEND_REQ|${me}|${target}]`);
    window.triggerModToast?.("FRIEND REQUEST", `SENT REQUEST TO ${target.toUpperCase()}.`);
  };

  window.receiveFriendRequest = function (fromUser) {
    const data = getFriendsData();
    if (data.friends.some((f) => f.toLowerCase() === fromUser.toLowerCase())) return;
    if (!data.incoming.some((f) => f.toLowerCase() === fromUser.toLowerCase())) { data.incoming.push(fromUser); saveFriendsData(data); window.triggerModToast?.("FRIEND REQUEST", `${fromUser.toUpperCase()} WANTS TO BE FRIENDS!`); }
  };

  window.acceptFriendRequest = async function (fromUser) {
    const data = getFriendsData();
    data.incoming = data.incoming.filter((f) => f.toLowerCase() !== fromUser.toLowerCase());
    if (!data.friends.some((f) => f.toLowerCase() === fromUser.toLowerCase())) data.friends.push(fromUser);
    saveFriendsData(data);
    if (activeToken && relayRoomId) await sendRoomText(relayRoomId, `[FRIEND_ACC|${window.getMyGorillaName()}|${fromUser}]`);
  };

  window.receiveFriendAccept = function (fromUser) {
    const data = getFriendsData();
    if (!data.friends.some((f) => f.toLowerCase() === fromUser.toLowerCase())) { data.friends.push(fromUser); saveFriendsData(data); window.triggerModToast?.("FRIEND ADDED", `${fromUser.toUpperCase()} ACCEPTED YOUR REQUEST!`); }
  };

  window.removeFriend = function (name) {
    const data = getFriendsData();
    data.friends = data.friends.filter((f) => f.toLowerCase() !== name.toLowerCase());
    data.incoming = data.incoming.filter((f) => f.toLowerCase() !== name.toLowerCase());
    saveFriendsData(data);
  };

  window.renderFriendsList = function () {
    const reqEl = document.getElementById("friends-request-list");
    const listEl = document.getElementById("friends-list-container");
    if (!reqEl || !listEl) return;
    const { friends, incoming } = getFriendsData();
    reqEl.innerHTML = ""; listEl.innerHTML = "";
    incoming.forEach((name) => {
      const row = document.createElement("div"); row.className = "lb-row"; row.innerHTML = `<span style="color:#ffaa00;">REQ: ${name}</span>`;
      const acc = document.createElement("button"); acc.className = "gtag-btn"; acc.style.cssText = "font-size:6px; padding:3px 6px;"; acc.textContent = "ACCEPT"; acc.onclick = () => window.acceptFriendRequest(name);
      row.appendChild(acc); reqEl.appendChild(row);
    });
    if (friends.length === 0) { listEl.innerHTML = `<div style="font-size:6.5px; color:#6b8e6b;">NO FRIENDS ADDED YET</div>`; return; }
    friends.forEach((name) => {
      const isOnline = onlinePlayers.has(name.toLowerCase());
      const row = document.createElement("div"); row.className = "lb-row";
      row.innerHTML = `<span>${name} <span style="color:${isOnline ? "#33ff33" : "#666"};">(${isOnline ? "ONLINE" : "OFFLINE"})</span></span>`;
      const del = document.createElement("button"); del.className = "gtag-btn modfeat-tab-btn"; del.style.cssText = "font-size:6px; padding:2px 5px;"; del.textContent = "✕"; del.onclick = () => window.removeFriend(name);
      row.appendChild(del); listEl.appendChild(row);
    });
  };

  window.refreshAccountHeaderStatus = updateAccountStatusUI;

  document.addEventListener("DOMContentLoaded", async () => {
    startTempBanWatchdog();
    await window.loadGorillaTokens();
    await window.loadGorillaEmojis();

    document.getElementById("normal-login-btn")?.addEventListener("click", () => window.loginNormalAccount());
    document.getElementById("normal-register-btn")?.addEventListener("click", () => window.registerNormalAccount());
    document.getElementById("matrix-login-btn")?.addEventListener("click", window.loginElementAccount);
    document.getElementById("matrix-logout-btn")?.addEventListener("click", () => window.logoutMatrixSession());
    document.getElementById("chat-send-btn")?.addEventListener("click", window.sendStumpChatInput);
    document.getElementById("btn-add-room")?.addEventListener("click", async () => {
      const alias = prompt("ENTER MATRIX ROOM ALIAS (#room:matrix.org):");
      if (!alias) return;
      const roomId = await resolveAndJoinRoom(alias.trim());
      if (roomId && !joinedRooms.some((r) => r.id === roomId)) {
        joinedRooms.push({ id: roomId, name: alias.trim().toUpperCase(), readOnly: false });
        currentRoomId = roomId; renderRoomSidebar(); await loadRoomHistory(roomId, 100);
      }
    });

    const savedVipToken = localStorage.getItem("gtag_mx_token");
    const savedVipUser = localStorage.getItem("gtag_mx_user");
    const savedVipServer = localStorage.getItem("gtag_mx_server") || DEFAULT_SERVER;
    const savedNormalUser = localStorage.getItem("gtag_normal_user");
    const savedNormalHash = localStorage.getItem("gtag_normal_hash");

    if (savedVipToken && savedVipUser) {
      activeToken = savedVipToken; activeUserId = savedVipUser; activeServer = savedVipServer;
      isNormalAccount = false; accountUsername = activeUserId.replace(/^@/, "").split(":")[0];
      await enterConnectedSession();
    } else if (savedNormalUser && savedNormalHash) {
      const ok = await window.loginNormalAccount(savedNormalUser, savedNormalHash);
      if (!ok) { updateAccountStatusUI(); window.toggleOverlay?.(true, "chat"); }
    } else {
      updateAccountStatusUI(); window.toggleOverlay?.(true, "chat");
    }
  });
})();
