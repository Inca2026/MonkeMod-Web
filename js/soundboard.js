(function initGorillaModsAndSoundboard() {
  "use strict";

  const DEFAULT_MODS = {
    fov: 1.0, contrast: 100, sat: 100, bright: 100, gameVol: 100, menuVol: 100,
    leaderboard: true, termsfx: true, nightvision: false, lavavision: false,
    blueprint: false, crt: false, crosshair: false, fps: false, sessionclock: false,
    keystrokes: false, speedlines: false, rainbow: false, deepfried: false,
    invert: false, retro: false, vignette: false, cinematic: false, mirrorview: false,
    rgbcrosshair: false, goldenui: false, chatnotify: false, vhsglitch: false,
    ultrafov: false, stumpbeacon: false, rgbhud: false, vipreticle: false,
    autohop: false, matrixrain: false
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
  try { savedMods = JSON.parse(localStorage.getItem("gtag_mod_config") || "{}") || {}; } catch (_) {}
  window.gtagMods = { ...DEFAULT_MODS, ...savedMods };

  // === CALL OF DUTY FLASHBANG MOD ===
  let flashTimer = null;
  window.triggerCodFlashbang = function (intensity = 1.0) {
    const layer = document.getElementById("gtag-flashbang-layer");
    const burnImg = document.getElementById("gtag-flashbang-afterimage");
    const canvas = document.getElementById("unity-canvas");
    if (!layer) return;

    if (burnImg && canvas && canvas.width > 0) {
      try { burnImg.src = canvas.toDataURL("image/jpeg", 0.45); burnImg.style.display = "block"; } catch (_) { burnImg.style.display = "none"; }
    }

    layer.classList.remove("gtag-hidden", "flash-fading");
    layer.style.opacity = String(Math.min(1, Math.max(0.4, intensity)));
    if (burnImg) burnImg.style.opacity = "0.65";

    const ctx = getAudioContext();
    if (ctx) {
      const now = ctx.currentTime;
      const master = Math.max(0.15, Math.min(1, Number(window.gtagMods?.menuVol ?? 100) / 100));
      const pop = ctx.createOscillator(), popGain = ctx.createGain();
      pop.type = "triangle"; pop.frequency.setValueAtTime(160, now); pop.frequency.exponentialRampToValueAtTime(32, now + 0.22);
      popGain.gain.setValueAtTime(0.55 * master, now); popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      pop.connect(popGain); popGain.connect(ctx.destination); pop.start(now); pop.stop(now + 0.25);

      const ring = ctx.createOscillator(), ringGain = ctx.createGain();
      ring.type = "sine"; ring.frequency.setValueAtTime(3150, now); ring.frequency.linearRampToValueAtTime(2880, now + 4.4);
      ringGain.gain.setValueAtTime(0.001, now);
      ringGain.gain.linearRampToValueAtTime(0.28 * master, now + 0.08);
      ringGain.gain.setValueAtTime(0.26 * master, now + 1.4);
      ringGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.5);
      ring.connect(ringGain); ringGain.connect(ctx.destination); ring.start(now); ring.stop(now + 4.6);
    }

    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      layer.classList.add("flash-fading");
      layer.style.opacity = "0";
      if (burnImg) burnImg.style.opacity = "0";
      setTimeout(() => { layer.classList.add("gtag-hidden"); layer.classList.remove("flash-fading"); }, 2800);
    }, 1500);
  };
  const INJECTOR_STORAGE_KEY = "gtag_uploaded_mods_v2";
  let uploadedMods = [];
  try { uploadedMods = JSON.parse(localStorage.getItem(INJECTOR_STORAGE_KEY) || "[]") || []; } catch (_) {}
  let customCanvasFilterOverride = "";
  const activeModCleanups = new Map();

  function saveUploadedMods() {
    try { localStorage.setItem(INJECTOR_STORAGE_KEY, JSON.stringify(uploadedMods)); } catch (_) { logInjector("STORAGE FULL."); }
  }
  function logInjector(msg) {
    const box = document.getElementById("injector-console-log");
    if (!box) return;
    const line = document.createElement("div"); line.textContent = `> ${msg}`; box.appendChild(line); box.scrollTop = box.scrollHeight;
  }
  function cleanupModRuntime(modId) {
    document.getElementById(`zip-mod-frame-${modId}`)?.remove();
    (activeModCleanups.get(modId) || []).forEach((fn) => { try { fn(); } catch (_) {} });
    activeModCleanups.delete(modId); customCanvasFilterOverride = "";
  }
  async function executeUploadedMod(mod, silent = false) {
    cleanupModRuntime(mod.id);
    const cleanupFns = []; activeModCleanups.set(mod.id, cleanupFns);
    const api = {
      modId: mod.id, modName: mod.name, log: (t) => logInjector(`[${mod.name}] ${t}`),
      toast: (t, b) => window.triggerModToast?.(t || mod.name, b || ""), playSound: (s) => window.playMonkeSound?.(s),
      flashbang: (lvl) => window.triggerCodFlashbang?.(lvl),
      setCanvasFilter: (f) => { customCanvasFilterOverride = f || ""; window.syncModUI?.(); },
      onCleanup: (fn) => { if (typeof fn === "function") cleanupFns.push(fn); }
    };
    if (mod.ext === "zip" && mod.files) {
      const entries = Object.keys(mod.files);
      const htmlKey = entries.find((k) => /(^|\/)index\.html$/i.test(k)) || entries.find((k) => /\.html?$/i.test(k));
      if (!htmlKey) { logInjector(`ZIP ERROR: "${mod.name}" HAS NO index.html.`); return false; }
      const blobUrls = [], assetMap = new Map();
      for (const path of entries) {
        if (path === htmlKey) continue;
        const bin = atob(mod.files[path]), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes]));
        blobUrls.push(url); assetMap.set(path.replace(/^\.?\//, ""), url); assetMap.set(path.split("/").pop(), url);
      }
      let htmlText = decodeURIComponent(escape(atob(mod.files[htmlKey])));
      assetMap.forEach((blobUrl, relName) => {
        const esc = relName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        htmlText = htmlText.replace(new RegExp(`(["'(])(?:\\.\\/)?${esc}(["')])`, "g"), `$1${blobUrl}$2`);
      });
      const layer = document.getElementById("gtag-zip-mod-layer");
      if (layer) {
        const frame = document.createElement("iframe"); frame.id = `zip-mod-frame-${mod.id}`;
        frame.className = "zip-mod-overlay-frame"; frame.sandbox = "allow-scripts allow-same-origin"; frame.srcdoc = htmlText; layer.appendChild(frame);
      }
      api.onCleanup(() => blobUrls.forEach((u) => URL.revokeObjectURL(u)));
      if (!silent) logInjector(`INJECTED .ZIP: ${mod.name}`);
      return true;
    }
    if (mod.ext === "js") {
      try { new Function("GorillaMod", mod.code || "")(api); if (!silent) logInjector(`INJECTED JS: ${mod.name}`); return true; }
      catch (err) { logInjector(`ERROR IN ${mod.name}: ${err.message}`); return false; }
    }
    return false;
  }

  let sharedAudioCtx = null;
  function getAudioContext() {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) { window.__isGorillaOsAudio = true; sharedAudioCtx = new Ctx(); window.__isGorillaOsAudio = false; }
    }
    if (sharedAudioCtx?.state === "suspended") sharedAudioCtx.resume().catch(() => {});
    return sharedAudioCtx;
  }
  function playTone(ctx, { type = "sine", freq = 440, endFreq = null, start = 0, duration = 0.12, gain = 0.25 }) {
    const masterGain = Math.max(0, Math.min(1, Number(window.gtagMods?.menuVol ?? 100) / 100));
    if (!ctx || masterGain <= 0) return;
    const now = ctx.currentTime + start, osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    amp.gain.setValueAtTime(0.0001, now); amp.gain.linearRampToValueAtTime(Math.max(0.0001, gain * masterGain), now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp); amp.connect(ctx.destination); osc.start(now); osc.stop(now + duration + 0.02);
  }
  window.playTerminalSfx = function (type = "click") {
    if (!window.gtagMods?.termsfx) return;
    const ctx = getAudioContext(); if (!ctx) return;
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
    if (soundName === "tag") {
      playTone(ctx, { type: "triangle", freq: 240, endFreq: 55, duration: 0.11, gain: 0.42 });
      playTone(ctx, { type: "square", freq: 920, endFreq: 210, duration: 0.06, gain: 0.24 });
    } else if (soundName === "roundstart") {
      [440, 554, 659].forEach((f, i) => playTone(ctx, { type: "square", freq: f, start: i * 0.13, duration: 0.15, gain: 0.24 }));
    } else if (soundName === "monke") {
      playTone(ctx, { type: "triangle", freq: 310, endFreq: 540, duration: 0.13, gain: 0.28 });
      playTone(ctx, { type: "sawtooth", freq: 640, endFreq: 260, start: 0.16, duration: 0.22, gain: 0.25 });
    } else if (soundName === "lava") {
      playTone(ctx, { type: "sawtooth", freq: 680, endFreq: 340, duration: 0.22, gain: 0.26 });
    } else if (soundName === "computer") {
      playTone(ctx, { type: "square", freq: 1046, duration: 0.06, gain: 0.18 });
      playTone(ctx, { type: "square", freq: 1318, start: 0.07, duration: 0.08, gain: 0.18 });
    } else if (soundName === "win") {
      [523, 659, 784, 1046].forEach((n, i) => playTone(ctx, { type: "triangle", freq: n, start: i * 0.1, duration: 0.18, gain: 0.24 }));
    } else if (soundName === "banshee") {
      playTone(ctx, { type: "sawtooth", freq: 980, endFreq: 1480, duration: 0.22, gain: 0.3 });
      playTone(ctx, { type: "sawtooth", freq: 1480, endFreq: 420, start: 0.22, duration: 0.42, gain: 0.28 });
    } else if (soundName === "airhorn") {
      [370, 466, 554].forEach((c) => playTone(ctx, { type: "sawtooth", freq: c, duration: 0.35, gain: 0.2 }));
    } else if (soundName === "shinyrock") {
      [1174, 1567, 2093, 2637].forEach((c, i) => playTone(ctx, { type: "sine", freq: c, start: i * 0.07, duration: 0.3, gain: 0.2 }));
    } else {
      playTone(ctx, { type: "sine", freq: 520, duration: 0.1, gain: 0.18 });
    }
  };

  let toastTimeout = null, rgbHue = 0, spaceHeld = false;
  window.triggerModToast = function (title, body) {
    const toast = document.getElementById("gtag-toast");
    const tEl = document.getElementById("gtag-toast-title");
    const bEl = document.getElementById("gtag-toast-body");
    if (!toast || !tEl || !bEl) return;
    tEl.textContent = title || "GORILLA OS";
    bEl.textContent = body || "";
    toast.classList.remove("gtag-hidden");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.add("gtag-hidden"), 3500);
  };
  window.syncModUI = function () {
    const m = window.gtagMods;
    m.crt = (window.getCrtOverlayMode?.() || "animated") !== "off";
    Object.keys(MOD_LABELS).forEach((k) => {
      const b = document.getElementById(`mod-${k}`);
      if (b) {
        b.textContent = `${MOD_LABELS[k]}: ${m[k] ? "ON" : "OFF"}`;
        b.classList.toggle("active", Boolean(m[k]));
      }
    });
    const sliders = [
      ["fov", "slider-fov", "val-fov", (v) => `${Number(v).toFixed(2)}x`],
      ["contrast", "slider-contrast", "val-contrast", (v) => `${v}%`],
      ["sat", "slider-sat", "val-sat", (v) => `${v}%`],
      ["bright", "slider-bright", "val-bright", (v) => `${v}%`],
      ["gameVol", "slider-gamevol", "val-gamevol", (v) => `${v}%`],
      ["menuVol", "slider-menuvol", "val-menuvol", (v) => `${v}%`]
    ];
    sliders.forEach(([k, sId, vId, fmt]) => {
      const s = document.getElementById(sId), l = document.getElementById(vId);
      if (s) s.value = m[k];
      if (l) l.textContent = fmt(m[k]);
    });
    const unityVol = Math.max(0, Math.min(1, Number(m.gameVol ?? 100) / 100));
    (window.__unityGainNodes || []).forEach(({ ctx, masterGain }) => {
      try { masterGain.gain.setValueAtTime(unityVol, ctx.currentTime); } catch (_) {}
    });
    ["leaderboard", "vignette", "speedlines", "cinematic", "keystrokes"].forEach((id) => {
      document.getElementById(`gtag-${id}`)?.classList.toggle("gtag-hidden", !m[id]);
    });
    window.applyUiPrefs?.();
    const ch = document.getElementById("gtag-crosshair");
    if (ch) {
      ch.classList.toggle("gtag-hidden", !(m.crosshair || m.rgbcrosshair || m.vipreticle));
      ch.textContent = m.vipreticle ? "◆" : "+";
    }
    document.querySelector(".gtag-terminal")?.classList.toggle("golden-theme", Boolean(m.goldenui));
    const canvas = document.getElementById("unity-canvas");
    if (canvas) {
      const f = [`contrast(${m.contrast}%)`, `saturate(${m.sat}%)`, `brightness(${m.bright}%)`];
      if (m.nightvision) f.push("brightness(155%)", "contrast(135%)", "sepia(100%)", "hue-rotate(70deg)", "saturate(260%)");
      if (m.lavavision) f.push("sepia(100%)", "hue-rotate(-35deg)", "saturate(340%)", "contrast(130%)");
      if (m.blueprint) f.push("invert(92%)", "sepia(100%)", "hue-rotate(175deg)", "saturate(320%)");
      if (m.matrixrain) f.push("sepia(90%)", "hue-rotate(85deg)", "saturate(280%)", "contrast(125%)");
      if (m.deepfried) f.push("contrast(230%)", "saturate(380%)", "brightness(115%)");
      if (m.invert) f.push("invert(100%)");
      if (m.retro) f.push("grayscale(100%)", "sepia(100%)", "hue-rotate(48deg)", "contrast(155%)");
      if (m.rainbow) f.push(`hue-rotate(${rgbHue}deg)`);
      if (customCanvasFilterOverride) f.push(customCanvasFilterOverride);
      canvas.style.filter = f.join(" ");
      const baseScale = m.ultrafov ? Math.max(1.3, Number(m.fov)) : Number(m.fov);
      canvas.style.transform = `translateX(${m.vhsglitch ? (Math.random() - 0.5) * 4 : 0}px) scale(${m.mirrorview ? -baseScale : baseScale}, ${baseScale})`;
    }
  };
  window.updateSliderMod = (k, v) => { window.gtagMods[k] = Number(v); window.syncModUI(); };
  window.toggleMod = (k) => {
    if (k === "crt") { window.updateCrtModeSetting?.((window.getCrtOverlayMode?.() || "animated") === "off" ? "animated" : "off"); return; }
    if (k in window.gtagMods) { window.gtagMods[k] = !window.gtagMods[k]; window.playTerminalSfx("click"); window.syncModUI(); }
  };
  window.saveModConfig = () => { localStorage.setItem("gtag_mod_config", JSON.stringify(window.gtagMods)); window.playTerminalSfx("open"); window.triggerModToast("CONFIG SAVED", "MOD SETTINGS SAVED."); };
  window.resetAllMods = () => { window.gtagMods = { ...DEFAULT_MODS }; localStorage.removeItem("gtag_mod_config"); window.playTerminalSfx("close"); window.syncModUI(); };
  window.clearUnityCosmetics = () => { window.playTerminalSfx("click"); window.triggerModToast("COSMETIC RESET", "CLEARED LOCAL OVERLAY."); };
  window.ejectAllCustomMods = () => { uploadedMods.forEach((m) => { cleanupModRuntime(m.id); m.enabled = false; }); saveUploadedMods(); window.renderInjectorModList?.(); };

  window.renderInjectorModList = function () {
    const list = document.getElementById("injector-mod-list"), pill = document.getElementById("injector-status-pill");
    if (pill) pill.textContent = `${uploadedMods.filter((m) => m.enabled).length} ACTIVE / ${uploadedMods.length} LOADED`;
    if (!list) return;
    list.innerHTML = uploadedMods.length ? "" : `<div class="injector-empty-hint">NO CUSTOM MODS UPLOADED</div>`;
    uploadedMods.forEach((mod) => {
      const card = document.createElement("div"); card.className = `injector-mod-card ${mod.enabled ? "injected" : ""}`;
      card.innerHTML = `<div><div class="injector-mod-title">${mod.name}</div><div class="injector-mod-sub">${mod.enabled ? "ACTIVE" : "DISABLED"}</div></div>`;
      const btn = document.createElement("button"); btn.className = `gtag-btn ${mod.enabled ? "active" : ""}`;
      btn.style.cssText = "font-size:6px;padding:4px 6px;"; btn.textContent = mod.enabled ? "ON" : "OFF";
      btn.onclick = async () => {
        mod.enabled = !mod.enabled;
        if (mod.enabled) await executeUploadedMod(mod); else cleanupModRuntime(mod.id);
        saveUploadedMods(); window.renderInjectorModList();
      };
      card.appendChild(btn); list.appendChild(card);
    });
  };

  window.addEventListener("keydown", (e) => {
    if (["W", "A", "S", "D"].includes((e.key || "").toUpperCase())) document.querySelector(`.gtag-key-cap[data-key="${e.key.toUpperCase()}"]`)?.classList.add("pressed");
    if (e.code === "Space" && e.isTrusted) spaceHeld = true;
  }, true);
  window.addEventListener("keyup", (e) => {
    if (["W", "A", "S", "D"].includes((e.key || "").toUpperCase())) document.querySelector(`.gtag-key-cap[data-key="${e.key.toUpperCase()}"]`)?.classList.remove("pressed");
    if (e.code === "Space" && e.isTrusted) spaceHeld = false;
  }, true);

  setInterval(() => {
    if (!window.gtagMods?.autohop || !spaceHeld || !document.getElementById("gtag-overlay")?.classList.contains("gtag-hidden")) return;
    const t = document.getElementById("unity-canvas") || document;
    t.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", keyCode: 32, bubbles: true }));
    setTimeout(() => t.dispatchEvent(new KeyboardEvent("keyup", { key: " ", code: "Space", keyCode: 32, bubbles: true })), 35);
  }, 95);

  document.addEventListener("DOMContentLoaded", async () => {
    const fi = document.getElementById("injector-file-input");
    fi?.addEventListener("change", async (e) => {
      for (const f of Array.from(e.target.files || [])) {
        const ext = (f.name.split(".").pop() || "").toLowerCase();
        if (ext === "zip" && window.JSZip) {
          const zip = await window.JSZip.loadAsync(await f.arrayBuffer()), files = {};
          for (const [p, o] of Object.entries(zip.files)) if (!o.dir) files[p] = await o.async("base64");
          const m = { id: `mod_${Date.now()}`, name: f.name, ext: "zip", files, enabled: true }; uploadedMods.push(m); await executeUploadedMod(m);
        } else if (ext === "js") {
          const m = { id: `mod_${Date.now()}`, name: f.name, ext: "js", code: await f.text(), enabled: true }; uploadedMods.push(m); await executeUploadedMod(m);
        }
      }
      saveUploadedMods(); window.renderInjectorModList(); fi.value = "";
    });
    for (const mod of uploadedMods) if (mod.enabled) await executeUploadedMod(mod, true);
    window.renderInjectorModList(); window.syncModUI();
    (function tick() {
      const m = window.gtagMods;
      if (m.rainbow || m.rgbcrosshair || m.rgbhud || m.vhsglitch) {
        rgbHue = (rgbHue + 3) % 360; const c = `hsl(${rgbHue}, 100%, 55%)`;
        if (m.rgbcrosshair) { const ch = document.getElementById("gtag-crosshair"); if (ch) ch.style.color = c; }
        if (m.rgbhud) ["gtag-leaderboard", "gtag-hud-hint", "gtag-stats-hud"].forEach((id) => { const el = document.getElementById(id); if (el) el.style.borderColor = c; });
        if (m.rainbow || m.vhsglitch) window.syncModUI();
      }
      requestAnimationFrame(tick);
    })();
  });
})();
