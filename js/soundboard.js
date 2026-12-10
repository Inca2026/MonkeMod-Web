(function initGorillaModsAndSoundboard() {
  "use strict";

  const DEFAULT_MODS = {
    fov: 1.0, contrast: 100, sat: 100, bright: 100, gameVol: 100, menuVol: 100,
    leaderboard: true, termsfx: true, nightvision: false, lavavision: false,
    blueprint: false, crt: false, crosshair: false, fps: false,
    sessionclock: false, keystrokes: false, speedlines: false, rainbow: false,
    deepfried: false, invert: false, retro: false, vignette: false,
    cinematic: false, mirrorview: false, rgbcrosshair: false, goldenui: false,
    chatnotify: false, vhsglitch: false, ultrafov: false, stumpbeacon: false,
    rgbhud: false, vipreticle: false, autohop: false, matrixrain: false
  };

  const MOD_LABELS = {
    leaderboard: "LEADERBOARD", termsfx: "TERMINAL SFX", nightvision: "NIGHT VISION",
    lavavision: "LAVA VISION", blueprint: "BLUEPRINT WIRE", crt: "CRT SCANLINES",
    crosshair: "CROSSHAIR", fps: "FPS COUNTER", sessionclock: "SESSION CLOCK",
    keystrokes: "KEYSTROKE HUD", speedlines: "SPEED LINES", rainbow: "RGB MONKE",
    deepfried: "DEEP FRIED", invert: "X-RAY INVERT", retro: "GAMEBOY MODE",
    vignette: "TUNNEL VISION", cinematic: "CINEMATIC BARS", mirrorview: "MIRROR WORLD",
    rgbcrosshair: "RGB RETICLE", goldenui: "GOLD TERMINAL", chatnotify: "CHAT PING SFX",
    vhsglitch: "VHS TRACKING", ultrafov: "QUAKE PRO FOV", stumpbeacon: "ONLINE RADAR PING",
    rgbhud: "RAINBOW HUD BORDERS", vipreticle: "DIAMOND RETICLE",
    autohop: "SPACEBAR AUTO-HOP", matrixrain: "MATRIX TINT OVERLAY"
  };

  let savedMods = {};
  try { savedMods = JSON.parse(localStorage.getItem("gtag_mod_config") || "{}") || {}; }
  catch (_) { savedMods = {}; }
  window.gtagMods = { ...DEFAULT_MODS, ...savedMods };
  let flashTimer = null;

  window.triggerCodFlashbang = function (intensity = 1.0) {
    const layer = document.getElementById("gtag-flashbang-layer");
    const burnImg = document.getElementById("gtag-flashbang-afterimage");
    const canvas = document.getElementById("unity-canvas");
    if (!layer) return;

    if (burnImg && canvas && canvas.width > 0) {
      try { burnImg.src = canvas.toDataURL("image/jpeg", 0.45); burnImg.style.display = "block"; }
      catch (_) { burnImg.style.display = "none"; }
    }

    layer.classList.remove("gtag-hidden", "flash-fading");
    layer.style.opacity = String(Math.min(1, Math.max(0.4, intensity)));
    if (burnImg) burnImg.style.opacity = "0.65";

    const ctx = getAudioContext();
    if (ctx) {
      const now = ctx.currentTime;
      const master = Math.max(0.15, Math.min(1, Number(window.gtagMods?.menuVol ?? 100) / 100));
      const pop = ctx.createOscillator(), popGain = ctx.createGain();
      pop.type = "triangle";
      pop.frequency.setValueAtTime(160, now);
      pop.frequency.exponentialRampToValueAtTime(32, now + 0.22);
      popGain.gain.setValueAtTime(0.55 * master, now);
      popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      pop.connect(popGain); popGain.connect(ctx.destination);
      pop.start(now); pop.stop(now + 0.25);

      const ring = ctx.createOscillator(), ringGain = ctx.createGain();
      ring.type = "sine";
      ring.frequency.setValueAtTime(3150, now);
      ring.frequency.linearRampToValueAtTime(2880, now + 4.4);
      ringGain.gain.setValueAtTime(0.001, now);
      ringGain.gain.linearRampToValueAtTime(0.28 * master, now + 0.08);
      ringGain.gain.setValueAtTime(0.26 * master, now + 1.4);
      ringGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.5);
      ring.connect(ringGain); ringGain.connect(ctx.destination);
      ring.start(now); ring.stop(now + 4.6);
    }

    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      layer.classList.add("flash-fading");
      layer.style.opacity = "0";
      if (burnImg) burnImg.style.opacity = "0";
      setTimeout(() => {
        layer.classList.add("gtag-hidden");
        layer.classList.remove("flash-fading");
      }, 2800);
    }, 1500);
  };

  const INJECTOR_STORAGE_KEY = "gtag_uploaded_mods_v2";
  let uploadedMods = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(INJECTOR_STORAGE_KEY) || "[]");
    uploadedMods = Array.isArray(parsed) ? parsed : [];
  } catch (_) { uploadedMods = []; }

  let customCanvasFilterOverride = "";
  const activeModCleanups = new Map();

  function saveUploadedMods() {
    try { localStorage.setItem(INJECTOR_STORAGE_KEY, JSON.stringify(uploadedMods)); }
    catch (_) { logInjector("STORAGE FULL — ACTIVE FOR CURRENT SESSION ONLY."); }
  }

  function logInjector(msg) {
    const box = document.getElementById("injector-console-log");
    if (!box) return;
    const line = document.createElement("div");
    line.textContent = `> ${msg}`;
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  }
  function buildModSandboxApi(modId, modName) {
    const cleanupFns = [];
    activeModCleanups.set(modId, cleanupFns);
    return {
      modId, modName,
      log: (text) => logInjector(`[${modName}] ${text}`),
      toast: (title, body) => window.triggerModToast?.(title || modName, body || ""),
      playSound: (snd) => window.playMonkeSound?.(snd),
      flashbang: (lvl) => window.triggerCodFlashbang?.(lvl),
      setCanvasFilter: (cssFilter) => { customCanvasFilterOverride = cssFilter || ""; window.syncModUI?.(); },
      onCleanup: (fn) => { if (typeof fn === "function") cleanupFns.push(fn); }
    };
  }

  function cleanupModRuntime(modId) {
    document.getElementById(`zip-mod-frame-${modId}`)?.remove();
    (activeModCleanups.get(modId) || []).forEach((fn) => { try { fn(); } catch (_) {} });
    activeModCleanups.delete(modId);
    customCanvasFilterOverride = "";
  }

  function resolveMimeType(filePath) {
    const ext = (filePath.split(".").pop() || "").toLowerCase();
    const map = {
      html: "text/html", css: "text/css", js: "application/javascript",
      json: "application/json", png: "image/png", jpg: "image/jpeg",
      jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml",
      wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg"
    };
    return map[ext] || "application/octet-stream";
  }

  async function executeUploadedMod(mod, silent = false) {
    cleanupModRuntime(mod.id);
    const api = buildModSandboxApi(mod.id, mod.name);
    if (mod.ext === "zip" && mod.files && typeof mod.files === "object") {
      const entries = Object.keys(mod.files);
      const htmlKey = entries.find((k) => /(^|\/)index\.html$/i.test(k))
        || entries.find((k) => /\.html?$/i.test(k));
      if (!htmlKey) { logInjector(`ZIP ERROR: "${mod.name}" HAS NO index.html.`); return false; }

      const blobUrls = [];
      const assetMap = new Map();
      for (const path of entries) {
        if (path === htmlKey) continue;
        const bin = atob(mod.files[path]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: resolveMimeType(path) }));
        blobUrls.push(url);
        assetMap.set(path.replace(/^\.?\//, ""), url);
        assetMap.set(path.split("/").pop(), url);
      }

      let htmlText = decodeURIComponent(escape(atob(mod.files[htmlKey])));
      assetMap.forEach((blobUrl, relName) => {
        const escaped = relName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        htmlText = htmlText.replace(new RegExp(`(["'(])(?:\\.\\/)?${escaped}(["')])`, "g"), `$1${blobUrl}$2`);
      });

      const layer = document.getElementById("gtag-zip-mod-layer");
      if (layer) {
        const frame = document.createElement("iframe");
        frame.id = `zip-mod-frame-${mod.id}`;
        frame.className = "zip-mod-overlay-frame";
        frame.sandbox = "allow-scripts allow-same-origin";
        frame.srcdoc = htmlText;
        layer.appendChild(frame);
      }
      api.onCleanup(() => blobUrls.forEach((u) => URL.revokeObjectURL(u)));
      if (!silent) logInjector(`INJECTED .ZIP PACKAGE: ${mod.name}`);
      return true;
    }

    if (mod.ext === "js") {
      try {
        new Function("GorillaMod", mod.code || "")(api);
        if (!silent) logInjector(`INJECTED SCRIPT: ${mod.name}`);
        return true;
      } catch (err) {
        logInjector(`ERROR IN ${mod.name}: ${err.message}`);
        return false;
      }
    }
    return false;
  }

  async function handleModFileUpload(fileList) {
    for (const file of Array.from(fileList || [])) {
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (ext === "zip") {
        if (!window.JSZip) {
          logInjector("ERROR: JSZIP NOT LOADED.");
          window.triggerModToast?.("INJECTOR ERROR", "JSZIP NOT LOADED.");
          continue;
        }
        try {
          const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
          const fileMap = {};
          for (const [relPath, zipObj] of Object.entries(zip.files)) {
            if (!zipObj.dir) fileMap[relPath] = await zipObj.async("base64");
          }
          const modObj = {
            id: `mod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name, ext: "zip", files: fileMap, enabled: true
          };
          uploadedMods.push(modObj);
          await executeUploadedMod(modObj);
        } catch (err) { logInjector(`ZIP PARSE ERROR (${file.name}): ${err.message}`); }
      } else if (ext === "js") {
        const modObj = {
          id: `mod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name, ext: "js", code: await file.text(), enabled: true
        };
        uploadedMods.push(modObj);
        await executeUploadedMod(modObj);
      } else logInjector(`UNSUPPORTED FILE: ${file.name}`);
    }
    saveUploadedMods();
    window.renderInjectorModList();
  }
  window.renderInjectorModList = function () {
    const list = document.getElementById("injector-mod-list");
    const pill = document.getElementById("injector-status-pill");
    if (pill) pill.textContent = `${uploadedMods.filter((m) => m.enabled).length} ACTIVE / ${uploadedMods.length} LOADED`;
    if (!list) return;
    list.innerHTML = "";
    if (!uploadedMods.length) {
      list.innerHTML = `<div class="injector-empty-hint">NO CUSTOM MODS UPLOADED YET</div>`;
      return;
    }
    uploadedMods.forEach((mod) => {
      const card = document.createElement("div");
      card.className = `injector-mod-card ${mod.enabled ? "injected" : ""}`;
      card.innerHTML = `<div><div class="injector-mod-title">${mod.name} <span class="injector-mod-ext">[.${mod.ext.toUpperCase()}]</span></div><div class="injector-mod-sub">${mod.enabled ? "ACTIVE" : "DISABLED"}</div></div>`;
      const actions = document.createElement("div");
      actions.className = "injector-mod-actions";
      const toggleBtn = document.createElement("button");
      toggleBtn.className = `gtag-btn ${mod.enabled ? "active" : ""}`;
      toggleBtn.style.cssText = "font-size:6px;padding:4px 6px;";
      toggleBtn.textContent = mod.enabled ? "ON" : "OFF";
      toggleBtn.onclick = async () => {
        mod.enabled = !mod.enabled;
        if (mod.enabled) await executeUploadedMod(mod);
        else cleanupModRuntime(mod.id);
        saveUploadedMods();
        window.renderInjectorModList();
      };
      const delBtn = document.createElement("button");
      delBtn.className = "gtag-btn modfeat-tab-btn";
      delBtn.style.cssText = "font-size:6px;padding:4px 6px;";
      delBtn.textContent = "✕";
      delBtn.onclick = () => {
        cleanupModRuntime(mod.id);
        uploadedMods = uploadedMods.filter((m) => m.id !== mod.id);
        saveUploadedMods();
        window.renderInjectorModList();
      };
      actions.append(toggleBtn, delBtn);
      card.appendChild(actions);
      list.appendChild(card);
    });
  };

  window.ejectAllCustomMods = function () {
    uploadedMods.forEach((m) => { cleanupModRuntime(m.id); m.enabled = false; });
    saveUploadedMods();
    window.renderInjectorModList();
    logInjector("EJECTED ALL CUSTOM MODS.");
  };

  window.downloadSampleModTemplate = async function () {
    if (!window.JSZip) return;
    const zip = new window.JSZip();
    zip.file("index.html", `<!DOCTYPE html><html><body style="margin:0;background:transparent;color:#00ff88;font-family:monospace;"><div style="position:fixed;bottom:14px;right:14px;padding:8px 12px;background:rgba(0,20,10,0.85);border:2px solid #00ff88;border-radius:8px;">CUSTOM .ZIP MOD ACTIVE</div></body></html>`);
    const blob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "gorilla-os-mod-template.zip";
    a.click();
  };

  let sharedAudioCtx = null;
  function getAudioContext() {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        window.__isGorillaOsAudio = true;
        sharedAudioCtx = new Ctx();
        window.__isGorillaOsAudio = false;
      }
    }
    if (sharedAudioCtx?.state === "suspended") sharedAudioCtx.resume().catch(() => {});
    return sharedAudioCtx;
  }

  function playTone(ctx, { type = "sine", freq = 440, endFreq = null, start = 0, duration = 0.12, gain = 0.25 }) {
    const masterGain = Math.max(0, Math.min(1, Number(window.gtagMods?.menuVol ?? 100) / 100));
    if (!ctx || masterGain <= 0) return;
    const now = ctx.currentTime + start, osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    const peak = Math.max(0.0001, gain * masterGain);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peak, now + Math.min(0.015, duration * 0.2));
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  window.playEquippedStinger = function () {
    const key = window.getEquippedStinger?.();
    if (key) window.playMonkeSound?.(key);
  };

  window.playTerminalSfx = function (type = "click") {
    if (!window.gtagMods?.termsfx) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    if (type === "open") playTone(ctx, { type: "square", freq: 360, endFreq: 720, duration: 0.09, gain: 0.14 });
    else if (type === "close") playTone(ctx, { type: "square", freq: 620, endFreq: 280, duration: 0.09, gain: 0.14 });
    else if (type === "tab") playTone(ctx, { type: "triangle", freq: 520, endFreq: 660, duration: 0.06, gain: 0.12 });
    else if (type === "error") playTone(ctx, { type: "sawtooth", freq: 190, endFreq: 110, duration: 0.18, gain: 0.18 });
    else playTone(ctx, { type: "square", freq: 480, duration: 0.045, gain: 0.1 });
  };
  window.playMonkeSound = function (soundName) {
    if (soundName === "flashbang") { window.triggerCodFlashbang?.(1.0); return; }
    const ctx = getAudioContext();
    if (!ctx) return;
    const map = {
      tag: () => { playTone(ctx, { type: "triangle", freq: 240, endFreq: 55, duration: 0.11, gain: 0.42 }); playTone(ctx, { type: "square", freq: 920, endFreq: 210, duration: 0.06, gain: 0.24 }); },
      roundstart: () => [440, 554, 659].forEach((f, i) => playTone(ctx, { type: "square", freq: f, start: i * 0.13, duration: 0.14, gain: 0.24 })),
      monke: () => { playTone(ctx, { type: "triangle", freq: 310, endFreq: 540, duration: 0.13, gain: 0.28 }); playTone(ctx, { type: "sawtooth", freq: 640, endFreq: 260, start: 0.16, duration: 0.22, gain: 0.25 }); },
      lava: () => playTone(ctx, { type: "sawtooth", freq: 680, endFreq: 340, duration: 0.22, gain: 0.26 }),
      computer: () => { playTone(ctx, { type: "square", freq: 1046, duration: 0.06, gain: 0.18 }); playTone(ctx, { type: "square", freq: 1318, start: 0.07, duration: 0.08, gain: 0.18 }); },
      win: () => [523, 659, 784, 1046].forEach((n, i) => playTone(ctx, { type: "triangle", freq: n, start: i * 0.1, duration: 0.18, gain: 0.24 })),
      banshee: () => { playTone(ctx, { type: "sawtooth", freq: 980, endFreq: 1480, duration: 0.22, gain: 0.3 }); playTone(ctx, { type: "sawtooth", freq: 1480, endFreq: 420, start: 0.22, duration: 0.42, gain: 0.28 }); },
      airhorn: () => [370, 466, 554].forEach((c) => playTone(ctx, { type: "sawtooth", freq: c, duration: 0.35, gain: 0.2 })),
      shinyrock: () => [1174, 1567, 2093, 2637].forEach((c, i) => playTone(ctx, { type: "sine", freq: c, start: i * 0.07, duration: 0.3, gain: 0.2 })),
      chime_coin: () => { playTone(ctx, { type: "square", freq: 988, duration: 0.07, gain: 0.18 }); playTone(ctx, { type: "square", freq: 1319, start: 0.07, duration: 0.18, gain: 0.18 }); },
      chime_sonar: () => playTone(ctx, { type: "sine", freq: 1480, endFreq: 1440, duration: 0.36, gain: 0.2 }),
      chime_chord: () => [440, 554, 659, 880].forEach((f) => playTone(ctx, { type: "triangle", freq: f, duration: 0.28, gain: 0.12 })),
      chime_laser: () => playTone(ctx, { type: "sawtooth", freq: 1200, endFreq: 180, duration: 0.16, gain: 0.2 }),
      chime_bell: () => playTone(ctx, { type: "sine", freq: 1760, endFreq: 1750, duration: 0.4, gain: 0.2 }),
      chime_drop: () => playTone(ctx, { type: "sine", freq: 150, endFreq: 38, duration: 0.35, gain: 0.35 }),
      chime_fanfare: () => [523, 659, 784, 1046, 1319].forEach((f, i) => playTone(ctx, { type: "square", freq: f, start: i * 0.07, duration: 0.16, gain: 0.16 })),
      sfx_arcade: () => [587, 880, 1175].forEach((f, i) => playTone(ctx, { type: "square", freq: f, start: i * 0.06, duration: 0.1, gain: 0.2 })),
      sfx_bass: () => playTone(ctx, { type: "triangle", freq: 110, endFreq: 42, duration: 0.42, gain: 0.38 }),
      sfx_sonar: () => [1320, 1320].forEach((f, i) => playTone(ctx, { type: "sine", freq: f, start: i * 0.22, duration: 0.18, gain: 0.2 })),
      sfx_crystal: () => [1568, 2093, 2637].forEach((f, i) => playTone(ctx, { type: "sine", freq: f, start: i * 0.08, duration: 0.25, gain: 0.18 }))
    };
    (map[soundName] || (() => playTone(ctx, { type: "sine", freq: 520, duration: 0.1, gain: 0.18 })))();
  };

  let toastTimeout = null;
  window.triggerModToast = function (title, body) {
    const toast = document.getElementById("gtag-toast");
    const titleEl = document.getElementById("gtag-toast-title");
    const bodyEl = document.getElementById("gtag-toast-body");
    if (!toast || !titleEl || !bodyEl) return;
    titleEl.textContent = title || "GORILLA OS";
    bodyEl.textContent = body || "";
    toast.classList.remove("gtag-hidden");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.add("gtag-hidden"), 3500);
  };

  let rgbHue = 0, spaceHeld = false, wasdCount = 0;
  function updateReticleFx() {
    const ch = document.getElementById("gtag-crosshair");
    if (!ch) return;
    const fx = window.getEquippedReticleFx?.() || "";
    const pulse = (fx === "rfx_pulse" || fx === "rfx_dual") && spaceHeld ? 1.45 : 1;
    const move = (fx === "rfx_move" || fx === "rfx_dual") && wasdCount > 0 ? 1.25 : 1;
    ch.style.transform = `translate(-50%, -50%) scale(${(pulse * move).toFixed(2)})`;
    ch.style.mixBlendMode = fx === "rfx_invert" ? "difference" : "";
  }

  window.syncModUI = function () {
    const m = window.gtagMods;
    const crtMode = window.getCrtOverlayMode?.() || "animated";
    m.crt = crtMode !== "off";

    Object.keys(MOD_LABELS).forEach((key) => {
      const btn = document.getElementById(`mod-${key}`);
      if (btn) {
        const isOn = Boolean(m[key]);
        btn.textContent = `${MOD_LABELS[key]}: ${isOn ? "ON" : "OFF"}`;
        btn.classList.toggle("active", isOn);
      }
    });

    [["fov", "slider-fov", "val-fov", (v) => `${Number(v).toFixed(2)}x`],
      ["contrast", "slider-contrast", "val-contrast", (v) => `${v}%`],
      ["sat", "slider-sat", "val-sat", (v) => `${v}%`],
      ["bright", "slider-bright", "val-bright", (v) => `${v}%`],
      ["gameVol", "slider-gamevol", "val-gamevol", (v) => `${v}%`],
      ["menuVol", "slider-menuvol", "val-menuvol", (v) => `${v}%`]
    ].forEach(([k, sId, vId, fmt]) => {
      const s = document.getElementById(sId), l = document.getElementById(vId);
      if (s) s.value = m[k];
      if (l) l.textContent = fmt(m[k]);
    });

    const unityVol = Math.max(0, Math.min(1, Number(m.gameVol ?? 100) / 100));
    (window.__unityGainNodes || []).forEach(({ ctx, masterGain }) => {
      try { masterGain.gain.setValueAtTime(unityVol, ctx.currentTime); } catch (_) {}
    });
    document.querySelectorAll("audio, video").forEach((el) => {
      el.volume = unityVol;
      el.muted = unityVol === 0;
    });

    document.getElementById("gtag-leaderboard")?.classList.toggle("gtag-hidden", !m.leaderboard);
    document.getElementById("gtag-vignette")?.classList.toggle("gtag-hidden", !m.vignette);
    document.getElementById("gtag-speedlines")?.classList.toggle("gtag-hidden", !m.speedlines);
    document.getElementById("gtag-cinematic")?.classList.toggle("gtag-hidden", !m.cinematic);
    document.getElementById("gtag-keystrokes")?.classList.toggle("gtag-hidden", !m.keystrokes);
    window.applyUiPrefs?.();

    const ch = document.getElementById("gtag-crosshair");
    if (ch) {
      ch.classList.toggle("gtag-hidden", !(m.crosshair || m.rgbcrosshair || m.vipreticle));
      if (m.vipreticle) ch.textContent = "◆";
    }
    updateReticleFx();
    document.querySelector(".gtag-terminal")?.classList.toggle("golden-theme", Boolean(m.goldenui));

    const canvas = document.getElementById("unity-canvas");
    if (canvas) {
      const filters = [`contrast(${m.contrast}%)`, `saturate(${m.sat}%)`, `brightness(${m.bright}%)`];
      if (m.nightvision) filters.push("brightness(155%)", "contrast(135%)", "sepia(100%)", "hue-rotate(70deg)", "saturate(260%)");
      if (m.lavavision) filters.push("sepia(100%)", "hue-rotate(-35deg)", "saturate(340%)", "contrast(130%)");
      if (m.blueprint) filters.push("invert(92%)", "sepia(100%)", "hue-rotate(175deg)", "saturate(320%)");
      if (m.matrixrain) filters.push("sepia(90%)", "hue-rotate(85deg)", "saturate(280%)", "contrast(125%)");
      if (m.deepfried) filters.push("contrast(230%)", "saturate(380%)", "brightness(115%)");
      if (m.invert) filters.push("invert(100%)");
      if (m.retro) filters.push("grayscale(100%)", "sepia(100%)", "hue-rotate(48deg)", "contrast(155%)");
      if (m.rainbow) filters.push(`hue-rotate(${rgbHue}deg)`);
      if (customCanvasFilterOverride) filters.push(customCanvasFilterOverride);
      canvas.style.filter = filters.join(" ");
      const baseScale = m.ultrafov ? Math.max(1.3, Number(m.fov)) : Number(m.fov);
      canvas.style.transform = `translateX(${m.vhsglitch ? (Math.random() - 0.5) * 4 : 0}px) scale(${m.mirrorview ? -baseScale : baseScale}, ${baseScale})`;
    }
  };
  window.updateSliderMod = function (key, value) { window.gtagMods[key] = Number(value); window.syncModUI(); };
  window.toggleMod = function (key) {
    if (!(key in window.gtagMods)) return;
    if (key === "crt") {
      const cur = window.getCrtOverlayMode?.() || "animated";
      window.updateCrtModeSetting?.(cur === "off" ? "animated" : "off");
      return;
    }
    window.gtagMods[key] = !window.gtagMods[key];
    window.playTerminalSfx("click");
    window.syncModUI();
  };
  window.saveModConfig = function () {
    localStorage.setItem("gtag_mod_config", JSON.stringify(window.gtagMods));
    window.playTerminalSfx("open");
    window.triggerModToast("CONFIG SAVED", "MOD SETTINGS SAVED.");
  };
  window.resetAllMods = function () {
    window.gtagMods = { ...DEFAULT_MODS };
    localStorage.removeItem("gtag_mod_config");
    window.playTerminalSfx("close");
    window.syncModUI();
  };
  window.clearUnityCosmetics = function () {
    window.playTerminalSfx("click");
    window.triggerModToast("COSMETIC RESET", "CLEARED LOCAL OVERLAY.");
  };

  window.addEventListener("gorilla:tagevent", (ev) => {
    if (ev.detail?.kind === "tagged_other" || ev.detail?.kind === "room") {
      window.playEquippedStinger?.();
    }
  });

  window.addEventListener("keydown", (e) => {
    const k = (e.key || "").toUpperCase();
    if (["W", "A", "S", "D"].includes(k)) {
      document.querySelector(`.gtag-key-cap[data-key="${k}"]`)?.classList.add("pressed");
      wasdCount = document.querySelectorAll(".gtag-key-cap.pressed").length;
      updateReticleFx();
    }
    if (e.code === "Space" && e.isTrusted) { spaceHeld = true; updateReticleFx(); }
  }, true);

  window.addEventListener("keyup", (e) => {
    const k = (e.key || "").toUpperCase();
    if (["W", "A", "S", "D"].includes(k)) {
      document.querySelector(`.gtag-key-cap[data-key="${k}"]`)?.classList.remove("pressed");
      wasdCount = document.querySelectorAll(".gtag-key-cap.pressed").length;
      updateReticleFx();
    }
    if (e.code === "Space" && e.isTrusted) { spaceHeld = false; updateReticleFx(); }
  }, true);

  setInterval(() => {
    if (!window.gtagMods?.autohop || !spaceHeld) return;
    const overlay = document.getElementById("gtag-overlay");
    if (overlay && !overlay.classList.contains("gtag-hidden")) return;
    const target = document.getElementById("unity-canvas") || document;
    target.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", keyCode: 32, bubbles: true }));
    setTimeout(() => target.dispatchEvent(new KeyboardEvent("keyup", { key: " ", code: "Space", keyCode: 32, bubbles: true })), 35);
  }, 95);

  function animationTick() {
    const m = window.gtagMods;
    if (m.rainbow || m.rgbcrosshair || m.rgbhud || m.vhsglitch) {
      rgbHue = (rgbHue + 3) % 360;
      const rgbColor = `hsl(${rgbHue}, 100%, 55%)`;
      if (m.rgbcrosshair) {
        const ch = document.getElementById("gtag-crosshair");
        if (ch) { ch.style.color = rgbColor; ch.style.textShadow = `0 0 8px ${rgbColor}`; }
      }
      if (m.rgbhud) {
        ["gtag-leaderboard", "gtag-hud-hint", "gtag-stats-hud"].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.style.borderColor = rgbColor;
        });
      }
      if (m.rainbow || m.vhsglitch) window.syncModUI();
    }
    requestAnimationFrame(animationTick);
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const fileInput = document.getElementById("injector-file-input");
    const dropzone = document.getElementById("injector-dropzone");
    fileInput?.addEventListener("change", async (e) => {
      await handleModFileUpload(e.target.files);
      fileInput.value = "";
    });
    dropzone?.addEventListener("dragover", (e) => { e.preventDefault(); });
    dropzone?.addEventListener("drop", async (e) => {
      e.preventDefault();
      await handleModFileUpload(e.dataTransfer?.files);
    });
    for (const mod of uploadedMods) { if (mod.enabled) await executeUploadedMod(mod, true); }
    window.renderInjectorModList();
    window.syncModUI();
    requestAnimationFrame(animationTick);
  });
})();
