(function initGorillaMonkeGram() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const POST_EVENT = "com.gorillaos.mg.post";
  const LIKE_EVENT = "com.gorillaos.mg.like";
  const COMMENT_EVENT = "com.gorillaos.mg.comment";
  const SUB_EVENT = "com.gorillaos.mg.sub";

  let cachedDataRoomId = "";
  let allPosts = new Map();
  let allLikes = new Map();
  let allComments = new Map();
  let allSubs = new Map();

  let activeMgTab = "feed";
  let selectedProfileUser = "";
  let composerMediaId = "";
  let currentShortIndex = 0;
  let hideWatchedShorts = false;
  let shortWatchTimer = null;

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

  async function ensureDataRoom() {
    if (cachedDataRoomId) return cachedDataRoomId;
    const { server, token } = getAuth();
    if (!token) return "";
    const res = await fetch(`${server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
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
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(contentObj)
    });
    return res.ok;
  }

  async function uploadMediaBlobToServer(blob, filename) {
    const { server, token } = getAuth();
    if (!token || !blob) return "";
    const res = await fetch(`${server}/_matrix/media/v3/upload?filename=${encodeURIComponent(filename)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": blob.type || "application/octet-stream" },
      body: blob
    });
    if (!res.ok) return "";
    const data = await res.json();
    return data.content_uri || "";
  }

  function mxcToHttpUrl(mxcUri) {
    if (!mxcUri || !mxcUri.startsWith("mxc://")) return "";
    const { server } = getAuth();
    const parts = mxcUri.slice(6).split("/");
    return parts.length >= 2 ? `${server}/_matrix/media/v3/download/${parts[0]}/${parts[1]}` : "";
  }

  window.syncAllMonkeGramData = async function () {
    const { server, token } = getAuth();
    const roomId = await ensureDataRoom();
    if (!token || !roomId) return;
    try {
      const res = await fetch(`${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return;
      const events = await res.json();
      allPosts.clear(); allLikes.clear(); allComments.clear(); allSubs.clear();

      events.forEach((ev) => {
        const c = ev.content || {};
        const key = ev.state_key || "";
        if (ev.type === POST_EVENT && c.id && !c.deleted) {
          allPosts.set(c.id, c);
        } else if (ev.type === LIKE_EVENT && c.postId && c.userKey) {
          if (!allLikes.has(c.postId)) allLikes.set(c.postId, new Set());
          if (c.liked) allLikes.get(c.postId).add(c.userKey);
          else allLikes.get(c.postId).delete(c.userKey);
        } else if (ev.type === COMMENT_EVENT && c.postId && c.id) {
          if (!allComments.has(c.postId)) allComments.set(c.postId, []);
          allComments.get(c.postId).push(c);
        } else if (ev.type === SUB_EVENT && c.followerKey && c.creatorKey) {
          if (!allSubs.has(c.followerKey)) allSubs.set(c.followerKey, new Set());
          if (c.subscribed) allSubs.get(c.followerKey).add(c.creatorKey);
          else allSubs.get(c.followerKey).delete(c.creatorKey);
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
    const set = allLikes.get(postId);
    const nextLiked = !set.has(meKey);
    if (nextLiked) set.add(meKey); else set.delete(meKey);
    window.playTerminalSfx?.("click");
    window.renderMonkeGramApp(true);
    await putPermanentState(LIKE_EVENT, `${postId}_${meKey}`, { postId, userKey: meKey, liked: nextLiked, updatedAt: Date.now() });
  }

  async function toggleSubscribeCreator(creatorKey, creatorName) {
    const { meKey, token } = getAuth();
    if (!token) { window.triggerModToast?.("SIGN IN", "SIGN IN TO SUBSCRIBE."); return; }
    if (creatorKey === meKey) return;
    if (!allSubs.has(meKey)) allSubs.set(meKey, new Set());
    const set = allSubs.get(meKey);
    const nextSub = !set.has(creatorKey);
    if (nextSub) set.add(creatorKey); else set.delete(creatorKey);
    window.playTerminalSfx?.("open");
    window.triggerModToast?.("MONKEGRAM", nextSub ? `SUBSCRIBED TO ${creatorName.toUpperCase()}!` : `UNSUBSCRIBED FROM ${creatorName.toUpperCase()}.`);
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
    if (!token) { window.triggerModToast?.("SIGN IN", "SIGN IN TO PUBLISH POSTS."); return; }
    let mediaType = "text", mxcUri = "", duration = 0;

    if (galleryItemId) {
      const item = await window.getGalleryItemById?.(galleryItemId);
      if (item && item.blob) {
        window.triggerModToast?.("UPLOADING MEDIA", "SAVING MEDIA TO GLOBAL SERVER...");
        const ext = item.type === "video" ? "webm" : "webp";
        mxcUri = await uploadMediaBlobToServer(item.blob, `${item.title || "post"}.${ext}`);
        if (!mxcUri) { window.triggerModToast?.("UPLOAD ERROR", "FAILED TO UPLOAD MEDIA."); return; }
        mediaType = item.type;
        duration = item.duration || 0;
      }
    }

    if (mediaType === "text" && !bodyText.trim()) {
      window.triggerModToast?.("EMPTY POST", "WRITE A BLOG OR ATTACH A PHOTO/VIDEO.");
      return;
    }

    const id = `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const postObj = {
      id, authorKey: meKey, authorName: meName,
      title: String(title || "UNTITLED POST").trim().slice(0, 48),
      body: String(bodyText || "").trim().slice(0, 600),
      mediaType, mxcUri, duration,
      isShort: mediaType === "video" && Boolean(isShortFlag),
      createdAt: Date.now()
    };

    allPosts.set(id, postObj);
    markPostViewed(id, postObj.isShort);
    const ok = await putPermanentState(POST_EVENT, id, postObj);
    if (ok) {
      composerMediaId = "";
      activeMgTab = postObj.isShort ? "shorts" : "feed";
      window.playTerminalSfx?.("open");
      window.triggerModToast?.("PUBLISHED!", "POST SAVED PERMANENTLY ACROSS ALL DEVICES.");
      window.renderMonkeGramApp(true);
    }
  }
  function getSubscriberCount(creatorKey) {
    let count = 0;
    allSubs.forEach((set) => { if (set.has(creatorKey)) count += 1; });
    return count;
  }

  window.renderMonkeGramApp = async function (skipFetch = false) {
    const root = document.getElementById("monkegram-app-root");
    if (!root) return;
    if (shortWatchTimer) { clearTimeout(shortWatchTimer); shortWatchTimer = null; }
    if (!skipFetch) {
      root.innerHTML = `<div style="font-size:7px;color:#ff66cc;padding:12px;">SYNCING ALL MONKEGRAM POSTS FROM SERVER...</div>`;
      await window.syncAllMonkeGramData();
    }

    const { meKey } = getAuth();
    const mySubs = allSubs.get(meKey) || new Set();
    const { viewedPosts } = getLocalSets();
    const postsArr = Array.from(allPosts.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    // Build Subscription Priority Bar (Creators with unviewed latest post sort first!)
    const subCreators = Array.from(mySubs).map((cKey) => {
      const latestPost = postsArr.find((p) => p.authorKey === cKey);
      const hasUnviewed = Boolean(latestPost && !viewedPosts.has(latestPost.id));
      const dispName = latestPost?.authorName || cKey.toUpperCase();
      return { cKey, dispName, latestPost, hasUnviewed };
    }).sort((a, b) => Number(b.hasUnviewed) - Number(a.hasUnviewed));

    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;margin-bottom:6px;flex-wrap:wrap;">
        <div style="display:flex;gap:4px;">
          <button class="gtag-btn ${activeMgTab === "feed" ? "active" : ""}" style="font-size:6.5px;padding:4px 7px;" data-mg-tab="feed">📰 FEED</button>
          <button class="gtag-btn ${activeMgTab === "shorts" ? "active" : ""}" style="font-size:6.5px;padding:4px 7px;border-color:#ff66cc;color:#ff99dd;" data-mg-tab="shorts">🎬 MONKESHORTS</button>
          <button class="gtag-btn ${activeMgTab === "create" ? "active" : ""}" style="font-size:6.5px;padding:4px 7px;" data-mg-tab="create">+ POST</button>
          <button class="gtag-btn ${activeMgTab === "profile" ? "active" : ""}" style="font-size:6.5px;padding:4px 7px;" data-mg-tab="profile">👤 PROFILE</button>
        </div>
        <button id="mg-refresh-btn" class="gtag-btn" style="font-size:6px;padding:4px 6px;">↻ SYNC (${postsArr.length})</button>
      </div>
      <div id="mg-sub-strip" style="display:flex;gap:6px;overflow-x:auto;padding:4px;margin-bottom:6px;border:1px solid #831843;background:rgba(24,6,18,0.85);"></div>
      <div id="mg-main-body" style="height:calc(100% - 66px);overflow-y:auto;"></div>`;

    root.querySelectorAll("[data-mg-tab]").forEach((btn) => {
      btn.onclick = () => {
        activeMgTab = btn.dataset.mgTab;
        if (activeMgTab === "profile" && !selectedProfileUser) selectedProfileUser = meKey;
        window.renderMonkeGramApp(true);
      };
    });
    root.querySelector("#mg-refresh-btn").onclick = () => window.renderMonkeGramApp(false);

    const strip = root.querySelector("#mg-sub-strip");
    if (!subCreators.length) {
      strip.innerHTML = `<span style="font-size:6px;color:#f472b6;">SUBSCRIBE TO CREATORS TO PIN THEIR NEWEST POSTS HERE!</span>`;
    } else {
      subCreators.forEach((sc) => {
        const chip = document.createElement("button");
        chip.className = "gtag-btn";
        chip.style.cssText = `font-size:6px;padding:3px 7px;white-space:nowrap;border-color:${sc.hasUnviewed ? "#ffe135" : "#4b5563"};color:${sc.hasUnviewed ? "#ffe135" : "#9ca3af"};`;
        chip.textContent = `${sc.hasUnviewed ? "● NEW " : ""}@${sc.dispName}`;
        chip.onclick = () => {
          if (sc.latestPost) markPostViewed(sc.latestPost.id, sc.latestPost.isShort);
          selectedProfileUser = sc.cKey;
          activeMgTab = "profile";
          window.renderMonkeGramApp(true);
        };
        strip.appendChild(chip);
      });
    }

    const bodyEl = root.querySelector("#mg-main-body");
    if (activeMgTab === "feed") renderFeedTab(bodyEl, postsArr);
    else if (activeMgTab === "shorts") renderMonkeShortsTab(bodyEl, postsArr);
    else if (activeMgTab === "create") await renderCreatePostTab(bodyEl);
    else if (activeMgTab === "profile") renderProfileTab(bodyEl, postsArr);
  };
  function renderFeedTab(container, postsArr) {
    if (!postsArr.length) {
      container.innerHTML = `<div style="font-size:7px;color:#f9a8d4;padding:12px;">NO POSTS YET — CLICK + POST TO CREATE THE FIRST BLOG, PHOTO, OR VIDEO!</div>`;
      return;
    }
    const { meKey } = getAuth();
    const mySubs = allSubs.get(meKey) || new Set();
    const { viewedPosts } = getLocalSets();

    // Sort: Unviewed posts from subscribed creators first, then newest posts
    const sorted = [...postsArr].sort((a, b) => {
      const aPrio = mySubs.has(a.authorKey) && !viewedPosts.has(a.id) ? 1 : 0;
      const bPrio = mySubs.has(b.authorKey) && !viewedPosts.has(b.id) ? 1 : 0;
      if (aPrio !== bPrio) return bPrio - aPrio;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    container.innerHTML = "";
    sorted.forEach((post) => {
      const isNewSub = mySubs.has(post.authorKey) && !viewedPosts.has(post.id);
      markPostViewed(post.id, post.isShort);
      const likesSet = allLikes.get(post.id) || new Set();
      const likedByMe = likesSet.has(meKey);
      const cmts = allComments.get(post.id) || [];
      const isSubbed = mySubs.has(post.authorKey);
      const mediaUrl = mxcToHttpUrl(post.mxcUri);

      const card = document.createElement("div");
      card.style.cssText = `border:1px solid ${isNewSub ? "#ffe135" : "#db2777"};background:rgba(16,6,14,0.92);padding:8px;margin-bottom:8px;`;
      let mediaHtml = "";
      if (post.mediaType === "image" && mediaUrl) {
        mediaHtml = `<img src="${mediaUrl}" style="width:100%;max-height:175px;object-fit:contain;background:#000;border:1px solid #831843;margin:6px 0;" />`;
      } else if (post.mediaType === "video" && mediaUrl) {
        mediaHtml = `<video src="${mediaUrl}" controls loop playsinline style="width:100%;max-height:175px;background:#000;border:1px solid #831843;margin:6px 0;"></video>`;
      }

      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <span class="mg-author-link" style="font-size:7px;color:#ff66cc;cursor:pointer;">${isNewSub ? "★ NEW // " : ""}@${post.authorName}</span>
          ${post.authorKey !== meKey ? `<button class="gtag-btn mg-sub-btn" style="font-size:5.5px;padding:2px 6px;">${isSubbed ? "SUBSCRIBED" : "+ SUB"}</button>` : `<span style="font-size:5.5px;color:#9ca3af;">YOUR POST</span>`}
        </div>
        <div style="font-size:7.5px;color:#fff;margin-bottom:4px;">${post.title}</div>
        ${post.body ? `<div style="font-size:6.5px;color:#fbcfe8;line-height:1.5;white-space:pre-wrap;">${post.body}</div>` : ""}
        ${mediaHtml}
        <div style="display:flex;gap:6px;align-items:center;margin-top:6px;border-top:1px solid #4c0519;padding-top:5px;">
          <button class="gtag-btn mg-like-btn" style="font-size:6px;padding:3px 6px;color:${likedByMe ? "#ff4466" : "#fff"};">♥ ${likesSet.size}</button>
          <span style="font-size:6px;color:#f9a8d4;">💬 ${cmts.length} COMMENTS</span>
        </div>
        <div class="mg-cmt-list" style="margin-top:5px;display:flex;flex-direction:column;gap:3px;"></div>
        <div style="display:flex;gap:4px;margin-top:5px;">
          <input type="text" maxlength="160" placeholder="Add a comment..." style="flex:1;background:#090308;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6px;padding:4px;" />
          <button class="gtag-btn mg-cmt-send" style="font-size:6px;padding:3px 6px;">POST</button>
        </div>`;

      card.querySelector(".mg-author-link").onclick = () => { selectedProfileUser = post.authorKey; activeMgTab = "profile"; window.renderMonkeGramApp(true); };
      const subBtn = card.querySelector(".mg-sub-btn");
      if (subBtn) subBtn.onclick = () => toggleSubscribeCreator(post.authorKey, post.authorName);
      card.querySelector(".mg-like-btn").onclick = () => toggleLikePost(post.id);

      const cmtList = card.querySelector(".mg-cmt-list");
      cmts.slice(-4).forEach((c) => {
        const line = document.createElement("div");
        line.style.cssText = "font-size:6px;color:#e5e7eb;background:rgba(0,0,0,0.45);padding:3px 5px;";
        line.textContent = `@${c.authorName}: ${c.text}`;
        cmtList.appendChild(line);
      });

      const cmtIn = card.querySelector("input");
      card.querySelector(".mg-cmt-send").onclick = () => { if (cmtIn.value.trim()) submitPostComment(post.id, cmtIn.value); };
      container.appendChild(card);
    });
  }
  function renderMonkeShortsTab(container, postsArr) {
    const { meKey } = getAuth();
    const mySubs = allSubs.get(meKey) || new Set();
    const { watchedShorts } = getLocalSets();

    let videos = postsArr.filter((p) => p.mediaType === "video" && p.mxcUri);
    if (hideWatchedShorts) videos = videos.filter((v) => !watchedShorts.has(v.id));

    // Priority: 1) Unwatched from Subscriptions, 2) Unwatched from anyone, 3) Watched at bottom
    videos.sort((a, b) => {
      const aWatched = watchedShorts.has(a.id) ? 1 : 0;
      const bWatched = watchedShorts.has(b.id) ? 1 : 0;
      if (aWatched !== bWatched) return aWatched - bWatched;
      const aSub = mySubs.has(a.authorKey) ? 1 : 0;
      const bSub = mySubs.has(b.authorKey) ? 1 : 0;
      if (aSub !== bSub) return bSub - aSub;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    if (!videos.length) {
      container.innerHTML = `
        <div style="padding:12px;font-size:7px;color:#f9a8d4;">
          <div>NO ${hideWatchedShorts ? "UNWATCHED " : ""}MONKESHORTS AVAILABLE!</div>
          <button id="sh-show-all" class="gtag-btn" style="margin-top:8px;font-size:6px;">${hideWatchedShorts ? "SHOW WATCHED SHORTS" : "CREATE A SHORT"}</button>
        </div>`;
      container.querySelector("#sh-show-all").onclick = () => {
        if (hideWatchedShorts) { hideWatchedShorts = false; window.renderMonkeGramApp(true); }
        else { activeMgTab = "create"; window.renderMonkeGramApp(true); }
      };
      return;
    }

    if (currentShortIndex >= videos.length) currentShortIndex = 0;
    const short = videos[currentShortIndex];
    const isWatched = watchedShorts.has(short.id);
    const likesSet = allLikes.get(short.id) || new Set();
    const cmts = allComments.get(short.id) || [];
    const isSubbed = mySubs.has(short.authorKey);

    shortWatchTimer = setTimeout(() => { markPostViewed(short.id, true); }, 1500);

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
        <span style="font-size:6.5px;color:#ff66cc;">SHORT ${currentShortIndex + 1}/${videos.length} ${isWatched ? "[WATCHED]" : "[NEW]"}</span>
        <button id="sh-toggle-watched" class="gtag-btn" style="font-size:5.5px;padding:3px 6px;">HIDE WATCHED: ${hideWatchedShorts ? "ON" : "OFF"}</button>
      </div>
      <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:8px;height:calc(100% - 26px);">
        <div style="background:#000;border:1.5px solid #ff66cc;display:flex;flex-direction:column;justify-content:space-between;padding:5px;">
          <video src="${mxcToHttpUrl(short.mxcUri)}" autoplay loop controls playsinline style="width:100%;max-height:175px;object-fit:contain;"></video>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
            <span style="font-size:6.5px;color:#fff;">@${short.authorName} • ${short.title}</span>
            <div style="display:flex;gap:4px;">
              <button id="sh-prev" class="gtag-btn" style="font-size:6px;padding:3px 6px;">▲</button>
              <button id="sh-next" class="gtag-btn" style="font-size:6px;padding:3px 6px;">▼</button>
            </div>
          </div>
        </div>
        <div style="border:1px solid #831843;background:rgba(16,6,14,0.9);padding:6px;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;gap:4px;margin-bottom:6px;">
              <button id="sh-like" class="gtag-btn" style="flex:1;font-size:6px;color:${likesSet.has(meKey) ? "#ff4466" : "#fff"};">♥ ${likesSet.size}</button>
              ${short.authorKey !== meKey ? `<button id="sh-sub" class="gtag-btn" style="flex:1;font-size:6px;">${isSubbed ? "SUBBED" : "+ SUB"}</button>` : ""}
            </div>
            <div id="sh-cmts" style="max-height:110px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;"></div>
          </div>
          <div style="display:flex;gap:4px;">
            <input id="sh-cmt-in" type="text" maxlength="150" placeholder="Comment..." style="flex:1;background:#000;border:1px solid #831843;color:#fff;font-size:6px;padding:3px;" />
            <button id="sh-cmt-btn" class="gtag-btn" style="font-size:6px;padding:3px 5px;">SEND</button>
          </div>
        </div>
      </div>`;

    container.querySelector("#sh-toggle-watched").onclick = () => { hideWatchedShorts = !hideWatchedShorts; currentShortIndex = 0; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-prev").onclick = () => { currentShortIndex = (currentShortIndex - 1 + videos.length) % videos.length; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-next").onclick = () => { currentShortIndex = (currentShortIndex + 1) % videos.length; window.renderMonkeGramApp(true); };
    container.querySelector("#sh-like").onclick = () => toggleLikePost(short.id);
    const subBtn = container.querySelector("#sh-sub");
    if (subBtn) subBtn.onclick = () => toggleSubscribeCreator(short.authorKey, short.authorName);

    const cmtsBox = container.querySelector("#sh-cmts");
    cmts.forEach((c) => {
      const d = document.createElement("div");
      d.style.cssText = "font-size:5.5px;color:#fbcfe8;background:rgba(0,0,0,0.5);padding:3px;";
      d.textContent = `@${c.authorName}: ${c.text}`;
      cmtsBox.appendChild(d);
    });
    container.querySelector("#sh-cmt-btn").onclick = () => {
      const v = container.querySelector("#sh-cmt-in").value;
      if (v.trim()) submitPostComment(short.id, v);
    };
  }

  async function renderCreatePostTab(container) {
    const galleryItems = (await window.getAllGalleryItems?.()) || [];
    const opts = [`<option value="">TEXT BLOG ONLY (NO MEDIA)</option>`]
      .concat(galleryItems.map((g) => `<option value="${g.id}" ${g.id === composerMediaId ? "selected" : ""}>${g.title} (${g.type.toUpperCase()})</option>`))
      .join("");

    container.innerHTML = `
      <div style="border:1px solid #ff66cc;background:rgba(16,6,14,0.92);padding:8px;display:flex;flex-direction:column;gap:6px;">
        <div style="font-size:7.5px;color:#ff66cc;">CREATE GLOBAL MONKEGRAM POST / SHORT</div>
        <input id="mg-new-title" type="text" maxlength="48" placeholder="POST / VIDEO TITLE..." style="background:#050205;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6.5px;padding:5px;" />
        <textarea id="mg-new-body" rows="3" maxlength="600" placeholder="WRITE YOUR BLOG POST OR VIDEO DESCRIPTION..." style="background:#050205;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6.5px;padding:5px;resize:none;"></textarea>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <select id="mg-media-sel" class="gtag-select" style="flex:1;font-size:6px;">${opts}</select>
          <label style="font-size:6px;color:#ffe135;display:flex;align-items:center;gap:4px;"><input id="mg-is-short" type="checkbox" checked /> FEATURE IN MONKESHORTS</label>
        </div>
        <button id="mg-publish-btn" class="gtag-btn vip-tab-btn" style="font-size:7px;padding:6px;">🚀 PUBLISH PERMANENTLY</button>
      </div>`;

    container.querySelector("#mg-publish-btn").onclick = () => {
      publishMonkeGramPost(
        container.querySelector("#mg-new-title").value,
        container.querySelector("#mg-new-body").value,
        container.querySelector("#mg-media-sel").value,
        container.querySelector("#mg-is-short").checked
      );
    };
  }

  function renderProfileTab(container, postsArr) {
    const { meKey } = getAuth();
    const targetKey = selectedProfileUser || meKey;
    const userPosts = postsArr.filter((p) => p.authorKey === targetKey);
    const dispName = userPosts[0]?.authorName || (targetKey === meKey ? window.getMyGorillaName?.() : targetKey.toUpperCase());
    const subsCount = getSubscriberCount(targetKey);
    const totalLikes = userPosts.reduce((sum, p) => sum + (allLikes.get(p.id)?.size || 0), 0);
    const isSubbed = (allSubs.get(meKey) || new Set()).has(targetKey);

    container.innerHTML = `
      <div style="border:1px solid #ff66cc;background:rgba(16,6,14,0.92);padding:8px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-size:8px;color:#ff66cc;">@${dispName}</div>
          <div style="font-size:6px;color:#fbcfe8;margin-top:3px;">${subsCount} SUBSCRIBERS • ${userPosts.length} POSTS • ${totalLikes} TOTAL LIKES</div>
        </div>
        ${targetKey !== meKey ? `<button id="prof-sub-btn" class="gtag-btn" style="font-size:6.5px;">${isSubbed ? "SUBSCRIBED" : "+ SUBSCRIBE"}</button>` : ""}
      </div>
      <div id="prof-posts-wrap"></div>`;

    const subBtn = container.querySelector("#prof-sub-btn");
    if (subBtn) subBtn.onclick = () => toggleSubscribeCreator(targetKey, dispName);
    renderFeedTab(container.querySelector("#prof-posts-wrap"), userPosts);
  }
})();
