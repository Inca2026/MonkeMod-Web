(function initGorillaMonkeGram() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const POST_EVENT = "com.gorillaos.mg.post";
  const LIKE_EVENT = "com.gorillaos.mg.like";
  const COMMENT_EVENT = "com.gorillaos.mg.comment";
  const SUB_EVENT = "com.gorillaos.mg.sub";

  let cachedDataRoomId = "";
  let allPosts = new Map(), allLikes = new Map(), allComments = new Map(), allSubs = new Map();
  const resolvedMediaCache = new Map();

  let activeMgTab = "feed", selectedProfileUser = "", composerMediaId = "";
  let currentShortIndex = 0, hideWatchedShorts = false, shortWatchTimer = null;

  function getAuth() {
    const auth = window.getGorillaSessionAuth?.() || {};
    return {
      server: auth.server || "https://matrix.org",
      token: auth.token || "",
      meName: window.getMyGorillaName?.() || "MONKE",
      meKey: (window.getAccountUsername?.() || window.getMyGorillaName?.() || "monke").toLowerCase().replace(/[^a-z0-9_-]/g, "")
    };
  }

  function getLocalSets() {
    try {
      return {
        viewedPosts: new Set(JSON.parse(localStorage.getItem("gtag_mg_viewed_posts") || "[]")),
        watchedShorts: new Set(JSON.parse(localStorage.getItem("gtag_mg_watched_shorts") || "[]"))
      };
    } catch (_) { return { viewedPosts: new Set(), watchedShorts: new Set() }; }
  }

  function markPostViewed(postId, isShort = false) {
    if (!postId) return;
    const { viewedPosts, watchedShorts } = getLocalSets();
    viewedPosts.add(postId);
    if (isShort) watchedShorts.add(postId);
    localStorage.setItem("gtag_mg_viewed_posts", JSON.stringify(Array.from(viewedPosts).slice(-500)));
    localStorage.setItem("gtag_mg_watched_shorts", JSON.stringify(Array.from(watchedShorts).slice(-500)));
  }

  async function resolveMxcBlobUrl(mxcUri) {
    if (!mxcUri || !mxcUri.startsWith("mxc://")) return "";
    if (resolvedMediaCache.has(mxcUri)) return resolvedMediaCache.get(mxcUri);
    const { server, token } = getAuth();
    const parts = mxcUri.slice(6).split("/");
    if (parts.length < 2) return "";
    const endpoints = [
      `${server}/_matrix/client/v1/media/download/${parts[0]}/${parts[1]}`,
      `${server}/_matrix/media/v3/download/${parts[0]}/${parts[1]}`
    ];
    for (const url of endpoints) {
      try {
        const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (res.ok) {
          const blob = await res.blob();
          const objUrl = URL.createObjectURL(blob);
          resolvedMediaCache.set(mxcUri, objUrl);
          return objUrl;
        }
      } catch (_) {}
    }
    return "";
  }
  async function ensureDataRoom() {
    if (cachedDataRoomId) return cachedDataRoomId;
    const { server, token } = getAuth();
    if (!token) return "";
    const res = await fetch(`${server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return "";
    cachedDataRoomId = (await res.json()).room_id || "";
    if (cachedDataRoomId) {
      await fetch(`${server}/_matrix/client/v3/join/${encodeURIComponent(cachedDataRoomId)}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}"
      }).catch(() => {});
    }
    return cachedDataRoomId;
  }

  async function putPermanentState(eventType, stateKey, contentObj) {
    const { server, token } = getAuth();
    const roomId = await ensureDataRoom();
    if (!token || !roomId) return false;
    const res = await fetch(`${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(eventType)}/${encodeURIComponent(stateKey)}`, {
      method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(contentObj)
    });
    return res.ok;
  }

  async function uploadMediaBlobToServer(blob, filename) {
    const { server, token } = getAuth();
    if (!token || !blob) return "";
    const res = await fetch(`${server}/_matrix/media/v3/upload?filename=${encodeURIComponent(filename)}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": blob.type || "application/octet-stream" }, body: blob
    });
    if (!res.ok) return "";
    return (await res.json()).content_uri || "";
  }

  window.syncAllMonkeGramData = async function () {
    const { server, token } = getAuth();
    const roomId = await ensureDataRoom();
    if (!token || !roomId) return;
    try {
      const res = await fetch(`${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const events = await res.json();
      allPosts.clear(); allLikes.clear(); allComments.clear(); allSubs.clear();
      events.forEach((ev) => {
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
        }
      });
      allComments.forEach((list) => list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)));
    } catch (_) {}
  };
  window.openMonkeGramComposerWithItem = function (galleryId) {
    composerMediaId = galleryId || "";
    activeMgTab = "create";
    window.openGorillaApp?.("monkegram");
  };

  async function toggleLikePost(postId) {
    const { meKey, token } = getAuth();
    if (!token) { window.triggerModToast?.("SIGN IN", "SIGN IN TO LIKE POSTS."); return; }
    if (!allLikes.has(postId)) allLikes.set(postId, new Set());
    const set = allLikes.get(postId), nextLiked = !set.has(meKey);
    if (nextLiked) set.add(meKey); else set.delete(meKey);
    window.playTerminalSfx?.("click");
    window.renderMonkeGramApp(true);
    await putPermanentState(LIKE_EVENT, `${postId}_${meKey}`, { postId, userKey: meKey, liked: nextLiked, updatedAt: Date.now() });
  }

  async function toggleSubscribeCreator(creatorKey, creatorName) {
    const { meKey, token } = getAuth();
    if (!token || creatorKey === meKey) return;
    if (!allSubs.has(meKey)) allSubs.set(meKey, new Set());
    const set = allSubs.get(meKey), nextSub = !set.has(creatorKey);
    if (nextSub) set.add(creatorKey); else set.delete(creatorKey);
    window.playTerminalSfx?.("open");
    window.triggerModToast?.("MONKEGRAM", nextSub ? `SUBSCRIBED TO ${creatorName.toUpperCase()}` : `UNSUBSCRIBED`);
    window.renderMonkeGramApp(true);
    await putPermanentState(SUB_EVENT, `${meKey}_${creatorKey}`, { followerKey: meKey, creatorKey, subscribed: nextSub, updatedAt: Date.now() });
  }

  async function submitPostComment(postId, text) {
    const { meKey, meName, token } = getAuth();
    const clean = String(text || "").trim().slice(0, 180);
    if (!token || !clean) return;
    const id = `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cmt = { id, postId, authorKey: meKey, authorName: meName, text: clean, createdAt: Date.now() };
    if (!allComments.has(postId)) allComments.set(postId, []);
    allComments.get(postId).push(cmt);
    window.playTerminalSfx?.("click");
    window.renderMonkeGramApp(true);
    await putPermanentState(COMMENT_EVENT, id, cmt);
  }

  async function publishMonkeGramPost(title, bodyText, galleryItemId, isShortFlag) {
    const { meKey, meName, token } = getAuth();
    if (!token) { window.triggerModToast?.("SIGN IN", "SIGN IN TO PUBLISH."); return; }
    let mediaType = "text", mxcUri = "", duration = 0;
    if (galleryItemId) {
      const item = await window.getGalleryItemById?.(galleryItemId);
      if (item?.blob) {
        window.triggerModToast?.("UPLOADING", "SAVING MEDIA TO SERVER...");
        mxcUri = await uploadMediaBlobToServer(item.blob, `${item.title || "post"}.${item.type === "video" ? "webm" : "webp"}`);
        if (!mxcUri) { window.triggerModToast?.("UPLOAD ERROR", "FAILED TO UPLOAD MEDIA."); return; }
        mediaType = item.type; duration = item.duration || 0;
        resolvedMediaCache.set(mxcUri, URL.createObjectURL(item.blob));
      }
    }
    if (mediaType === "text" && !bodyText.trim()) { window.triggerModToast?.("EMPTY POST", "WRITE A BLOG OR PICK MEDIA."); return; }
    const id = `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const postObj = { id, authorKey: meKey, authorName: meName, title: String(title || "UNTITLED").trim().slice(0, 48), body: String(bodyText || "").trim().slice(0, 600), mediaType, mxcUri, duration, isShort: mediaType === "video" && Boolean(isShortFlag), createdAt: Date.now() };
    allPosts.set(id, postObj); markPostViewed(id, postObj.isShort);
    if (await putPermanentState(POST_EVENT, id, postObj)) {
      composerMediaId = ""; activeMgTab = postObj.isShort ? "shorts" : "feed";
      window.playTerminalSfx?.("open"); window.triggerModToast?.("PUBLISHED!", "SAVED PERMANENTLY!"); window.renderMonkeGramApp(true);
    }
  }
  window.renderMonkeGramApp = async function (skipFetch = false) {
    const root = document.getElementById("monkegram-app-root");
    if (!root) return;
    if (shortWatchTimer) { clearTimeout(shortWatchTimer); shortWatchTimer = null; }
    if (!skipFetch) {
      root.innerHTML = `<div style="font-size:7px;color:#ff66cc;padding:12px;">LOADING MONKEGRAM FEED...</div>`;
      await window.syncAllMonkeGramData();
    }

    const { meKey } = getAuth();
    const mySubs = allSubs.get(meKey) || new Set();
    const { viewedPosts } = getLocalSets();
    const postsArr = Array.from(allPosts.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const subCreators = Array.from(mySubs).map((cKey) => {
      const latestPost = postsArr.find((p) => p.authorKey === cKey);
      const hasUnviewed = Boolean(latestPost && !viewedPosts.has(latestPost.id));
      return { cKey, dispName: latestPost?.authorName || cKey.toUpperCase(), latestPost, hasUnviewed };
    }).sort((a, b) => Number(b.hasUnviewed) - Number(a.hasUnviewed));

    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;margin-bottom:6px;flex-wrap:wrap;">
        <div style="display:flex;gap:4px;">
          <button class="gtag-btn ${activeMgTab === "feed" ? "active" : ""}" style="font-size:6.5px;padding:4px 8px;" data-mg-tab="feed">FEED</button>
          <button class="gtag-btn ${activeMgTab === "shorts" ? "active" : ""}" style="font-size:6.5px;padding:4px 8px;" data-mg-tab="shorts">SHORTS</button>
          <button class="gtag-btn ${activeMgTab === "create" ? "active" : ""}" style="font-size:6.5px;padding:4px 8px;" data-mg-tab="create">+ CREATE</button>
          <button class="gtag-btn ${activeMgTab === "profile" ? "active" : ""}" style="font-size:6.5px;padding:4px 8px;" data-mg-tab="profile">PROFILE</button>
        </div>
        <button id="mg-refresh-btn" class="gtag-btn" style="font-size:6px;padding:4px 7px;">REFRESH (${postsArr.length})</button>
      </div>
      <div id="mg-sub-strip" style="display:flex;gap:6px;overflow-x:auto;padding:5px;margin-bottom:6px;border:1px solid #831843;background:rgba(20,5,15,0.85);align-items:center;"></div>
      <div id="mg-main-body" style="height:calc(100% - 68px);overflow-y:auto;"></div>`;

    root.querySelectorAll("[data-mg-tab]").forEach((btn) => {
      btn.onclick = () => { activeMgTab = btn.dataset.mgTab; if (activeMgTab === "profile" && !selectedProfileUser) selectedProfileUser = meKey; window.renderMonkeGramApp(true); };
    });
    root.querySelector("#mg-refresh-btn").onclick = () => window.renderMonkeGramApp(false);

    const strip = root.querySelector("#mg-sub-strip");
    if (!subCreators.length) {
      strip.innerHTML = `<span style="font-size:6px;color:#f472b6;">SUBSCRIPTIONS BAR // SUBSCRIBE TO CREATORS TO SEE THEIR NEWEST POSTS HERE</span>`;
    } else {
      subCreators.forEach((sc) => {
        const chip = document.createElement("button");
        chip.className = "gtag-btn";
        chip.style.cssText = `font-size:6px;padding:3px 7px;white-space:nowrap;border-color:${sc.hasUnviewed ? "#ffe135" : "#4b5563"};color:${sc.hasUnviewed ? "#ffe135" : "#9ca3af"};`;
        chip.textContent = `${sc.hasUnviewed ? "NEW • " : ""}@${sc.dispName}`;
        chip.onclick = () => { if (sc.latestPost) markPostViewed(sc.latestPost.id, sc.latestPost.isShort); selectedProfileUser = sc.cKey; activeMgTab = "profile"; window.renderMonkeGramApp(true); };
        strip.appendChild(chip);
      });
    }

    const bodyEl = root.querySelector("#mg-main-body");
    if (activeMgTab === "feed") await renderFeedTab(bodyEl, postsArr);
    else if (activeMgTab === "shorts") await renderMonkeShortsTab(bodyEl, postsArr);
    else if (activeMgTab === "create") await renderCreatePostTab(bodyEl);
    else if (activeMgTab === "profile") await renderProfileTab(bodyEl, postsArr);
  };
  async function renderFeedTab(container, postsArr) {
    if (!postsArr.length) { container.innerHTML = `<div style="font-size:7px;color:#f9a8d4;padding:12px;">NO POSTS YET — CLICK + CREATE TO SHARE A BLOG, PHOTO, OR VIDEO!</div>`; return; }
    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { viewedPosts } = getLocalSets();
    const sorted = [...postsArr].sort((a, b) => (Number(mySubs.has(b.authorKey) && !viewedPosts.has(b.id)) - Number(mySubs.has(a.authorKey) && !viewedPosts.has(a.id))) || ((b.createdAt || 0) - (a.createdAt || 0)));

    container.innerHTML = "";
    for (const post of sorted) {
      const isNewSub = mySubs.has(post.authorKey) && !viewedPosts.has(post.id);
      markPostViewed(post.id, post.isShort);
      const likesSet = allLikes.get(post.id) || new Set(), cmts = allComments.get(post.id) || [], isSubbed = mySubs.has(post.authorKey);
      const mediaUrl = post.mxcUri ? await resolveMxcBlobUrl(post.mxcUri) : "";

      const card = document.createElement("div");
      card.style.cssText = `border:1px solid ${isNewSub ? "#ffe135" : "#db2777"};background:rgba(16,6,14,0.92);padding:8px;margin-bottom:8px;`;
      const mediaHtml = post.mediaType === "image" && mediaUrl ? `<img src="${mediaUrl}" style="width:100%;max-height:175px;object-fit:contain;background:#000;border:1px solid #831843;margin:6px 0;" />` : post.mediaType === "video" && mediaUrl ? `<video src="${mediaUrl}" controls loop playsinline style="width:100%;max-height:175px;background:#000;border:1px solid #831843;margin:6px 0;"></video>` : "";

      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <span class="mg-author-link" style="font-size:7px;color:#ff66cc;cursor:pointer;">${isNewSub ? "NEW // " : ""}@${post.authorName}</span>
          ${post.authorKey !== meKey ? `<button class="gtag-btn mg-sub-btn" style="font-size:5.5px;padding:2px 6px;">${isSubbed ? "SUBSCRIBED" : "+ SUBSCRIBE"}</button>` : `<span style="font-size:5.5px;color:#9ca3af;">YOUR POST</span>`}
        </div>
        <div style="font-size:7.5px;color:#fff;margin-bottom:4px;">${post.title}</div>
        ${post.body ? `<div style="font-size:6.5px;color:#fbcfe8;line-height:1.5;white-space:pre-wrap;">${post.body}</div>` : ""}
        ${mediaHtml}
        <div style="display:flex;gap:8px;align-items:center;margin-top:6px;border-top:1px solid #4c0519;padding-top:5px;">
          <button class="gtag-btn mg-like-btn" style="font-size:6px;padding:3px 7px;color:${likesSet.has(meKey) ? "#ff4466" : "#fff"};">LIKE (${likesSet.size})</button>
          <span style="font-size:6px;color:#f9a8d4;">COMMENTS (${cmts.length})</span>
        </div>
        <div class="mg-cmt-list" style="margin-top:5px;display:flex;flex-direction:column;gap:3px;"></div>
        <div style="display:flex;gap:4px;margin-top:5px;">
          <input type="text" maxlength="160" placeholder="Write a comment..." style="flex:1;background:#090308;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6px;padding:4px;" />
          <button class="gtag-btn mg-cmt-send" style="font-size:6px;padding:3px 6px;">POST</button>
        </div>`;

      card.querySelector(".mg-author-link").onclick = () => { selectedProfileUser = post.authorKey; activeMgTab = "profile"; window.renderMonkeGramApp(true); };
      const subBtn = card.querySelector(".mg-sub-btn");
      if (subBtn) subBtn.onclick = () => toggleSubscribeCreator(post.authorKey, post.authorName);
      card.querySelector(".mg-like-btn").onclick = () => toggleLikePost(post.id);
      const cmtList = card.querySelector(".mg-cmt-list");
      cmts.slice(-5).forEach((c) => { const l = document.createElement("div"); l.style.cssText = "font-size:6px;color:#e5e7eb;background:rgba(0,0,0,0.45);padding:3px 5px;"; l.textContent = `@${c.authorName}: ${c.text}`; cmtList.appendChild(l); });
      const cmtIn = card.querySelector("input");
      card.querySelector(".mg-cmt-send").onclick = () => { if (cmtIn.value.trim()) submitPostComment(post.id, cmtIn.value); };
      container.appendChild(card);
    }
  }
  async function renderMonkeShortsTab(container, postsArr) {
    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { watchedShorts } = getLocalSets();
    let videos = postsArr.filter((p) => p.mediaType === "video" && p.mxcUri);
    if (hideWatchedShorts) videos = videos.filter((v) => !watchedShorts.has(v.id));

    videos.sort((a, b) => {
      const aw = watchedShorts.has(a.id) ? 1 : 0, bw = watchedShorts.has(b.id) ? 1 : 0;
      if (aw !== bw) return aw - bw;
      const as = mySubs.has(a.authorKey) ? 1 : 0, bs = mySubs.has(b.authorKey) ? 1 : 0;
      if (as !== bs) return bs - as;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    if (!videos.length) {
      container.innerHTML = `<div style="padding:12px;font-size:7px;color:#f9a8d4;"><div>NO ${hideWatchedShorts ? "UNWATCHED " : ""}SHORTS AVAILABLE!</div><button id="sh-show-all" class="gtag-btn" style="margin-top:8px;font-size:6px;">${hideWatchedShorts ? "SHOW WATCHED SHORTS" : "+ CREATE A SHORT"}</button></div>`;
      container.querySelector("#sh-show-all").onclick = () => { if (hideWatchedShorts) { hideWatchedShorts = false; window.renderMonkeGramApp(true); } else { activeMgTab = "create"; window.renderMonkeGramApp(true); } };
      return;
    }

    if (currentShortIndex >= videos.length) currentShortIndex = 0;
    const short = videos[currentShortIndex], isWatched = watchedShorts.has(short.id);
    const likesSet = allLikes.get(short.id) || new Set(), cmts = allComments.get(short.id) || [], isSubbed = mySubs.has(short.authorKey);
    const videoBlobUrl = await resolveMxcBlobUrl(short.mxcUri);
    shortWatchTimer = setTimeout(() => { markPostViewed(short.id, true); }, 1500);

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
        <span style="font-size:6.5px;color:#ff66cc;">SHORT ${currentShortIndex + 1} OF ${videos.length} ${isWatched ? "(WATCHED)" : "(NEW)"}</span>
        <button id="sh-toggle-watched" class="gtag-btn" style="font-size:5.5px;padding:3px 6px;">HIDE WATCHED: ${hideWatchedShorts ? "ON" : "OFF"}</button>
      </div>
      <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:8px;height:calc(100% - 26px);">
        <div style="background:#000;border:1.5px solid #ff66cc;display:flex;flex-direction:column;justify-content:space-between;padding:6px;">
          <video src="${videoBlobUrl}" autoplay loop controls playsinline style="width:100%;max-height:170px;object-fit:contain;background:#000;"></video>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:5px;gap:6px;">
            <div style="font-size:6.5px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">@${short.authorName} — ${short.title}</div>
            <div style="display:flex;gap:4px;"><button id="sh-prev" class="gtag-btn" style="font-size:6px;padding:3px 7px;">PREV</button><button id="sh-next" class="gtag-btn" style="font-size:6px;padding:3px 7px;">NEXT</button></div>
          </div>
        </div>
        <div style="border:1px solid #831843;background:rgba(16,6,14,0.9);padding:6px;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;gap:4px;margin-bottom:6px;"><button id="sh-like" class="gtag-btn" style="flex:1;font-size:6px;padding:4px;color:${likesSet.has(meKey) ? "#ff4466" : "#fff"};">LIKE (${likesSet.size})</button>${short.authorKey !== meKey ? `<button id="sh-sub" class="gtag-btn" style="flex:1;font-size:6px;padding:4px;">${isSubbed ? "SUBSCRIBED" : "+ SUBSCRIBE"}</button>` : ""}</div>
            <div style="font-size:6px;color:#f472b6;margin-bottom:4px;">COMMENTS (${cmts.length})</div>
            <div id="sh-cmts" style="max-height:105px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;"></div>
          </div>
          <div style="display:flex;gap:4px;"><input id="sh-cmt-in" type="text" maxlength="150" placeholder="Add a comment..." style="flex:1;background:#000;border:1px solid #831843;color:#fff;font-size:6px;padding:4px;" /><button id="sh-cmt-btn" class="gtag-btn" style="font-size:6px;padding:3px 6px;">POST</button></div>
        </div>
      </div>`;

    container.querySelector("#sh-toggle-watched").onclick = () => { hideWatchedShorts = !hideWatchedShorts; currentShortIndex = 0; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-prev").onclick = () => { currentShortIndex = (currentShortIndex - 1 + videos.length) % videos.length; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-next").onclick = () => { currentShortIndex = (currentShortIndex + 1) % videos.length; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-like").onclick = () => toggleLikePost(short.id);
    const subBtn = container.querySelector("#sh-sub"); if (subBtn) subBtn.onclick = () => toggleSubscribeCreator(short.authorKey, short.authorName);
    const cmtsBox = container.querySelector("#sh-cmts"); if (!cmts.length) cmtsBox.innerHTML = `<div style="font-size:5.5px;color:#9ca3af;">NO COMMENTS YET</div>`;
    cmts.forEach((c) => { const d = document.createElement("div"); d.style.cssText = "font-size:5.5px;color:#fbcfe8;background:rgba(0,0,0,0.5);padding:3px;"; d.textContent = `@${c.authorName}: ${c.text}`; cmtsBox.appendChild(d); });
    container.querySelector("#sh-cmt-btn").onclick = () => { const v = container.querySelector("#sh-cmt-in").value; if (v.trim()) submitPostComment(short.id, v); };
  }

  async function renderCreatePostTab(container) {
    const galleryItems = (await window.getAllGalleryItems?.()) || [];
    const opts = [`<option value="">TEXT BLOG ONLY (NO MEDIA)</option>`].concat(galleryItems.map((g) => `<option value="${g.id}" ${g.id === composerMediaId ? "selected" : ""}>${g.title} (${g.type.toUpperCase()})</option>`)).join("");
    container.innerHTML = `<div style="border:1px solid #ff66cc;background:rgba(16,6,14,0.92);padding:8px;display:flex;flex-direction:column;gap:6px;"><div style="font-size:7.5px;color:#ff66cc;">CREATE GLOBAL MONKEGRAM POST</div><input id="mg-new-title" type="text" maxlength="48" placeholder="POST OR VIDEO TITLE..." style="background:#050205;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6.5px;padding:5px;" /><textarea id="mg-new-body" rows="3" maxlength="600" placeholder="WRITE BLOG TEXT OR DESCRIPTION..." style="background:#050205;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6.5px;padding:5px;resize:none;"></textarea><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;"><select id="mg-media-sel" class="gtag-select" style="flex:1;font-size:6px;">${opts}</select><label id="mg-short-wrap" style="font-size:6px;color:#ffe135;display:flex;align-items:center;gap:4px;"><input id="mg-is-short" type="checkbox" /> SHOW IN SHORTS</label></div><button id="mg-publish-btn" class="gtag-btn vip-tab-btn" style="font-size:7px;padding:6px;">PUBLISH PERMANENTLY</button></div>`;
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
    container.innerHTML = `<div style="border:1px solid #ff66cc;background:rgba(16,6,14,0.92);padding:8px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;"><div><div style="font-size:8px;color:#ff66cc;">@${dispName}</div><div style="font-size:6px;color:#fbcfe8;margin-top:3px;">${subsCount} SUBSCRIBERS • ${userPosts.length} POSTS • ${totalLikes} LIKES</div></div>${targetKey !== meKey ? `<button id="prof-sub-btn" class="gtag-btn" style="font-size:6.5px;">${isSubbed ? "SUBSCRIBED" : "+ SUBSCRIBE"}</button>` : ""}</div><div id="prof-posts-wrap"></div>`;
    const subBtn = container.querySelector("#prof-sub-btn"); if (subBtn) subBtn.onclick = () => toggleSubscribeCreator(targetKey, dispName);
    await renderFeedTab(container.querySelector("#prof-posts-wrap"), userPosts);
  }
})();
