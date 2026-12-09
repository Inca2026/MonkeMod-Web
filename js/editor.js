(function initGorillaStudioEditor() {
  "use strict";

  const BG_TRACKS = [
    { id: "none", name: "NO BGM", bpm: 0, notes: [] },
    { id: "stump_chill", name: "STUMP LO-FI (95 BPM)", bpm: 95, notes: [261.6, 329.6, 392.0, 493.9, 392.0, 329.6] },
    { id: "lava_chase", name: "LAVA CHASE (140 BPM)", bpm: 140, notes: [146.8, 174.6, 220.0, 293.7, 261.6, 220.0] },
    { id: "forest_hop", name: "FOREST HOP (118 BPM)", bpm: 118, notes: [329.6, 392.0, 523.3, 659.3, 523.3, 392.0] }
  ];

  const SFX_LIST = ["none", "tag", "roundstart", "monke", "lava", "computer", "win", "banshee", "airhorn", "shinyrock"];

  let project = {
    title: "MY MONKE EDIT",
    clips: [],
    texts: [],
    stickers: [],
    filter: "none",
    overlay: "none",
    brightness: 100,
    contrast: 100,
    saturation: 100,
    clipVolume: 100,
    bgMusic: "none",
    bgVolume: 55,
    sfxCue: "none",
    sfxTime: 0.5
  };

  let activeTab = "clips";
  let selectedClipIdx = 0;
  let selectedTextIdx = -1;
  let isPlaying = false;
  let isRendering = false;
  let playheadSec = 0;
  let lastTickMs = 0;
  let rafId = null;
  let bgmTimer = null;
  let sfxPlayedInPass = false;

  const mediaCache = new Map();

  function getTotalDuration() {
    if (!project.clips.length) return 0;
    return project.clips.reduce((acc, c) => acc + Math.max(0.2, ((c.trimEnd - c.trimStart) / (c.speed || 1))), 0);
  }

  async function ensureMediaElement(galleryItem) {
    if (!galleryItem) return null;
    if (mediaCache.has(galleryItem.id)) return mediaCache.get(galleryItem.id);
    const url = URL.createObjectURL(galleryItem.blob);
    if (galleryItem.type === "video") {
      const vid = document.createElement("video");
      vid.src = url;
      vid.playsInline = true;
      vid.preload = "auto";
      await new Promise((r) => {
        vid.onloadedmetadata = () => r();
        vid.onerror = () => r();
      });
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : (galleryItem.duration || 4);
      const entry = { type: "video", el: vid, url, duration: dur };
      mediaCache.set(galleryItem.id, entry);
      return entry;
    } else {
      const img = new Image();
      img.src = url;
      await new Promise((r) => { img.onload = () => r(); img.onerror = () => r(); });
      const entry = { type: "image", el: img, url, duration: 3.0 };
      mediaCache.set(galleryItem.id, entry);
      return entry;
    }
  }
  window.openMediaInStudioEditor = async function (galleryId) {
    const item = await window.getGalleryItemById?.(galleryId);
    if (!item) return;
    const loaded = await ensureMediaElement(item);
    if (!loaded) return;
    project.clips = [{
      id: `clip_${Date.now()}`,
      galleryId: item.id,
      title: item.title,
      type: item.type,
      duration: loaded.duration,
      trimStart: 0,
      trimEnd: loaded.duration,
      speed: 1.0,
      transition: "cut"
    }];
    selectedClipIdx = 0;
    playheadSec = 0;
    sfxPlayedInPass = false;
    window.openGorillaApp?.("editor");
  };

  async function appendClipFromGallery(galleryId) {
    const item = await window.getGalleryItemById?.(galleryId);
    if (!item) return;
    const loaded = await ensureMediaElement(item);
    if (!loaded) return;
    project.clips.push({
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      galleryId: item.id,
      title: item.title,
      type: item.type,
      duration: loaded.duration,
      trimStart: 0,
      trimEnd: loaded.duration,
      speed: 1.0,
      transition: "crossfade"
    });
    selectedClipIdx = project.clips.length - 1;
    window.renderStudioEditorApp?.();
  }

  function startBgmSynth(destNode = null, audioCtx = null) {
    stopBgmSynth();
    const track = BG_TRACKS.find((t) => t.id === project.bgMusic);
    if (!track || !track.notes.length || project.bgVolume <= 0) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    window.__isGorillaOsAudio = true;
    const ctx = audioCtx || new Ctx();
    window.__isGorillaOsAudio = false;
    let step = 0;
    const beatMs = Math.round(60000 / track.bpm);
    bgmTimer = setInterval(() => {
      if (!isPlaying && !isRendering) { stopBgmSynth(); return; }
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = step % 4 === 0 ? "triangle" : "square";
        osc.frequency.value = track.notes[step % track.notes.length];
        const vol = (project.bgVolume / 100) * 0.12;
        gain.gain.setValueAtTime(vol, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
        osc.connect(gain);
        gain.connect(destNode || ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.19);
        step += 1;
      } catch (_) {}
    }, beatMs);
  }

  function stopBgmSynth() {
    if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
  }
  function getClipAtTimelineTime(tSec) {
    let cursor = 0;
    for (let i = 0; i < project.clips.length; i++) {
      const c = project.clips[i];
      const len = Math.max(0.2, (c.trimEnd - c.trimStart) / (c.speed || 1));
      if (tSec >= cursor && tSec <= cursor + len) {
        return { clip: c, index: i, localTime: tSec - cursor, clipLength: len };
      }
      cursor += len;
    }
    const last = project.clips[project.clips.length - 1];
    return last ? { clip: last, index: project.clips.length - 1, localTime: 0, clipLength: 1 } : null;
  }

  function buildCanvasFilterString() {
    const parts = [
      `brightness(${project.brightness}%)`,
      `contrast(${project.contrast}%)`,
      `saturate(${project.saturation}%)`
    ];
    if (project.filter === "nightvision") parts.push("hue-rotate(95deg) saturate(220%) contrast(135%)");
    else if (project.filter === "lavavision") parts.push("hue-rotate(-35deg) saturate(260%) contrast(140%)");
    else if (project.filter === "gameboy") parts.push("grayscale(100%) sepia(100%) hue-rotate(55deg) contrast(145%)");
    else if (project.filter === "deepfried") parts.push("saturate(320%) contrast(190%)");
    else if (project.filter === "xray") parts.push("invert(100%) contrast(130%)");
    return parts.join(" ");
  }

  function paintEditorFrame(canvas, tSec) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.save();
    ctx.fillStyle = "#050d05";
    ctx.fillRect(0, 0, w, h);

    const slot = getClipAtTimelineTime(tSec);
    if (slot) {
      const media = mediaCache.get(slot.clip.galleryId);
      ctx.filter = buildCanvasFilterString();
      if (media?.el) {
        if (media.type === "video") {
          const targetVidTime = Math.min(slot.clip.trimEnd, slot.clip.trimStart + slot.localTime * (slot.clip.speed || 1));
          if (Math.abs(media.el.currentTime - targetVidTime) > 0.12) {
            try { media.el.currentTime = targetVidTime; } catch (_) {}
          }
        }
        try { ctx.drawImage(media.el, 0, 0, w, h); } catch (_) {}
      }
      ctx.filter = "none";

      // Clip Transition Effect (first 0.45s of clip)
      if (slot.localTime < 0.45 && slot.clip.transition !== "cut") {
        const p = 1 - slot.localTime / 0.45;
        if (slot.clip.transition === "crossfade") {
          ctx.fillStyle = `rgba(0, 0, 0, ${p.toFixed(2)})`;
          ctx.fillRect(0, 0, w, h);
        } else if (slot.clip.transition === "flash") {
          ctx.fillStyle = `rgba(255, 255, 255, ${p.toFixed(2)})`;
          ctx.fillRect(0, 0, w, h);
        } else if (slot.clip.transition === "wipe") {
          ctx.fillStyle = "#081408";
          ctx.fillRect(0, 0, w * p, h);
        }
      }
    }
    // Overlays
    if (project.overlay === "cinematic") {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h * 0.12);
      ctx.fillRect(0, h * 0.88, w, h * 0.12);
    } else if (project.overlay === "vhs") {
      ctx.fillStyle = "rgba(51, 255, 51, 0.08)";
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
      ctx.fillStyle = "#33ff33";
      ctx.font = "bold 11px monospace";
      ctx.fillText(`PLAY ▶ ${tSec.toFixed(1)}S`, 12, 20);
    } else if (project.overlay === "rec_hud") {
      ctx.strokeStyle = "#33ff33";
      ctx.lineWidth = 2;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = "#ff4444";
      ctx.font = "bold 11px monospace";
      ctx.fillText("● REC // GORILLA STUDIO", 16, 24);
    }

    // Time-Windowed On-Screen Text (Supports Cutting Out Text at Exact Times)
    project.texts.forEach((txt) => {
      if (tSec < (txt.start ?? 0) || tSec > (txt.end ?? 999)) return;
      const px = ((txt.x ?? 50) / 100) * w;
      const py = ((txt.y ?? 50) / 100) * h;
      ctx.font = `bold ${txt.size || 20}px 'Press Start 2P', monospace`;
      ctx.textAlign = "center";
      if (txt.bg) {
        const metrics = ctx.measureText(txt.text || "");
        const pad = 8;
        ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
        ctx.fillRect(px - metrics.width / 2 - pad, py - (txt.size || 20), metrics.width + pad * 2, (txt.size || 20) + 10);
      }
      ctx.fillStyle = "#000";
      ctx.fillText(txt.text || "", px + 2, py + 2);
      ctx.fillStyle = txt.color || "#ffffff";
      ctx.fillText(txt.text || "", px, py);
    });

    // Emoji Stickers
    project.stickers.forEach((st) => {
      if (tSec < (st.start ?? 0) || tSec > (st.end ?? 999)) return;
      ctx.font = `${st.size || 28}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(st.emoji || "🦍", ((st.x ?? 50) / 100) * w, ((st.y ?? 50) / 100) * h);
    });

    ctx.restore();
  }

  async function renderAndExportProject(postAfterRender = false) {
    if (!project.clips.length || isRendering) {
      window.triggerModToast?.("STUDIO EDITOR", "ADD AT LEAST ONE CLIP FIRST.");
      return;
    }
    isPlaying = false;
    isRendering = true;
    const totalDur = Math.max(0.5, getTotalDuration());
    const renderCanvas = document.createElement("canvas");
    renderCanvas.width = 640;
    renderCanvas.height = 360;

    const stream = renderCanvas.captureStream(30);
    const Ctx = window.AudioContext || window.webkitAudioContext;
    let audioCtx = null, dest = null;
    if (Ctx) {
      window.__isGorillaOsAudio = true;
      audioCtx = new Ctx();
      window.__isGorillaOsAudio = false;
      dest = audioCtx.createMediaStreamDestination();
      dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
      startBgmSynth(dest, audioCtx);
    }

    const chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm", videoBitsPerSecond: 1600000 });
    recorder.ondataavailable = (e) => { if (e.data?.size > 0) chunks.push(e.data); };

    const donePromise = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.start(200);
    window.triggerModToast?.("RENDERING VIDEO", `EXPORTING ${totalDur.toFixed(1)}S EDIT...`);

    const startMs = performance.now();
    let sfxDone = false;
    while (true) {
      const elapsed = (performance.now() - startMs) / 1000;
      if (elapsed >= totalDur) break;
      if (!sfxDone && project.sfxCue !== "none" && elapsed >= (project.sfxTime || 0)) {
        sfxDone = true;
        window.playMonkeSound?.(project.sfxCue, false);
      }
      paintEditorFrame(renderCanvas, elapsed);
      await new Promise((r) => setTimeout(r, 33));
    }

    stopBgmSynth();
    recorder.stop();
    await donePromise;
    stream.getTracks().forEach((t) => t.stop());
    if (audioCtx) try { audioCtx.close(); } catch (_) {}
    isRendering = false;

    const finalBlob = new Blob(chunks, { type: "video/webm" });
    const id = `edit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const dbReq = indexedDB.open("GorillaOS_GalleryDB", 1);
    await new Promise((resolve) => {
      dbReq.onsuccess = () => {
        const tx = dbReq.result.transaction("captures", "readwrite");
        tx.objectStore("captures").put({
          id, type: "video", title: project.title || "MONKE_EDIT",
          blob: finalBlob, mime: "video/webm", duration: Math.round(totalDur),
          createdAt: Date.now(), room: window.currentPhotonTelemetry?.code || "STUDIO"
        });
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      };
      dbReq.onerror = resolve;
    });

    window.playTerminalSfx?.("open");
    window.triggerModToast?.("EXPORT COMPLETE", "SAVED TO GALLERY!");
    if (postAfterRender && typeof window.openMonkeGramComposerWithItem === "function") {
      window.openMonkeGramComposerWithItem(id);
    } else {
      window.openGorillaApp?.("gallery");
    }
  }
  function startPlaybackLoop() {
    if (isPlaying) return;
    isPlaying = true;
    lastTickMs = performance.now();
    sfxPlayedInPass = false;
    startBgmSynth();

    function step(now) {
      if (!isPlaying) return;
      const dt = (now - lastTickMs) / 1000;
      lastTickMs = now;
      const total = getTotalDuration();
      playheadSec += dt;
      if (playheadSec >= total) {
        playheadSec = 0;
        sfxPlayedInPass = false;
      }
      if (!sfxPlayedInPass && project.sfxCue !== "none" && playheadSec >= (project.sfxTime || 0)) {
        sfxPlayedInPass = true;
        window.playMonkeSound?.(project.sfxCue);
      }
      const canvas = document.getElementById("ed-preview-canvas");
      paintEditorFrame(canvas, playheadSec);
      const scrub = document.getElementById("ed-scrubber");
      const timeLbl = document.getElementById("ed-time-lbl");
      if (scrub) scrub.value = total > 0 ? String((playheadSec / total) * 100) : "0";
      if (timeLbl) timeLbl.textContent = `${playheadSec.toFixed(1)}S / ${total.toFixed(1)}S`;
      rafId = requestAnimationFrame(step);
    }
    rafId = requestAnimationFrame(step);
  }

  function stopPlaybackLoop() {
    isPlaying = false;
    stopBgmSynth();
    if (rafId) cancelAnimationFrame(rafId);
  }

  window.renderStudioEditorApp = async function () {
    const root = document.getElementById("editor-app-root");
    if (!root) return;
    stopPlaybackLoop();
    const galleryItems = (await window.getAllGalleryItems?.()) || [];
    const totalDur = getTotalDuration();

    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap;">
        <input id="ed-proj-title" type="text" maxlength="24" value="${project.title}" style="background:#051005;border:1px solid #f43f5e;color:#fff;font-family:inherit;font-size:7px;padding:4px 6px;width:155px;" />
        <div style="display:flex;gap:4px;">
          <button id="ed-btn-save" class="gtag-btn" style="font-size:6.5px;padding:4px 7px;">💾 SAVE TO GALLERY</button>
          <button id="ed-btn-post" class="gtag-btn vip-tab-btn" style="font-size:6.5px;padding:4px 7px;">🚀 EXPORT &amp; POST</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1.15fr 1.15fr;gap:8px;height:calc(100% - 32px);min-height:225px;">
        <div style="border:1px solid #f43f5e;background:#070d12;padding:6px;display:flex;flex-direction:column;justify-content:space-between;">
          <canvas id="ed-preview-canvas" width="480" height="270" style="width:100%;background:#000;border:1px solid #334155;"></canvas>
          <div style="display:flex;align-items:center;gap:6px;margin-top:5px;">
            <button id="ed-play-btn" class="gtag-btn" style="font-size:6.5px;padding:4px 8px;">▶ PLAY</button>
            <input id="ed-scrubber" type="range" min="0" max="100" step="0.5" value="0" style="flex:1;" />
            <span id="ed-time-lbl" style="font-size:6px;color:#fda4af;">0.0S / ${totalDur.toFixed(1)}S</span>
          </div>
          <div style="display:flex;gap:4px;margin-top:5px;border-top:1px solid #1e293b;padding-top:5px;overflow-x:auto;" id="ed-timeline-strip"></div>
        </div>
        <div style="border:1px solid #f43f5e;background:#070d12;padding:6px;display:flex;flex-direction:column;overflow-y:auto;">
          <div style="display:flex;gap:3px;margin-bottom:6px;flex-wrap:wrap;">
            <button class="gtag-btn ${activeTab === "clips" ? "active" : ""}" style="font-size:6px;padding:3px 5px;" data-ed-tab="clips">CLIPS</button>
            <button class="gtag-btn ${activeTab === "text" ? "active" : ""}" style="font-size:6px;padding:3px 5px;" data-ed-tab="text">TEXT CUT</button>
            <button class="gtag-btn ${activeTab === "fx" ? "active" : ""}" style="font-size:6px;padding:3px 5px;" data-ed-tab="fx">FX &amp; OVERLAY</button>
            <button class="gtag-btn ${activeTab === "audio" ? "active" : ""}" style="font-size:6px;padding:3px 5px;" data-ed-tab="audio">AUDIO &amp; BGM</button>
          </div>
          <div id="ed-inspector-body" style="flex:1;overflow-y:auto;font-size:6.5px;"></div>
        </div>
      </div>`;

    root.querySelector("#ed-proj-title").oninput = (e) => { project.title = e.target.value || "MY MONKE EDIT"; };
    root.querySelector("#ed-btn-save").onclick = () => renderAndExportProject(false);
    root.querySelector("#ed-btn-post").onclick = () => renderAndExportProject(true);
    root.querySelectorAll("[data-ed-tab]").forEach((b) => {
      b.onclick = () => { activeTab = b.dataset.edTab; window.renderStudioEditorApp(); };
    });

    const playBtn = root.querySelector("#ed-play-btn");
    playBtn.onclick = () => {
      if (isPlaying) { stopPlaybackLoop(); playBtn.textContent = "▶ PLAY"; }
      else { startPlaybackLoop(); playBtn.textContent = "⏸ PAUSE"; }
    };
    root.querySelector("#ed-scrubber").oninput = (e) => {
      stopPlaybackLoop();
      playBtn.textContent = "▶ PLAY";
      playheadSec = (Number(e.target.value) / 100) * getTotalDuration();
      paintEditorFrame(root.querySelector("#ed-preview-canvas"), playheadSec);
      root.querySelector("#ed-time-lbl").textContent = `${playheadSec.toFixed(1)}S / ${getTotalDuration().toFixed(1)}S`;
    };

    renderTimelineStrip(root.querySelector("#ed-timeline-strip"));
    renderEditorInspector(root.querySelector("#ed-inspector-body"), galleryItems);
    paintEditorFrame(root.querySelector("#ed-preview-canvas"), playheadSec);
  };
  function renderTimelineStrip(stripEl) {
    if (!stripEl) return;
    stripEl.innerHTML = "";
    project.clips.forEach((c, idx) => {
      const pill = document.createElement("div");
      const active = idx === selectedClipIdx;
      pill.style.cssText = `border:1px solid ${active ? "#ffe135" : "#f43f5e"};background:${active ? "#2a0e16" : "#111827"};padding:3px 6px;font-size:6px;color:#fff;cursor:pointer;white-space:nowrap;`;
      pill.textContent = `#${idx + 1} ${c.title.slice(0, 10)} (${(c.trimEnd - c.trimStart).toFixed(1)}S)`;
      pill.onclick = () => { selectedClipIdx = idx; window.renderStudioEditorApp(); };
      stripEl.appendChild(pill);
    });
  }

  function renderEditorInspector(bodyEl, galleryItems) {
    if (!bodyEl) return;
    if (activeTab === "clips") {
      const clip = project.clips[selectedClipIdx];
      const opts = galleryItems.map((g) => `<option value="${g.id}">${g.title} (${g.type.toUpperCase()})</option>`).join("");
      bodyEl.innerHTML = `
        <div style="margin-bottom:6px;display:flex;gap:4px;">
          <select id="ed-add-sel" class="gtag-select" style="flex:1;font-size:6px;">${opts || "<option value=''>NO GALLERY ITEMS</option>"}</select>
          <button id="ed-add-clip-btn" class="gtag-btn" style="font-size:6px;">+ COMBINE</button>
        </div>
        ${clip ? `
          <div style="border:1px solid #334155;padding:6px;display:flex;flex-direction:column;gap:5px;">
            <div style="color:#fda4af;">CLIP #${selectedClipIdx + 1}: ${clip.title}</div>
            <div>TRIM START (${clip.trimStart.toFixed(1)}S): <input id="ed-trim-s" type="range" min="0" max="${clip.duration}" step="0.1" value="${clip.trimStart}" style="width:100%;" /></div>
            <div>TRIM END (${clip.trimEnd.toFixed(1)}S): <input id="ed-trim-e" type="range" min="0.2" max="${clip.duration}" step="0.1" value="${clip.trimEnd}" style="width:100%;" /></div>
            <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
              <span>SPD:</span>
              <select id="ed-spd" class="gtag-select" style="font-size:6px;">
                <option value="0.5" ${clip.speed === 0.5 ? "selected" : ""}>0.5X</option>
                <option value="1" ${clip.speed === 1 ? "selected" : ""}>1.0X</option>
                <option value="1.5" ${clip.speed === 1.5 ? "selected" : ""}>1.5X</option>
                <option value="2" ${clip.speed === 2 ? "selected" : ""}>2.0X</option>
              </select>
              <span>TRN:</span>
              <select id="ed-trn" class="gtag-select" style="font-size:6px;">
                <option value="cut" ${clip.transition === "cut" ? "selected" : ""}>CUT</option>
                <option value="crossfade" ${clip.transition === "crossfade" ? "selected" : ""}>FADE</option>
                <option value="flash" ${clip.transition === "flash" ? "selected" : ""}>FLASH</option>
                <option value="wipe" ${clip.transition === "wipe" ? "selected" : ""}>WIPE</option>
              </select>
            </div>
            <div style="display:flex;gap:4px;">
              <button id="ed-mv-l" class="gtag-btn" style="font-size:6px;">&lt; MOVE</button>
              <button id="ed-mv-r" class="gtag-btn" style="font-size:6px;">MOVE &gt;</button>
              <button id="ed-del-c" class="gtag-btn modfeat-tab-btn" style="font-size:6px;">REMOVE</button>
            </div>
          </div>` : `<div>SELECT OR ADD A CLIP FROM YOUR GALLERY TO BEGIN EDITING.</div>`}`;

      bodyEl.querySelector("#ed-add-clip-btn").onclick = () => { const id = bodyEl.querySelector("#ed-add-sel")?.value; if (id) appendClipFromGallery(id); };
      if (clip) {
        bodyEl.querySelector("#ed-trim-s").oninput = (e) => { clip.trimStart = Math.min(Number(e.target.value), clip.trimEnd - 0.2); window.renderStudioEditorApp(); };
        bodyEl.querySelector("#ed-trim-e").oninput = (e) => { clip.trimEnd = Math.max(Number(e.target.value), clip.trimStart + 0.2); window.renderStudioEditorApp(); };
        bodyEl.querySelector("#ed-spd").onchange = (e) => { clip.speed = Number(e.target.value); window.renderStudioEditorApp(); };
        bodyEl.querySelector("#ed-trn").onchange = (e) => { clip.transition = e.target.value; };
        bodyEl.querySelector("#ed-mv-l").onclick = () => { if (selectedClipIdx > 0) { [project.clips[selectedClipIdx - 1], project.clips[selectedClipIdx]] = [project.clips[selectedClipIdx], project.clips[selectedClipIdx - 1]]; selectedClipIdx--; window.renderStudioEditorApp(); } };
        bodyEl.querySelector("#ed-mv-r").onclick = () => { if (selectedClipIdx < project.clips.length - 1) { [project.clips[selectedClipIdx + 1], project.clips[selectedClipIdx]] = [project.clips[selectedClipIdx], project.clips[selectedClipIdx + 1]]; selectedClipIdx++; window.renderStudioEditorApp(); } };
        bodyEl.querySelector("#ed-del-c").onclick = () => { project.clips.splice(selectedClipIdx, 1); selectedClipIdx = Math.max(0, selectedClipIdx - 1); window.renderStudioEditorApp(); };
      }
    }
    else if (activeTab === "text") {
      const total = Math.max(1, getTotalDuration());
      bodyEl.innerHTML = `
        <div style="display:flex;gap:4px;margin-bottom:6px;">
          <button id="ed-add-txt" class="gtag-btn" style="font-size:6px;">+ ADD TEXT LAYER</button>
          <button id="ed-add-stk" class="gtag-btn vip-tab-btn" style="font-size:6px;">+ ADD MONKE STICKER</button>
        </div>
        <div id="ed-txt-list" style="display:flex;flex-direction:column;gap:5px;"></div>`;
      bodyEl.querySelector("#ed-add-txt").onclick = () => {
        project.texts.push({ text: "MONKE MOMENT", x: 50, y: 50, size: 18, color: "#ffe135", bg: true, start: 0, end: total });
        window.renderStudioEditorApp();
      };
      bodyEl.querySelector("#ed-add-stk").onclick = () => {
        const emojis = ["🦍", "🍌", "🔥", "💀", "👑", "⚡"];
        project.stickers.push({ emoji: emojis[project.stickers.length % emojis.length], x: 50, y: 35, size: 32, start: 0, end: total });
        window.renderStudioEditorApp();
      };
      const list = bodyEl.querySelector("#ed-txt-list");
      project.texts.forEach((t, i) => {
        const row = document.createElement("div");
        row.style.cssText = "border:1px solid #334155;padding:4px;display:flex;flex-direction:column;gap:3px;";
        row.innerHTML = `
          <div style="display:flex;gap:3px;">
            <input type="text" value="${t.text}" style="flex:1;background:#000;color:#fff;border:1px solid #555;font-size:6px;padding:2px;" />
            <input type="color" value="${t.color}" style="width:24px;height:18px;border:none;" />
            <button class="gtag-btn modfeat-tab-btn" style="font-size:5.5px;padding:2px 4px;">✕</button>
          </div>
          <div style="display:flex;gap:4px;font-size:5.5px;align-items:center;flex-wrap:wrap;">
            <span>X:${t.x}%</span><input type="range" min="5" max="95" value="${t.x}" style="width:45px;" />
            <span>Y:${t.y}%</span><input type="range" min="10" max="95" value="${t.y}" style="width:45px;" />
            <span>IN:</span><input type="number" step="0.1" min="0" max="${total}" value="${t.start}" style="width:34px;background:#000;color:#fff;border:1px solid #555;font-size:5.5px;" />
            <span>OUT:</span><input type="number" step="0.1" min="0.1" max="${total}" value="${t.end}" style="width:34px;background:#000;color:#fff;border:1px solid #555;font-size:5.5px;" />
          </div>`;
        const inputs = row.querySelectorAll("input");
        inputs[0].oninput = (e) => { t.text = e.target.value; paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
        inputs[1].oninput = (e) => { t.color = e.target.value; paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
        inputs[2].oninput = (e) => { t.x = Number(e.target.value); paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
        inputs[3].oninput = (e) => { t.y = Number(e.target.value); paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
        inputs[4].onchange = (e) => { t.start = Number(e.target.value); paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
        inputs[5].onchange = (e) => { t.end = Number(e.target.value); paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
        row.querySelector("button").onclick = () => { project.texts.splice(i, 1); window.renderStudioEditorApp(); };
        list.appendChild(row);
      });
    }
    else if (activeTab === "fx") {
      bodyEl.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:5px;">
          <div>FILTER: <select id="ed-flt" class="gtag-select" style="font-size:6px;">
            <option value="none" ${project.filter === "none" ? "selected" : ""}>CLEAN HD</option>
            <option value="nightvision" ${project.filter === "nightvision" ? "selected" : ""}>NIGHT VISION</option>
            <option value="lavavision" ${project.filter === "lavavision" ? "selected" : ""}>LAVA VISION</option>
            <option value="gameboy" ${project.filter === "gameboy" ? "selected" : ""}>GAMEBOY</option>
            <option value="deepfried" ${project.filter === "deepfried" ? "selected" : ""}>DEEP FRIED</option>
            <option value="xray" ${project.filter === "xray" ? "selected" : ""}>X-RAY INVERT</option>
          </select></div>
          <div>OVERLAY: <select id="ed-ovl" class="gtag-select" style="font-size:6px;">
            <option value="none" ${project.overlay === "none" ? "selected" : ""}>NONE</option>
            <option value="cinematic" ${project.overlay === "cinematic" ? "selected" : ""}>CINEMATIC BARS</option>
            <option value="vhs" ${project.overlay === "vhs" ? "selected" : ""}>VHS TAPE</option>
            <option value="rec_hud" ${project.overlay === "rec_hud" ? "selected" : ""}>STUDIO REC FRAME</option>
          </select></div>
          <div>BRIGHTNESS (${project.brightness}%): <input id="ed-br" type="range" min="40" max="180" value="${project.brightness}" style="width:100%;" /></div>
          <div>CONTRAST (${project.contrast}%): <input id="ed-ct" type="range" min="50" max="200" value="${project.contrast}" style="width:100%;" /></div>
          <div>SATURATION (${project.saturation}%): <input id="ed-st" type="range" min="0" max="250" value="${project.saturation}" style="width:100%;" /></div>
        </div>`;
      bodyEl.querySelector("#ed-flt").onchange = (e) => { project.filter = e.target.value; paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
      bodyEl.querySelector("#ed-ovl").onchange = (e) => { project.overlay = e.target.value; paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
      bodyEl.querySelector("#ed-br").oninput = (e) => { project.brightness = Number(e.target.value); window.renderStudioEditorApp(); };
      bodyEl.querySelector("#ed-ct").oninput = (e) => { project.contrast = Number(e.target.value); window.renderStudioEditorApp(); };
      bodyEl.querySelector("#ed-st").oninput = (e) => { project.saturation = Number(e.target.value); window.renderStudioEditorApp(); };
    } else if (activeTab === "audio") {
      const bgOpts = BG_TRACKS.map((t) => `<option value="${t.id}" ${project.bgMusic === t.id ? "selected" : ""}>${t.name}</option>`).join("");
      const sfxOpts = SFX_LIST.map((s) => `<option value="${s}" ${project.sfxCue === s ? "selected" : ""}>${s.toUpperCase()}</option>`).join("");
      bodyEl.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:6px;">
          <div>CLIP AUDIO VOL (${project.clipVolume}%): <input id="ed-cvol" type="range" min="0" max="100" value="${project.clipVolume}" style="width:100%;" /></div>
          <div>BACKGROUND MUSIC: <select id="ed-bgm" class="gtag-select" style="font-size:6px;width:100%;margin-top:3px;">${bgOpts}</select></div>
          <div>BGM VOLUME (${project.bgVolume}%): <input id="ed-bvol" type="range" min="0" max="100" value="${project.bgVolume}" style="width:100%;" /></div>
          <div>SOUNDBOARD SFX CUE: <select id="ed-sfx" class="gtag-select" style="font-size:6px;">${sfxOpts}</select> AT <input id="ed-sfxt" type="number" step="0.1" min="0" value="${project.sfxTime}" style="width:42px;background:#000;color:#fff;border:1px solid #555;font-size:6px;" />S</div>
        </div>`;
      bodyEl.querySelector("#ed-cvol").oninput = (e) => { project.clipVolume = Number(e.target.value); };
      bodyEl.querySelector("#ed-bgm").onchange = (e) => { project.bgMusic = e.target.value; };
      bodyEl.querySelector("#ed-bvol").oninput = (e) => { project.bgVolume = Number(e.target.value); };
      bodyEl.querySelector("#ed-sfx").onchange = (e) => { project.sfxCue = e.target.value; };
      bodyEl.querySelector("#ed-sfxt").onchange = (e) => { project.sfxTime = Number(e.target.value) || 0; };
    }
  }
})();
