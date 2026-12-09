(function initGorillaCctvModule() {
  "use strict";

  const MQTT_TOPIC_PREFIX = "gorillaos/monkemod/cctv/v1";
  let cctvStreamActive = false, cctvPublicBroadcast = false, cctvSelfLoopActive = false;
  const cctvActiveTargets = new Set();
  const cctvLatestFrames = new Map();
  const cctvCellCache = new Map();
  let mqttClient = null, mqttConnected = false;
  const cctvSubscribedTopics = new Set();

  const captureCanvas = document.createElement("canvas");
  captureCanvas.width = 240;
  captureCanvas.height = 135;
  const captureCtx = captureCanvas.getContext("2d", { alpha: false, desynchronized: true });

  function getMyName() { return window.getMyGorillaName?.() || localStorage.getItem("gtag_normal_user") || "MONKE"; }
  function getMyAccount() { return window.getAccountUsername?.() || localStorage.getItem("gtag_normal_user") || "MONKE"; }
  function getTelemetry() {
    const menu = window.currentGorillaActiveMenu || "IN-GAME";
    if (window.isRoomStatusEnabled && !window.isRoomStatusEnabled()) return { menu, room: "HIDDEN", zone: "HIDDEN" };
    return { menu, room: window.currentPhotonTelemetry?.code || "NONE", zone: window.currentPhotonTelemetry?.zone || "STUMP" };
  }

  function drawHudOverlayOntoCanvas() {
    const vw = window.innerWidth || 1280, vh = window.innerHeight || 720;
    const sx = captureCanvas.width / vw, sy = captureCanvas.height / vh;

    function drawBox(el, borderCol = "#33ff33", bgCol = "rgba(5, 16, 5, 0.82)") {
      if (!el || el.classList.contains("gtag-hidden")) return null;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      const x = r.left * sx, y = r.top * sy, w = r.width * sx, h = r.height * sy;
      captureCtx.fillStyle = bgCol;
      captureCtx.fillRect(x, y, w, h);
      captureCtx.strokeStyle = borderCol;
      captureCtx.lineWidth = 0.8;
      captureCtx.strokeRect(x, y, w, h);
      return { x, y, w, h };
    }

    const lb = drawBox(document.getElementById("gtag-leaderboard"));
    if (lb) {
      captureCtx.fillStyle = "#33ff33";
      captureCtx.font = "bold 5px monospace";
      captureCtx.fillText("ONLINE MONKES", lb.x + 2, lb.y + 6);
      document.querySelectorAll("#lb-list .lb-row").forEach((row, i) => {
        if (i > 5) return;
        captureCtx.fillStyle = "#b8ffb8";
        captureCtx.font = "4.5px monospace";
        captureCtx.fillText(row.innerText.replace(/\s+/g, " ").slice(0, 22), lb.x + 2, lb.y + 12 + i * 5.5);
      });
    }
    const ks = document.getElementById("gtag-keystrokes");
    if (ks && !ks.classList.contains("gtag-hidden")) {
      ks.querySelectorAll(".gtag-key-cap").forEach((cap) => {
        const active = cap.classList.contains("active") || cap.classList.contains("pressed");
        const b = drawBox(cap, "#33ff33", active ? "rgba(51, 255, 51, 0.75)" : "rgba(5, 16, 5, 0.8)");
        if (b) {
          captureCtx.fillStyle = active ? "#041004" : "#33ff33";
          captureCtx.font = "bold 5px monospace";
          captureCtx.fillText(cap.textContent.trim(), b.x + b.w * 0.32, b.y + b.h * 0.68);
        }
      });
    }

    const ch = document.getElementById("gtag-crosshair");
    if (ch && !ch.classList.contains("gtag-hidden")) {
      const r = ch.getBoundingClientRect();
      captureCtx.fillStyle = "#33ff33";
      captureCtx.font = "bold 7px monospace";
      captureCtx.fillText(ch.textContent.trim() || "+", r.left * sx, (r.top + r.height * 0.8) * sy);
    }

    const hint = drawBox(document.getElementById("gtag-hud-hint"));
    if (hint) {
      captureCtx.fillStyle = "#33ff33";
      captureCtx.font = "4px monospace";
      captureCtx.fillText(document.getElementById("gtag-hud-hint").innerText.slice(0, 34), hint.x + 2, hint.y + hint.h * 0.7);
    }

    document.querySelectorAll("#gtag-custom-hud-layer > div").forEach((panel) => {
      const box = drawBox(panel, "#4cc9f0");
      if (box) {
        captureCtx.fillStyle = "#b8f0ff";
        captureCtx.font = "4.5px monospace";
        captureCtx.fillText(panel.innerText.replace(/\s+/g, " ").slice(0, 24), box.x + 2, box.y + 6);
      }
    });

    const osTerm = drawBox(document.querySelector("#gtag-overlay:not(.gtag-hidden) .gtag-terminal"), "#33ff33", "rgba(4, 14, 4, 0.90)");
    if (osTerm) {
      captureCtx.fillStyle = "#33ff33";
      captureCtx.font = "bold 6px monospace";
      captureCtx.fillText(`GORILLA OS // ${window.currentGorillaActiveMenu || "HOME"}`, osTerm.x + 6, osTerm.y + 12);
    }
  }

  function captureWebpBlob() {
    const unityCanvas = document.getElementById("unity-canvas");
    captureCtx.fillStyle = "#081208";
    captureCtx.fillRect(0, 0, captureCanvas.width, captureCanvas.height);
    if (!window.gorillaOsOnlyMode && unityCanvas && unityCanvas.width > 0) {
      try { captureCtx.drawImage(unityCanvas, 0, 0, captureCanvas.width, captureCanvas.height); } catch (_) {}
    } else {
      captureCtx.fillStyle = "#33ff33";
      captureCtx.font = "11px monospace";
      captureCtx.fillText(`PLAYER: ${getMyName()}`, 8, 24);
      captureCtx.fillText(`MENU: ${window.currentGorillaActiveMenu || "IN-GAME"}`, 8, 42);
      captureCtx.fillText(`ROOM: ${window.currentPhotonTelemetry?.code || "NONE"}`, 8, 60);
    }
    drawHudOverlayOntoCanvas();
    return new Promise((resolve) => captureCanvas.toBlob(resolve, "image/webp", 0.30));
  }
  function pushIncomingFrame(senderName, blob, meta = {}) {
    if (!senderName || !blob) return;
    const low = senderName.toLowerCase();
    if (!cctvActiveTargets.has(low)) return;
    const prev = cctvLatestFrames.get(low);
    const oldUrl = prev?.blobUrl ? prev.imgData : null;
    const rosterInfo = window.GorillaOnlinePlayers?.get(low) || {};
    cctvLatestFrames.set(low, {
      player: rosterInfo.name || senderName,
      imgData: URL.createObjectURL(blob),
      blobUrl: true,
      menu: meta.menu || rosterInfo.menu || "LIVE",
      room: meta.room || rosterInfo.room || "NONE",
      zone: meta.zone || rosterInfo.zone || "STUMP",
      time: "30FPS"
    });
    window.renderCctvGrid();
    if (oldUrl) setTimeout(() => URL.revokeObjectURL(oldUrl), 150);
  }

  const localBus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("gorilla_os_cctv_bin") : null;
  if (localBus) {
    localBus.onmessage = (ev) => {
      const msg = ev.data || {};
      const myLow = getMyName().toLowerCase();
      if (msg.cmd === "START" && String(msg.target || "").toLowerCase() === myLow) startLocalBusLoop();
      else if (msg.cmd === "FRAME" && msg.blob) pushIncomingFrame(msg.player, msg.blob, msg);
      else if (msg.cmd === "STOP") stopAllBroadcasts();
    };
  }

  async function startLocalBusLoop() {
    if (!localBus || cctvStreamActive) return;
    cctvStreamActive = true;
    while (cctvStreamActive) {
      const t0 = performance.now();
      const blob = await captureWebpBlob();
      if (blob && cctvStreamActive) {
        const t = getTelemetry();
        localBus.postMessage({ cmd: "FRAME", player: getMyName(), blob, menu: t.menu, room: t.room, zone: t.zone });
      }
      await new Promise((r) => setTimeout(r, Math.max(10, 33 - (performance.now() - t0))));
    }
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
        const clientId = `gorillaos_${getMyName().toLowerCase()}_${Math.random().toString(36).slice(2, 8)}`;
        const client = window.mqtt.connect(brokers[idx], { clientId, clean: true, connectTimeout: 3000, reconnectPeriod: 0 });
        mqttClient = client;
        const guard = setTimeout(() => { try { client.end(true); } catch (_) {} idx += 1; tryConnect(); }, 3500);
        client.on("connect", () => {
          clearTimeout(guard); mqttConnected = true;
          const myNames = new Set([getMyName().toLowerCase(), getMyAccount().toLowerCase()]);
          myNames.forEach((n) => client.subscribe(`${MQTT_TOPIC_PREFIX}/ctrl/${n}`));
          cctvSubscribedTopics.forEach((t) => client.subscribe(t));
          if (!settled) { settled = true; resolve(client); }
        });
        client.on("message", (topic, payloadBuf) => {
          if (topic.includes("/ctrl/")) {
            try {
              const msg = JSON.parse(new TextDecoder().decode(payloadBuf));
              if (msg.cmd === "START") startMqttBinaryBroadcast();
              else if (msg.cmd === "STOP") stopAllBroadcasts();
            } catch (_) {}
          } else if (topic.includes("/bin/")) {
            const senderLow = topic.split("/bin/")[1]?.toLowerCase() || "";
            if (senderLow && cctvActiveTargets.has(senderLow)) {
              pushIncomingFrame(senderLow, new Blob([payloadBuf], { type: "image/webp" }));
            }
          }
        });
        client.on("error", () => { clearTimeout(guard); mqttConnected = false; try { client.end(true); } catch (_) {} idx += 1; tryConnect(); });
      }
      tryConnect();
    });
  }
  async function startMqttBinaryBroadcast() {
    const client = await ensureMqttBroker();
    if (!client || !mqttConnected || cctvStreamActive) return;
    cctvStreamActive = true;
    const myLow = getMyName().toLowerCase();
    const frameTopic = `${MQTT_TOPIC_PREFIX}/bin/${myLow}`;
    const startedAt = Date.now();
    while (cctvStreamActive && mqttConnected && Date.now() - startedAt < 120000) {
      const t0 = performance.now();
      const blob = await captureWebpBlob();
      if (blob && cctvStreamActive && mqttConnected) {
        client.publish(frameTopic, new Uint8Array(await blob.arrayBuffer()), { qos: 0 });
      }
      await new Promise((r) => setTimeout(r, Math.max(12, 33 - (performance.now() - t0))));
    }
    stopAllBroadcasts();
  }

  function stopAllBroadcasts() { cctvStreamActive = false; }

  window.renderCctvGrid = function () {
    const grid = document.getElementById("cctv-multi-grid"), phEl = document.getElementById("cctv-placeholder");
    const lbl = document.getElementById("cctv-feed-label");
    const activeKeys = Array.from(cctvActiveTargets);
    if (lbl) lbl.textContent = activeKeys.length ? `● REC // ${activeKeys.length} CAM(S) 30FPS` : "● REC // STANDBY";
    if (!grid) return;

    if (!activeKeys.length) {
      grid.classList.add("gtag-hidden"); grid.innerHTML = ""; cctvCellCache.clear();
      phEl?.classList.remove("gtag-hidden");
      const mi = document.getElementById("cctv-mini-img"), mp = document.getElementById("cctv-mini-placeholder");
      if (mi) { mi.src = ""; mi.classList.add("gtag-hidden"); }
      mp?.classList.remove("gtag-hidden");
      return;
    }

    phEl?.classList.add("gtag-hidden"); grid.classList.remove("gtag-hidden");
    grid.classList.toggle("single-cam", activeKeys.length === 1);

    for (const [key, cached] of cctvCellCache.entries()) {
      if (!cctvActiveTargets.has(key)) { cached.cell.remove(); cctvCellCache.delete(key); }
    }

    activeKeys.forEach((lowKey) => {
      const cam = cctvLatestFrames.get(lowKey);
      const rosterInfo = window.GorillaOnlinePlayers?.get(lowKey) || {};
      const dispName = cam?.player || rosterInfo.name || lowKey.toUpperCase();
      const menuTxt = cam?.menu || rosterInfo.menu || "CONNECTING";
      const roomVal = cam?.room || rosterInfo.room || "NONE";
      const zoneVal = cam?.zone || rosterInfo.zone || "STUMP";
      const roomTxt = roomVal && roomVal !== "HIDDEN" ? `${roomVal} • ${zoneVal}` : "PRIVATE";

      let cached = cctvCellCache.get(lowKey);
      if (!cached) {
        const cell = document.createElement("div"); cell.className = "cctv-grid-cell";
        const img = document.createElement("img"); img.alt = `CAM-${dispName}`;
        const waitEl = document.createElement("div"); waitEl.className = "cctv-placeholder"; waitEl.style.fontSize = "6px";
        const crt = document.createElement("div"); crt.className = "cctv-forced-crt";
        const top = document.createElement("div"); top.className = "cctv-cell-top";
        const nameEl = document.createElement("span");
        const pillEl = document.createElement("span"); pillEl.className = "cctv-menu-pill";
        top.append(nameEl, pillEl);
        const stampEl = document.createElement("div"); stampEl.className = "cctv-hud-stamp";
        cell.append(img, waitEl, crt, top, stampEl);
        grid.appendChild(cell);
        cached = { cell, img, waitEl, nameEl, pillEl, stampEl };
        cctvCellCache.set(lowKey, cached);
      }

      if (cam?.imgData) {
        cached.img.classList.remove("gtag-hidden");
        cached.waitEl.classList.add("gtag-hidden");
        if (cached.img.src !== cam.imgData) cached.img.src = cam.imgData;
      } else {
        cached.img.classList.add("gtag-hidden");
        cached.waitEl.classList.remove("gtag-hidden");
        cached.waitEl.textContent = `DIALING ${dispName.toUpperCase()}...`;
      }
      cached.nameEl.textContent = `CAM-${dispName.toUpperCase()}`;
      cached.pillEl.textContent = menuTxt;
      cached.stampEl.textContent = `${roomTxt} // ${cam?.time || "WAIT"}`;
    });

    const frames = Array.from(cctvLatestFrames.values());
    const latest = frames[frames.length - 1];
    const miniImg = document.getElementById("cctv-mini-img"), miniPh = document.getElementById("cctv-mini-placeholder");
    const miniTitle = document.getElementById("cctv-mini-title"), miniStamp = document.getElementById("cctv-mini-stamp");
    if (miniImg && latest) { miniImg.src = latest.imgData; miniImg.classList.remove("gtag-hidden"); miniPh?.classList.add("gtag-hidden"); }
    if (miniTitle && latest) miniTitle.textContent = `● CCTV // ${latest.player.toUpperCase()} (${latest.menu})`;
    if (miniStamp && latest) miniStamp.textContent = `${latest.room} • ${latest.zone} // ${latest.time}`;
  };
  window.hasActiveCctvTarget = (nameLow) => cctvActiveTargets.has(String(nameLow || "").toLowerCase());
  window.initCctvConnection = () => { ensureMqttBroker(); };
  window.handleCctvRelayPacket = function (body, isMeTarget) {
    if (body.startsWith("[CCTV_REQ|") && body.endsWith("]")) {
      const [, t] = body.slice(10, -1).split("|");
      if (t && isMeTarget(t)) startMqttBinaryBroadcast();
      return true;
    }
    if (body.startsWith("[CCTV_STOP|") && body.endsWith("]")) {
      const t = body.slice(11, -1);
      if (t === "PUBLIC") { stopAllBroadcasts(); window.toggleCctvMiniplayer(false); }
      else if (t && isMeTarget(t)) stopAllBroadcasts();
      return true;
    }
    return false;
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
    if (cctvPublicBroadcast) startMqttBinaryBroadcast();
    else { stopAllBroadcasts(); await window.sendGorillaRelayPacket?.("[CCTV_STOP|PUBLIC]"); }
  };

  async function startSelfPreviewLoop(targetLow) {
    if (cctvSelfLoopActive) return;
    cctvSelfLoopActive = true;
    while (cctvSelfLoopActive && cctvActiveTargets.has(targetLow)) {
      const t0 = performance.now();
      const blob = await captureWebpBlob();
      if (blob && cctvSelfLoopActive) pushIncomingFrame(getMyName(), blob, getTelemetry());
      await new Promise((r) => setTimeout(r, Math.max(10, 33 - (performance.now() - t0))));
    }
    cctvSelfLoopActive = false;
  }

  window.requestCctvStream = async function () {
    const target = window.getSelectedModTarget?.() || document.getElementById("modfeatures-selected-label")?.textContent?.replace("TARGET:", "").trim() || "ALL";
    const unlocked = window.isModPortalUnlocked ? window.isModPortalUnlocked() : localStorage.getItem("gtag_mod_portal_unlocked") === "1";
    if (!unlocked || !target || target.toUpperCase() === "ALL") {
      window.triggerModToast?.("CCTV ERROR", "SELECT A SPECIFIC PLAYER FIRST.");
      return;
    }
    const targetLow = target.toLowerCase();
    const isSelf = targetLow === getMyName().toLowerCase() || targetLow === getMyAccount().toLowerCase();
    cctvActiveTargets.add(targetLow);
    window.renderModFeaturesTargetList?.();
    window.renderCctvGrid();

    if (isSelf) {
      startSelfPreviewLoop(targetLow);
      return;
    }

    localBus?.postMessage({ cmd: "START", target, from: getMyName() });
    const client = await ensureMqttBroker((txt) => {
      const cached = cctvCellCache.get(targetLow);
      if (cached && !cctvLatestFrames.has(targetLow)) cached.waitEl.textContent = txt;
    });
    if (client && mqttConnected) {
      const frameTopic = `${MQTT_TOPIC_PREFIX}/bin/${targetLow}`;
      cctvSubscribedTopics.add(frameTopic);
      client.subscribe(frameTopic);
      client.publish(`${MQTT_TOPIC_PREFIX}/ctrl/${targetLow}`, JSON.stringify({ cmd: "START", from: getMyName() }));
    }
    await window.sendGorillaRelayPacket?.(`[CCTV_REQ|${getMyName()}|${target}]`);
  };

  window.stopCctvStream = async function () {
    cctvSelfLoopActive = false;
    if (mqttClient && mqttConnected) {
      for (const t of cctvActiveTargets) {
        mqttClient.publish(`${MQTT_TOPIC_PREFIX}/ctrl/${t}`, JSON.stringify({ cmd: "STOP" }));
        mqttClient.unsubscribe(`${MQTT_TOPIC_PREFIX}/bin/${t}`);
      }
    }
    cctvSubscribedTopics.clear();
    if (cctvPublicBroadcast) await window.sendGorillaRelayPacket?.("[CCTV_STOP|PUBLIC]");
    for (const t of cctvActiveTargets) {
      localBus?.postMessage({ cmd: "STOP", target: t });
      await window.sendGorillaRelayPacket?.(`[CCTV_STOP|${t}]`);
    }
    cctvActiveTargets.clear();
    cctvLatestFrames.forEach((f) => { if (f.blobUrl) URL.revokeObjectURL(f.blobUrl); });
    cctvLatestFrames.clear();
    cctvPublicBroadcast = false;
    stopAllBroadcasts();
    window.renderCctvGrid();
    window.renderModFeaturesTargetList?.();
    window.toggleCctvMiniplayer(false);
  };

  document.addEventListener("DOMContentLoaded", () => {
    const box = document.getElementById("gtag-cctv-miniplayer"), handle = document.getElementById("cctv-mini-drag");
    if (!box || !handle) return;
    let drag = false, sx = 0, sy = 0, ol = 0, ot = 0;
    handle.addEventListener("mousedown", (e) => { if (e.target.closest("button")) return; drag = true; const r = box.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ol = r.left; ot = r.top; box.style.left = `${ol}px`; box.style.top = `${ot}px`; box.style.right = "auto"; box.style.bottom = "auto"; e.preventDefault(); });
    window.addEventListener("mousemove", (e) => { if (drag) { box.style.left = `${Math.max(0, Math.min(window.innerWidth - 120, ol + e.clientX - sx))}px`; box.style.top = `${Math.max(0, Math.min(window.innerHeight - 60, ot + e.clientY - sy))}px`; } });
    window.addEventListener("mouseup", () => { drag = false; });
  });
})();
