(function initGorillaChatAndAccounts() {
  "use strict";

  const DEFAULT_SERVER = "https://matrix.org";
  const GENERAL_ROOM_ALIAS = "#stump-network-general:matrix.org";
  const RELAY_ROOM_ALIAS = "#stump-network-random:matrix.org";
  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const ACCOUNT_EVENT_TYPE = "com.gorillaos.account";
  const MOD_CACHE_KEY = "gtag_mod_portal_unlocked";
  const PAGE_BOOT_TIME = Date.now();

  let tokenConfig = { guestRelayUser: "@meebo:matrix.org", guestRelayToken: "", modAccessCode: "" };
  let activeServer = DEFAULT_SERVER, activeToken = "", activeUserId = "", isNormalAccount = false, accountUsername = "";
  let generalRoomId = "", relayRoomId = "", dataRoomId = "", currentRoomId = "";
  let joinedRooms = [], syncSinceToken = "", syncAbortCtrl = null, isSyncRunning = false;
  let heartbeatTimer = null, inactivityTimer = null, tempBanInterval = null, mentionBannerTimer = null;
  let modFeaturesUnlocked = localStorage.getItem(MOD_CACHE_KEY) === "1", selectedModTarget = "ALL";

  // Multi-CCTV & Active Menu/Room Telemetry
  let cctvStreamActive = false, cctvPublicBroadcast = false;
  const cctvActiveTargets = new Set();
  const cctvLatestFrames = new Map();
  window.currentGorillaActiveMenu = "IN-GAME";
  window.currentPhotonTelemetry = { code: "NONE", zone: "STUMP" };

  if (localStorage.getItem("gtag_share_room_status") === null) {
    localStorage.setItem("gtag_share_room_status", "1");
  }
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

  // Lightweight Photon/Phobos WebSocket & Unity String Inspector (Room Code + Map Zone)
  (function installPhotonTelemetryLogger() {
    const ZONES = ["STUMP", "FOREST", "CAVES", "MOUNTAINS", "CANYON", "CITY", "CLOUDS", "BASEMENT", "BEACH"];
    function scanPayloadText(str) {
      if (!str || typeof str !== "string") return;
      const upper = str.toUpperCase();
      for (const z of ZONES) {
        if (upper.includes(z)) { window.currentPhotonTelemetry.zone = z; break; }
      }
      const codeMatch = upper.match(/\b(?:ROOM|CODE|JOIN|LOBBY)[^A-Z0-9]{1,4}([A-Z0-9]{4,8})\b/);
      if (codeMatch && !["NONE", "NULL", "TRUE", "FALSE", "JOIN", "ROOM"].includes(codeMatch[1])) {
        window.currentPhotonTelemetry.code = codeMatch[1];
      }
    }
    window.setGorillaPhotonStatus = function (code, zone) {
      if (code) window.currentPhotonTelemetry.code = String(code).toUpperCase().slice(0, 10);
      if (zone) window.currentPhotonTelemetry.zone = String(zone).toUpperCase().slice(0, 14);
      sendPresenceHeartbeat();
    };
    const OrigWS = window.WebSocket;
    if (OrigWS) {
      window.WebSocket = function (...args) {
        const ws = new OrigWS(...args);
        const origSend = ws.send;
        ws.send = function (data) {
          try {
            if (typeof data === "string") scanPayloadText(data);
            else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
              const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
              if (bytes.length > 4 && bytes.length < 2048) scanPayloadText(new TextDecoder("latin1").decode(bytes));
            }
          } catch (_) {}
          return origSend.apply(this, arguments);
        };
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
    if (!emojiCatalog.length) { picker.innerHTML = `<span style="font-size:6.5px; color:#6b8e6b;">NO EMOJIS FOUND</span>`; return; }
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
        if (!unlocked) { window.triggerModToast?.("EMOJI LOCKED", `BUY :${name.toUpperCase()}: IN BN SHOP (${shop} BN)!`); return; }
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
      const emojiMatch = part.match(/^:([a-zA-Z0-9_-]+):$/);
      if (emojiMatch) {
        const eName = emojiMatch[1].toLowerCase(), src = canUseCustomEmoji(eName) ? customEmojiMap.get(eName) : null;
        if (src) { const img = document.createElement("img"); img.src = src; img.alt = part; img.className = "chat-custom-emoji"; frag.appendChild(img); return; }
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

  window.getAccountUsername = () => (isNormalAccount && accountUsername) ? accountUsername : activeUserId ? activeUserId.replace(/^@/, "").split(":")[0] : (localStorage.getItem("gtag_normal_user") || "MONKE");
  window.getMyGorillaName = () => {
    try {
      const owned = JSON.parse(localStorage.getItem("gtag_owned_items") || "[]");
      const customDisplay = (localStorage.getItem("gtag_premium_displayname") || "").trim();
      if (Array.isArray(owned) && owned.includes("premium_displayname") && customDisplay) return customDisplay;
    } catch (_) {}
    return window.getAccountUsername();
  };
  window.getGorillaSessionAuth = () => ({ server: activeServer, token: activeToken, userId: activeUserId, isNormalAccount, accountUsername: window.getAccountUsername(), displayName: window.getMyGorillaName() });

  function getAuthHeaders(json = true, overrideToken = "") {
    const headers = { Authorization: `Bearer ${overrideToken || activeToken}` };
    if (json) headers["Content-Type"] = "application/json";
    return headers;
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
  function getMyTelemetryPayload() {
    const menu = window.currentGorillaActiveMenu || "IN-GAME";
    if (!window.isRoomStatusEnabled()) return { menu, room: "HIDDEN", zone: "HIDDEN" };
    return {
      menu,
      room: window.currentPhotonTelemetry?.code || "NONE",
      zone: window.currentPhotonTelemetry?.zone || "STUMP"
    };
  }

  function refreshLeaderboardAndTargets() {
    const now = Date.now(), me = window.getMyGorillaName(), myTel = getMyTelemetryPayload();
    onlinePlayers.set(me.toLowerCase(), {
      name: me, isVip: Boolean(activeToken && !isNormalAccount), isMod: Boolean(modFeaturesUnlocked),
      menu: myTel.menu, room: myTel.room, zone: myTel.zone, lastSeen: now
    });
    for (const [key, info] of onlinePlayers.entries()) {
      if (now - info.lastSeen > 65000 && key !== me.toLowerCase()) onlinePlayers.delete(key);
    }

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
    window.renderModFeaturesTargetList?.();
    window.renderFriendsList?.();
  }

  function sendPresenceHeartbeat() {
    if (!activeToken || !relayRoomId) return;
    const t = getMyTelemetryPayload();
    sendRoomText(relayRoomId, `[PRESENCE|${window.getMyGorillaName()}|${!isNormalAccount ? "1" : "0"}|${modFeaturesUnlocked ? "1" : "0"}|${t.menu}|${t.room}|${t.zone}]`).catch(() => {});
    refreshLeaderboardAndTargets();
  }

  async function runFastCctvCaptureLoop(requesterName) {
    cctvStreamActive = false; await new Promise((r) => setTimeout(r, 40)); cctvStreamActive = true;
    const canvas = document.getElementById("unity-canvas"), offscreen = document.createElement("canvas");
    offscreen.width = 240; offscreen.height = 135;
    const ctx = offscreen.getContext("2d"), startedAt = Date.now();
    while (cctvStreamActive && activeToken && relayRoomId && Date.now() - startedAt < 90000) {
      const t0 = performance.now();
      try {
        ctx.fillStyle = "#081208"; ctx.fillRect(0, 0, offscreen.width, offscreen.height);
        if (!window.gorillaOsOnlyMode && canvas && canvas.width > 0) ctx.drawImage(canvas, 0, 0, offscreen.width, offscreen.height);
        else {
          ctx.fillStyle = "#33ff33"; ctx.font = "10px monospace";
          ctx.fillText(`PLAYER: ${window.getMyGorillaName()}`, 10, 24);
          ctx.fillText(`MENU: ${window.currentGorillaActiveMenu || "IN-GAME"}`, 10, 42);
          ctx.fillText(`ROOM: ${window.currentPhotonTelemetry?.code || "NONE"} (${window.currentPhotonTelemetry?.zone || "STUMP"})`, 10, 60);
        }
        const t = getMyTelemetryPayload();
        const dest = cctvPublicBroadcast ? "PUBLIC" : requesterName;
        await sendRoomText(relayRoomId, `[CCTV_FRAME|${window.getMyGorillaName()}|${dest}|${t.menu}|${t.room}|${t.zone}|${offscreen.toDataURL("image/jpeg", 0.34)}]`);
      } catch (_) {}
      await new Promise((r) => setTimeout(r, Math.max(140, 200 - (performance.now() - t0))));
    }
    cctvStreamActive = false;
  }

  window.renderCctvGrid = function () {
    const grid = document.getElementById("cctv-multi-grid");
    const placeholder = document.getElementById("cctv-placeholder");
    const feedLabel = document.getElementById("cctv-feed-label");
    if (!grid) return;

    const entries = Array.from(cctvLatestFrames.values());
    if (feedLabel) feedLabel.textContent = entries.length ? `● REC // ${entries.length} FEED(S)` : "● REC // STANDBY";
    if (!entries.length) {
      grid.classList.add("gtag-hidden");
      grid.innerHTML = "";
      placeholder?.classList.remove("gtag-hidden");
      return;
    }

    placeholder?.classList.add("gtag-hidden");
    grid.classList.remove("gtag-hidden");
    grid.classList.toggle("single-cam", entries.length === 1);
    grid.innerHTML = "";

    entries.forEach((cam) => {
      const cell = document.createElement("div");
      cell.className = "cctv-grid-cell";
      cell.innerHTML = `
        <img src="${cam.imgData}" alt="CAM-${cam.player}" />
        <div class="cctv-forced-crt"></div>
        <div class="cctv-cell-top"><span>CAM-${cam.player.toUpperCase()}</span><span class="cctv-menu-pill">${cam.menu || "IN-GAME"}</span></div>
        <div class="cctv-hud-stamp">${cam.room && cam.room !== "HIDDEN" ? `${cam.room} • ${cam.zone}` : "PRIVATE"} // ${cam.time}</div>
      `;
      grid.appendChild(cell);
    });

    // Update optional floating miniplayer with latest active frame (without forcing it open)
    const latest = entries[entries.length - 1];
    const miniImg = document.getElementById("cctv-mini-img"), miniPh = document.getElementById("cctv-mini-placeholder");
    const miniTitle = document.getElementById("cctv-mini-title"), miniStamp = document.getElementById("cctv-mini-stamp");
    if (miniImg && latest) { miniImg.src = latest.imgData; miniImg.classList.remove("gtag-hidden"); }
    miniPh?.classList.add("gtag-hidden");
    if (miniTitle && latest) miniTitle.textContent = `● CCTV // ${latest.player.toUpperCase()} (${latest.menu})`;
    if (miniStamp && latest) miniStamp.textContent = `${latest.room} • ${latest.zone} // ${latest.time}`;
  };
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
    if (body.startsWith("[CCTV_REQ|") && body.endsWith("]")) { const [req, t] = body.slice(10, -1).split("|"); if (t && isMeTarget(t)) runFastCctvCaptureLoop(req); return; }
    if (body.startsWith("[CCTV_STOP|") && body.endsWith("]")) {
      const t = body.slice(11, -1);
      if (t === "PUBLIC" || isMeTarget(t)) cctvStreamActive = false;
      return;
    }
    if (body.startsWith("[CCTV_FRAME|") && body.endsWith("]")) {
      const [fromP, dest, menu, room, zone, ...imgParts] = body.slice(12, -1).split("|"), imgData = imgParts.join("|");
      const isPub = dest === "PUBLIC", isPriv = isMeTarget(dest) && cctvActiveTargets.has(fromP.toLowerCase());
      if ((isPub || isPriv) && imgData.startsWith("data:image/")) {
        cctvLatestFrames.set(fromP.toLowerCase(), {
          player: fromP, imgData, menu: menu || "IN-GAME", room: room || "NONE", zone: zone || "STUMP", time: new Date().toLocaleTimeString()
        });
        window.renderCctvGrid();
      }
      return;
    }
    if (body.startsWith("[MOD_ACT|") && body.endsWith("]")) {
      const [act, t, modName] = body.slice(9, -1).split("|");
      if (t && (t === "ALL" || isMeTarget(t))) {
        if (act === "toast") window.triggerModToast?.("MOD ALERT", `PINGED BY ${modName.toUpperCase()}`);
        else if (act === "jumpscare") { window.playMonkeSound?.("banshee", true); window.triggerModToast?.("! WATCH OUT !", "BOOOOOO!"); }
        else if (act === "flashbang") window.triggerCodFlashbang?.(1.0);
        else if (act === "freeze") { const c = document.getElementById("unity-canvas"); if (c) c.style.pointerEvents = c.style.pointerEvents === "none" ? "auto" : "none"; }
        else if (act === "kick") window.location.reload();
      }
      return;
    }
    if (body.startsWith("[BANANA_SET|")) window.handleBananaRelayPacket?.(body);
  }

  window.renderModFeaturesTargetList = function () {
    const list = document.getElementById("modfeatures-target-list"), label = document.getElementById("modfeatures-selected-label");
    if (!list) return;
    list.innerHTML = "";
    ["ALL", ...Array.from(onlinePlayers.values()).map((p) => p.name)].forEach((targetName) => {
      const info = onlinePlayers.get(targetName.toLowerCase());
      const btn = document.createElement("button");
      const isCamActive = cctvActiveTargets.has(targetName.toLowerCase());
      btn.className = `gtag-room-item ${selectedModTarget === targetName ? "active" : ""}`;
      btn.innerHTML = `<div>${isCamActive ? "📹 " : ""}${targetName}</div>${info ? `<div style="font-size:5px;color:#ffaaaa;margin-top:2px;">${info.menu} • ${info.room} (${info.zone})</div>` : ""}`;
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

  window.requestCctvStream = async function () {
    if (!modFeaturesUnlocked || !relayRoomId || !selectedModTarget || selectedModTarget === "ALL") {
      window.triggerModToast?.("CCTV ERROR", "SELECT A SPECIFIC PLAYER FIRST.");
      return;
    }
    cctvActiveTargets.add(selectedModTarget.toLowerCase());
    window.renderModFeaturesTargetList();
    const ph = document.getElementById("cctv-placeholder");
    if (ph && cctvLatestFrames.size === 0) ph.textContent = `CONNECTING TO ${selectedModTarget.toUpperCase()}...`;
    await sendRoomText(relayRoomId, `[CCTV_REQ|${window.getMyGorillaName()}|${selectedModTarget}]`);
  };

  window.stopCctvStream = async function () {
    if (relayRoomId) {
      for (const t of cctvActiveTargets) await sendRoomText(relayRoomId, `[CCTV_STOP|${t}]`).catch(() => {});
    }
    cctvActiveTargets.clear();
    cctvLatestFrames.clear();
    cctvStreamActive = false;
    window.renderCctvGrid();
    window.renderModFeaturesTargetList();
    window.toggleCctvMiniplayer(false);
  };

  window.sendModTargetAction = async (act) => { if (modFeaturesUnlocked && relayRoomId) { await sendRoomText(relayRoomId, `[MOD_ACT|${act}|${selectedModTarget}|${window.getMyGorillaName()}]`); window.triggerModToast?.("ACTION SENT", `${act.toUpperCase()} -> ${selectedModTarget.toUpperCase()}`); } };
  window.unlockModFeatures = async () => {
    await window.loadGorillaTokens();
    const input = document.getElementById("modfeatures-code-input");
    if (!tokenConfig.modAccessCode || (input?.value || "").trim() !== tokenConfig.modAccessCode) { window.triggerModToast?.("ACCESS DENIED", "INVALID MOD CODE."); return; }
    localStorage.setItem(MOD_CACHE_KEY, "1"); modFeaturesUnlocked = true;
    document.getElementById("modfeatures-locked-view")?.classList.add("gtag-hidden");
    document.getElementById("modfeatures-unlocked-view")?.classList.remove("gtag-hidden");
    sendPresenceHeartbeat();
  };
  window.lockModFeatures = () => { localStorage.removeItem(MOD_CACHE_KEY); modFeaturesUnlocked = false; window.stopCctvStream(); document.getElementById("modfeatures-locked-view")?.classList.remove("gtag-hidden"); document.getElementById("modfeatures-unlocked-view")?.classList.add("gtag-hidden"); };
  window.toggleCctvPublicBroadcast = () => { cctvPublicBroadcast = !cctvPublicBroadcast; const b = document.getElementById("mp-cctv-pub-btn"); if (b) b.textContent = `PUBLIC: ${cctvPublicBroadcast ? "ON" : "OFF"}`; };

  document.addEventListener("DOMContentLoaded", async () => {
    window.syncRoomStatusSettingUI?.();
    if (modFeaturesUnlocked) { document.getElementById("modfeatures-locked-view")?.classList.add("gtag-hidden"); document.getElementById("modfeatures-unlocked-view")?.classList.remove("gtag-hidden"); }
    await window.loadGorillaTokens(); await window.loadGorillaEmojis();
    const svTok = localStorage.getItem("gtag_mx_token"), svUsr = localStorage.getItem("gtag_mx_user");
    if (svTok && svUsr) {
      activeToken = svTok; activeUserId = svUsr; window.isMatrixConnected = true;
      relayRoomId = await resolveAndJoinRoom(RELAY_ROOM_ALIAS);
      sendPresenceHeartbeat();
      heartbeatTimer = setInterval(sendPresenceHeartbeat, 15000);
    }
  });
})();
