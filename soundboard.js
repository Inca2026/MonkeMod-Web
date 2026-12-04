(function initGorillaSoundboardModsAndInjector() {
  "use strict";

  const DEFAULT_MODS = {
    fov: 1.0,
    contrast: 100,
    sat: 100,
    bright: 100,
    gameVol: 100,
    menuVol: 100,
    leaderboard: true,
    termsfx: true,
    nightvision: false,
    lavavision: false,
    blueprint: false,
    crt: false,
    crosshair: false,
    fps: false,
    sessionclock: false,
    keystrokes: false,
    speedlines: false,
    rainbow: false,
    deepfried: false,
    invert: false,
    retro: false,
    vignette: false,
    cinematic: false,
    mirrorview: false,
    rgbcrosshair: false,
    goldenui: false,
    chatnotify: false,
    vhsglitch: false,
    ultrafov: false,
    stumpbeacon: false,
    rgbhud: false,
    vipreticle: false,
    autohop: false,
    matrixrain: false
  };

  const MOD_LABELS = {
    leaderboard: "LEADERBOARD",
    termsfx: "TERMINAL SFX",
    nightvision: "NIGHT VISION",
    lavavision: "LAVA VISION",
    blueprint: "BLUEPRINT WIRE",
    crt: "CRT SCANLINES",
    crosshair: "CROSSHAIR",
    fps: "FPS COUNTER",
    sessionclock: "SESSION CLOCK",
    keystrokes: "KEYSTROKE HUD",
    speedlines: "SPEED LINES",
    rainbow: "RGB MONKE",
    deepfried: "DEEP FRIED",
    invert: "X-RAY INVERT",
    retro: "GAMEBOY MODE",
    vignette: "TUNNEL VISION",
    cinematic: "CINEMATIC BARS",
    mirrorview: "MIRROR WORLD",
    rgbcrosshair: "RGB RETICLE",
    goldenui: "GOLD TERMINAL",
    chatnotify: "CHAT PING SFX",
    vhsglitch: "VHS TRACKING",
    ultrafov: "QUAKE PRO FOV",
    stumpbeacon: "ONLINE RADAR PING",
    rgbhud: "RAINBOW HUD BORDERS",
    vipreticle: "DIAMOND RETICLE",
    autohop: "SPACEBAR AUTO-HOP",
    matrixrain: "MATRIX TINT OVERLAY"
  };

  const VIP_SOUNDS = new Set(["banshee", "airhorn", "shinyrock"]);
  const INJECTOR_META_KEY = "gtag_injector_mods_v2";
  const ZIP_DB_NAME = "GorillaModZipDB";
  const ZIP_STORE_NAME = "archives";

  window.gtagMods = { ...DEFAULT_MODS };
  try {
    const saved = JSON.parse(localStorage.getItem("gtag_mod_config") || "null");
    if (saved && typeof saved === "object") {
      window.gtagMods = { ...DEFAULT_MODS, ...saved };
    }
  } catch (_) {}
  // === INDEXEDDB STORAGE FOR .ZIP ARCHIVE BLOBS ===
  function openZipDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(ZIP_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ZIP_STORE_NAME)) {
          db.createObjectStore(ZIP_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveZipArchiveBuffer(modId, arrayBuffer) {
    const db = await openZipDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ZIP_STORE_NAME, "readwrite");
      tx.objectStore(ZIP_STORE_NAME).put(arrayBuffer, modId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadZipArchiveBuffer(modId) {
    const db = await openZipDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ZIP_STORE_NAME, "readonly");
      const req = tx.objectStore(ZIP_STORE_NAME).get(modId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteZipArchiveBuffer(modId) {
    try {
      const db = await openZipDB();
      const tx = db.transaction(ZIP_STORE_NAME, "readwrite");
      tx.objectStore(ZIP_STORE_NAME).delete(modId);
    } catch (_) {}
  }

  // === MONKE INJECTOR: .ZIP PACKAGE + .JS/.JSON LOADER & RUNTIME ===
  let uploadedMods = loadUploadedMods();
  const activeModRuntimes = new Map();
  let customCanvasFilterOverride = "";

  function loadUploadedMods() {
    try {
      const parsed = JSON.parse(localStorage.getItem(INJECTOR_META_KEY) || "[]");
      if (Array.isArray(parsed)) {
        return parsed.filter((m) => m && typeof m === "object" && m.id && m.type);
      }
    } catch (_) {}
    return [];
  }

  function saveUploadedMods() {
    localStorage.setItem(INJECTOR_META_KEY, JSON.stringify(uploadedMods));
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function appendInjectorLog(msg, isError = false) {
    const logEl = document.getElementById("injector-console-log");
    if (!logEl) return;
    const line = document.createElement("div");
    const stamp = new Date().toLocaleTimeString([], {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    if (isError) line.style.color = "#ff5555";
    line.textContent = `[${stamp}] > ${msg}`;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }
  function getMimeType(filePath) {
    const ext = (filePath.split(".").pop() || "").toLowerCase();
    const map = {
      html: "text/html", htm: "text/html", css: "text/css",
      js: "application/javascript", mjs: "application/javascript",
      json: "application/json", png: "image/png", jpg: "image/jpeg",
      jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
      svg: "image/svg+xml", mp3: "audio/mpeg", wav: "audio/wav",
      ogg: "audio/ogg", woff: "font/woff", woff2: "font/woff2",
      ttf: "font/ttf", txt: "text/plain"
    };
    return map[ext] || "application/octet-stream";
  }

  function normalizeZipRelPath(rawUrl) {
    return String(rawUrl || "").split("#")[0].split("?")[0].replace(/^\.?\//, "").replace(/\\/g, "/");
  }

  function isExternalUrl(url) {
    return /^(https?:|data:|blob:|mailto:|javascript:|#)/i.test(String(url || "").trim());
  }

  function ensureZipModLayer() {
    let layer = document.getElementById("gtag-zip-mod-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "gtag-zip-mod-layer";
      document.body.appendChild(layer);
    }
    return layer;
  }

  function createModRuntimeAPI(modRecord) {
    const runtime = { intervals: [], timeouts: [], listeners: [], elements: [], blobUrls: [], cleanupFns: [] };
    activeModRuntimes.set(modRecord.id, runtime);

    const api = {
      modId: modRecord.id,
      modName: modRecord.name,
      log(msg) { appendInjectorLog(`[${modRecord.name}] ${msg}`); },
      toast(title, body) { window.triggerModToast?.(title || modRecord.name, body || ""); },
      playSound(soundName) { window.playMonkeSound?.(soundName, true); },
      playTone(opts) { const ctx = getAudioContext(); if (ctx) playTone(ctx, opts || {}); },
      setMod(key, value) { if (key in window.gtagMods) { window.gtagMods[key] = value; window.syncModUI(); } },
      getMods() { return { ...window.gtagMods }; },
      setCanvasFilter(cssFilter) { customCanvasFilterOverride = String(cssFilter || ""); window.syncModUI(); },
      setInterval(fn, ms) { const id = window.setInterval(fn, Math.max(16, Number(ms) || 1000)); runtime.intervals.push(id); return id; },
      setTimeout(fn, ms) { const id = window.setTimeout(fn, Math.max(0, Number(ms) || 0)); runtime.timeouts.push(id); return id; },
      onKeyDown(fn) { window.addEventListener("keydown", fn, true); runtime.listeners.push([window, "keydown", fn, true]); },
      onKeyUp(fn) { window.addEventListener("keyup", fn, true); runtime.listeners.push([window, "keyup", fn, true]); },
      createWidget({ title = modRecord.name, html = "", left = "14px", top = "220px", accent = "#00ff88" } = {}) {
        const card = document.createElement("div");
        card.className = "custom-hud-floating-card";
        card.style.borderColor = accent; card.style.left = left; card.style.top = top;
        const header = document.createElement("div");
        header.className = "custom-hud-card-header";
        header.style.borderBottomColor = accent; header.style.color = accent;
        header.innerHTML = `<span>${escapeHtml(title)}</span><span style="font-size:6px; opacity:0.8;">MOD</span>`;
        const body = document.createElement("div");
        body.className = "custom-hud-card-body";
        body.innerHTML = html;
        card.append(header, body);
        document.body.appendChild(card);
        runtime.elements.push(card);

        let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;
        const onDown = (e) => { dragging = true; const rect = card.getBoundingClientRect(); startX = e.clientX; startY = e.clientY; origLeft = rect.left; origTop = rect.top; e.preventDefault(); };
        const onMove = (e) => { if (!dragging) return; card.style.left = `${Math.max(0, Math.min(window.innerWidth - 80, origLeft + (e.clientX - startX)))}px`; card.style.top = `${Math.max(0, Math.min(window.innerHeight - 40, origTop + (e.clientY - startY)))}px`; };
        const onUp = () => { dragging = false; };
        header.addEventListener("mousedown", onDown);
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
        runtime.listeners.push([window, "mousemove", onMove, false], [window, "mouseup", onUp, false]);
        return { card, body };
      },
      onUnload(fn) { if (typeof fn === "function") runtime.cleanupFns.push(fn); }
    };

    return { runtime, api };
  }
  function teardownModRuntime(modId) {
    const runtime = activeModRuntimes.get(modId);
    if (!runtime) return;

    runtime.intervals.forEach((id) => clearInterval(id));
    runtime.timeouts.forEach((id) => clearTimeout(id));
    runtime.listeners.forEach(([target, type, fn, opts]) => { try { target.removeEventListener(type, fn, opts); } catch (_) {} });
    runtime.cleanupFns.forEach((fn) => { try { fn(); } catch (_) {} });
    runtime.elements.forEach((el) => { try { if (el.tagName === "IFRAME") el.src = "about:blank"; el.remove(); } catch (_) {} });
    runtime.blobUrls.forEach((url) => { try { URL.revokeObjectURL(url); } catch (_) {} });

    activeModRuntimes.delete(modId);
    if (activeModRuntimes.size === 0) {
      customCanvasFilterOverride = "";
      window.syncModUI();
    }
  }

  async function executeZipModPackage(modRecord, runtime, api, silent = false) {
    if (!window.JSZip) throw new Error("JSZip library not loaded. Check internet connection.");
    const buffer = await loadZipArchiveBuffer(modRecord.id);
    if (!buffer) throw new Error("ZIP archive missing from browser storage. Re-upload the .zip file.");

    const zip = await window.JSZip.loadAsync(buffer);
    const allFilePaths = Object.keys(zip.files).filter((path) => {
      const entry = zip.files[path];
      return !entry.dir && !path.startsWith("__MACOSX/") && !path.split("/").pop().startsWith(".");
    });

    const htmlCandidates = allFilePaths
      .filter((p) => p.toLowerCase() === "index.html" || p.toLowerCase().endsWith("/index.html"))
      .sort((a, b) => a.split("/").length - b.split("/").length);

    if (htmlCandidates.length === 0) throw new Error("ZIP must contain an index.html file.");

    const indexPath = htmlCandidates[0];
    const baseDir = indexPath.includes("/") ? indexPath.slice(0, indexPath.lastIndexOf("/") + 1) : "";
    const assetBlobMap = new Map();
    const cssEntries = [];

    for (const fullPath of allFilePaths) {
      if (fullPath === indexPath) continue;
      const relPath = baseDir && fullPath.startsWith(baseDir) ? fullPath.slice(baseDir.length) : fullPath;
      const cleanRel = normalizeZipRelPath(relPath);
      const mime = getMimeType(cleanRel);

      if (mime === "text/css") {
        cssEntries.push({ cleanRel, cssText: await zip.files[fullPath].async("string") });
      } else {
        const rawBytes = await zip.files[fullPath].async("uint8array");
        const blobUrl = URL.createObjectURL(new Blob([rawBytes], { type: mime }));
        runtime.blobUrls.push(blobUrl);
        assetBlobMap.set(cleanRel, blobUrl);
        assetBlobMap.set(cleanRel.toLowerCase(), blobUrl);
      }
    }

    for (const { cleanRel, cssText } of cssEntries) {
      const rewrittenCss = cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, quote, rawRef) => {
        if (isExternalUrl(rawRef)) return match;
        const norm = normalizeZipRelPath(rawRef);
        const resolved = assetBlobMap.get(norm) || assetBlobMap.get(norm.toLowerCase());
        return resolved ? `url("${resolved}")` : match;
      });
      const cssUrl = URL.createObjectURL(new Blob([rewrittenCss], { type: "text/css" }));
      runtime.blobUrls.push(cssUrl);
      assetBlobMap.set(cleanRel, cssUrl);
      assetBlobMap.set(cleanRel.toLowerCase(), cssUrl);
    }

    let indexHtml = await zip.files[indexPath].async("string");
    indexHtml = indexHtml.replace(/\b(src|href|poster)\s*=\s*(['"])([^'"]+)\2/gi, (match, attr, quote, rawRef) => {
      if (isExternalUrl(rawRef)) return match;
      const norm = normalizeZipRelPath(rawRef);
      const resolved = assetBlobMap.get(norm) || assetBlobMap.get(norm.toLowerCase());
      return resolved ? `${attr}="${resolved}"` : match;
    });
    const assetObject = Object.fromEntries(assetBlobMap.entries());
    const bridgeScript = `
<style id="gorilla-zip-base-style">
  html, body { background: transparent !important; margin: 0; padding: 0; }
</style>
<script>
  (function() {
    window.__MOD_ASSETS__ = ${JSON.stringify(assetObject)};
    const parentApi = window.parent && window.parent.__GORILLA_ACTIVE_MOD_APIS__ && window.parent.__GORILLA_ACTIVE_MOD_APIS__[${JSON.stringify(modRecord.id)}];
    if (parentApi) {
      window.GorillaModAPI = Object.assign({}, parentApi, {
        getAssetUrl: function(path) {
          const clean = String(path || "").replace(/^\\.?\\//, "");
          return window.__MOD_ASSETS__[clean] || window.__MOD_ASSETS__[clean.toLowerCase()] || path;
        }
      });
      window.api = window.GorillaModAPI;
    }
    function updatePointerCapture(e) {
      if (!window.frameElement) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const hitUi = el && el !== document.documentElement && el !== document.body;
      window.frameElement.style.pointerEvents = hitUi ? "auto" : "none";
    }
    window.parent.addEventListener("mousemove", updatePointerCapture, true);
    window.addEventListener("mousemove", updatePointerCapture, true);
    window.addEventListener("unload", function() {
      try { window.parent.removeEventListener("mousemove", updatePointerCapture, true); } catch (_) {}
    });
  })();
<\/script>`;

    indexHtml = /<head[^>]*>/i.test(indexHtml)
      ? indexHtml.replace(/<head[^>]*>/i, (m) => `${m}\n${bridgeScript}`)
      : `${bridgeScript}\n${indexHtml}`;

    window.__GORILLA_ACTIVE_MOD_APIS__ = window.__GORILLA_ACTIVE_MOD_APIS__ || {};
    window.__GORILLA_ACTIVE_MOD_APIS__[modRecord.id] = api;
    api.onUnload(() => { if (window.__GORILLA_ACTIVE_MOD_APIS__) delete window.__GORILLA_ACTIVE_MOD_APIS__[modRecord.id]; });

    const htmlBlobUrl = URL.createObjectURL(new Blob([indexHtml], { type: "text/html" }));
    runtime.blobUrls.push(htmlBlobUrl);

    const layer = ensureZipModLayer();
    const iframe = document.createElement("iframe");
    iframe.className = "zip-mod-overlay-frame";
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-modals");
    iframe.src = htmlBlobUrl;
    layer.appendChild(iframe);
    runtime.elements.push(iframe);

    if (!silent) appendInjectorLog(`INJECTED .ZIP MOD: ${modRecord.name} (${allFilePaths.length} FILES) [OK]`);
    return true;
  }

  async function executeUploadedMod(modRecord, silent = false) {
    teardownModRuntime(modRecord.id);
    const { runtime, api } = createModRuntimeAPI(modRecord);

    try {
      if (modRecord.type === "zip") return await executeZipModPackage(modRecord, runtime, api, silent);

      if (modRecord.type === "json") {
        const parsed = JSON.parse(modRecord.code);
        if (parsed.mods && typeof parsed.mods === "object") {
          const previousSnapshot = { ...window.gtagMods };
          Object.entries(parsed.mods).forEach(([k, v]) => { if (k in window.gtagMods) window.gtagMods[k] = v; });
          window.syncModUI();
          api.onUnload(() => { window.gtagMods = previousSnapshot; window.syncModUI(); });
          if (!silent) appendInjectorLog(`INJECTED JSON MOD PRESET: ${modRecord.name}`);
          return true;
        }
        throw new Error("JSON must contain a 'mods' object.");
      }

      const runner = new Function("api", "GorillaModAPI", `"use strict";\n${modRecord.code}`);
      runner(api, api);
      if (!silent) appendInjectorLog(`INJECTED JS MOD: ${modRecord.name} [OK]`);
      return true;
    } catch (err) {
      teardownModRuntime(modRecord.id);
      modRecord.enabled = false;
      saveUploadedMods();
      appendInjectorLog(`ERROR IN ${modRecord.name}: ${err?.message || err}`, true);
      if (!silent) { window.playTerminalSfx?.("error"); window.triggerModToast?.("MOD ERROR", `${modRecord.name}: ${err?.message || "FAILED"}`); }
      return false;
    }
  }
  window.renderInjectorModList = function () {
    const listEl = document.getElementById("injector-mod-list");
    const pillEl = document.getElementById("injector-status-pill");
    const activeCount = uploadedMods.filter((m) => m.enabled).length;

    if (pillEl) {
      pillEl.textContent = `${activeCount} ACTIVE / ${uploadedMods.length} LOADED`;
      pillEl.style.color = activeCount > 0 ? "#00ff88" : "#9cffc9";
    }

    if (!listEl) return;
    listEl.innerHTML = "";

    if (uploadedMods.length === 0) {
      listEl.innerHTML = `<div class="injector-empty-hint">NO MOD PACKAGES UPLOADED YET. UPLOAD A .ZIP FILE WITH index.html ABOVE.</div>`;
      return;
    }

    uploadedMods.forEach((mod) => {
      const card = document.createElement("div");
      card.className = `injector-mod-card ${mod.enabled ? "injected" : ""}`;

      const info = document.createElement("div");
      info.className = "injector-mod-info";
      const fileBadge = mod.fileCount ? ` // ${mod.fileCount} FILES` : "";
      info.innerHTML = `
        <div class="injector-mod-title">${escapeHtml(mod.name)} <span class="injector-mod-ext">.${escapeHtml(mod.type.toUpperCase())}</span></div>
        <div class="injector-mod-sub">${escapeHtml(mod.fileName)}${fileBadge} // ${mod.enabled ? "INJECTED" : "STANDBY"}</div>
      `;

      const actions = document.createElement("div");
      actions.className = "injector-mod-actions";

      const toggleBtn = document.createElement("button");
      toggleBtn.className = `gtag-btn ${mod.enabled ? "active" : ""}`;
      toggleBtn.style.fontSize = "6.5px";
      toggleBtn.style.borderColor = "#00ff88";
      toggleBtn.textContent = mod.enabled ? "EJECT" : "INJECT";
      toggleBtn.onclick = async () => {
        if (mod.enabled) {
          mod.enabled = false;
          teardownModRuntime(mod.id);
          saveUploadedMods();
          window.playTerminalSfx?.("close");
          appendInjectorLog(`EJECTED: ${mod.name}`);
          window.triggerModToast?.("MOD EJECTED", `STOPPED ${mod.name}`);
        } else {
          mod.enabled = true;
          const ok = await executeUploadedMod(mod, false);
          if (ok) { saveUploadedMods(); window.playTerminalSfx?.("open"); window.triggerModToast?.("MOD INJECTED", `RUNNING ${mod.name}`); }
        }
        window.renderInjectorModList();
      };
      actions.appendChild(toggleBtn);

      const delBtn = document.createElement("button");
      delBtn.className = "gtag-btn modfeat-tab-btn";
      delBtn.style.fontSize = "6.5px";
      delBtn.textContent = "DEL";
      delBtn.onclick = async () => {
        teardownModRuntime(mod.id);
        if (mod.type === "zip") await deleteZipArchiveBuffer(mod.id);
        uploadedMods = uploadedMods.filter((m) => m.id !== mod.id);
        saveUploadedMods();
        window.playTerminalSfx?.("click");
        appendInjectorLog(`REMOVED MOD PACKAGE: ${mod.fileName}`);
        window.renderInjectorModList();
      };
      actions.appendChild(delBtn);

      card.append(info, actions);
      listEl.appendChild(card);
    });
  };
  window.handleInjectorFiles = async function (fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (!lower.endsWith(".zip") && !lower.endsWith(".js") && !lower.endsWith(".json")) {
        appendInjectorLog(`SKIPPED UNSUPPORTED FILE: ${file.name} (USE .ZIP, .JS, OR .JSON)`, true);
        continue;
      }

      try {
        const modId = `mod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

        if (lower.endsWith(".zip")) {
          if (!window.JSZip) { appendInjectorLog("JSZIP LIBRARY NOT LOADED — CANNOT UNPACK .ZIP", true); continue; }
          const buffer = await file.arrayBuffer();
          const zip = await window.JSZip.loadAsync(buffer);
          const validFiles = Object.keys(zip.files).filter((p) => !zip.files[p].dir && !p.startsWith("__MACOSX/") && !p.split("/").pop().startsWith("."));
          const hasIndexHtml = validFiles.some((p) => p.toLowerCase() === "index.html" || p.toLowerCase().endsWith("/index.html"));
          if (!hasIndexHtml) {
            appendInjectorLog(`REJECTED ${file.name}: MISSING index.html INSIDE .ZIP`, true);
            window.playTerminalSfx?.("error");
            window.triggerModToast?.("INVALID .ZIP MOD", `${file.name} MUST CONTAIN AN index.html FILE!`);
            continue;
          }
          await saveZipArchiveBuffer(modId, buffer);
          const displayName = file.name.replace(/\.zip$/i, "").slice(0, 24).toUpperCase() || "ZIP MOD";
          const modRecord = { id: modId, name: displayName, fileName: file.name, type: "zip", fileCount: validFiles.length, enabled: true, createdAt: Date.now() };
          uploadedMods.unshift(modRecord);
          const ok = await executeUploadedMod(modRecord, false);
          saveUploadedMods();
          if (ok) { window.playTerminalSfx?.("open"); window.triggerModToast?.("ZIP MOD INJECTED", `RUNNING ${modRecord.name}!`); }
          continue;
        }

        const code = await file.text();
        const ext = lower.endsWith(".json") ? "json" : "js";
        const displayName = file.name.replace(/\.(hud\.json|json|js)$/i, "").toUpperCase();
        const modRecord = { id: modId, name: displayName || "CUSTOM MOD", fileName: file.name, type: ext, code, enabled: true, createdAt: Date.now() };
        uploadedMods.unshift(modRecord);
        const ok = await executeUploadedMod(modRecord, false);
        saveUploadedMods();
        if (ok) { window.playTerminalSfx?.("open"); window.triggerModToast?.("MOD UPLOADED & INJECTED", `LOADED ${modRecord.name}!`); }
      } catch (err) {
        appendInjectorLog(`FAILED TO LOAD ${file.name}: ${err?.message || err}`, true);
      }
    }
    window.renderInjectorModList();
  };

  window.ejectAllCustomMods = function () {
    uploadedMods.forEach((mod) => { mod.enabled = false; teardownModRuntime(mod.id); });
    saveUploadedMods();
    window.playTerminalSfx?.("close");
    appendInjectorLog("EJECTED ALL UPLOADED MOD PACKAGES.");
    window.renderInjectorModList();
    window.triggerModToast?.("ALL MODS EJECTED", "ALL INJECTED MODS HAVE BEEN STOPPED.");
  };

  window.downloadSampleModTemplate = async function () {
    if (!window.JSZip) { window.triggerModToast?.("ERROR", "JSZIP NOT LOADED YET."); return; }
    const zip = new window.JSZip();
    zip.file("index.html", `<!DOCTYPE html><html><body><div style="position:fixed;top:235px;left:14px;background:#0a1610;border:2px solid #00ff88;color:#00ff88;padding:10px;font-family:monospace;">ZIP MOD ACTIVE</div></body></html>`);
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "sample-monke-mod.zip";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    window.playTerminalSfx?.("open");
  };

  function bindInjectorFileInputs() {
    const fileInput = document.getElementById("injector-file-input");
    const dropzone = document.getElementById("injector-dropzone");
    fileInput?.addEventListener("change", (e) => { window.handleInjectorFiles(e.target.files); fileInput.value = ""; });
    dropzone?.addEventListener("dragover", (e) => { e.preventDefault(); dropzone.classList.add("drag-over"); });
    dropzone?.addEventListener("dragleave", () => dropzone.classList.remove("drag-over"));
    dropzone?.addEventListener("drop", (e) => { e.preventDefault(); dropzone.classList.remove("drag-over"); if (e.dataTransfer?.files?.length) window.handleInjectorFiles(e.dataTransfer.files); });
  }
  // === SINGLETON WEB AUDIO ENGINE ===
  let sharedAudioCtx = null;
  function getAudioContext() {
    if (!sharedAudioCtx) { const Ctx = window.AudioContext || window.webkitAudioContext; if (Ctx) sharedAudioCtx = new Ctx(); }
    if (sharedAudioCtx?.state === "suspended") sharedAudioCtx.resume().catch(() => {});
    return sharedAudioCtx;
  }

  function playTone(ctx, { type = "sine", freq = 440, endFreq = null, start = 0, duration = 0.12, gain = 0.25 }) {
    const masterGain = Math.max(0, Math.min(1, Number(window.gtagMods?.menuVol ?? 100) / 100));
    if (!ctx || masterGain <= 0) return;
    const now = ctx.currentTime + start, osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    const peak = Math.max(0.0001, gain * masterGain);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(peak, now + Math.min(0.015, duration * 0.2));
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp); amp.connect(ctx.destination);
    osc.start(now); osc.stop(now + duration + 0.02);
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

  window.playMonkeSound = function (soundName, isRemote = false) {
    const ctx = getAudioContext(); if (!ctx) return;
    if (soundName === "tag") { playTone(ctx, { type: "triangle", freq: 240, endFreq: 55, duration: 0.11, gain: 0.42 }); playTone(ctx, { type: "square", freq: 920, endFreq: 210, duration: 0.06, gain: 0.24 }); }
    else if (soundName === "roundstart") { playTone(ctx, { type: "square", freq: 440, start: 0, duration: 0.12, gain: 0.22 }); playTone(ctx, { type: "square", freq: 554, start: 0.13, duration: 0.12, gain: 0.22 }); playTone(ctx, { type: "square", freq: 659, start: 0.26, duration: 0.24, gain: 0.26 }); }
    else if (soundName === "monke") { playTone(ctx, { type: "triangle", freq: 310, endFreq: 540, start: 0, duration: 0.13, gain: 0.28 }); playTone(ctx, { type: "sawtooth", freq: 640, endFreq: 260, start: 0.16, duration: 0.22, gain: 0.25 }); }
    else if (soundName === "lava") { playTone(ctx, { type: "sawtooth", freq: 680, endFreq: 340, start: 0, duration: 0.22, gain: 0.26 }); }
    else if (soundName === "computer") { playTone(ctx, { type: "square", freq: 1046, start: 0, duration: 0.06, gain: 0.18 }); playTone(ctx, { type: "square", freq: 1318, start: 0.07, duration: 0.08, gain: 0.18 }); }
    else if (soundName === "win") { [523, 659, 784, 1046].forEach((n, i) => playTone(ctx, { type: "triangle", freq: n, start: i * 0.1, duration: 0.18, gain: 0.24 })); }
    else if (soundName === "banshee") { playTone(ctx, { type: "sawtooth", freq: 980, endFreq: 1480, start: 0, duration: 0.22, gain: 0.3 }); playTone(ctx, { type: "sawtooth", freq: 1480, endFreq: 420, start: 0.22, duration: 0.42, gain: 0.28 }); }
    else if (soundName === "airhorn") { [370, 466, 554].forEach((c) => playTone(ctx, { type: "sawtooth", freq: c, start: 0, duration: 0.35, gain: 0.2 })); }
    else if (soundName === "shinyrock") { [1174, 1567, 2093, 2637].forEach((c, i) => playTone(ctx, { type: "sine", freq: c, start: i * 0.07, duration: 0.3, gain: 0.2 })); }
    else playTone(ctx, { type: "sine", freq: 520, duration: 0.1, gain: 0.18 });
  };

  let toastTimeout = null;
  window.triggerModToast = function (title, body) {
    const toast = document.getElementById("gtag-toast"), titleEl = document.getElementById("gtag-toast-title"), bodyEl = document.getElementById("gtag-toast-body");
    if (!toast || !titleEl || !bodyEl) return;
    titleEl.textContent = title || "GORILLA OS"; bodyEl.textContent = body || "";
    toast.classList.remove("gtag-hidden");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.add("gtag-hidden"), 3500);
  };
  let rgbHue = 0, spaceHeld = false;
  window.syncModUI = function () {
    const m = window.gtagMods;
    const crtMode = window.getCrtOverlayMode?.() || "animated";
    m.crt = crtMode !== "off";

    Object.keys(MOD_LABELS).forEach((key) => {
      const btn = document.getElementById(`mod-${key}`);
      if (btn) { const isOn = Boolean(m[key]); btn.textContent = `${MOD_LABELS[key]}: ${isOn ? "ON" : "OFF"}`; btn.classList.toggle("active", isOn); }
    });

    [["fov", "slider-fov", "val-fov", (v) => `${Number(v).toFixed(2)}x`], ["contrast", "slider-contrast", "val-contrast", (v) => `${v}%`], ["sat", "slider-sat", "val-sat", (v) => `${v}%`], ["bright", "slider-bright", "val-bright", (v) => `${v}%`], ["gameVol", "slider-gamevol", "val-gamevol", (v) => `${v}%`], ["menuVol", "slider-menuvol", "val-menuvol", (v) => `${v}%`]].forEach(([k, sId, vId, fmt]) => {
      const s = document.getElementById(sId), l = document.getElementById(vId);
      if (s) s.value = m[k]; if (l) l.textContent = fmt(m[k]);
    });

    document.getElementById("gtag-leaderboard")?.classList.toggle("gtag-hidden", !m.leaderboard);
    document.getElementById("gtag-vignette")?.classList.toggle("gtag-hidden", !m.vignette);
    document.getElementById("gtag-speedlines")?.classList.toggle("gtag-hidden", !m.speedlines);
    document.getElementById("gtag-cinematic")?.classList.toggle("gtag-hidden", !m.cinematic);
    document.getElementById("gtag-keystrokes")?.classList.toggle("gtag-hidden", !m.keystrokes);
    window.applyUiPrefs?.();

    const crosshair = document.getElementById("gtag-crosshair");
    if (crosshair) { crosshair.classList.toggle("gtag-hidden", !(m.crosshair || m.rgbcrosshair || m.vipreticle)); crosshair.textContent = m.vipreticle ? "◆" : "+"; }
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
    if (key === "crt") { const cur = window.getCrtOverlayMode?.() || "animated"; window.updateCrtModeSetting?.(cur === "off" ? "animated" : "off"); return; }
    window.gtagMods[key] = !window.gtagMods[key]; window.playTerminalSfx("click"); window.syncModUI();
  };
  window.saveModConfig = function () { localStorage.setItem("gtag_mod_config", JSON.stringify(window.gtagMods)); window.playTerminalSfx("open"); window.triggerModToast("CONFIG SAVED", "VISUAL & AUDIO MOD SETTINGS SAVED."); };
  window.resetAllMods = function () { window.gtagMods = { ...DEFAULT_MODS }; localStorage.removeItem("gtag_mod_config"); window.playTerminalSfx("close"); window.syncModUI(); };
  window.clearUnityCosmetics = function () { window.playTerminalSfx("click"); window.triggerModToast("COSMETIC RESET", "CLEARED LOCAL HAT / VIEW TRANSFORM OVERLAY."); };

  window.addEventListener("keydown", (e) => { if (["W", "A", "S", "D"].includes((e.key || "").toUpperCase())) document.querySelector(`.gtag-key-cap[data-key="${e.key.toUpperCase()}"]`)?.classList.add("pressed"); if (e.code === "Space" && e.isTrusted) spaceHeld = true; }, true);
  window.addEventListener("keyup", (e) => { if (["W", "A", "S", "D"].includes((e.key || "").toUpperCase())) document.querySelector(`.gtag-key-cap[data-key="${e.key.toUpperCase()}"]`)?.classList.remove("pressed"); if (e.code === "Space" && e.isTrusted) spaceHeld = false; }, true);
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
      rgbHue = (rgbHue + 3) % 360; const rgbColor = `hsl(${rgbHue}, 100%, 55%)`;
      if (m.rgbcrosshair) { const ch = document.getElementById("gtag-crosshair"); if (ch) { ch.style.color = rgbColor; ch.style.textShadow = `0 0 8px ${rgbColor}`; } }
      if (m.rgbhud) ["gtag-leaderboard", "gtag-hud-hint", "gtag-stats-hud"].forEach((id) => { const el = document.getElementById(id); if (el) el.style.borderColor = rgbColor; });
      if (m.rainbow || m.vhsglitch) window.syncModUI();
    }
    requestAnimationFrame(animationTick);
  }

  document.addEventListener("DOMContentLoaded", async () => {
    bindInjectorFileInputs();
    for (const mod of uploadedMods) { if (mod.enabled) await executeUploadedMod(mod, true); }
    window.renderInjectorModList(); window.syncModUI(); requestAnimationFrame(animationTick);
  });
})();
