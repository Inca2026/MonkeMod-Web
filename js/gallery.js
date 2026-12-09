(function initGorillaGallery() {
  "use strict";

  const DB_NAME = "GorillaOS_GalleryDB";
  const STORE_NAME = "captures";
  let dbInstance = null;
  let activeRecorder = null;
  let recordingChunks = [];
  let recordStartTime = 0;
  let recordTimerInterval = null;
  let activeFilter = "all";
  let previewItemId = null;

  function openGalleryDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: "id" });
          }
        };
        req.onsuccess = () => { dbInstance = req.result; resolve(dbInstance); };
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }

  async function saveCaptureItem(item) {
    const db = await openGalleryDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) { resolve(false); }
    });
  }

  window.getAllGalleryItems = async function () {
    const db = await openGalleryDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const req = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const items = Array.isArray(req.result) ? req.result : [];
          items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          resolve(items);
        };
        req.onerror = () => resolve([]);
      } catch (_) { resolve([]); }
    });
  };

  window.getGalleryItemById = async function (id) {
    const db = await openGalleryDB();
    if (!db || !id) return null;
    return new Promise((resolve) => {
      try {
        const req = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  };
  async function deleteGalleryItem(id) {
    const db = await openGalleryDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) { resolve(); }
    });
  }

  function createCleanFrameCanvas() {
    const unityCanvas = document.getElementById("unity-canvas");
    const w = unityCanvas && unityCanvas.width > 0 ? Math.min(1280, unityCanvas.width) : 960;
    const h = unityCanvas && unityCanvas.height > 0 ? Math.min(720, unityCanvas.height) : 540;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { alpha: false });
    ctx.fillStyle = "#081208";
    ctx.fillRect(0, 0, w, h);
    if (!window.gorillaOsOnlyMode && unityCanvas && unityCanvas.width > 0) {
      try { ctx.drawImage(unityCanvas, 0, 0, w, h); } catch (_) {}
    } else {
      const player = window.getMyGorillaName?.() || "MONKE";
      const room = window.currentPhotonTelemetry?.code || "NONE";
      ctx.fillStyle = "#33ff33";
      ctx.font = "bold 28px monospace";
      ctx.fillText(`GORILLA OS // ${player}`, 40, 80);
      ctx.font = "20px monospace";
      ctx.fillText(`ROOM: ${room} | ${new Date().toLocaleTimeString()}`, 40, 125);
    }
    return c;
  }

  window.takeCleanScreenshot = async function () {
    const flash = document.getElementById("gtag-shutter-flash");
    if (flash) {
      flash.classList.remove("gtag-hidden");
      setTimeout(() => flash.classList.add("gtag-hidden"), 90);
    }
    window.playTerminalSfx?.("click");
    const snapCanvas = createCleanFrameCanvas();
    const blob = await new Promise((resolve) => snapCanvas.toBlob(resolve, "image/webp", 0.92));
    if (!blob) return;

    const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await saveCaptureItem({
      id,
      type: "image",
      title: `SNAP_${new Date().toLocaleTimeString([], { hour12: false }).replace(/:/g, "")}`,
      blob,
      mime: "image/webp",
      createdAt: Date.now(),
      room: window.currentPhotonTelemetry?.code || "NONE"
    });
    window.triggerModToast?.("CLEAN SNAPSHOT", "SAVED TO GALLERY (NO CRT SCANLINES).");
    if (!document.getElementById("tab-gallery")?.classList.contains("gtag-hidden")) {
      window.renderGalleryApp?.();
    }
  };
  window.toggleCleanScreenRecord = async function () {
    const recPill = document.getElementById("gtag-rec-indicator");
    const recTimer = document.getElementById("gtag-rec-timer");

    if (activeRecorder && activeRecorder.state === "recording") {
      activeRecorder.stop();
      clearInterval(recordTimerInterval);
      recPill?.classList.add("gtag-hidden");
      return;
    }

    const unityCanvas = document.getElementById("unity-canvas");
    if (!unityCanvas || typeof unityCanvas.captureStream !== "function") {
      window.triggerModToast?.("RECORD ERROR", "CANVAS STREAM NOT SUPPORTED.");
      return;
    }

    try {
      const stream = unityCanvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      recordingChunks = [];
      activeRecorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1800000 });

      activeRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordingChunks.push(ev.data);
      };

      activeRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationSec = Math.max(1, Math.round((Date.now() - recordStartTime) / 1000));
        const blob = new Blob(recordingChunks, { type: "video/webm" });
        const id = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await saveCaptureItem({
          id,
          type: "video",
          title: `CLIP_${new Date().toLocaleTimeString([], { hour12: false }).replace(/:/g, "")}`,
          blob,
          mime: "video/webm",
          duration: durationSec,
          createdAt: Date.now(),
          room: window.currentPhotonTelemetry?.code || "NONE"
        });
        window.playTerminalSfx?.("open");
        window.triggerModToast?.("CLIP SAVED", `RECORDED ${durationSec}S VIDEO TO GALLERY!`);
        if (!document.getElementById("tab-gallery")?.classList.contains("gtag-hidden")) {
          window.renderGalleryApp?.();
        }
      };

      recordStartTime = Date.now();
      activeRecorder.start(250);
      recPill?.classList.remove("gtag-hidden");
      if (recTimer) recTimer.textContent = "00:00";
      clearInterval(recordTimerInterval);
      recordTimerInterval = setInterval(() => {
        const sec = Math.floor((Date.now() - recordStartTime) / 1000);
        if (recTimer) {
          recTimer.textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
        }
        if (sec >= 30 && activeRecorder?.state === "recording") window.toggleCleanScreenRecord();
      }, 500);
      window.playTerminalSfx?.("open");
      window.triggerModToast?.("RECORDING STARTED", "CLEAN CAPTURE (NO CRT) • MAX 30S");
    } catch (_) {
      window.triggerModToast?.("RECORD ERROR", "FAILED TO START SCREEN RECORDER.");
    }
  };
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.renderGalleryApp = async function () {
    const root = document.getElementById("gallery-app-root");
    if (!root) return;
    const allItems = await window.getAllGalleryItems();
    const items = activeFilter === "all" ? allItems : allItems.filter((i) => i.type === activeFilter);
    const selected = items.find((i) => i.id === previewItemId) || items[0] || null;
    if (selected) previewItemId = selected.id;

    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap;">
        <div style="display:flex;gap:4px;">
          <button class="gtag-btn ${activeFilter === "all" ? "active" : ""}" style="font-size:6.5px;padding:4px 7px;" data-gal-filter="all">ALL (${allItems.length})</button>
          <button class="gtag-btn ${activeFilter === "image" ? "active" : ""}" style="font-size:6.5px;padding:4px 7px;" data-gal-filter="image">PHOTOS</button>
          <button class="gtag-btn ${activeFilter === "video" ? "active" : ""}" style="font-size:6.5px;padding:4px 7px;" data-gal-filter="video">VIDEOS</button>
        </div>
        <div style="display:flex;gap:5px;">
          <button id="gal-btn-snap" class="gtag-btn" style="font-size:6.5px;padding:4px 7px;">📸 SNAP [P]</button>
          <button id="gal-btn-rec" class="gtag-btn modfeat-tab-btn" style="font-size:6.5px;padding:4px 7px;">${activeRecorder?.state === "recording" ? "⏹ STOP [R]" : "⏺ REC [R]"}</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1.1fr 1.2fr;gap:8px;height:calc(100% - 34px);min-height:220px;">
        <div id="gal-grid-col" style="border:1px solid #38bdf8;background:rgba(4,14,22,0.8);padding:6px;overflow-y:auto;display:grid;grid-template-columns:repeat(2,1fr);gap:6px;align-content:start;"></div>
        <div id="gal-preview-col" style="border:1px solid #38bdf8;background:rgba(4,14,22,0.88);padding:8px;display:flex;flex-direction:column;justify-content:space-between;"></div>
      </div>`;

    root.querySelectorAll("[data-gal-filter]").forEach((btn) => {
      btn.onclick = () => { activeFilter = btn.dataset.galFilter; window.renderGalleryApp(); };
    });
    root.querySelector("#gal-btn-snap").onclick = () => window.takeCleanScreenshot();
    root.querySelector("#gal-btn-rec").onclick = () => window.toggleCleanScreenRecord();

    const gridCol = root.querySelector("#gal-grid-col");
    if (!items.length) {
      gridCol.innerHTML = `<div style="grid-column:1/-1;font-size:6.5px;color:#7dd3fc;padding:10px;line-height:1.6;">NO CAPTURES YET. PRESS [P] IN-GAME FOR A CLEAN SNAPSHOT OR [R] TO RECORD VIDEO!</div>`;
    } else {
      items.forEach((item) => {
        const card = document.createElement("div");
        const isSel = selected && item.id === selected.id;
        card.style.cssText = `border:1.5px solid ${isSel ? "#ffe135" : "#2563eb"};background:#06131f;padding:4px;cursor:pointer;display:flex;flex-direction:column;gap:4px;`;
        const badge = item.type === "video" ? `🎬 ${item.duration || 1}S` : "📸 IMG";
        card.innerHTML = `<div style="font-size:6px;color:#38bdf8;display:flex;justify-content:space-between;"><span>${badge}</span><span>${item.room || ""}</span></div><div style="font-size:6px;color:#e0f2fe;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${item.title}</div>`;
        card.onclick = () => { previewItemId = item.id; window.renderGalleryApp(); };
        gridCol.appendChild(card);
      });
    }

    const prevCol = root.querySelector("#gal-preview-col");
    if (!selected) {
      prevCol.innerHTML = `<div style="font-size:6.5px;color:#7dd3fc;margin:auto;">SELECT A CAPTURE TO PREVIEW, EDIT, OR POST</div>`;
      return;
    }

    const mediaUrl = URL.createObjectURL(selected.blob);
    const mediaHtml = selected.type === "video"
      ? `<video src="${mediaUrl}" controls autoplay loop muted style="width:100%;max-height:145px;background:#000;border:1px solid #38bdf8;"></video>`
      : `<img src="${mediaUrl}" style="width:100%;max-height:145px;object-fit:contain;background:#000;border:1px solid #38bdf8;" />`;

    prevCol.innerHTML = `
      <div>
        <div style="font-size:7px;color:#38bdf8;margin-bottom:5px;">${selected.title} (${(selected.blob.size / 1024).toFixed(1)} KB)</div>
        ${mediaHtml}
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;">
        <button id="gal-act-edit" class="gtag-btn vip-tab-btn" style="flex:1;font-size:6.5px;">🎬 EDIT &amp; POST</button>
        <button id="gal-act-dl" class="gtag-btn" style="font-size:6.5px;">SAVE FILE</button>
        <button id="gal-act-del" class="gtag-btn modfeat-tab-btn" style="font-size:6.5px;">DEL</button>
      </div>`;

    prevCol.querySelector("#gal-act-edit").onclick = () => {
      window.openMediaInStudioEditor?.(selected.id);
    };
    prevCol.querySelector("#gal-act-dl").onclick = () => {
      downloadBlob(selected.blob, `${selected.title}.${selected.type === "video" ? "webm" : "webp"}`);
    };
    prevCol.querySelector("#gal-act-del").onclick = async () => {
      await deleteGalleryItem(selected.id);
      previewItemId = null;
      window.renderGalleryApp();
    };
  };
})();
