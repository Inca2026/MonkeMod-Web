(function initGorillaMonkeGram() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const POST_EVENT = "com.gorillaos.mg.post";
  const LIKE_EVENT = "com.gorillaos.mg.like";
  const COMMENT_EVENT = "com.gorillaos.mg.comment";
  const SUB_EVENT = "com.gorillaos.mg.sub";
  const DONO_EVENT = "com.gorillaos.mg.dono";
  const MEDIA_CHUNK_EVENT = "com.gorillaos.mg.chunk";
  const BASE64_CHUNK_CHARS = 58000; // ~43.5 KB binary per state event (safe under Matrix's 65.5 KB limit)

  let cachedDataRoomId = "";
  let allPosts = new Map(), allLikes = new Map(), allComments = new Map(), allSubs = new Map(), allDonos = new Map();
  const resolvedMediaCache = new Map();

  let activeMgTab = "feed", selectedProfileUser = "", composerMediaId = "";
  let currentShortIndex = 0, hideWatchedShorts = false, shortWatchTimer = null;

  // Publishing Progress Screen State
  let publishingState = {
    active: false,
    title: "",
    status: "",
    percent: 0,
    detail: ""
  };

  // Live Streaming State (via HiveMQ MQTT)
  let liveMqttClient = null;
  let isBroadcastingLive = false;
  let liveBroadcastTimer = null;
  let liveStreamTitle = "";
  let activeLiveStreams = new Map(); // hostKey -> { hostKey, hostName, title, frameUrl, updatedAt }
  let watchingHostKey = "";
  let liveStreamChat = new Map(); // hostKey -> [{ author, text, isTip }]

  // Live Mic Audio State
  let liveMicEnabled = false;
  let liveMicStream = null;
  let liveMicRecorder = null;

  function getAuth() {
    const auth = window.getGorillaSessionAuth?.() || {};
    return {
      server: auth.server || "https://matrix.org",
      token: auth.token || "",
      meName: window.getMyGorillaName?.() || "MONKE",
      meKey: (window.getAccountUsername?.() || window.getMyGorillaName?.() || "monke").toLowerCase().replace(/[^a-z0-9_-]/g, "")
    };
  }

  function isModeratorUser() {
    return Boolean(window.isModPortalUnlocked ? window.isModPortalUnlocked() : localStorage.getItem("gtag_mod_portal_unlocked") === "1");
  }

  function getLocalSets() {
    try {
      return {
        viewedPosts: new Set(JSON.parse(localStorage.getItem("gtag_mg_viewed_posts") || "[]")),
        watchedShorts: new Set(JSON.parse(localStorage.getItem("gtag_mg_watched_shorts") || "[]")),
        notifiedPosts: new Set(JSON.parse(localStorage.getItem("gtag_mg_notified_posts") || "[]"))
      };
    } catch (_) { return { viewedPosts: new Set(), watchedShorts: new Set(), notifiedPosts: new Set() }; }
  }

  function saveLocalSet(key, setObj) {
    localStorage.setItem(key, JSON.stringify(Array.from(setObj).slice(-500)));
  }

  function markPostViewed(postId, isShort = false) {
    if (!postId) return;
    const { viewedPosts, watchedShorts } = getLocalSets();
    viewedPosts.add(postId); saveLocalSet("gtag_mg_viewed_posts", viewedPosts);
    if (isShort) { watchedShorts.add(postId); saveLocalSet("gtag_mg_watched_shorts", watchedShorts); }
  }

  function updatePublishProgress(status, percent, detail = "") {
    publishingState.status = status;
    publishingState.percent = Math.max(0, Math.min(100, Math.round(percent)));
    publishingState.detail = detail;
    const statusEl = document.getElementById("mg-pub-status");
    const barEl = document.getElementById("mg-pub-bar");
    const pctEl = document.getElementById("mg-pub-pct");
    const detEl = document.getElementById("mg-pub-detail");
    if (statusEl) statusEl.textContent = status;
    if (barEl) barEl.style.width = `${publishingState.percent}%`;
    if (pctEl) pctEl.textContent = `${publishingState.percent}%`;
    if (detEl) detEl.textContent = detail;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function fetchSingleMxcBlob(mxcUri) {
    const { server, token } = getAuth();
    const parts = (mxcUri || "").slice(6).split("/");
    if (parts.length < 2) return null;
    for (const url of [
      `${server}/_matrix/client/v1/media/download/${parts[0]}/${parts[1]}`,
      `${server}/_matrix/media/v3/download/${parts[0]}/${parts[1]}`
    ]) {
      try {
        const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (res.ok) return await res.blob();
      } catch (_) {}
    }
    return null;
  }

  async function resolvePostMediaUrl(post) {
    if (post.mediaUrl && !post.mediaUrl.startsWith("mgchunk:")) return post.mediaUrl;

    const cacheKey = post.id || post.mediaUrl || post.mxcUri;
    if (resolvedMediaCache.has(cacheKey)) return resolvedMediaCache.get(cacheKey);

    if (post.mediaUrl && post.mediaUrl.startsWith("mgchunk:")) {
      const [, prefix, totalStr] = post.mediaUrl.split(":");
      const total = Number(totalStr) || 0;
      const { server, token } = getAuth();
      const roomId = await ensureDataRoom();

      if (roomId && token && total > 0) {
        const b64Parts = new Array(total).fill("");
        const batchSize = 10;
        for (let start = 0; start < total; start += batchSize) {
          const batchIndices = [];
          for (let j = start; j < Math.min(total, start + batchSize); j++) batchIndices.push(j);

          const results = await Promise.all(batchIndices.map(async (idx) => {
            const evUrl = `${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(MEDIA_CHUNK_EVENT)}/${encodeURIComponent(`${prefix}_${idx}`)}`;
            for (let tryNum = 0; tryNum < 3; tryNum++) {
              try {
                const res = await fetch(evUrl, { headers: { Authorization: `Bearer ${token}` } });
                if (res.ok) {
                  const data = await res.json();
                  return { idx, b64: data.b64 || "" };
                }
                if (res.status === 429) await sleep(1500);
              } catch (_) {}
              await sleep(300);
            }
            return { idx, b64: "" };
          }));

          for (const r of results) {
            if (!r.b64) return "";
            b64Parts[r.idx] = r.b64;
          }
        }

        const fullB64 = b64Parts.join("");
        const byteChars = atob(fullB64);
        const byteNums = new Uint8Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) byteNums[i] = byteChars.charCodeAt(i);
        const blob = new Blob([byteNums], { type: post.mimeType || "video/webm" });
        const url = URL.createObjectURL(blob);
        resolvedMediaCache.set(cacheKey, url);
        return url;
      }
    }

    if (Array.isArray(post.mxcChunks) && post.mxcChunks.length > 0) {
      const blobs = await Promise.all(post.mxcChunks.map((u) => fetchSingleMxcBlob(u)));
      if (blobs.every(Boolean)) {
        const stitched = new Blob(blobs, { type: post.mimeType || "video/webm" });
        const url = URL.createObjectURL(stitched);
        resolvedMediaCache.set(cacheKey, url);
        return url;
      }
    }
    return "";
  }

  function blobToBase64Raw(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || "");
        const commaIdx = res.indexOf(",");
        resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function optimizeWebmKeepQuality(blob) {
    if (!blob.type.startsWith("video/") || blob.size <= 7 * 1024 * 1024) return blob;
    updatePublishProgress("OPTIMIZING HD WEBM...", 8, "KEEPING 720P QUALITY, REDUCING BITRATE...");

    return new Promise((resolve) => {
      let settled = false;
      const vid = document.createElement("video");
      const objUrl = URL.createObjectURL(blob);
      vid.src = objUrl;
      vid.muted = true;
      vid.playsInline = true;
      vid.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px;";
      document.body.appendChild(vid);

      const finish = (resultBlob) => {
        if (settled) return;
        settled = true;
        try { vid.pause(); } catch (_) {}
        try { vid.remove(); } catch (_) {}
        URL.revokeObjectURL(objUrl);
        resolve(resultBlob);
      };

      const safetyTimer = setTimeout(() => finish(blob), 25000);

      vid.onloadedmetadata = async () => {
        try {
          const srcW = vid.videoWidth || 1280;
          const srcH = vid.videoHeight || 720;
          const scale = Math.min(1, 1280 / Math.max(srcW, srcH));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(srcW * scale);
          canvas.height = Math.round(srcH * scale);

          const ctx = canvas.getContext("2d");
          const stream = canvas.captureStream(30);
          const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
            ? "video/webm;codecs=vp9"
            : "video/webm;codecs=vp8";

          const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1400000 });
          const chunks = [];
          rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
          rec.onstop = () => {
            clearTimeout(safetyTimer);
            const outBlob = new Blob(chunks, { type: "video/webm" });
            finish(outBlob.size > 0 && outBlob.size < blob.size ? outBlob : blob);
          };

          await vid.play();
          rec.start(250);

          const draw = () => {
            if (settled) return;
            if (vid.paused || vid.ended) {
              if (rec.state !== "inactive") rec.stop();
              return;
            }
            ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
            requestAnimationFrame(draw);
          };
          draw();
        } catch (_) {
          clearTimeout(safetyTimer);
          finish(blob);
        }
      };

      vid.onerror = () => {
        clearTimeout(safetyTimer);
        finish(blob);
      };
    });
  }

  async function putStateWithRetry(eventType, stateKey, contentObj) {
    const { server, token } = getAuth(), roomId = await ensureDataRoom();
    if (!token || !roomId) return false;
    const url = `${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(eventType)}/${encodeURIComponent(stateKey)}`;

    for (let attempt = 1; attempt <= 8; attempt++) {
      try {
        const res = await fetch(url, {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(contentObj)
        });
        if (res.ok) return true;
        if (res.status === 429) {
          const errData = await res.json().catch(() => ({}));
          const waitMs = Math.max(2500, (errData.retry_after_ms || 2500) + 500);
          updatePublishProgress("RATE LIMITED — WAITING...", publishingState.percent, `PAUSING ${(waitMs / 1000).toFixed(1)}S FOR MATRIX...`);
          await sleep(waitMs);
          continue;
        }
      } catch (_) {}
      if (attempt < 8) await sleep(1000 * attempt);
    }
    return false;
  }

  async function uploadMediaViaMatrixState(rawBlob) {
    const blob = await optimizeWebmKeepQuality(rawBlob);
    const sizeMb = (blob.size / 1048576).toFixed(2);
    if (blob.size > 8 * 1024 * 1024) {
      return { url: "", err: `VIDEO TOO LARGE (${sizeMb} MB) — KEEP CLIPS UNDER 8 MB` };
    }

    try {
      updatePublishProgress("ENCODING MEDIA...", 14, `PREPARING ${sizeMb} MB FOR UPLOAD...`);
      const fullB64 = await blobToBase64Raw(blob);
      const totalChunks = Math.max(1, Math.ceil(fullB64.length / BASE64_CHUNK_CHARS));
      const prefix = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const batchSize = 3; // 3 concurrent chunks + 350ms pacing prevents Matrix burst throttling

      for (let start = 0; start < totalChunks; start += batchSize) {
        const end = Math.min(totalChunks, start + batchSize);
        const pct = 15 + Math.round((start / totalChunks) * 78);
        updatePublishProgress(
          "PUBLISHING MEDIA...",
          pct,
          `UPLOADING CHUNKS ${start + 1}-${end} OF ${totalChunks} (${sizeMb} MB)`
        );

        const batchPromises = [];
        for (let i = start; i < end; i++) {
          const slice = fullB64.slice(i * BASE64_CHUNK_CHARS, (i + 1) * BASE64_CHUNK_CHARS);
          batchPromises.push(putStateWithRetry(MEDIA_CHUNK_EVENT, `${prefix}_${i}`, { b64: slice }));
        }

        const results = await Promise.all(batchPromises);
        if (!results.every(Boolean)) {
          return { url: "", err: `FAILED SAVING CHUNKS ${start + 1}-${end}/${totalChunks}` };
        }
        if (end < totalChunks) await sleep(350);
      }

      updatePublishProgress("FINALIZING POST...", 95, "WRITING POST METADATA...");
      return { url: `mgchunk:${prefix}:${totalChunks}`, mimeType: blob.type || "video/webm", err: "" };
    } catch (_) {
      return { url: "", err: "FAILED ENCODING WEBM" };
    }
  }
  function paintLiveFrameToCanvas(frameUrl) {
    const canvas = document.getElementById("mg-live-viewer-canvas");
    if (!canvas || !frameUrl) return;
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      if (canvas.width !== img.naturalWidth && img.naturalWidth > 0) {
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = frameUrl;
  }

  function initMonkeGramLiveMqtt() {
    if (liveMqttClient || typeof window.mqtt === "undefined") return;
    try {
      const cid = `mg_live_${Math.random().toString(36).slice(2, 9)}`;
      liveMqttClient = window.mqtt.connect("wss://https://hivemq.com", {
        clientId: cid,
        clean: true,
        reconnectPeriod: 3000
      });

      liveMqttClient.on("connect", () => {
        liveMqttClient.subscribe("gorillaos/monkegram/live/#");
      });

      liveMqttClient.on("message", (topic, payload) => {
        try {
          const msg = JSON.parse(payload.toString());
          if (topic === "gorillaos/monkegram/live/frame" && msg.hostKey) {
            const wasEmpty = !activeLiveStreams.has(msg.hostKey);
            activeLiveStreams.set(msg.hostKey, { ...msg, updatedAt: Date.now() });

            // Update live badge count in header if open
            const liveTabBtn = document.querySelector('[data-mg-tab="live"]');
            if (liveTabBtn) liveTabBtn.textContent = `🔴 LIVE (${activeLiveStreams.size})`;

            if (wasEmpty && activeMgTab === "live") {
              window.renderMonkeGramApp?.(true);
            } else if (activeMgTab === "live" && (watchingHostKey === msg.hostKey || !watchingHostKey)) {
              watchingHostKey = msg.hostKey;
              paintLiveFrameToCanvas(msg.frameUrl);
            }
          } else if (topic === "gorillaos/monkegram/live/audio" && msg.hostKey) {
            if (watchingHostKey === msg.hostKey && msg.hostKey !== getAuth().meKey && msg.audioDataUrl) {
              const audio = new Audio(msg.audioDataUrl);
              audio.volume = 0.85;
              audio.play().catch(() => {});
            }
          } else if (topic === "gorillaos/monkegram/live/end" && msg.hostKey) {
            activeLiveStreams.delete(msg.hostKey);
            if (watchingHostKey === msg.hostKey) {
              watchingHostKey = "";
              if (activeMgTab === "live") window.renderMonkeGramApp?.(true);
            }
          } else if (topic === "gorillaos/monkegram/live/chat" && msg.hostKey) {
            if (!liveStreamChat.has(msg.hostKey)) liveStreamChat.set(msg.hostKey, []);
            liveStreamChat.get(msg.hostKey).push(msg);
            if (watchingHostKey === msg.hostKey || (isBroadcastingLive && msg.hostKey === getAuth().meKey)) {
              renderLiveChatMessages(msg.hostKey);
            }
          }
        } catch (_) {}
      });
    } catch (_) {}
  }

  async function startLiveMicCapture() {
    if (liveMicRecorder || !navigator.mediaDevices?.getUserMedia) return;
    try {
      liveMicStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
      liveMicRecorder = new MediaRecorder(liveMicStream, { mimeType: mime, audioBitsPerSecond: 24000 });

      liveMicRecorder.ondataavailable = (ev) => {
        if (!isBroadcastingLive || !liveMicEnabled || !ev.data || ev.data.size === 0) return;
        const reader = new FileReader();
        reader.onloadend = () => {
          if (reader.result && liveMqttClient?.connected) {
            liveMqttClient.publish("gorillaos/monkegram/live/audio", JSON.stringify({
              hostKey: getAuth().meKey,
              audioDataUrl: reader.result
            }));
          }
        };
        reader.readAsDataURL(ev.data);
      };

      liveMicRecorder.start(800);
      window.triggerModToast?.("🎤 MIC LIVE", "STREAMING MICROPHONE AUDIO!");
    } catch (_) {
      liveMicEnabled = false;
      window.triggerModToast?.("MIC ERROR", "MICROPHONE PERMISSION DENIED.");
      window.renderMonkeGramApp?.(true);
    }
  }

  function stopLiveMicCapture() {
    try {
      if (liveMicRecorder && liveMicRecorder.state !== "inactive") liveMicRecorder.stop();
    } catch (_) {}
    liveMicRecorder = null;
    if (liveMicStream) {
      liveMicStream.getTracks().forEach((t) => t.stop());
      liveMicStream = null;
    }
  }

  async function toggleLiveMic() {
    liveMicEnabled = !liveMicEnabled;
    if (isBroadcastingLive) {
      if (liveMicEnabled) await startLiveMicCapture();
      else stopLiveMicCapture();
    }
    window.renderMonkeGramApp?.(true);
  }

  async function startGoingLive(title) {
    initMonkeGramLiveMqtt();
    const { meKey, meName } = getAuth();
    if (!liveMqttClient) { window.triggerModToast?.("LIVE STREAM", "CONNECTING TO STREAM SERVER, TRY AGAIN IN 2S."); return; }
    liveStreamTitle = String(title || `${meName}'S LIVE STREAM`).trim().slice(0, 44);
    isBroadcastingLive = true;
    watchingHostKey = meKey;

    if (liveMicEnabled) await startLiveMicCapture();

    const snapCanvas = document.createElement("canvas");
    snapCanvas.width = 480; snapCanvas.height = 270;
    const sCtx = snapCanvas.getContext("2d");

    clearInterval(liveBroadcastTimer);
    liveBroadcastTimer = setInterval(() => {
      if (!isBroadcastingLive) return;
      const unityCanvas = document.getElementById("unity-canvas");
      sCtx.fillStyle = "#081208"; sCtx.fillRect(0, 0, 480, 270);
      if (!window.gorillaOsOnlyMode && unityCanvas && unityCanvas.width > 0) {
        try { sCtx.drawImage(unityCanvas, 0, 0, 480, 270); } catch (_) {}
      } else {
        sCtx.fillStyle = "#33ff33"; sCtx.font = "bold 16px monospace";
        sCtx.fillText(`🔴 LIVE // ${meName}`, 24, 60);
        sCtx.fillText(new Date().toLocaleTimeString(), 24, 95);
      }
      const frameUrl = snapCanvas.toDataURL("image/jpeg", 0.55);
      const packet = { hostKey: meKey, hostName: meName, title: liveStreamTitle, frameUrl, updatedAt: Date.now() };
      activeLiveStreams.set(meKey, packet);

      // Paint directly onto broadcaster's own preview canvas immediately
      if (activeMgTab === "live" && watchingHostKey === meKey) {
        paintLiveFrameToCanvas(frameUrl);
      }

      if (liveMqttClient?.connected) {
        liveMqttClient.publish("gorillaos/monkegram/live/frame", JSON.stringify(packet));
      }
    }, 150);

    window.playMonkeSound?.("roundstart");
    window.triggerModToast?.("🔴 YOU ARE LIVE!", `STREAMING "${liveStreamTitle}"!`);
    window.renderMonkeGramApp(true);
  }

  function stopGoingLive() {
    if (!isBroadcastingLive) return;
    isBroadcastingLive = false;
    clearInterval(liveBroadcastTimer);
    stopLiveMicCapture();
    const { meKey } = getAuth();
    activeLiveStreams.delete(meKey);
    liveMqttClient?.publish("gorillaos/monkegram/live/end", JSON.stringify({ hostKey: meKey }));
    window.triggerModToast?.("STREAM ENDED", "YOUR LIVE STREAM HAS STOPPED.");
    window.renderMonkeGramApp(true);
  }
  async function ensureDataRoom() {
    if (cachedDataRoomId) return cachedDataRoomId;
    const { server, token } = getAuth();
    if (!token) return "";
    try {
      const res = await fetch(`${server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return "";
      cachedDataRoomId = (await res.json()).room_id || "";
      if (cachedDataRoomId) {
        await fetch(`${server}/_matrix/client/v3/join/${encodeURIComponent(cachedDataRoomId)}`, {
          method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}"
        }).catch(() => {});
      }
    } catch (_) {}
    return cachedDataRoomId;
  }

  async function putPermanentState(eventType, stateKey, contentObj) {
    return putStateWithRetry(eventType, stateKey, contentObj);
  }

  function processNewPostNotifications(postsList) {
    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { notifiedPosts } = getLocalSets();
    const isFirstBoot = notifiedPosts.size === 0;
    let changed = false;
    postsList.forEach((post) => {
      if (!post?.id || notifiedPosts.has(post.id)) return;
      notifiedPosts.add(post.id); changed = true;
      if (isFirstBoot || post.authorKey === meKey) return;
      if (post.isModPost) {
        window.playMonkeSound?.("computer");
        window.triggerModToast?.(`🛡️ MOD POST // @${post.authorName.toUpperCase()}`, post.title || "NEW MOD UPDATE!");
      } else if (mySubs.has(post.authorKey)) {
        window.playTerminalSfx?.("open");
        window.triggerModToast?.(`🔔 SUB POST // @${post.authorName.toUpperCase()}`, post.title || "NEW UPLOAD!");
      }
    });
    if (changed) saveLocalSet("gtag_mg_notified_posts", notifiedPosts);
  }

  window.syncAllMonkeGramData = async function () {
    initMonkeGramLiveMqtt();
    const { server, token, meKey } = getAuth(), roomId = await ensureDataRoom();
    if (!token || !roomId) return;
    try {
      const res = await fetch(`${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const events = await res.json();
      allPosts.clear(); allLikes.clear(); allComments.clear(); allSubs.clear(); allDonos.clear();
      let claimedDonoBn = Number(localStorage.getItem("gtag_mg_claimed_dono_bn") || "0"), totalReceivedForMe = 0;

      events.forEach((ev) => {
        if (ev.type === MEDIA_CHUNK_EVENT) return;
        const c = ev.content || {};
        if (ev.type === POST_EVENT && c.id && !c.deleted) allPosts.set(c.id, c);
        else if (ev.type === LIKE_EVENT && c.postId && c.userKey) {
          if (!allLikes.has(c.postId)) allLikes.set(c.postId, new Set());
          if (c.liked) allLikes.get(c.postId).add(c.userKey); else allLikes.get(c.postId).delete(c.userKey);
        } else if (ev.type === COMMENT_EVENT && c.postId && c.id) {
          if (!allComments.has(c.postId)) allComments.set(c.postId, []);
          allComments.get(c.postId).push(c);
        } else if (ev.type === SUB_EVENT && c.followerKey && c.creatorKey) {
          if (!allSubs.has(c.followerKey)) allSubs.set(c.followerKey, new Set());
          if (c.subscribed) allSubs.get(c.followerKey).add(c.creatorKey); else allSubs.get(c.followerKey).delete(c.creatorKey);
        } else if (ev.type === DONO_EVENT && c.amount) {
          if (c.postId) allDonos.set(c.postId, (allDonos.get(c.postId) || 0) + Number(c.amount || 0));
          if (c.toKey === meKey) totalReceivedForMe += Number(c.amount || 0);
        }
      });

      if (totalReceivedForMe > claimedDonoBn) {
        const diff = totalReceivedForMe - claimedDonoBn;
        localStorage.setItem("gtag_bananas", String(Number(localStorage.getItem("gtag_bananas") || "0") + diff));
        localStorage.setItem("gtag_mg_claimed_dono_bn", String(totalReceivedForMe));
        window.GorillaStorage?.syncNow?.();
        window.triggerModToast?.("🍌 CREATOR TIP!", `YOU EARNED +${diff} BN FROM VIEWERS!`);
      }
      allComments.forEach((list) => list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)));
      processNewPostNotifications(Array.from(allPosts.values()));
    } catch (_) {}
  };

  setInterval(() => {
    if (getAuth().token) window.syncAllMonkeGramData();
    const now = Date.now();
    activeLiveStreams.forEach((v, k) => { if (now - v.updatedAt > 6000) activeLiveStreams.delete(k); });
  }, 15000);
  window.openMonkeGramComposerWithItem = function (galleryId) {
    composerMediaId = galleryId || ""; activeMgTab = "create"; window.openGorillaApp?.("monkegram");
  };

  async function deleteMonkeGramPostAsMod(post) {
    if (!isModeratorUser() || !post?.id) return;
    allPosts.delete(post.id);
    window.playTerminalSfx?.("close"); window.triggerModToast?.("🛡️ POST REMOVED", `DELETED "${post.title}".`);
    window.renderMonkeGramApp(true);
    await putPermanentState(POST_EVENT, post.id, { ...post, deleted: true, deletedBy: getAuth().meName, deletedAt: Date.now() });
  }

  async function donateBananasToCreator(targetKey, targetName, amount, postId = "") {
    const { meKey, meName, token } = getAuth(), amt = Math.max(1, Number(amount) || 5);
    if (!token || !targetKey || targetKey === meKey) return;
    const myBn = Number(localStorage.getItem("gtag_bananas") || "0");
    if (myBn < amt) { window.triggerModToast?.("NOT ENOUGH BN", `YOU NEED ${amt} BN TO DONATE.`); return; }
    localStorage.setItem("gtag_bananas", String(myBn - amt));
    window.GorillaStorage?.syncNow?.();
    if (postId) allDonos.set(postId, (allDonos.get(postId) || 0) + amt);
    const donoId = `dono_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await putPermanentState(DONO_EVENT, donoId, { id: donoId, postId, fromKey: meKey, fromName: meName, toKey: targetKey, amount: amt, createdAt: Date.now() });
    if (postId) await submitPostComment(postId, `🍌 DONATED ${amt} BN TO @${targetName.toUpperCase()}!`);
    else liveMqttClient?.publish("gorillaos/monkegram/live/chat", JSON.stringify({ hostKey: targetKey, author: meName, text: `🍌 DONATED ${amt} BN!`, isTip: true }));
    window.playMonkeSound?.("shinyrock");
    window.triggerModToast?.("🍌 DONATION SENT!", `TIPPED ${amt} BN!`);
  }

  async function toggleLikePost(postId) {
    const { meKey, token } = getAuth();
    if (!token) return;
    if (!allLikes.has(postId)) allLikes.set(postId, new Set());
    const set = allLikes.get(postId), nextLiked = !set.has(meKey);
    if (nextLiked) set.add(meKey); else set.delete(meKey);
    window.playTerminalSfx?.("click"); window.renderMonkeGramApp(true);
    await putPermanentState(LIKE_EVENT, `${postId}_${meKey}`, { postId, userKey: meKey, liked: nextLiked, updatedAt: Date.now() });
  }

  async function toggleSubscribeCreator(creatorKey, creatorName) {
    const { meKey, token } = getAuth();
    if (!token || creatorKey === meKey) return;
    if (!allSubs.has(meKey)) allSubs.set(meKey, new Set());
    const set = allSubs.get(meKey), nextSub = !set.has(creatorKey);
    if (nextSub) set.add(creatorKey); else set.delete(creatorKey);
    window.playTerminalSfx?.("open");
    window.triggerModToast?.("MONKEGRAM", nextSub ? `SUBSCRIBED TO @${creatorName.toUpperCase()}` : "UNSUBSCRIBED");
    window.renderMonkeGramApp(true);
    await putPermanentState(SUB_EVENT, `${meKey}_${creatorKey}`, { followerKey: meKey, creatorKey, subscribed: nextSub, updatedAt: Date.now() });
  }

  async function submitPostComment(postId, text) {
    const { meKey, meName, token } = getAuth(), clean = String(text || "").trim().slice(0, 180);
    if (!token || !clean) return;
    const id = `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cmt = { id, postId, authorKey: meKey, authorName: meName, text: clean, createdAt: Date.now() };
    if (!allComments.has(postId)) allComments.set(postId, []);
    allComments.get(postId).push(cmt);
    window.playTerminalSfx?.("click"); window.renderMonkeGramApp(true);
    await putPermanentState(COMMENT_EVENT, id, cmt);
  }

  async function publishMonkeGramPost(title, bodyText, galleryItemId, isShortFlag) {
    if (publishingState.active) return;
    const { meKey, meName, token } = getAuth();
    if (!token) { window.triggerModToast?.("SIGN IN", "SIGN IN TO PUBLISH."); return; }
    if (!galleryItemId && !bodyText.trim()) { window.triggerModToast?.("EMPTY POST", "WRITE A BLOG OR PICK MEDIA."); return; }

    const cleanTitle = String(title || "UNTITLED").trim().slice(0, 48);
    publishingState = { active: true, title: cleanTitle, status: "PUBLISHING...", percent: 5, detail: "INITIALIZING UPLOAD..." };
    window.renderMonkeGramApp(true);

    try {
      let mediaType = "text", mediaUrl = "", mimeType = "", duration = 0;
      if (galleryItemId) {
        const item = await window.getGalleryItemById?.(galleryItemId);
        if (item?.blob) {
          const up = await uploadMediaViaMatrixState(item.blob);
          if (!up.url) {
            publishingState.active = false;
            window.triggerModToast?.("UPLOAD ERROR", up.err || "UPLOAD FAILED");
            window.renderMonkeGramApp(true);
            return;
          }
          mediaUrl = up.url; mediaType = item.type; mimeType = up.mimeType || item.mime || item.blob.type; duration = item.duration || 0;
        }
      }

      updatePublishProgress("PUBLISHING POST...", 96, "SAVING TO STUMP NETWORK...");
      const id = `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const postObj = { id, authorKey: meKey, authorName: meName, isModPost: isModeratorUser(), title: cleanTitle, body: String(bodyText || "").trim().slice(0, 600), mediaType, mediaUrl, mimeType, duration, isShort: mediaType === "video" && Boolean(isShortFlag), createdAt: Date.now() };
      allPosts.set(id, postObj); markPostViewed(id, postObj.isShort);
      const { notifiedPosts } = getLocalSets(); notifiedPosts.add(id); saveLocalSet("gtag_mg_notified_posts", notifiedPosts);

      if (await putPermanentState(POST_EVENT, id, postObj)) {
        updatePublishProgress("PUBLISHED!", 100, "DONE!");
        await sleep(350);
        publishingState.active = false;
        composerMediaId = ""; activeMgTab = postObj.isShort ? "shorts" : "feed";
        window.playTerminalSfx?.("open"); window.triggerModToast?.("PUBLISHED!", "POST SAVED PERMANENTLY!");
        window.renderMonkeGramApp(true);
      } else {
        publishingState.active = false;
        window.triggerModToast?.("UPLOAD ERROR", "COULD NOT SAVE POST.");
        window.renderMonkeGramApp(true);
      }
    } catch (_) {
      publishingState.active = false;
      window.triggerModToast?.("UPLOAD ERROR", "UNEXPECTED ERROR.");
      window.renderMonkeGramApp(true);
    }
  }
  window.renderMonkeGramApp = async function (skipFetch = false) {
    const root = document.getElementById("monkegram-app-root");
    if (!root) return;
    initMonkeGramLiveMqtt();
    if (shortWatchTimer) { clearTimeout(shortWatchTimer); shortWatchTimer = null; }
    if (!skipFetch) { root.innerHTML = `<div style="font-size:7px;color:#ff66cc;padding:14px;">SYNCING MONKEGRAM...</div>`; await window.syncAllMonkeGramData(); }

    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { viewedPosts } = getLocalSets();
    const postsArr = Array.from(allPosts.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const subCreators = Array.from(mySubs).map((cKey) => {
      const latestPost = postsArr.find((p) => p.authorKey === cKey);
      return { cKey, dispName: latestPost?.authorName || cKey.toUpperCase(), latestPost, hasUnviewed: Boolean(latestPost && !viewedPosts.has(latestPost.id)) };
    }).sort((a, b) => Number(b.hasUnviewed) - Number(a.hasUnviewed));

    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;margin-bottom:6px;padding:5px 7px;background:linear-gradient(90deg,rgba(45,10,35,0.92),rgba(18,6,20,0.92));border:1px solid #be185d;flex-wrap:wrap;">
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button class="gtag-btn ${activeMgTab === "feed" ? "active" : ""}" style="font-size:6px;padding:4px 7px;" data-mg-tab="feed">FEED</button>
          <button class="gtag-btn ${activeMgTab === "shorts" ? "active" : ""}" style="font-size:6px;padding:4px 7px;" data-mg-tab="shorts">SHORTS</button>
          <button class="gtag-btn modfeat-tab-btn ${activeMgTab === "live" ? "active" : ""}" style="font-size:6px;padding:4px 7px;" data-mg-tab="live">🔴 LIVE (${activeLiveStreams.size})</button>
          <button class="gtag-btn vip-tab-btn ${activeMgTab === "create" ? "active" : ""}" style="font-size:6px;padding:4px 7px;" data-mg-tab="create">+ POST</button>
          <button class="gtag-btn ${activeMgTab === "profile" ? "active" : ""}" style="font-size:6px;padding:4px 7px;" data-mg-tab="profile">PROFILE</button>
        </div>
        <button id="mg-refresh-btn" class="gtag-btn" style="font-size:6px;padding:4px 6px;">↻ (${postsArr.length})</button>
      </div>
      <div id="mg-sub-strip" style="display:flex;gap:6px;overflow-x:auto;padding:4px 7px;margin-bottom:6px;border:1px solid #831843;background:rgba(14,4,12,0.88);align-items:center;"></div>
      <div id="mg-main-body" style="height:calc(100% - 70px);overflow-y:auto;padding-right:2px;"></div>`;

    root.querySelectorAll("[data-mg-tab]").forEach((btn) => { btn.onclick = () => { activeMgTab = btn.dataset.mgTab; if (activeMgTab === "profile" && !selectedProfileUser) selectedProfileUser = meKey; window.renderMonkeGramApp(true); }; });
    root.querySelector("#mg-refresh-btn").onclick = () => window.renderMonkeGramApp(false);

    const strip = root.querySelector("#mg-sub-strip");
    if (!subCreators.length) strip.innerHTML = `<span style="font-size:5.5px;color:#f472b6;">SUBSCRIPTIONS // SUBSCRIBE TO CREATORS TO PIN THEIR LATEST POSTS HERE</span>`;
    else subCreators.forEach((sc) => {
      const chip = document.createElement("button"); chip.className = "gtag-btn";
      chip.style.cssText = `font-size:6px;padding:3px 8px;white-space:nowrap;border-radius:10px;border-color:${sc.hasUnviewed ? "#ffe135" : "#4b5563"};color:${sc.hasUnviewed ? "#ffe135" : "#9ca3af"};`;
      chip.textContent = `${sc.hasUnviewed ? "● NEW " : ""}@${sc.dispName}`;
      chip.onclick = () => { if (sc.latestPost) markPostViewed(sc.latestPost.id, sc.latestPost.isShort); selectedProfileUser = sc.cKey; activeMgTab = "profile"; window.renderMonkeGramApp(true); };
      strip.appendChild(chip);
    });

    const bodyEl = root.querySelector("#mg-main-body");
    if (activeMgTab === "feed") await renderFeedTab(bodyEl, postsArr);
    else if (activeMgTab === "shorts") await renderMonkeShortsTab(bodyEl, postsArr);
    else if (activeMgTab === "live") renderLiveTab(bodyEl);
    else if (activeMgTab === "create") await renderCreatePostTab(bodyEl);
    else if (activeMgTab === "profile") await renderProfileTab(bodyEl, postsArr);
  };

  function renderLiveChatMessages(hostKey) {
    const box = document.getElementById("mg-live-chat-box");
    if (!box) return;
    const msgs = liveStreamChat.get(hostKey) || [];
    box.innerHTML = msgs.slice(-25).map((m) => `<div style="font-size:5.5px;color:${m.isTip ? "#ffe135" : "#fbcfe8"};padding:2px 4px;background:rgba(0,0,0,0.45);margin-bottom:2px;">@${m.author}: ${m.text}</div>`).join("") || `<div style="font-size:5.5px;color:#9ca3af;">LIVE CHAT READY</div>`;
    box.scrollTop = box.scrollHeight;
  }

  function renderLiveTab(container) {
    const { meKey } = getAuth(), streams = Array.from(activeLiveStreams.values());
    const activeStream = activeLiveStreams.get(watchingHostKey) || streams[0] || null;
    if (activeStream) watchingHostKey = activeStream.hostKey;

    const streamSwitcherHtml = streams.length > 0 ? `
      <div style="display:flex;gap:4px;overflow-x:auto;margin-bottom:6px;padding-bottom:2px;">
        ${streams.map((s) => `
          <button class="gtag-btn lv-switch-btn ${s.hostKey === watchingHostKey ? "active" : ""}" data-host="${s.hostKey}" style="font-size:5.5px;padding:3px 6px;white-space:nowrap;border-color:${s.hostKey === watchingHostKey ? "#ff4444" : "#831843"};">
            🔴 @${s.hostName}
          </button>
        `).join("")}
      </div>` : "";

    container.innerHTML = `
      <div style="display:flex;gap:5px;margin-bottom:6px;align-items:center;flex-wrap:wrap;">
        <button id="mg-mic-toggle" class="gtag-btn" style="font-size:6px;padding:5px 7px;border-color:${liveMicEnabled ? "#33ff33" : "#4b5563"};color:${liveMicEnabled ? "#33ff33" : "#9ca3af"};">
          🎤 MIC: ${liveMicEnabled ? "ON" : "OFF"}
        </button>
        ${isBroadcastingLive
          ? `<button id="mg-stop-live" class="gtag-btn modfeat-tab-btn" style="font-size:6.5px;padding:5px 8px;">⏹ END MY LIVE STREAM</button>`
          : `<input id="mg-live-title-in" type="text" maxlength="40" placeholder="LIVE STREAM TITLE..." style="flex:1;background:#090308;border:1px solid #ff4444;color:#fff;font-size:6px;padding:5px;" /><button id="mg-go-live" class="gtag-btn modfeat-tab-btn" style="font-size:6.5px;padding:5px 8px;">🔴 GO LIVE NOW</button>`}
      </div>
      ${streamSwitcherHtml}
      ${activeStream ? `
        <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:8px;height:calc(100% - ${streams.length > 0 ? "62px" : "34px"});">
          <div style="background:#000;border:1.5px solid #ff4444;padding:5px;display:flex;flex-direction:column;justify-content:space-between;">
            <canvas id="mg-live-viewer-canvas" width="480" height="270" style="width:100%;max-height:145px;object-fit:contain;background:#050505;"></canvas>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
              <span style="font-size:6px;color:#ff6666;">🔴 @${activeStream.hostName} — ${activeStream.title}</span>
              ${activeStream.hostKey !== meKey ? `<div style="display:flex;gap:3px;"><button class="gtag-btn vip-tab-btn lv-tip" data-amt="5" style="font-size:5px;padding:2px 4px;">🍌5</button><button class="gtag-btn vip-tab-btn lv-tip" data-amt="25" style="font-size:5px;padding:2px 4px;">🍌25</button></div>` : ""}
            </div>
          </div>
          <div style="border:1px solid #831843;background:rgba(16,6,14,0.92);padding:5px;display:flex;flex-direction:column;justify-content:space-between;">
            <div id="mg-live-chat-box" style="flex:1;overflow-y:auto;margin-bottom:4px;"></div>
            <div style="display:flex;gap:3px;"><input id="mg-lv-in" type="text" maxlength="120" placeholder="Live chat..." style="flex:1;background:#000;border:1px solid #831843;color:#fff;font-size:6px;padding:4px;" /><button id="mg-lv-send" class="gtag-btn" style="font-size:6px;padding:3px 6px;">SEND</button></div>
          </div>
        </div>` : `<div style="font-size:6.5px;color:#f9a8d4;padding:12px;text-align:center;">NO ONE IS LIVE RIGHT NOW — ENTER A TITLE ABOVE AND CLICK 🔴 GO LIVE NOW!</div>`}`;

    container.querySelector("#mg-mic-toggle")?.addEventListener("click", toggleLiveMic);
    container.querySelector("#mg-go-live")?.addEventListener("click", () => startGoingLive(container.querySelector("#mg-live-title-in")?.value));
    container.querySelector("#mg-stop-live")?.addEventListener("click", stopGoingLive);
    container.querySelectorAll(".lv-switch-btn").forEach((btn) => {
      btn.onclick = () => { watchingHostKey = btn.dataset.host; window.renderMonkeGramApp(true); };
    });

    if (activeStream) {
      if (activeStream.frameUrl) paintLiveFrameToCanvas(activeStream.frameUrl);
      renderLiveChatMessages(activeStream.hostKey);
      container.querySelectorAll(".lv-tip").forEach((b) => { b.onclick = () => donateBananasToCreator(activeStream.hostKey, activeStream.hostName, Number(b.dataset.amt)); });
      container.querySelector("#mg-lv-send").onclick = () => {
        const inp = container.querySelector("#mg-lv-in"), txt = inp.value.trim();
        if (!txt) return;
        inp.value = "";
        liveMqttClient?.publish("gorillaos/monkegram/live/chat", JSON.stringify({ hostKey: activeStream.hostKey, author: getAuth().meName, text: txt }));
      };
    }
  }
  async function renderFeedTab(container, postsArr) {
    if (!postsArr.length) { container.innerHTML = `<div style="font-size:7px;color:#f9a8d4;padding:14px;text-align:center;">NO POSTS YET — CLICK + POST TO PUBLISH!</div>`; return; }
    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { viewedPosts } = getLocalSets(), isMod = isModeratorUser();
    const sorted = [...postsArr].sort((a, b) => (Number(mySubs.has(b.authorKey) && !viewedPosts.has(b.id)) - Number(mySubs.has(a.authorKey) && !viewedPosts.has(a.id))) || ((b.createdAt || 0) - (a.createdAt || 0)));

    container.innerHTML = "";
    for (const post of sorted) {
      const isNewSub = mySubs.has(post.authorKey) && !viewedPosts.has(post.id);
      markPostViewed(post.id, post.isShort);
      const likesSet = allLikes.get(post.id) || new Set(), cmts = allComments.get(post.id) || [], isSubbed = mySubs.has(post.authorKey), donoTotal = allDonos.get(post.id) || 0;
      const mediaUrl = (post.mediaUrl || post.mxcChunks?.length || post.mxcUri) ? await resolvePostMediaUrl(post) : "";
      const tagBadge = post.mediaType === "video" ? "VIDEO" : post.mediaType === "image" ? "PHOTO" : "BLOG";

      const card = document.createElement("div");
      card.style.cssText = `border:1.5px solid ${post.isModPost ? "#ff4444" : isNewSub ? "#ffe135" : "#db2777"};background:linear-gradient(180deg,rgba(26,8,20,0.95),rgba(12,4,10,0.96));padding:9px;margin-bottom:9px;`;
      const mediaHtml = post.mediaType === "image" && mediaUrl ? `<img src="${mediaUrl}" style="width:100%;max-height:185px;object-fit:contain;background:#000;border:1px solid #831843;margin:6px 0;" />` : post.mediaType === "video" && mediaUrl ? `<video src="${mediaUrl}" controls loop playsinline style="width:100%;max-height:185px;background:#000;border:1px solid #831843;margin:6px 0;"></video>` : "";

      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;gap:6px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:6px;"><span style="background:#be185d;color:#fff;padding:2px 5px;font-size:5.5px;">${post.isModPost ? "🛡️ MOD" : tagBadge}</span><span class="mg-author-link" style="font-size:7px;color:${post.isModPost ? "#ff7777" : "#ff66cc"};cursor:pointer;">${isNewSub ? "★ NEW " : ""}@${post.authorName}</span></div>
          <div style="display:flex;gap:4px;align-items:center;">${post.authorKey !== meKey ? `<button class="gtag-btn mg-sub-btn" style="font-size:5.5px;padding:3px 6px;">${isSubbed ? "SUBSCRIBED" : "+ SUB"}</button>` : `<span style="font-size:5.5px;color:#9ca3af;">YOU</span>`}${isMod ? `<button class="gtag-btn modfeat-tab-btn mg-mod-del" style="font-size:5.5px;padding:3px 6px;">MOD DEL</button>` : ""}</div>
        </div>
        <div style="font-size:7.5px;color:#fff;margin-bottom:4px;">${post.title}</div>
        ${post.body ? `<div style="font-size:6.5px;color:#fbcfe8;line-height:1.55;white-space:pre-wrap;margin-bottom:4px;">${post.body}</div>` : ""}
        ${mediaHtml}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;margin-top:6px;border-top:1px solid #4c0519;padding-top:6px;flex-wrap:wrap;">
          <div style="display:flex;gap:5px;align-items:center;"><button class="gtag-btn mg-like-btn" style="font-size:6px;padding:3px 7px;color:${likesSet.has(meKey) ? "#ff4466" : "#fff"};">♥ ${likesSet.size}</button><span style="font-size:6px;color:#f9a8d4;">💬 ${cmts.length}</span>${donoTotal > 0 ? `<span style="font-size:6px;color:#ffe135;">🍌 ${donoTotal} BN</span>` : ""}</div>
          ${post.authorKey !== meKey ? `<div style="display:flex;gap:3px;align-items:center;"><span style="font-size:5.5px;color:#ffe135;">TIP:</span><button class="gtag-btn vip-tab-btn mg-dono" data-amt="5" style="font-size:5.5px;padding:2px 5px;">5 BN</button><button class="gtag-btn vip-tab-btn mg-dono" data-amt="25" style="font-size:5.5px;padding:2px 5px;">25 BN</button><button class="gtag-btn vip-tab-btn mg-dono" data-amt="100" style="font-size:5.5px;padding:2px 5px;">100 BN</button></div>` : ""}
        </div>
        <div class="mg-cmt-list" style="margin-top:5px;display:flex;flex-direction:column;gap:3px;"></div>
        <div style="display:flex;gap:4px;margin-top:5px;"><input type="text" maxlength="160" placeholder="Write a comment..." style="flex:1;background:#090308;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6px;padding:4px;" /><button class="gtag-btn mg-cmt-send" style="font-size:6px;padding:3px 7px;">POST</button></div>`;

      card.querySelector(".mg-author-link").onclick = () => { selectedProfileUser = post.authorKey; activeMgTab = "profile"; window.renderMonkeGramApp(true); };
      card.querySelector(".mg-sub-btn")?.addEventListener("click", () => toggleSubscribeCreator(post.authorKey, post.authorName));
      card.querySelector(".mg-mod-del")?.addEventListener("click", () => deleteMonkeGramPostAsMod(post));
      card.querySelector(".mg-like-btn").onclick = () => toggleLikePost(post.id);
      card.querySelectorAll(".mg-dono").forEach((b) => { b.onclick = () => donateBananasToCreator(post.authorKey, post.authorName, Number(b.dataset.amt), post.id); });
      const cmtList = card.querySelector(".mg-cmt-list");
      cmts.slice(-5).forEach((c) => { const l = document.createElement("div"); l.style.cssText = `font-size:6px;color:${c.text.startsWith("🍌") ? "#ffe135" : "#e5e7eb"};background:rgba(0,0,0,0.5);padding:3px 6px;`; l.textContent = `@${c.authorName}: ${c.text}`; cmtList.appendChild(l); });
      const cmtIn = card.querySelector("input");
      card.querySelector(".mg-cmt-send").onclick = () => { if (cmtIn.value.trim()) submitPostComment(post.id, cmtIn.value); };
      container.appendChild(card);
    }
  }
  async function renderMonkeShortsTab(container, postsArr) {
    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { watchedShorts } = getLocalSets(), isMod = isModeratorUser();
    let videos = postsArr.filter((p) => p.mediaType === "video" && (p.mediaUrl || p.mxcChunks?.length || p.mxcUri));
    if (hideWatchedShorts) videos = videos.filter((v) => !watchedShorts.has(v.id));
    videos.sort((a, b) => (Number(watchedShorts.has(a.id)) - Number(watchedShorts.has(b.id))) || (Number(mySubs.has(b.authorKey)) - Number(mySubs.has(a.authorKey))) || ((b.createdAt || 0) - (a.createdAt || 0)));

    if (!videos.length) {
      container.innerHTML = `<div style="padding:14px;font-size:7px;color:#f9a8d4;text-align:center;"><div>NO ${hideWatchedShorts ? "UNWATCHED " : ""}SHORTS AVAILABLE!</div><button id="sh-show-all" class="gtag-btn" style="margin-top:8px;font-size:6px;">${hideWatchedShorts ? "SHOW WATCHED SHORTS" : "+ CREATE A SHORT"}</button></div>`;
      container.querySelector("#sh-show-all").onclick = () => { if (hideWatchedShorts) { hideWatchedShorts = false; window.renderMonkeGramApp(true); } else { activeMgTab = "create"; window.renderMonkeGramApp(true); } };
      return;
    }

    if (currentShortIndex >= videos.length) currentShortIndex = 0;
    const short = videos[currentShortIndex], isWatched = watchedShorts.has(short.id);
    const likesSet = allLikes.get(short.id) || new Set(), cmts = allComments.get(short.id) || [], isSubbed = mySubs.has(short.authorKey), donoTotal = allDonos.get(short.id) || 0;
    const videoBlobUrl = await resolvePostMediaUrl(short);
    shortWatchTimer = setTimeout(() => { markPostViewed(short.id, true); }, 1500);

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
        <span style="font-size:6px;color:#ff66cc;">SHORT ${currentShortIndex + 1}/${videos.length} ${isWatched ? "[WATCHED]" : "[NEW]"} ${donoTotal > 0 ? `• 🍌 ${donoTotal} BN` : ""}</span>
        <div style="display:flex;gap:4px;">${isMod ? `<button id="sh-mod-del" class="gtag-btn modfeat-tab-btn" style="font-size:5.5px;padding:3px 6px;">MOD DEL</button>` : ""}<button id="sh-toggle-watched" class="gtag-btn" style="font-size:5.5px;padding:3px 6px;">HIDE WATCHED: ${hideWatchedShorts ? "ON" : "OFF"}</button></div>
      </div>
      <div style="display:grid;grid-template-columns:1.3fr 1fr;gap:8px;height:calc(100% - 26px);">
        <div style="background:#000;border:1.5px solid #ff66cc;display:flex;flex-direction:column;justify-content:space-between;padding:6px;">
          <video src="${videoBlobUrl}" autoplay loop controls playsinline style="width:100%;max-height:165px;object-fit:contain;background:#000;"></video>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:5px;gap:6px;"><div style="font-size:6px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">@${short.authorName} — ${short.title}</div><div style="display:flex;gap:4px;"><button id="sh-prev" class="gtag-btn" style="font-size:6px;padding:3px 7px;">▲</button><button id="sh-next" class="gtag-btn" style="font-size:6px;padding:3px 7px;">▼</button></div></div>
        </div>
        <div style="border:1px solid #831843;background:rgba(16,6,14,0.92);padding:6px;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;gap:4px;margin-bottom:4px;"><button id="sh-like" class="gtag-btn" style="flex:1;font-size:6px;padding:3px;color:${likesSet.has(meKey) ? "#ff4466" : "#fff"};">♥ ${likesSet.size}</button>${short.authorKey !== meKey ? `<button id="sh-sub" class="gtag-btn" style="flex:1;font-size:6px;padding:3px;">${isSubbed ? "SUBBED" : "+ SUB"}</button>` : ""}</div>
            ${short.authorKey !== meKey ? `<div style="display:flex;gap:3px;margin-bottom:5px;"><button class="gtag-btn vip-tab-btn sh-dono" data-amt="5" style="flex:1;font-size:5.5px;padding:2px;">🍌 5</button><button class="gtag-btn vip-tab-btn sh-dono" data-amt="25" style="flex:1;font-size:5.5px;padding:2px;">🍌 25</button><button class="gtag-btn vip-tab-btn sh-dono" data-amt="100" style="flex:1;font-size:5.5px;padding:2px;">🍌 100</button></div>` : ""}
            <div id="sh-cmts" style="max-height:92px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;"></div>
          </div>
          <div style="display:flex;gap:4px;"><input id="sh-cmt-in" type="text" maxlength="150" placeholder="Comment..." style="flex:1;background:#000;border:1px solid #831843;color:#fff;font-size:6px;padding:4px;" /><button id="sh-cmt-btn" class="gtag-btn" style="font-size:6px;padding:3px 6px;">POST</button></div>
        </div>
      </div>`;
    container.querySelector("#sh-mod-del")?.addEventListener("click", () => deleteMonkeGramPostAsMod(short));
    container.querySelector("#sh-toggle-watched").onclick = () => { hideWatchedShorts = !hideWatchedShorts; currentShortIndex = 0; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-prev").onclick = () => { currentShortIndex = (currentShortIndex - 1 + videos.length) % videos.length; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-next").onclick = () => { currentShortIndex = (currentShortIndex + 1) % videos.length; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-like").onclick = () => toggleLikePost(short.id);
    container.querySelector("#sh-sub")?.addEventListener("click", () => toggleSubscribeCreator(short.authorKey, short.authorName));
    container.querySelectorAll(".sh-dono").forEach((b) => { b.onclick = () => donateBananasToCreator(short.authorKey, short.authorName, Number(b.dataset.amt), short.id); });
    const cmtsBox = container.querySelector("#sh-cmts");
    if (!cmts.length) cmtsBox.innerHTML = `<div style="font-size:5.5px;color:#9ca3af;">NO COMMENTS YET</div>`;
    cmts.forEach((c) => { const d = document.createElement("div"); d.style.cssText = `font-size:5.5px;color:${c.text.startsWith("🍌") ? "#ffe135" : "#fbcfe8"};background:rgba(0,0,0,0.5);padding:3px;`; d.textContent = `@${c.authorName}: ${c.text}`; cmtsBox.appendChild(d); });
    container.querySelector("#sh-cmt-btn").onclick = () => { const v = container.querySelector("#sh-cmt-in").value; if (v.trim()) submitPostComment(short.id, v); };
  }
  async function renderCreatePostTab(container) {
    if (publishingState.active) {
      container.innerHTML = `
        <style>
          @keyframes mgSpin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
        </style>
        <div style="border:1.5px solid #ff66cc;background:rgba(16,6,14,0.96);padding:18px 14px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:175px;text-align:center;">
          <div style="width:26px;height:26px;border:3px solid rgba(255,102,204,0.25);border-top-color:#ff66cc;border-radius:50%;animation:mgSpin 0.85s linear infinite;"></div>
          <div id="mg-pub-status" style="font-size:8px;color:#ff66cc;letter-spacing:1px;">${publishingState.status || "PUBLISHING..."}</div>
          <div style="font-size:6px;color:#fff;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">"${publishingState.title}"</div>
          <div style="width:85%;max-width:260px;height:10px;background:#090308;border:1px solid #be185d;padding:1px;">
            <div id="mg-pub-bar" style="height:100%;width:${publishingState.percent}%;background:linear-gradient(90deg,#db2777,#33ff33);transition:width 0.2s ease;"></div>
          </div>
          <div style="display:flex;justify-content:space-between;width:85%;max-width:260px;font-size:5.5px;color:#fbcfe8;">
            <span id="mg-pub-detail">${publishingState.detail}</span>
            <span id="mg-pub-pct" style="color:#ffe135;">${publishingState.percent}%</span>
          </div>
          <div style="font-size:5px;color:#9ca3af;margin-top:2px;">YOU CAN CLOSE THIS WINDOW — UPLOAD CONTINUES IN BACKGROUND</div>
        </div>`;
      return;
    }

    const galleryItems = (await window.getAllGalleryItems?.()) || [];
    const opts = [`<option value="">TEXT BLOG ONLY (NO MEDIA)</option>`].concat(galleryItems.map((g) => `<option value="${g.id}" ${g.id === composerMediaId ? "selected" : ""}>${g.title} (${g.type.toUpperCase()})</option>`)).join("");
    container.innerHTML = `<div style="border:1.5px solid #ff66cc;background:rgba(16,6,14,0.94);padding:10px;display:flex;flex-direction:column;gap:7px;"><div style="font-size:7.5px;color:#ff66cc;">CREATE GLOBAL MONKEGRAM POST (HD WEBM • NO QUOTA)</div><input id="mg-new-title" type="text" maxlength="48" placeholder="POST OR VIDEO TITLE..." style="background:#050205;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6.5px;padding:6px;" /><textarea id="mg-new-body" rows="3" maxlength="600" placeholder="WRITE BLOG TEXT OR VIDEO CAPTION..." style="background:#050205;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6.5px;padding:6px;resize:none;"></textarea><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;"><select id="mg-media-sel" class="gtag-select" style="flex:1;font-size:6px;">${opts}</select><label id="mg-short-wrap" style="font-size:6px;color:#ffe135;display:flex;align-items:center;gap:4px;"><input id="mg-is-short" type="checkbox" /> SHOW IN SHORTS</label></div><button id="mg-publish-btn" class="gtag-btn vip-tab-btn" style="font-size:7px;padding:7px;">🚀 PUBLISH PERMANENTLY</button></div>`;
    const mediaSel = container.querySelector("#mg-media-sel"), shortChk = container.querySelector("#mg-is-short"), shortWrap = container.querySelector("#mg-short-wrap");
    const syncShortBox = () => { const chosen = galleryItems.find((g) => g.id === mediaSel.value); const isVid = chosen?.type === "video"; shortChk.checked = isVid; shortChk.disabled = !isVid; shortWrap.style.opacity = isVid ? "1" : "0.4"; };
    mediaSel.onchange = syncShortBox; syncShortBox();
    container.querySelector("#mg-publish-btn").onclick = () => publishMonkeGramPost(container.querySelector("#mg-new-title").value, container.querySelector("#mg-new-body").value, mediaSel.value, shortChk.checked);
  }

  async function renderProfileTab(container, postsArr) {
    const { meKey } = getAuth(), targetKey = selectedProfileUser || meKey;
    const userPosts = postsArr.filter((p) => p.authorKey === targetKey);
    const dispName = userPosts[0]?.authorName || (targetKey === meKey ? window.getMyGorillaName?.() : targetKey.toUpperCase());
    let subsCount = 0; allSubs.forEach((s) => { if (s.has(targetKey)) subsCount++; });
    const totalLikes = userPosts.reduce((sum, p) => sum + (allLikes.get(p.id)?.size || 0), 0);
    const isSubbed = (allSubs.get(meKey) || new Set()).has(targetKey);
    container.innerHTML = `<div style="border:1.5px solid #ff66cc;background:rgba(20,6,18,0.94);padding:9px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;"><div><div style="font-size:8.5px;color:#ff66cc;">@${dispName}</div><div style="font-size:6px;color:#fbcfe8;margin-top:4px;">${subsCount} SUBSCRIBERS • ${userPosts.length} POSTS • ${totalLikes} LIKES</div></div>${targetKey !== meKey ? `<button id="prof-sub-btn" class="gtag-btn" style="font-size:6.5px;">${isSubbed ? "SUBSCRIBED" : "+ SUBSCRIBE"}</button>` : ""}</div><div id="prof-posts-wrap"></div>`;
    container.querySelector("#prof-sub-btn")?.addEventListener("click", () => toggleSubscribeCreator(targetKey, dispName));
    await renderFeedTab(container.querySelector("#prof-posts-wrap"), userPosts);
  }
})();
