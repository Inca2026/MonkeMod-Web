(function initGorillaStudioEditor() {
  "use strict";

  const BG_TRACKS = [
    { id: "none", name: "NO BGM", bpm: 0, notes: [] },
    { id: "custom_song", name: "★ UPLOADED CUSTOM SONG", bpm: 0, notes: [] },
    { id: "stump_chill", name: "STUMP LO-FI (95 BPM)", bpm: 95, notes: [261.6, 329.6, 392.0, 493.9, 392.0, 329.6] },
    { id: "lava_chase", name: "LAVA CHASE (140 BPM)", bpm: 140, notes: [146.8, 174.6, 220.0, 293.7, 261.6, 220.0] },
    { id: "forest_hop", name: "FOREST HOP (118 BPM)", bpm: 118, notes: [329.6, 392.0, 523.3, 659.3, 523.3, 392.0] }
  ];
  const BASE_SFX = [
    "none", "tag", "roundstart", "monke", "lava",
    "computer", "win", "banshee", "airhorn", "shinyrock"
  ];
  const ED_RECIPES = {
    ed_montage: { filter: "none", overlay: "cinematic", pulseZoom: true, vignette: true, text: "GGS1 MONTAGE" },
    ed_vhs: { filter: "gameboy", overlay: "vhs", pulseZoom: false, vignette: true, text: "STUMP TAPE" },
    ed_deepfry: { filter: "deepfried", overlay: "rec_hud", pulseZoom: true, vignette: false, text: "TAGGED!!" },
    ed_clean: { filter: "none", overlay: "none", pulseZoom: false, vignette: false, text: "" }
  };

  let project = {
    title: "MY MONKE EDIT", clips: [], texts: [], stickers: [],
    filter: "none", overlay: "none", mirror: false, vignette: false, pulseZoom: false,
    brightness: 100, contrast: 100, saturation: 100,
    clipVolume: 100, bgMusic: "none", bgVolume: 65, customSongOffset: 0,
    sfxCue: "none", sfxTime: 0.5
  };

  let customSongAudio = null, customSongName = "";
  let activeTab = "clips", selectedClipIdx = 0, playheadSec = 0, lastTickMs = 0;
  let isPlaying = false, isRendering = false, rafId = null, bgmTimer = null, sfxPlayedInPass = false;
  let activeVidEl = null, activeClipId = "", draggingItem = null;
  let customEmojis = [];
  const mediaCache = new Map(), stickerImgCache = new Map(), vidAudioSrcMap = new WeakMap();

  function getSfxOptions() {
    const owned = window.getOwnedSfxPacks?.() || [];
    return [...BASE_SFX, ...owned.filter((s) => !BASE_SFX.includes(s))];
  }

  function applyEditorRecipe(recipeId) {
    const r = ED_RECIPES[recipeId];
    if (!r) return;
    project.filter = r.filter;
    project.overlay = r.overlay;
    project.pulseZoom = r.pulseZoom;
    project.vignette = r.vignette;
    if (r.text) {
      project.texts.push({
        text: r.text, x: 50, y: 22, size: 16, color: "#ffe135",
        bg: true, start: 0, end: Math.max(1.5, Math.min(3, getTotalDuration()))
      });
    }
    window.playTerminalSfx?.("open");
    window.renderStudioEditorApp?.();
  }

  async function loadMonkeEmojisForEditor() {
    if (customEmojis.length) return customEmojis;
    try {
      const res = await fetch(`./emoji/emojis.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) {
          customEmojis = list.filter((e) => e?.name && e?.file).map((e) => ({ name: e.name, src: `emoji/${e.file}` }));
          customEmojis.forEach((em) => { const img = new Image(); img.src = em.src; stickerImgCache.set(em.src, img); });
        }
      }
    } catch (_) {}
    return customEmojis;
  }

  function getTotalDuration() {
    return project.clips.reduce((acc, c) => acc + Math.max(0.15, (c.trimEnd - c.trimStart) / (c.speed || 1)), 0);
  }

  async function ensureMediaElement(galleryItem) {
    if (!galleryItem) return null;
    if (mediaCache.has(galleryItem.id)) return mediaCache.get(galleryItem.id);
    const url = URL.createObjectURL(galleryItem.blob);
    if (galleryItem.type === "video") {
      const vid = document.createElement("video");
      vid.src = url; vid.playsInline = true; vid.preload = "auto";
      await new Promise((r) => { vid.onloadedmetadata = r; vid.onerror = r; });
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : (galleryItem.duration || 4);
      const entry = { type: "video", el: vid, url, duration: dur };
      mediaCache.set(galleryItem.id, entry);
      return entry;
    }
    const img = new Image(); img.src = url;
    await new Promise((r) => { img.onload = r; img.onerror = r; });
    const entry = { type: "image", el: img, url, duration: 3.0 };
    mediaCache.set(galleryItem.id, entry);
    return entry;
  }
  window.openMediaInStudioEditor = async function (galleryId) {
    const item = await window.getGalleryItemById?.(galleryId);
    const loaded = await ensureMediaElement(item);
    if (!loaded) return;
    project.clips = [{
      id: `c_${Date.now()}`, galleryId: item.id, title: item.title, type: item.type,
      duration: loaded.duration, trimStart: 0, trimEnd: loaded.duration, speed: 1.0, transition: "cut"
    }];
    selectedClipIdx = 0; playheadSec = 0;
    window.openGorillaApp?.("editor");
  };

  async function appendClipFromGallery(galleryId) {
    const item = await window.getGalleryItemById?.(galleryId);
    const loaded = await ensureMediaElement(item);
    if (!loaded) return;
    project.clips.push({
      id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      galleryId: item.id, title: item.title, type: item.type,
      duration: loaded.duration, trimStart: 0, trimEnd: loaded.duration, speed: 1.0, transition: "crossfade"
    });
    selectedClipIdx = project.clips.length - 1;
    window.renderStudioEditorApp?.();
  }

  function splitClipAtPlayhead() {
    const slot = getClipAtTimelineTime(playheadSec);
    if (!slot) return;
    const c = slot.clip, splitPoint = c.trimStart + slot.localTime * (c.speed || 1);
    if (splitPoint - c.trimStart < 0.25 || c.trimEnd - splitPoint < 0.25) {
      window.triggerModToast?.("SPLIT CLIP", "MOVE PLAYHEAD FURTHER INSIDE THE CLIP.");
      return;
    }
    const leftClip = { ...c, id: `c_${Date.now()}_a`, trimEnd: Number(splitPoint.toFixed(2)) };
    const rightClip = { ...c, id: `c_${Date.now()}_b`, trimStart: Number(splitPoint.toFixed(2)), transition: "cut" };
    project.clips.splice(slot.index, 1, leftClip, rightClip);
    selectedClipIdx = slot.index + 1;
    window.playTerminalSfx?.("click");
    window.triggerModToast?.("CLIP SPLIT", "CUT INTO 2 CLIPS.");
    window.renderStudioEditorApp?.();
  }

  function handleCustomSongUpload(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    if (customSongAudio) customSongAudio.pause();
    customSongAudio = new Audio(url);
    customSongAudio.preload = "auto";
    customSongName = file.name.slice(0, 26);
    project.bgMusic = "custom_song";
    window.playTerminalSfx?.("open");
    window.triggerModToast?.("SONG LOADED", customSongName.toUpperCase());
    window.renderStudioEditorApp?.();
  }

  function startBgmSynth(destNode = null, audioCtx = null) {
    stopBgmSynth();
    if (project.bgMusic === "custom_song" && customSongAudio) {
      customSongAudio.volume = Math.max(0, Math.min(1, (project.bgVolume ?? 65) / 100));
      try {
        customSongAudio.currentTime = (project.customSongOffset || 0) + playheadSec;
        if (destNode && audioCtx) {
          let src = vidAudioSrcMap.get(customSongAudio);
          if (!src) { src = audioCtx.createMediaElementSource(customSongAudio); vidAudioSrcMap.set(customSongAudio, src); }
          src.connect(destNode);
          src.connect(audioCtx.destination);
        }
        customSongAudio.play().catch(() => {});
      } catch (_) {}
      return;
    }
    const track = BG_TRACKS.find((t) => t.id === project.bgMusic);
    if (!track || !track.notes.length || project.bgVolume <= 0) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    window.__isGorillaOsAudio = true;
    const ctx = audioCtx || new Ctx();
    window.__isGorillaOsAudio = false;
    let step = 0;
    bgmTimer = setInterval(() => {
      if (!isPlaying && !isRendering) { stopBgmSynth(); return; }
      try {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = step % 4 === 0 ? "triangle" : "square";
        osc.frequency.value = track.notes[step % track.notes.length];
        gain.gain.setValueAtTime((project.bgVolume / 100) * 0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
        osc.connect(gain); gain.connect(destNode || ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.19);
        step += 1;
      } catch (_) {}
    }, Math.round(60000 / track.bpm));
  }

  function stopBgmSynth() {
    if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
    if (customSongAudio && !customSongAudio.paused) customSongAudio.pause();
  }
  function getClipAtTimelineTime(tSec) {
    let cursor = 0;
    for (let i = 0; i < project.clips.length; i++) {
      const c = project.clips[i];
      const len = Math.max(0.15, (c.trimEnd - c.trimStart) / (c.speed || 1));
      if (tSec >= cursor && tSec <= cursor + len) return { clip: c, index: i, localTime: tSec - cursor, clipLength: len };
      cursor += len;
    }
    const last = project.clips[project.clips.length - 1];
    return last ? { clip: last, index: project.clips.length - 1, localTime: 0, clipLength: 1 } : null;
  }

  function buildCanvasFilterString() {
    const parts = [`brightness(${project.brightness}%)`, `contrast(${project.contrast}%)`, `saturate(${project.saturation}%)`];
    if (project.filter === "nightvision") parts.push("hue-rotate(95deg) saturate(220%) contrast(135%)");
    else if (project.filter === "lavavision") parts.push("hue-rotate(-35deg) saturate(260%) contrast(140%)");
    else if (project.filter === "gameboy") parts.push("grayscale(100%) sepia(100%) hue-rotate(55deg) contrast(145%)");
    else if (project.filter === "deepfried") parts.push("saturate(320%) contrast(190%)");
    else if (project.filter === "xray") parts.push("invert(100%) contrast(130%)");
    return parts.join(" ");
  }

  function syncActiveVideoPlayback(slot, forceSeek = false) {
    if (!slot) return;
    const media = mediaCache.get(slot.clip.galleryId);
    if (!media || media.type !== "video") {
      if (activeVidEl && !activeVidEl.paused) activeVidEl.pause();
      activeVidEl = null; activeClipId = "";
      return;
    }
    const vid = media.el;
    vid.volume = Math.max(0, Math.min(1, (project.clipVolume ?? 100) / 100));
    vid.playbackRate = slot.clip.speed || 1;
    const targetTime = Math.min(slot.clip.trimEnd, slot.clip.trimStart + slot.localTime * (slot.clip.speed || 1));
    if (activeVidEl && activeVidEl !== vid && !activeVidEl.paused) activeVidEl.pause();
    activeVidEl = vid;
    if (forceSeek || activeClipId !== slot.clip.id || Math.abs(vid.currentTime - targetTime) > 0.35) {
      activeClipId = slot.clip.id;
      try { vid.currentTime = targetTime; } catch (_) {}
    }
    if ((isPlaying || isRendering) && vid.paused) vid.play().catch(() => {});
    else if (!isPlaying && !isRendering && !vid.paused) vid.pause();
  }

  function paintEditorFrame(canvas, tSec, forceSeek = false) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
    ctx.save();
    ctx.fillStyle = "#050d05"; ctx.fillRect(0, 0, w, h);

    const slot = getClipAtTimelineTime(tSec);
    if (slot) {
      syncActiveVideoPlayback(slot, forceSeek);
      const media = mediaCache.get(slot.clip.galleryId);
      ctx.save();
      if (project.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
      if (project.pulseZoom) {
        const z = 1 + 0.06 * Math.abs(Math.sin(tSec * 4.5));
        ctx.translate(w / 2, h / 2); ctx.scale(z, z); ctx.translate(-w / 2, -h / 2);
      }
      ctx.filter = buildCanvasFilterString();
      if (media?.el) { try { ctx.drawImage(media.el, 0, 0, w, h); } catch (_) {} }
      ctx.restore();

      if (slot.localTime < 0.4 && slot.clip.transition !== "cut") {
        const p = 1 - slot.localTime / 0.4;
        if (slot.clip.transition === "crossfade") { ctx.fillStyle = `rgba(0,0,0,${p.toFixed(2)})`; ctx.fillRect(0, 0, w, h); }
        else if (slot.clip.transition === "flash") { ctx.fillStyle = `rgba(255,255,255,${p.toFixed(2)})`; ctx.fillRect(0, 0, w, h); }
        else if (slot.clip.transition === "wipe") { ctx.fillStyle = "#081408"; ctx.fillRect(0, 0, w * p, h); }
      }
    }
    if (project.vignette) {
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.65);
      grad.addColorStop(0, "rgba(0,0,0,0)"); grad.addColorStop(1, "rgba(0,0,0,0.75)");
      ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
    }
    if (project.overlay === "cinematic") { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h * 0.12); ctx.fillRect(0, h * 0.88, w, h * 0.12); }
    else if (project.overlay === "vhs") {
      ctx.fillStyle = "rgba(51,255,51,0.08)"; for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
      ctx.fillStyle = "#33ff33"; ctx.font = "bold 11px monospace"; ctx.fillText(`PLAY ▶ ${tSec.toFixed(1)}S`, 12, 20);
    } else if (project.overlay === "rec_hud") {
      ctx.strokeStyle = "#33ff33"; ctx.lineWidth = 2; ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = "#ff4444"; ctx.font = "bold 11px monospace"; ctx.fillText("● REC // GORILLA STUDIO", 16, 24);
    }

    project.texts.forEach((txt) => {
      if (tSec < (txt.start ?? 0) || tSec > (txt.end ?? 999)) return;
      const px = ((txt.x ?? 50) / 100) * w, py = ((txt.y ?? 50) / 100) * h;
      ctx.font = `bold ${txt.size || 18}px 'Press Start 2P', monospace`; ctx.textAlign = "center";
      if (txt.bg) { const m = ctx.measureText(txt.text || ""); ctx.fillStyle = "rgba(0,0,0,0.72)"; ctx.fillRect(px - m.width / 2 - 6, py - (txt.size || 18), m.width + 12, (txt.size || 18) + 8); }
      ctx.fillStyle = "#000"; ctx.fillText(txt.text || "", px + 2, py + 2);
      ctx.fillStyle = txt.color || "#ffffff"; ctx.fillText(txt.text || "", px, py);
    });

    project.stickers.forEach((st) => {
      if (tSec < (st.start ?? 0) || tSec > (st.end ?? 999)) return;
      const px = ((st.x ?? 50) / 100) * w, py = ((st.y ?? 50) / 100) * h, sz = st.size || 46;
      const img = st.src ? stickerImgCache.get(st.src) : null;
      if (img && img.complete && img.naturalWidth > 0) ctx.drawImage(img, px - sz / 2, py - sz / 2, sz, sz);
    });
    ctx.restore();
  }
  async function renderAndExportProject(postAfterRender = false) {
    if (!project.clips.length || isRendering) { window.triggerModToast?.("STUDIO EDITOR", "ADD A CLIP FIRST."); return; }
    stopPlaybackLoop();
    const isSinglePhoto = project.clips.length === 1 && project.clips[0].type === "image";

    if (isSinglePhoto) {
      const photoCanvas = document.createElement("canvas");
      photoCanvas.width = 960; photoCanvas.height = 540;
      paintEditorFrame(photoCanvas, 0, true);
      const imgBlob = await new Promise((r) => photoCanvas.toBlob(r, "image/webp", 0.92));
      if (!imgBlob) return;
      const id = `edit_img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const dbReq = indexedDB.open("GorillaOS_GalleryDB", 1);
      await new Promise((resolve) => {
        dbReq.onsuccess = () => {
          const tx = dbReq.result.transaction("captures", "readwrite");
          tx.objectStore("captures").put({
            id, type: "image", title: project.title || "MONKE_PHOTO",
            blob: imgBlob, mime: "image/webp", createdAt: Date.now(), room: "STUDIO"
          });
          tx.oncomplete = resolve; tx.onerror = resolve;
        };
        dbReq.onerror = resolve;
      });
      window.playTerminalSfx?.("open");
      if (postAfterRender && typeof window.openMonkeGramComposerWithItem === "function") window.openMonkeGramComposerWithItem(id);
      else window.openGorillaApp?.("gallery");
      return;
    }

    isRendering = true;
    const totalDur = Math.max(0.5, getTotalDuration());
    const renderCanvas = document.createElement("canvas");
    renderCanvas.width = 640; renderCanvas.height = 360;
    const stream = renderCanvas.captureStream(30);

    const Ctx = window.AudioContext || window.webkitAudioContext;
    let audioCtx = null, dest = null;
    if (Ctx) {
      window.__isGorillaOsAudio = true; audioCtx = new Ctx(); window.__isGorillaOsAudio = false;
      dest = audioCtx.createMediaStreamDestination();
      project.clips.forEach((c) => {
        const m = mediaCache.get(c.galleryId);
        if (m?.type === "video" && m.el) {
          try {
            let src = vidAudioSrcMap.get(m.el);
            if (!src) { src = audioCtx.createMediaElementSource(m.el); vidAudioSrcMap.set(m.el, src); }
            src.connect(dest); src.connect(audioCtx.destination);
          } catch (_) {}
        }
      });
      dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
      startBgmSynth(dest, audioCtx);
    }

    const chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm", videoBitsPerSecond: 1800000 });
    recorder.ondataavailable = (e) => { if (e.data?.size > 0) chunks.push(e.data); };
    const donePromise = new Promise((r) => { recorder.onstop = r; });
    recorder.start(200);

    const startMs = performance.now();
    let sfxDone = false;
    while (true) {
      const elapsed = (performance.now() - startMs) / 1000;
      if (elapsed >= totalDur) break;
      if (!sfxDone && project.sfxCue !== "none" && elapsed >= (project.sfxTime || 0)) {
        sfxDone = true;
        window.playMonkeSound?.(project.sfxCue, false);
      }
      paintEditorFrame(renderCanvas, elapsed, false);
      await new Promise((r) => setTimeout(r, 16));
    }

    stopBgmSynth();
    if (activeVidEl && !activeVidEl.paused) activeVidEl.pause();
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
          id, type: "video", title: project.title || "MONKE_EDIT", blob: finalBlob,
          mime: "video/webm", duration: Math.round(totalDur), createdAt: Date.now(), room: "STUDIO"
        });
        tx.oncomplete = resolve; tx.onerror = resolve;
      };
      dbReq.onerror = resolve;
    });
    window.playTerminalSfx?.("open");
    if (postAfterRender && typeof window.openMonkeGramComposerWithItem === "function") window.openMonkeGramComposerWithItem(id);
    else window.openGorillaApp?.("gallery");
  }
  function startPlaybackLoop() {
    if (isPlaying) return;
    isPlaying = true; lastTickMs = performance.now(); sfxPlayedInPass = false; activeClipId = "";
    startBgmSynth();
    function step(now) {
      if (!isPlaying) return;
      const dt = (now - lastTickMs) / 1000; lastTickMs = now;
      const total = getTotalDuration(); playheadSec += dt;
      if (playheadSec >= total) { playheadSec = 0; sfxPlayedInPass = false; activeClipId = ""; }
      if (!sfxPlayedInPass && project.sfxCue !== "none" && playheadSec >= (project.sfxTime || 0)) {
        sfxPlayedInPass = true;
        window.playMonkeSound?.(project.sfxCue);
      }
      const canvas = document.getElementById("ed-preview-canvas");
      paintEditorFrame(canvas, playheadSec, false);
      const needle = document.getElementById("ed-tl-needle"), timeLbl = document.getElementById("ed-time-lbl");
      if (needle) needle.style.left = `${total > 0 ? Math.min(100, (playheadSec / total) * 100) : 0}%`;
      if (timeLbl) timeLbl.textContent = `${playheadSec.toFixed(1)}S / ${total.toFixed(1)}S`;
      rafId = requestAnimationFrame(step);
    }
    rafId = requestAnimationFrame(step);
  }

  function stopPlaybackLoop() {
    isPlaying = false; stopBgmSynth();
    if (activeVidEl && !activeVidEl.paused) activeVidEl.pause();
    if (rafId) cancelAnimationFrame(rafId);
  }

  function bindCanvasDrag(canvas) {
    if (!canvas) return;
    canvas.onmousedown = (e) => {
      const r = canvas.getBoundingClientRect();
      const pctX = ((e.clientX - r.left) / r.width) * 100, pctY = ((e.clientY - r.top) / r.height) * 100;
      for (let i = project.stickers.length - 1; i >= 0; i--) {
        const s = project.stickers[i];
        if (Math.hypot((s.x ?? 50) - pctX, (s.y ?? 50) - pctY) < 14) { draggingItem = s; return; }
      }
      for (let i = project.texts.length - 1; i >= 0; i--) {
        const t = project.texts[i];
        if (Math.hypot((t.x ?? 50) - pctX, (t.y ?? 50) - pctY) < 18) { draggingItem = t; return; }
      }
    };
    window.addEventListener("mousemove", (e) => {
      if (!draggingItem) return;
      const r = canvas.getBoundingClientRect();
      draggingItem.x = Math.max(5, Math.min(95, Math.round(((e.clientX - r.left) / r.width) * 100)));
      draggingItem.y = Math.max(8, Math.min(95, Math.round(((e.clientY - r.top) / r.height) * 100)));
      paintEditorFrame(canvas, playheadSec, false);
    });
    window.addEventListener("mouseup", () => { draggingItem = null; });
  }

  window.renderStudioEditorApp = async function () {
    const root = document.getElementById("editor-app-root");
    if (!root) return;
    stopPlaybackLoop();
    await loadMonkeEmojisForEditor();
    const galleryItems = (await window.getAllGalleryItems?.()) || [];
    const totalDur = getTotalDuration();

    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;margin-bottom:5px;flex-wrap:wrap;">
        <input id="ed-proj-title" type="text" maxlength="24" value="${project.title}" style="background:#051005;border:1px solid #f43f5e;color:#fff;font-family:inherit;font-size:6.5px;padding:4px 6px;width:140px;" />
        <div style="display:flex;gap:4px;align-items:center;">
          <button id="ed-play-btn" class="gtag-btn" style="font-size:6px;padding:4px 7px;">▶ PLAY</button>
          <span id="ed-time-lbl" style="font-size:6px;color:#fda4af;">${playheadSec.toFixed(1)}S / ${totalDur.toFixed(1)}S</span>
          <button id="ed-btn-split" class="gtag-btn" style="font-size:6px;padding:4px 6px;">✂ SPLIT</button>
          <button id="ed-btn-save" class="gtag-btn" style="font-size:6px;padding:4px 6px;">SAVE</button>
          <button id="ed-btn-post" class="gtag-btn vip-tab-btn" style="font-size:6px;padding:4px 6px;">POST</button>
        </div>
      </div>
      <div style="display:grid;grid-template-rows:1.25fr 0.95fr;gap:6px;height:calc(100% - 30px);min-height:245px;">
        <div style="display:grid;grid-template-columns:1.1fr 1.2fr;gap:8px;min-height:0;">
          <div style="border:1px solid #f43f5e;background:#000;display:flex;align-items:center;justify-content:center;padding:3px;">
            <canvas id="ed-preview-canvas" width="480" height="270" style="max-width:100%;max-height:100%;cursor:move;"></canvas>
          </div>
          <div style="border:1px solid #f43f5e;background:#070d12;padding:6px;display:flex;flex-direction:column;overflow-y:auto;">
            <div style="display:flex;gap:3px;margin-bottom:5px;flex-wrap:wrap;">
              <button class="gtag-btn ${activeTab === "clips" ? "active" : ""}" style="font-size:5.5px;padding:3px 5px;" data-ed-tab="clips">CLIPS</button>
              <button class="gtag-btn ${activeTab === "text" ? "active" : ""}" style="font-size:5.5px;padding:3px 5px;" data-ed-tab="text">TEXT &amp; EMOJIS</button>
              <button class="gtag-btn ${activeTab === "fx" ? "active" : ""}" style="font-size:5.5px;padding:3px 5px;" data-ed-tab="fx">FX &amp; OVERLAY</button>
              <button class="gtag-btn ${activeTab === "audio" ? "active" : ""}" style="font-size:5.5px;padding:3px 5px;" data-ed-tab="audio">AUDIO &amp; SONGS</button>
            </div>
            <div id="ed-inspector-body" style="flex:1;overflow-y:auto;font-size:6px;"></div>
          </div>
        </div>
        <div id="ed-capcut-timeline" style="border:1.5px solid #f43f5e;background:#060b10;padding:5px;display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden;"></div>
      </div>`;

    const canvasEl = root.querySelector("#ed-preview-canvas");
    bindCanvasDrag(canvasEl);
    root.querySelector("#ed-proj-title").oninput = (e) => { project.title = e.target.value || "MY MONKE EDIT"; };
    root.querySelector("#ed-btn-split").onclick = splitClipAtPlayhead;
    root.querySelector("#ed-btn-save").onclick = () => renderAndExportProject(false);
    root.querySelector("#ed-btn-post").onclick = () => renderAndExportProject(true);
    root.querySelectorAll("[data-ed-tab]").forEach((b) => { b.onclick = () => { activeTab = b.dataset.edTab; window.renderStudioEditorApp(); }; });

    const playBtn = root.querySelector("#ed-play-btn");
    playBtn.onclick = () => {
      if (isPlaying) { stopPlaybackLoop(); playBtn.textContent = "▶ PLAY"; }
      else { startPlaybackLoop(); playBtn.textContent = "⏸ PAUSE"; }
    };

    renderCapCutTimeline(root.querySelector("#ed-capcut-timeline"), canvasEl);
    renderEditorInspector(root.querySelector("#ed-inspector-body"), galleryItems);
    paintEditorFrame(canvasEl, playheadSec, true);
  };
        const r = document.createElement("div");
        r.style.cssText = "border:1px solid #334155;padding:3px;display:flex;gap:3px;align-items:center;flex-wrap:wrap;";
        r.innerHTML = `<input type="text" value="${t.text}" style="width:75px;background:#000;color:#fff;border:1px solid #555;font-size:5.5px;padding:2px;" /><input type="color" value="${t.color}" style="width:18px;height:16px;border:none;" /><button class="gtag-btn modfeat-tab-btn" style="font-size:5px;padding:2px 4px;">✕</button>`;
        const ins = r.querySelectorAll("input");
        ins[0].oninput = (e) => { t.text = e.target.value; paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
        ins[1].oninput = (e) => { t.color = e.target.value; paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
        r.querySelector("button").onclick = () => { project.texts.splice(i, 1); window.renderStudioEditorApp(); };
        list.appendChild(r);
      });
    } else if (activeTab === "fx") {
      const recipes = (window.getOwnedEditorPresets?.() || [])
        .map((r) => `<button type="button" class="gtag-btn vip-tab-btn" data-ed-rec="${r.id}" style="font-size:5px;padding:3px 5px;">${r.title}</button>`).join("");
      bodyEl.innerHTML = `<div style="display:flex;flex-direction:column;gap:4px;">${recipes ? `<div style="display:flex;gap:3px;flex-wrap:wrap;">${recipes}</div>` : ""}<div>FILTER: <select id="ed-flt" class="gtag-select" style="font-size:5.5px;"><option value="none" ${project.filter === "none" ? "selected" : ""}>CLEAN HD</option><option value="nightvision" ${project.filter === "nightvision" ? "selected" : ""}>NIGHT VISION</option><option value="lavavision" ${project.filter === "lavavision" ? "selected" : ""}>LAVA VISION</option><option value="gameboy" ${project.filter === "gameboy" ? "selected" : ""}>GAMEBOY</option><option value="deepfried" ${project.filter === "deepfried" ? "selected" : ""}>DEEP FRIED</option><option value="xray" ${project.filter === "xray" ? "selected" : ""}>X-RAY</option></select></div><div>OVERLAY: <select id="ed-ovl" class="gtag-select" style="font-size:5.5px;"><option value="none" ${project.overlay === "none" ? "selected" : ""}>NONE</option><option value="cinematic" ${project.overlay === "cinematic" ? "selected" : ""}>CINEMATIC BARS</option><option value="vhs" ${project.overlay === "vhs" ? "selected" : ""}>VHS TAPE</option><option value="rec_hud" ${project.overlay === "rec_hud" ? "selected" : ""}>REC FRAME</option></select></div><div style="display:flex;gap:4px;flex-wrap:wrap;"><button id="ed-mir" class="gtag-btn ${project.mirror ? "active" : ""}" style="font-size:5.5px;">MIRROR</button><button id="ed-vig" class="gtag-btn ${project.vignette ? "active" : ""}" style="font-size:5.5px;">VIGNETTE</button><button id="ed-pls" class="gtag-btn ${project.pulseZoom ? "active" : ""}" style="font-size:5.5px;">BEAT ZOOM</button></div><div>BRIGHTNESS (${project.brightness}%): <input id="ed-br" type="range" min="40" max="180" value="${project.brightness}" style="width:100%;" /></div><div>CONTRAST (${project.contrast}%): <input id="ed-ct" type="range" min="50" max="200" value="${project.contrast}" style="width:100%;" /></div><div>SATURATION (${project.saturation}%): <input id="ed-st" type="range" min="0" max="250" value="${project.saturation}" style="width:100%;" /></div></div>`;
      bodyEl.querySelectorAll("[data-ed-rec]").forEach((b) => { b.onclick = () => applyEditorRecipe(b.dataset.edRec); });
      bodyEl.querySelector("#ed-flt").onchange = (e) => { project.filter = e.target.value; paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
      bodyEl.querySelector("#ed-ovl").onchange = (e) => { project.overlay = e.target.value; paintEditorFrame(document.getElementById("ed-preview-canvas"), playheadSec); };
      bodyEl.querySelector("#ed-mir").onclick = () => { project.mirror = !project.mirror; window.renderStudioEditorApp(); };
      bodyEl.querySelector("#ed-vig").onclick = () => { project.vignette = !project.vignette; window.renderStudioEditorApp(); };
      bodyEl.querySelector("#ed-pls").onclick = () => { project.pulseZoom = !project.pulseZoom; window.renderStudioEditorApp(); };
      bodyEl.querySelector("#ed-br").oninput = (e) => { project.brightness = Number(e.target.value); window.renderStudioEditorApp(); };
      bodyEl.querySelector("#ed-ct").oninput = (e) => { project.contrast = Number(e.target.value); window.renderStudioEditorApp(); };
      bodyEl.querySelector("#ed-st").oninput = (e) => { project.saturation = Number(e.target.value); window.renderStudioEditorApp(); };
    } else if (activeTab === "audio") {
      const bgOpts = BG_TRACKS.map((t) => `<option value="${t.id}" ${project.bgMusic === t.id ? "selected" : ""}>${t.id === "custom_song" && customSongName ? `★ ${customSongName}` : t.name}</option>`).join("");
      const sfxOpts = getSfxOptions().map((s) => `<option value="${s}" ${project.sfxCue === s ? "selected" : ""}>${s.toUpperCase()}</option>`).join("");
      bodyEl.innerHTML = `<input id="ed-song-up" type="file" accept="audio/*" class="gtag-hidden" /><div style="display:flex;flex-direction:column;gap:5px;"><button id="ed-song-btn" class="gtag-btn vip-tab-btn" style="font-size:6px;padding:4px;">UPLOAD CUSTOM SONG</button><div>CLIP VOL (${project.clipVolume}%): <input id="ed-cvol" type="range" min="0" max="100" value="${project.clipVolume}" style="width:100%;" /></div><div>MUSIC: <select id="ed-bgm" class="gtag-select" style="font-size:5.5px;width:100%;">${bgOpts}</select></div><div>MUSIC VOL (${project.bgVolume}%): <input id="ed-bvol" type="range" min="0" max="100" value="${project.bgVolume}" style="width:100%;" /></div><div>OFFSET (S): <input id="ed-soff" type="number" step="0.5" min="0" value="${project.customSongOffset}" style="width:45px;background:#000;color:#fff;border:1px solid #555;font-size:5.5px;" /></div><div>SFX: <select id="ed-sfx" class="gtag-select" style="font-size:5.5px;">${sfxOpts}</select> AT <input id="ed-sfxt" type="number" step="0.1" value="${project.sfxTime}" style="width:38px;background:#000;color:#fff;border:1px solid #555;font-size:5.5px;" />S</div></div>`;
      const songIn = bodyEl.querySelector("#ed-song-up");
      songIn.onchange = (e) => handleCustomSongUpload(e.target.files?.[0]);
      bodyEl.querySelector("#ed-song-btn").onclick = () => songIn.click();
      bodyEl.querySelector("#ed-cvol").oninput = (e) => { project.clipVolume = Number(e.target.value); };
      bodyEl.querySelector("#ed-bgm").onchange = (e) => { project.bgMusic = e.target.value; };
      bodyEl.querySelector("#ed-bvol").oninput = (e) => { project.bgVolume = Number(e.target.value); };
      bodyEl.querySelector("#ed-soff").onchange = (e) => { project.customSongOffset = Math.max(0, Number(e.target.value) || 0); };
      bodyEl.querySelector("#ed-sfx").onchange = (e) => { project.sfxCue = e.target.value; };
      bodyEl.querySelector("#ed-sfxt").onchange = (e) => { project.sfxTime = Number(e.target.value) || 0; };
    }
  }
})();
