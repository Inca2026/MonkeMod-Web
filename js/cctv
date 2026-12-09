(function initGorillaCctvModule() {
  "use strict";

  const MQTT_TOPIC_PREFIX = "gorillaos/monkemod/cctv/v1";
  let cctvStreamActive = false, cctvPublicBroadcast = false, cctvSelfLoopActive = false;
  const cctvActiveTargets = new Set();
  const cctvLatestFrames = new Map();
  let mqttClient = null, mqttConnected = false;
  const cctvSubscribedTopics = new Set();

  const captureCanvas = document.createElement("canvas");
  captureCanvas.width = 240;
  captureCanvas.height = 135;
  const captureCtx = captureCanvas.getContext("2d", { alpha: false, desynchronized: true });

  function getMyName() { return window.getMyGorillaName?.() || "MONKE"; }
  function getMyAccount() { return window.getAccountUsername?.() || "MONKE"; }
  function getTelemetry() {
    const menu = window.currentGorillaActiveMenu || "IN-GAME";
    if (window.isRoomStatusEnabled && !window.isRoomStatusEnabled()) return { menu, room: "HIDDEN", zone: "HIDDEN" };
    return { menu, room: window.currentPhotonTelemetry?.code || "NONE", zone: window.currentPhotonTelemetry?.zone || "STUMP" };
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
    return new Promise((resolve) => captureCanvas.toBlob(resolve, "image/webp", 0.30));
  }

  function pushIncomingFrame(senderName, blob, meta = {}) {
    if (!senderName || !blob) return;
    const low = senderName.toLowerCase();
    if (!cctvActiveTargets.has(low)) return;
    const prev = cctvLatestFrames.get(low);
    if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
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

  function stopAllBroadcasts() {
    cctvStreamActive = false;
  }

  window.renderCctvGrid = function () {
    const grid = document.getElementById("cctv-multi-grid"), phEl = document.getElementById("cctv-placeholder");
    const lbl = document.getElementById("cctv-feed-label");
    const entries = Array.from(cctvLatestFrames.values());
    if (lbl) lbl.textContent = entries.length ? `● REC // ${entries.length} CAM(S) 30FPS` : "● REC // STANDBY";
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

  window.requestCctvStream = async function () {
    const target = window.getSelectedModTarget?.() || "ALL";
    if (!window.isModPortalUnlocked?.() || !target || target === "ALL") {
      window.triggerModToast?.("CCTV ERROR", "SELECT A SPECIFIC PLAYER FIRST.");
      return;
    }
    const targetLow = target.toLowerCase();
    const isSelf = targetLow === getMyName().toLowerCase() || targetLow === getMyAccount().toLowerCase();
    cctvActiveTargets.add(targetLow);
    window.renderModFeaturesTargetList?.();

    if (isSelf) {
      if (cctvSelfLoopActive) return;
      cctvSelfLoopActive = true;
      while (cctvSelfLoopActive && cctvActiveTargets.has(targetLow)) {
        const t0 = performance.now();
        const blob = await captureWebpBlob();
        if (blob && cctvSelfLoopActive) pushIncomingFrame(getMyName(), blob, getTelemetry());
        await new Promise((r) => setTimeout(r, Math.max(10, 33 - (performance.now() - t0))));
      }
      cctvSelfLoopActive = false;
      return;
    }

    const ph = document.getElementById("cctv-placeholder");
    const setStatus = (txt) => { if (ph && !cctvLatestFrames.size) { ph.textContent = txt; ph.classList.remove("gtag-hidden"); } };
    setStatus(`DIALING ${target.toUpperCase()}...`);
    localBus?.postMessage({ cmd: "START", target, from: getMyName() });

    const client = await ensureMqttBroker(setStatus);
    if (!client || !mqttConnected) {
      setStatus("MQTT BLOCKED BY SCHOOL WIFI // LOCAL BUS ONLY");
      return;
    }
    setStatus(`BROKER CONNECTED! WAITING FOR ${target.toUpperCase()}...`);
    const frameTopic = `${MQTT_TOPIC_PREFIX}/bin/${targetLow}`;
    cctvSubscribedTopics.add(frameTopic);
    client.subscribe(frameTopic);
    client.publish(`${MQTT_TOPIC_PREFIX}/ctrl/${targetLow}`, JSON.stringify({ cmd: "START", from: getMyName() }));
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
