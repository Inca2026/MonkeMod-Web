(function initGorillaChatAndAccounts() {
  "use strict";

  const DEFAULT_SERVER = "https://matrix.org";
  const GENERAL_ROOM_ALIAS = "#stump-network-general:matrix.org";
  const RELAY_ROOM_ALIAS = "#stump-network-random:matrix.org";
  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const ACCOUNT_EVENT_TYPE = "com.gorillaos.account";
  const MOD_CACHE_KEY = "gtag_mod_portal_unlocked";
  const STATUS_SHARE_KEY = "gtag_share_room_status";
  const PAGE_BOOT_TIME = Date.now();

  let tokenConfig = { guestRelayUser: "@meebo:matrix.org", guestRelayToken: "", modAccessCode: "" };
  let activeServer = DEFAULT_SERVER, activeToken = "", activeUserId = "", isNormalAccount = false, accountUsername = "";
  let generalRoomId = "", relayRoomId = "", dataRoomId = "", currentRoomId = "";
  let joinedRooms = [], syncSinceToken = "", syncAbortCtrl = null, isSyncRunning = false;
  let heartbeatTimer = null, inactivityTimer = null, tempBanInterval = null, mentionBannerTimer = null;
  let modFeaturesUnlocked = localStorage.getItem(MOD_CACHE_KEY) === "1", selectedModTarget = "ALL";
  let cctvStreamActive = false, cctvPublicBroadcast = false;
  const cctvActiveTargets = new Set();

  const onlinePlayers = new Map(), roomSeenEventIds = new Map(), customEmojiMap = new Map();
  let emojiCatalog = [], activeEmojiCategory = "All";
  window.isMatrixConnected = false;

  // === ACTIVE MENU & PHOTON/PHOBOS ROOM + ZONE TELEMETRY ===
  window.currentGorillaActiveMenu = "IN-GAME";
  let detectedPhotonRoom = "", detectedMapZone = "STUMP";
  const MAP_ZONES = ["STUMP", "FOREST", "CAVES", "MOUNTAINS", "CANYON", "CITY", "CLOUDS", "BASEMENT", "BEACH"];

  window.isRoomStatusSharingEnabled = () => localStorage.getItem(STATUS_SHARE_KEY) !== "0";
  window.toggleRoomStatusSharing = function () {
    const next = !window.isRoomStatusSharingEnabled();
    localStorage.setItem(STATUS_SHARE_KEY, next ? "1" : "0");
    window.syncRoomStatusSettingUI?.();
    sendPresenceHeartbeat();
    window.triggerModToast?.("ROOM STATUS", next ? "PHOTON ROOM & MAP STATUS: ON" : "PHOTON ROOM & MAP STATUS: OFF");
  };
  window.syncRoomStatusSettingUI = function () {
    const btn = document.getElementById("btn-room-status-share");
    if (!btn) return;
    const on = window.isRoomStatusSharingEnabled();
    btn.textContent = on ? "ON" : "OFF";
    btn.classList.toggle("active", on);
  };
  window.setPhotonTelemetry = function (roomCode, zoneName) {
    if (typeof roomCode === "string") detectedPhotonRoom = roomCode.replace(/[^A-Za-z0-9_-]/g, "").toUpperCase().slice(0, 12);
    if (typeof zoneName === "string") detectedMapZone = zoneName.replace(/[^A-Za-z0-9 _-]/g, "").toUpperCase().slice(0, 14) || "STUMP";
    sendPresenceHeartbeat();
  };

  (function hookPhotonAndLogs() {
    const origLog = console.log;
    console.log = function (...args) {
      try {
        const joined = args.map((a) => (typeof a === "string" ? a : "")).join(" ");
        const rm = joined.match(/\b(?:room|code|join(?:ed|ing)?)[:\s#=-]+([A-Z0-9]{4,10})\b/i);
        if (rm && !["ROOM", "CODE", "JOIN", "TRUE", "FALSE", "NULL"].includes(rm[1].toUpperCase())) detectedPhotonRoom = rm[1].toUpperCase();
        const foundZone = MAP_ZONES.find((z) => new RegExp(`\\b${z}\\b`, "i").test(joined));
        if (foundZone) detectedMapZone = foundZone;
      } catch (_) {}
      return origLog.apply(this, args);
    };
    const OrigWS = window.WebSocket;
    if (OrigWS) {
      window.WebSocket = function (url, protocols) {
        const ws = protocols ? new OrigWS(url, protocols) : new OrigWS(url);
        if (/photon|exitgames|phobos/i.test(String(url))) {
          ws.addEventListener("message", (ev) => {
            if (typeof ev.data === "string") {
              const m = ev.data.match(/"(?:RoomName|RoomId|code)"\s*:\s*"([A-Z0-9]{4,10})"/i);
              if (m) detectedPhotonRoom = m[1].toUpperCase();
            }
          });
        }
        return ws;
      };
      window.WebSocket.prototype = OrigWS.prototype;
    }
  })();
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
    if (!emojiCatalog.length) { picker.innerHTML = `<span style="font-size:6.5px;color:#6b8e6b;">NO EMOJIS</span>`; return; }
    const categories = ["All", ...new Set(emojiCatalog.map((e) => e.category))];
    if (!categories.includes(activeEmojiCategory)) activeEmojiCategory = "All";
    const catBar = document.createElement("div"); catBar.className = "chat-emoji-cats";
    categories.forEach((cat) => {
      const cBtn = document.createElement("button"); cBtn.type = "button";
      cBtn.className = `chat-emoji-cat-btn ${activeEmojiCategory === cat ? "active" : ""}`;
      cBtn.textContent = cat.toUpperCase();
      cBtn.onclick = () => { activeEmojiCategory = cat; renderEmojiPickerInto(pickerId, inputId); };
      catBar.appendChild(cBtn);
    });
    picker.appendChild(catBar);
    emojiCatalog.filter((e) => activeEmojiCategory === "All" || e.category === activeEmojiCategory).forEach(({ name, src, shop }) => {
      const unlocked = canUseCustomEmoji(name), btn = document.createElement("button");
      btn.type = "button"; btn.className = `chat-emoji-pick-btn ${unlocked ? "" : "locked"}`;
      btn.innerHTML = `<img src="${src}" class="chat-custom-emoji" alt=":${name}:" /><span>:${name}:${unlocked ? "" : " 🔒"}</span>`;
      btn.onclick = () => {
        if (!unlocked) { window.triggerModToast?.("EMOJI LOCKED", `BUY :${name.toUpperCase()}: IN BN SHOP!`); return; }
        const input = document.getElementById(inputId);
        if (input && !input.disabled) { input.value = `${input.value}${input.value && !input.value.endsWith(" ") ? " " : ""}:${name}: `; input.focus(); }
      };
      picker.appendChild(btn);
    });
  }

  window.toggleChatEmojiPicker = () => { const p = document.getElementById("chat-emoji-picker"); if (p) { renderEmojiPickerInto("chat-emoji-picker", "chat-input"); p.classList.toggle("gtag-hidden"); } };
  window.toggleFlareEmojiPicker = (k) => { const pId = k === "mod" ? "mod-flare-emoji-picker" : "vip-flare-emoji-picker", iId = k === "mod" ? "mod-flare-input" : "vip-flare-input", p = document.getElementById(pId); if (p) { renderEmojiPickerInto(pId, iId); p.classList.toggle("gtag-hidden"); } };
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
      const em = part.match(/^:([a-zA-Z0-9_-]+):$/);
      if (em && canUseCustomEmoji(em[1].toLowerCase()) && customEmojiMap.get(em[1].toLowerCase())) {
        const img = document.createElement("img"); img.src = customEmojiMap.get(em[1].toLowerCase());
        img.alt = part; img.className = "chat-custom-emoji"; frag.appendChild(img); return;
      }
      const mm = allowMentions ? part.match(/^@([a-zA-Z0-9_-]+)$/) : null;
      if (mm) {
        const isMe = myAliases.has(mm[1].toLowerCase()); if (isMe) mentionedMe = true;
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

  window.getAccountUsername = () => (isNormalAccount && accountUsername) ? accountUsername : activeUserId ? activeUserId.replace(/^@/, "").split(":")[0] : (localStorage.getItem("gtag_normal_user") || "MONKE");
  window.getMyGorillaName = () => {
    try {
      const owned = JSON.parse(localStorage.getItem("gtag_owned_items") || "[]");
      const custom = (localStorage.getItem("gtag_premium_displayname") || "").trim();
      if (Array.isArray(owned) && owned.includes("premium_displayname") && custom) return custom;
    } catch (_) {}
    return window.getAccountUsername();
  };
  window.getGorillaSessionAuth = () => ({ server: activeServer, token: activeToken, userId: activeUserId, isNormalAccount, accountUsername: window.getAccountUsername(), displayName: window.getMyGorillaName() });

  function getAuthHeaders(json = true, overrideToken = "") {
    const h = { Authorization: `Bearer ${overrideToken || activeToken}` };
    if (json) h["Content-Type"] = "application/json";
    return h;
  }

  async function resolveAndJoinRoom(aliasOrId, overrideToken = "") {
    const tok = overrideToken || activeToken; if (!tok || !aliasOrId) return "";
    let roomId = aliasOrId;
    if (aliasOrId.startsWith("#")) {
      const lookup = await fetch(`${activeServer}/_matrix/client/v3/directory/room/${encodeURIComponent(aliasOrId)}`, { headers: getAuthHeaders(false, tok) });
      if (!lookup.ok) return "";
      roomId = (await lookup.json()).room_id || "";
    }
    if (roomId) await fetch(`${activeServer}/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, { method: "POST", headers: getAuthHeaders(true, tok), body: "{}" }).catch(() => {});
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

  function refreshLeaderboardAndTargets() {
    const now = Date.now(), me = window.getMyGorillaName();
    const shareOk = window.isRoomStatusSharingEnabled();
    onlinePlayers.set(me.toLowerCase(), {
      name: me, isVip: Boolean(activeToken && !isNormalAccount), isMod: Boolean(modFeaturesUnlocked),
      menu: window.currentGorillaActiveMenu || "IN-GAME",
      roomCode: shareOk ? (detectedPhotonRoom || "SOLO") : "HIDDEN",
      zone: shareOk ? (detectedMapZone || "STUMP") : "",
      lastSeen: now
    });
    for (const [key, info] of onlinePlayers.entries()) if (now - info.lastSeen > 65000 && key !== me.toLowerCase()) onlinePlayers.delete(key);

    const lbList = document.getElementById("lb-list"), lbCount = document.getElementById("lb-count");
    if (lbCount) lbCount.textContent = `${onlinePlayers.size} ONLINE`;
    if (lbList) {
      lbList.innerHTML = "";
      onlinePlayers.forEach((info) => {
        const isSelf = info.name.toLowerCase() === me.toLowerCase();
        const locTag = (info.roomCode && info.roomCode !== "HIDDEN") ? `${info.roomCode}${info.zone ? ` • ${info.zone}` : ""}` : (isSelf ? "YOU" : "ONLINE");
        const row = document.createElement("div"); row.className = `lb-row ${isSelf ? "self-entry" : ""}`;
        row.innerHTML = `<span>${info.isMod ? "[🛡️] " : ""}${info.isVip ? "[★] " : ""}${info.name}</span><span style="color:#9cff9c;font-size:6.5px;">${locTag}</span>`;
        lbList.appendChild(row);
      });
    }
    window.renderModFeaturesTargetList?.(); window.renderFriendsList?.();
  }

  function sendPresenceHeartbeat() {
    if (!activeToken || !relayRoomId) return;
    const shareOk = window.isRoomStatusSharingEnabled();
    const menu = (window.currentGorillaActiveMenu || "IN-GAME").replace(/[\[\]|]/g, "");
    const rCode = shareOk ? (detectedPhotonRoom || "SOLO") : "HIDDEN";
    const zone = shareOk ? (detectedMapZone || "STUMP") : "";
    sendRoomText(relayRoomId, `[PRESENCE|${window.getMyGorillaName()}|${!isNormalAccount ? "1" : "0"}|${modFeaturesUnlocked ? "1" : "0"}|${menu}|${rCode}|${zone}]`).catch(() => {});
    refreshLeaderboardAndTargets();
  }
  async function runFastCctvCaptureLoop(requesterName) {
    cctvStreamActive = false; await new Promise((r) => setTimeout(r, 40)); cctvStreamActive = true;
    const canvas = document.getElementById("unity-canvas"), offscreen = document.createElement("canvas");
    offscreen.width = 224; offscreen.height = 126;
    const ctx = offscreen.getContext("2d"), startedAt = Date.now();
    while (cctvStreamActive && activeToken && relayRoomId && Date.now() - startedAt < 90000) {
      const t0 = performance.now();
      try {
        ctx.fillStyle = "#081208"; ctx.fillRect(0, 0, offscreen.width, offscreen.height);
        if (!window.gorillaOsOnlyMode && canvas && canvas.width > 0) ctx.drawImage(canvas, 0, 0, offscreen.width, offscreen.height);
        else {
          ctx.fillStyle = "#33ff33"; ctx.font = "9px monospace";
          ctx.fillText(`PLAYER: ${window.getMyGorillaName()}`, 8, 22);
          ctx.fillText(`MENU: ${window.currentGorillaActiveMenu || "HOME"}`, 8, 38);
          ctx.fillText(`ZONE: ${detectedMapZone} (${detectedPhotonRoom || "SOLO"})`, 8, 54);
        }
        const activeMenu = (window.currentGorillaActiveMenu || "IN-GAME").replace(/[\[\]|]/g, "");
        await sendRoomText(relayRoomId, `[CCTV_FRAME|${window.getMyGorillaName()}|${cctvPublicBroadcast ? "PUBLIC" : requesterName}|${activeMenu}|${offscreen.toDataURL("image/jpeg", 0.34)}]`);
      } catch (_) {}
      await new Promise((r) => setTimeout(r, Math.max(130, 190 - (performance.now() - t0))));
    }
    cctvStreamActive = false;
  }

  function ensureCctvGridCard(playerName) {
    const grid = document.getElementById("cctv-multi-grid");
    if (!grid) return null;
    document.getElementById("cctv-placeholder")?.classList.add("gtag-hidden");
    const safeKey = playerName.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    let card = document.getElementById(`cctv-card-${safeKey}`);
    if (!card) {
      card = document.createElement("div");
      card.id = `cctv-card-${safeKey}`;
      card.className = "cctv-feed-card";
      card.innerHTML = `
        <div class="cctv-card-head">
          <span class="cctv-rec-dot">● ${playerName.toUpperCase()}</span>
          <span id="cctv-menu-${safeKey}" class="cctv-menu-pill">MENU: IN-GAME</span>
          <button type="button" class="cctv-mini-btn" onclick="disconnectSingleCctv('${playerName.replace(/'/g, "")}')">✕</button>
        </div>
        <div class="cctv-card-screen">
          <img id="cctv-img-${safeKey}" alt="CCTV ${playerName}" />
          <div class="cctv-forced-crt"></div>
          <div id="cctv-stamp-${safeKey}" class="cctv-hud-stamp">CONNECTING...</div>
        </div>`;
      grid.appendChild(card);
    }
    return safeKey;
  }

  function renderIncomingCctvFrame(fromPlayer, activeMenu, imgData, isPublic) {
    const safeKey = ensureCctvGridCard(fromPlayer);
    const stampText = `CAM-${fromPlayer.toUpperCase()} • ${new Date().toLocaleTimeString()}`;
    if (safeKey) {
      const img = document.getElementById(`cctv-img-${safeKey}`);
      const mEl = document.getElementById(`cctv-menu-${safeKey}`);
      const sEl = document.getElementById(`cctv-stamp-${safeKey}`);
      if (img) img.src = imgData;
      if (mEl) mEl.textContent = `VIEWING: ${activeMenu || "IN-GAME"}`;
      if (sEl) sEl.textContent = stampText;
    }
    // Miniplayer is optional: only auto-shows on PUBLIC broadcast or if user already toggled it open
    const miniBox = document.getElementById("gtag-cctv-miniplayer");
    if (isPublic && miniBox) miniBox.classList.remove("gtag-hidden");
    if (miniBox && !miniBox.classList.contains("gtag-hidden")) {
      const miniImg = document.getElementById("cctv-mini-img"), miniPh = document.getElementById("cctv-mini-placeholder");
      const miniTitle = document.getElementById("cctv-mini-title"), miniStamp = document.getElementById("cctv-mini-stamp");
      if (miniImg) { miniImg.src = imgData; miniImg.classList.remove("gtag-hidden"); }
      miniPh?.classList.add("gtag-hidden");
      if (miniTitle) miniTitle.textContent = `● ${fromPlayer.toUpperCase()} [${activeMenu || "IN-GAME"}]`;
      if (miniStamp) miniStamp.textContent = stampText;
    }
  }

  function handleRelayPacket(senderUserId, body, tsMs = Date.now()) {
    const isStale = (tsMs && tsMs < PAGE_BOOT_TIME - 2000) || (Date.now() - tsMs > 12000);
    const me = window.getMyGorillaName().toLowerCase(), rawUser = window.getAccountUsername().toLowerCase();
    const isMe = (t) => { const l = (t || "").toLowerCase(); return l === me || l === rawUser; };

    if (body.startsWith("[PRESENCE|") && body.endsWith("]")) {
      const [name, vipFlag, modFlag, menu, roomCode, zone] = body.slice(10, -1).split("|");
      if (name) {
        onlinePlayers.set(name.toLowerCase(), {
          name, isVip: vipFlag === "1", isMod: modFlag === "1",
          menu: menu || "IN-GAME", roomCode: roomCode || "SOLO", zone: zone || "", lastSeen: tsMs || Date.now()
        });
        refreshLeaderboardAndTargets();
      }
      return;
    }
    if (isStale) return;

    if (body.startsWith("[SFX|") && body.endsWith("]")) { window.playMonkeSound?.(body.slice(5, -1).trim(), true); return; }
    if (body.startsWith("[FRIEND_REQ|") && body.endsWith("]")) { const [f, t] = body.slice(12, -1).split("|"); if (f && isMe(t)) window.receiveFriendRequest?.(f); return; }
    if (body.startsWith("[FRIEND_ACC|") && body.endsWith("]")) { const [f, t] = body.slice(12, -1).split("|"); if (f && isMe(t)) window.receiveFriendAccept?.(f); return; }
    if (body.startsWith("[CCTV_REQ|") && body.endsWith("]")) { const [req, t] = body.slice(10, -1).split("|"); if (t && isMe(t)) runFastCctvCaptureLoop(req); return; }
    if (body.startsWith("[CCTV_STOP|") && body.endsWith("]")) {
      const t = body.slice(11, -1);
      if (t === "PUBLIC") { cctvStreamActive = false; document.getElementById("gtag-cctv-miniplayer")?.classList.add("gtag-hidden"); }
      else if (t && isMe(t)) cctvStreamActive = false;
      return;
    }
    if (body.startsWith("[CCTV_FRAME|") && body.endsWith("]")) {
      const [fromP, dest, menuOrImg, ...rest] = body.slice(12, -1).split("|");
      const hasMenu = !menuOrImg.startsWith("data:image/");
      const activeMenu = hasMenu ? menuOrImg : "IN-GAME";
      const imgData = hasMenu ? rest.join("|") : [menuOrImg, ...rest].join("|");
      const isPub = dest === "PUBLIC", isPriv = isMe(dest) && cctvActiveTargets.has(fromP.toLowerCase());
      if ((isPub || isPriv) && imgData.startsWith("data:image/")) renderIncomingCctvFrame(fromP, activeMenu, imgData, isPub);
      return;
    }
    if (body.startsWith("[MOD_ACT|") && body.endsWith("]")) {
      const [act, t, modName] = body.slice(9, -1).split("|");
      if (t && (t === "ALL" || isMe(t))) {
        if (act === "toast") window.triggerModToast?.("MOD ALERT", `PINGED BY ${modName.toUpperCase()}`);
        else if (act === "jumpscare") { window.playMonkeSound?.("banshee"); window.triggerModToast?.("! WATCH OUT !", "BOOOOOO!"); }
        else if (act === "flashbang") window.triggerCodFlashbang?.(1.0);
        else if (act === "freeze") { const c = document.getElementById("unity-canvas"); if (c) c.style.pointerEvents = c.style.pointerEvents === "none" ? "auto" : "none"; }
        else if (act === "kick") window.location.reload();
      }
      return;
    }
    if (body.startsWith("[BANANA_SET|")) window.handleBananaRelayPacket?.(body);
  }
  function appendChatLine(sender, text, isVip = false, nameColor = "", tsMs = Date.now(), isHistory = false, isMod = false) {
    const box = document.getElementById("chat-messages"); if (!box) return;
    const line = document.createElement("div"); line.className = "chat-line mc-msg-card";
    const header = document.createElement("div"); header.className = "mc-msg-header";
    const uSpan = document.createElement("span"); uSpan.className = "chat-user";
    if (nameColor && /^#[0-9a-fA-F]{6}$/.test(nameColor)) uSpan.style.color = nameColor;
    uSpan.textContent = `${isMod ? "[🛡️] " : ""}${isVip ? "[★] " : ""}${sender}`;
    uSpan.onclick = () => window.insertChatMention?.(`@${sender}`);
    const tSpan = document.createElement("span"); tSpan.className = "chat-time";
    const d = new Date(tsMs); tSpan.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    header.append(uSpan, tSpan);
    const body = document.createElement("div"); body.className = "mc-msg-body";
    body.appendChild(buildRichFragment(text, true).frag);
    line.append(header, body); box.appendChild(line); box.scrollTop = box.scrollHeight;
  }

  function processTimelineEvent(roomId, ev, isHistory = false) {
    if (!ev || ev.type !== "m.room.message" || !ev.content?.body) return;
    const seen = getRoomSeenSet(roomId);
    if (ev.event_id && seen.has(ev.event_id)) return;
    if (ev.event_id) seen.add(ev.event_id);
    const rawBody = String(ev.content.body), senderId = ev.sender || "", tsMs = ev.origin_server_ts || Date.now();
    if (roomId === relayRoomId) { if (!isHistory) handleRelayPacket(senderId, rawBody, tsMs); return; }
    if (roomId !== currentRoomId) return;
    let disp = senderId.replace(/^@/, "").split(":")[0], text = rawBody, isVip = senderId !== tokenConfig.guestRelayUser, isMod = false, col = "";
    const mm = rawBody.match(/^\[MOD\|([^|\]]+)(?:\|([^|\]]*))?\]\s*(.*)$/), sm = rawBody.match(/^\[STUMP\|([^|\]]+)(?:\|([^|\]]*))?\]\s*(.*)$/);
    if (mm) { disp = mm[1]; col = mm[2] || ""; text = mm[3]; isMod = true; isVip = false; }
    else if (sm) { disp = sm[1]; col = sm[2] || ""; text = sm[3]; isVip = false; }
    appendChatLine(disp, text, isVip, col, tsMs, isHistory, isMod);
  }

  async function enterConnectedSession() {
    window.isMatrixConnected = true;
    document.getElementById("matrix-login-box")?.classList.add("gtag-hidden");
    document.getElementById("matrix-chat-box")?.classList.remove("gtag-hidden");
    relayRoomId = await resolveAndJoinRoom(RELAY_ROOM_ALIAS);
    dataRoomId = await resolveAndJoinRoom(DATA_ROOM_ALIAS);
    joinedRooms = [];
    try {
      const rRes = await fetch(`./data/rooms.json?t=${Date.now()}`, { cache: "no-store" });
      for (const r of (rRes.ok ? await rRes.json() : [])) {
        const rId = await resolveAndJoinRoom(r.alias || r.roomId);
        if (rId) { if (r.id === "general" || !generalRoomId) generalRoomId = rId; joinedRooms.push({ id: rId, name: String(r.name || "#ROOM").toUpperCase(), readOnly: Boolean(r.modOnly) }); }
      }
    } catch (_) {}
    currentRoomId = generalRoomId;
    const list = document.getElementById("room-sidebar-list");
    if (list) { list.innerHTML = ""; joinedRooms.forEach((rm) => { const b = document.createElement("button"); b.className = `gtag-room-item mc-channel-item ${rm.id === currentRoomId ? "active" : ""}`; b.textContent = rm.name; b.onclick = () => { currentRoomId = rm.id; }; list.appendChild(b); }); }
    await window.GorillaStorage?.pullFromCloud?.();
    sendPresenceHeartbeat();
    clearInterval(heartbeatTimer); heartbeatTimer = setInterval(sendPresenceHeartbeat, 15000);
    if (!isSyncRunning) {
      isSyncRunning = true;
      (async () => {
        while (isSyncRunning && activeToken) {
          try {
            syncAbortCtrl = new AbortController();
            const url = syncSinceToken ? `${activeServer}/_matrix/client/v3/sync?since=${encodeURIComponent(syncSinceToken)}&timeout=25000` : `${activeServer}/_matrix/client/v3/sync?timeout=0`;
            const res = await fetch(url, { headers: getAuthHeaders(false), signal: syncAbortCtrl.signal });
            if (res.ok) { const d = await res.json(); syncSinceToken = d.next_batch || syncSinceToken; Object.entries(d.rooms?.join || {}).forEach(([rId, rD]) => (rD.timeline?.events || []).forEach((ev) => processTimelineEvent(rId, ev, false))); }
          } catch (_) { await new Promise((r) => setTimeout(r, 2500)); }
        }
      })();
    }
  }

  window.renderModFeaturesTargetList = function () {
    const list = document.getElementById("modfeatures-target-list"), label = document.getElementById("modfeatures-selected-label");
    if (!list) return; list.innerHTML = "";
    ["ALL", ...Array.from(onlinePlayers.values()).map((p) => p.name)].forEach((targetName) => {
      const pInfo = onlinePlayers.get(targetName.toLowerCase());
      const sub = pInfo ? ` [${pInfo.menu}${pInfo.roomCode !== "HIDDEN" ? ` • ${pInfo.roomCode}` : ""}]` : "";
      const btn = document.createElement("button");
      btn.className = `gtag-room-item ${selectedModTarget === targetName ? "active" : ""}`;
      btn.textContent = `${targetName}${sub}`;
      btn.onclick = () => { selectedModTarget = targetName; if (label) label.textContent = `TARGET: ${selectedModTarget.toUpperCase()}`; window.renderModFeaturesTargetList(); };
      list.appendChild(btn);
    });
  };

  window.toggleCctvMiniplayer = (force = null) => { const m = document.getElementById("gtag-cctv-miniplayer"); if (m) m.classList.toggle("gtag-hidden", !(force !== null ? force : m.classList.contains("gtag-hidden"))); };
  window.toggleCctvPublicBroadcast = () => { cctvPublicBroadcast = !cctvPublicBroadcast; };

  window.requestCctvStream = async function () {
    if (!modFeaturesUnlocked || !relayRoomId || !selectedModTarget || selectedModTarget === "ALL") { window.triggerModToast?.("CCTV ERROR", "SELECT A SPECIFIC PLAYER FIRST."); return; }
    cctvActiveTargets.add(selectedModTarget.toLowerCase());
    ensureCctvGridCard(selectedModTarget);
    const lbl = document.getElementById("cctv-feed-label");
    if (lbl) lbl.textContent = `● REC // ${cctvActiveTargets.size} FEED(S) ACTIVE`;
    await sendRoomText(relayRoomId, `[CCTV_REQ|${window.getMyGorillaName()}|${selectedModTarget}]`);
  };

  window.disconnectSingleCctv = async function (playerName) {
    cctvActiveTargets.delete(playerName.toLowerCase());
    const safeKey = playerName.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    document.getElementById(`cctv-card-${safeKey}`)?.remove();
    if (relayRoomId) await sendRoomText(relayRoomId, `[CCTV_STOP|${playerName}]`).catch(() => {});
    const lbl = document.getElementById("cctv-feed-label");
    if (lbl) lbl.textContent = cctvActiveTargets.size ? `● REC // ${cctvActiveTargets.size} FEED(S) ACTIVE` : "● REC // STANDBY";
    if (!cctvActiveTargets.size) document.getElementById("cctv-placeholder")?.classList.remove("gtag-hidden");
  };

  window.stopCctvStream = async function () {
    for (const target of Array.from(cctvActiveTargets)) { if (relayRoomId) await sendRoomText(relayRoomId, `[CCTV_STOP|${target}]`).catch(() => {}); }
    cctvActiveTargets.clear(); cctvStreamActive = false;
    const grid = document.getElementById("cctv-multi-grid"); if (grid) grid.innerHTML = "";
    document.getElementById("cctv-placeholder")?.classList.remove("gtag-hidden");
    document.getElementById("gtag-cctv-miniplayer")?.classList.add("gtag-hidden");
  };

  window.sendModTargetAction = async (act) => { if (modFeaturesUnlocked && relayRoomId) await sendRoomText(relayRoomId, `[MOD_ACT|${act}|${selectedModTarget}|${window.getMyGorillaName()}]`); };
  window.unlockModFeatures = async function () {
    await window.loadGorillaTokens();
    const inp = document.getElementById("modfeatures-code-input");
    if (!tokenConfig.modAccessCode || (inp?.value || "").trim() !== tokenConfig.modAccessCode) { window.playTerminalSfx?.("error"); return; }
    localStorage.setItem(MOD_CACHE_KEY, "1"); modFeaturesUnlocked = true;
    document.getElementById("modfeatures-locked-view")?.classList.add("gtag-hidden");
    document.getElementById("modfeatures-unlocked-view")?.classList.remove("gtag-hidden");
    window.renderModFeaturesTargetList?.(); sendPresenceHeartbeat();
  };
  window.lockModFeatures = () => { localStorage.removeItem(MOD_CACHE_KEY); modFeaturesUnlocked = false; window.stopCctvStream?.(); };
  window.sendStumpChatInput = async () => { const inp = document.getElementById("chat-input"), raw = (inp?.value || "").trim(); if (!raw || !currentRoomId || !activeToken) return; inp.value = ""; await sendRoomText(currentRoomId, modFeaturesUnlocked ? `[MOD|${window.getMyGorillaName()}|] ${raw}` : `[STUMP|${window.getMyGorillaName()}|] ${raw}`); };

  document.addEventListener("DOMContentLoaded", async () => {
    window.syncRoomStatusSettingUI?.();
    await window.loadGorillaTokens(); await window.loadGorillaEmojis();
    document.getElementById("chat-send-btn")?.addEventListener("click", window.sendStumpChatInput);
    const svTok = localStorage.getItem("gtag_mx_token"), svUsr = localStorage.getItem("gtag_mx_user");
    if (svTok && svUsr) { activeToken = svTok; activeUserId = svUsr; accountUsername = svUsr.replace(/^@/, "").split(":")[0]; await enterConnectedSession(); }
  });
})();
