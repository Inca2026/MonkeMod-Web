(function initGorillaMonkeGram() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const POST_EVENT = "com.gorillaos.mg.post";
  const LIKE_EVENT = "com.gorillaos.mg.like";
  const COMMENT_EVENT = "com.gorillaos.mg.comment";
  const SUB_EVENT = "com.gorillaos.mg.sub";
  const DONO_EVENT = "com.gorillaos.mg.dono";

  let cachedDataRoomId = "";
  let allPosts = new Map(), allLikes = new Map(), allComments = new Map(), allSubs = new Map(), allDonos = new Map();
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

  async function resolveMxcBlobUrl(mxcUri) {
    if (!mxcUri || !mxcUri.startsWith("mxc://")) return "";
    if (resolvedMediaCache.has(mxcUri)) return resolvedMediaCache.get(mxcUri);
    const { server, token } = getAuth();
    const parts = mxcUri.slice(6).split("/");
    if (parts.length < 2) return "";
    for (const url of [`${server}/_matrix/client/v1/media/download/${parts[0]}/${parts[1]}`, `${server}/_matrix/media/v3/download/${parts[0]}/${parts[1]}`]) {
      try {
        const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (res.ok) { const objUrl = URL.createObjectURL(await res.blob()); resolvedMediaCache.set(mxcUri, objUrl); return objUrl; }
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

  function processNewPostNotifications(postsList) {
    const { meKey } = getAuth();
    const mySubs = allSubs.get(meKey) || new Set();
    const { notifiedPosts } = getLocalSets();
    const isFirstBoot = notifiedPosts.size === 0;
    let changed = false;

    postsList.forEach((post) => {
      if (!post?.id || notifiedPosts.has(post.id)) return;
      notifiedPosts.add(post.id);
      changed = true;
      if (isFirstBoot || post.authorKey === meKey) return;

      if (post.isModPost) {
        window.playMonkeSound?.("computer");
        window.triggerModToast?.(`🛡️ MOD POST // @${post.authorName.toUpperCase()}`, post.title || "NEW MODERATOR UPDATE!");
      } else if (mySubs.has(post.authorKey)) {
        window.playTerminalSfx?.("open");
        window.triggerModToast?.(`🔔 SUB POST // @${post.authorName.toUpperCase()}`, post.title || "NEW CREATOR UPLOAD!");
      }
    });
    if (changed) saveLocalSet("gtag_mg_notified_posts", notifiedPosts);
  }
  window.syncAllMonkeGramData = async function () {
    const { server, token, meKey } = getAuth();
    const roomId = await ensureDataRoom();
    if (!token || !roomId) return;
    try {
      const res = await fetch(`${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const events = await res.json();
      allPosts.clear(); allLikes.clear(); allComments.clear(); allSubs.clear(); allDonos.clear();
      let claimedDonoBn = Number(localStorage.getItem("gtag_mg_claimed_dono_bn") || "0");
      let totalReceivedForMe = 0;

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
        } else if (ev.type === DONO_EVENT && c.postId && c.amount) {
          allDonos.set(c.postId, (allDonos.get(c.postId) || 0) + Number(c.amount || 0));
          if (c.toKey === meKey) totalReceivedForMe += Number(c.amount || 0);
        }
      });

      if (totalReceivedForMe > claimedDonoBn) {
        const diff = totalReceivedForMe - claimedDonoBn;
        const curBn = Number(localStorage.getItem("gtag_bananas") || "0");
        localStorage.setItem("gtag_bananas", String(curBn + diff));
        localStorage.setItem("gtag_mg_claimed_dono_bn", String(totalReceivedForMe));
        window.GorillaStorage?.syncNow?.();
        window.triggerModToast?.("🍌 CREATOR TIP RECEIVED!", `YOU EARNED +${diff} BN FROM VIEWERS!`);
      }

      allComments.forEach((list) => list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)));
      processNewPostNotifications(Array.from(allPosts.values()));
    } catch (_) {}
  };

  setInterval(() => { if (getAuth().token) window.syncAllMonkeGramData(); }, 18000);

  async function deleteMonkeGramPostAsMod(post) {
    if (!isModeratorUser() || !post?.id) return;
    allPosts.delete(post.id);
    window.playTerminalSfx?.("close");
    window.triggerModToast?.("🛡️ POST REMOVED", `DELETED "${post.title}" GLOBALLY.`);
    window.renderMonkeGramApp(true);
    await putPermanentState(POST_EVENT, post.id, { ...post, deleted: true, deletedBy: getAuth().meName, deletedAt: Date.now() });
  }

  async function donateBananasToCreator(post, amount) {
    const { meKey, meName, token } = getAuth();
    const amt = Math.max(1, Number(amount) || 5);
    if (!token || !post || post.authorKey === meKey) return;
    const myBn = Number(localStorage.getItem("gtag_bananas") || "0");
    if (myBn < amt) { window.triggerModToast?.("NOT ENOUGH BN", `YOU NEED ${amt} BN TO DONATE.`); return; }

    localStorage.setItem("gtag_bananas", String(myBn - amt));
    window.GorillaStorage?.syncNow?.();
    allDonos.set(post.id, (allDonos.get(post.id) || 0) + amt);

    const donoId = `dono_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await putPermanentState(DONO_EVENT, donoId, { id: donoId, postId: post.id, fromKey: meKey, fromName: meName, toKey: post.authorKey, amount: amt, createdAt: Date.now() });
    await submitPostComment(post.id, `🍌 DONATED ${amt} BN TO @${post.authorName.toUpperCase()}!`);
    window.playMonkeSound?.("shinyrock");
    window.triggerModToast?.("🍌 DONATION SENT!", `TIPPED ${amt} BN TO @${post.authorName.toUpperCase()}!`);
  }
  window.openMonkeGramComposerWithItem = function (galleryId) {
    composerMediaId = galleryId || ""; activeMgTab = "create"; window.openGorillaApp?.("monkegram");
  };

  async function toggleLikePost(postId) {
    const { meKey, token } = getAuth();
    if (!token) { window.triggerModToast?.("SIGN IN", "SIGN IN TO LIKE POSTS."); return; }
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
    const { meKey, meName, token } = getAuth();
    const clean = String(text || "").trim().slice(0, 180);
    if (!token || !clean) return;
    const id = `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cmt = { id, postId, authorKey: meKey, authorName: meName, text: clean, createdAt: Date.now() };
    if (!allComments.has(postId)) allComments.set(postId, []);
    allComments.get(postId).push(cmt);
    window.playTerminalSfx?.("click"); window.renderMonkeGramApp(true);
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
    const postObj = { id, authorKey: meKey, authorName: meName, isModPost: isModeratorUser(), title: String(title || "UNTITLED").trim().slice(0, 48), body: String(bodyText || "").trim().slice(0, 600), mediaType, mxcUri, duration, isShort: mediaType === "video" && Boolean(isShortFlag), createdAt: Date.now() };
    allPosts.set(id, postObj); markPostViewed(id, postObj.isShort);
    const { notifiedPosts } = getLocalSets(); notifiedPosts.add(id); saveLocalSet("gtag_mg_notified_posts", notifiedPosts);
    if (await putPermanentState(POST_EVENT, id, postObj)) {
      composerMediaId = ""; activeMgTab = postObj.isShort ? "shorts" : "feed";
      window.playTerminalSfx?.("open"); window.triggerModToast?.("PUBLISHED!", "SAVED PERMANENTLY!"); window.renderMonkeGramApp(true);
    }
  }

  window.renderMonkeGramApp = async function (skipFetch = false) {
    const root = document.getElementById("monkegram-app-root");
    if (!root) return;
    if (shortWatchTimer) { clearTimeout(shortWatchTimer); shortWatchTimer = null; }
    if (!skipFetch) { root.innerHTML = `<div style="font-size:7px;color:#ff66cc;padding:14px;">SYNCING MONKEGRAM NETWORK...</div>`; await window.syncAllMonkeGramData(); }

    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { viewedPosts } = getLocalSets();
    const postsArr = Array.from(allPosts.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const subCreators = Array.from(mySubs).map((cKey) => {
      const latestPost = postsArr.find((p) => p.authorKey === cKey);
      return { cKey, dispName: latestPost?.authorName || cKey.toUpperCase(), latestPost, hasUnviewed: Boolean(latestPost && !viewedPosts.has(latestPost.id)) };
    }).sort((a, b) => Number(b.hasUnviewed) - Number(a.hasUnviewed));

    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;padding:5px 7px;background:linear-gradient(90deg,rgba(45,10,35,0.9),rgba(18,6,20,0.9));border:1px solid #be185d;flex-wrap:wrap;">
        <div style="display:flex;gap:4px;">
          <button class="gtag-btn ${activeMgTab === "feed" ? "active" : ""}" style="font-size:6px;padding:4px 8px;" data-mg-tab="feed">FEED</button>
          <button class="gtag-btn ${activeMgTab === "shorts" ? "active" : ""}" style="font-size:6px;padding:4px 8px;border-color:#f472b6;color:#fbcfe8;" data-mg-tab="shorts">SHORTS</button>
          <button class="gtag-btn vip-tab-btn ${activeMgTab === "create" ? "active" : ""}" style="font-size:6px;padding:4px 8px;" data-mg-tab="create">+ CREATE</button>
          <button class="gtag-btn ${activeMgTab === "profile" ? "active" : ""}" style="font-size:6px;padding:4px 8px;" data-mg-tab="profile">PROFILE</button>
        </div>
        <button id="mg-refresh-btn" class="gtag-btn" style="font-size:6px;padding:4px 7px;">↻ SYNC (${postsArr.length})</button>
      </div>
      <div id="mg-sub-strip" style="display:flex;gap:6px;overflow-x:auto;padding:5px 7px;margin-bottom:6px;border:1px solid #831843;background:rgba(14,4,12,0.88);align-items:center;"></div>
      <div id="mg-main-body" style="height:calc(100% - 72px);overflow-y:auto;padding-right:2px;"></div>`;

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
    else if (activeMgTab === "create") await renderCreatePostTab(bodyEl);
    else if (activeMgTab === "profile") await renderProfileTab(bodyEl, postsArr);
  };
  window.openMonkeGramComposerWithItem = function (galleryId) {
    composerMediaId = galleryId || ""; activeMgTab = "create"; window.openGorillaApp?.("monkegram");
  };

  async function toggleLikePost(postId) {
    const { meKey, token } = getAuth();
    if (!token) { window.triggerModToast?.("SIGN IN", "SIGN IN TO LIKE POSTS."); return; }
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
    const { meKey, meName, token } = getAuth();
    const clean = String(text || "").trim().slice(0, 180);
    if (!token || !clean) return;
    const id = `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cmt = { id, postId, authorKey: meKey, authorName: meName, text: clean, createdAt: Date.now() };
    if (!allComments.has(postId)) allComments.set(postId, []);
    allComments.get(postId).push(cmt);
    window.playTerminalSfx?.("click"); window.renderMonkeGramApp(true);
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
    const postObj = { id, authorKey: meKey, authorName: meName, isModPost: isModeratorUser(), title: String(title || "UNTITLED").trim().slice(0, 48), body: String(bodyText || "").trim().slice(0, 600), mediaType, mxcUri, duration, isShort: mediaType === "video" && Boolean(isShortFlag), createdAt: Date.now() };
    allPosts.set(id, postObj); markPostViewed(id, postObj.isShort);
    const { notifiedPosts } = getLocalSets(); notifiedPosts.add(id); saveLocalSet("gtag_mg_notified_posts", notifiedPosts);
    if (await putPermanentState(POST_EVENT, id, postObj)) {
      composerMediaId = ""; activeMgTab = postObj.isShort ? "shorts" : "feed";
      window.playTerminalSfx?.("open"); window.triggerModToast?.("PUBLISHED!", "SAVED PERMANENTLY!"); window.renderMonkeGramApp(true);
    }
  }

  window.renderMonkeGramApp = async function (skipFetch = false) {
    const root = document.getElementById("monkegram-app-root");
    if (!root) return;
    if (shortWatchTimer) { clearTimeout(shortWatchTimer); shortWatchTimer = null; }
    if (!skipFetch) { root.innerHTML = `<div style="font-size:7px;color:#ff66cc;padding:14px;">SYNCING MONKEGRAM NETWORK...</div>`; await window.syncAllMonkeGramData(); }

    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { viewedPosts } = getLocalSets();
    const postsArr = Array.from(allPosts.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const subCreators = Array.from(mySubs).map((cKey) => {
      const latestPost = postsArr.find((p) => p.authorKey === cKey);
      return { cKey, dispName: latestPost?.authorName || cKey.toUpperCase(), latestPost, hasUnviewed: Boolean(latestPost && !viewedPosts.has(latestPost.id)) };
    }).sort((a, b) => Number(b.hasUnviewed) - Number(a.hasUnviewed));

    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;padding:5px 7px;background:linear-gradient(90deg,rgba(45,10,35,0.9),rgba(18,6,20,0.9));border:1px solid #be185d;flex-wrap:wrap;">
        <div style="display:flex;gap:4px;">
          <button class="gtag-btn ${activeMgTab === "feed" ? "active" : ""}" style="font-size:6px;padding:4px 8px;" data-mg-tab="feed">FEED</button>
          <button class="gtag-btn ${activeMgTab === "shorts" ? "active" : ""}" style="font-size:6px;padding:4px 8px;border-color:#f472b6;color:#fbcfe8;" data-mg-tab="shorts">SHORTS</button>
          <button class="gtag-btn vip-tab-btn ${activeMgTab === "create" ? "active" : ""}" style="font-size:6px;padding:4px 8px;" data-mg-tab="create">+ CREATE</button>
          <button class="gtag-btn ${activeMgTab === "profile" ? "active" : ""}" style="font-size:6px;padding:4px 8px;" data-mg-tab="profile">PROFILE</button>
        </div>
        <button id="mg-refresh-btn" class="gtag-btn" style="font-size:6px;padding:4px 7px;">↻ SYNC (${postsArr.length})</button>
      </div>
      <div id="mg-sub-strip" style="display:flex;gap:6px;overflow-x:auto;padding:5px 7px;margin-bottom:6px;border:1px solid #831843;background:rgba(14,4,12,0.88);align-items:center;"></div>
      <div id="mg-main-body" style="height:calc(100% - 72px);overflow-y:auto;padding-right:2px;"></div>`;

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
    else if (activeMgTab === "create") await renderCreatePostTab(bodyEl);
    else if (activeMgTab === "profile") await renderProfileTab(bodyEl, postsArr);
  };
  async function renderMonkeShortsTab(container, postsArr) {
    const { meKey } = getAuth(), mySubs = allSubs.get(meKey) || new Set(), { watchedShorts } = getLocalSets(), isMod = isModeratorUser();
    let videos = postsArr.filter((p) => p.mediaType === "video" && p.mxcUri);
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
    const videoBlobUrl = await resolveMxcBlobUrl(short.mxcUri);
    shortWatchTimer = setTimeout(() => { markPostViewed(short.id, true); }, 1500);

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
        <span style="font-size:6px;color:#ff66cc;">SHORT ${currentShortIndex + 1}/${videos.length} ${isWatched ? "[WATCHED]" : "[NEW]"} ${donoTotal > 0 ? `• 🍌 ${donoTotal} BN` : ""}</span>
        <div style="display:flex;gap:4px;">
          ${isMod ? `<button id="sh-mod-del" class="gtag-btn modfeat-tab-btn" style="font-size:5.5px;padding:3px 6px;">MOD DEL</button>` : ""}
          <button id="sh-toggle-watched" class="gtag-btn" style="font-size:5.5px;padding:3px 6px;">HIDE WATCHED: ${hideWatchedShorts ? "ON" : "OFF"}</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1.3fr 1fr;gap:8px;height:calc(100% - 26px);">
        <div style="background:#000;border:1.5px solid #ff66cc;display:flex;flex-direction:column;justify-content:space-between;padding:6px;">
          <video src="${videoBlobUrl}" autoplay loop controls playsinline style="width:100%;max-height:165px;object-fit:contain;background:#000;"></video>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:5px;gap:6px;">
            <div style="font-size:6px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">@${short.authorName} — ${short.title}</div>
            <div style="display:flex;gap:4px;"><button id="sh-prev" class="gtag-btn" style="font-size:6px;padding:3px 7px;">▲</button><button id="sh-next" class="gtag-btn" style="font-size:6px;padding:3px 7px;">▼</button></div>
          </div>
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
    container.querySelectorAll(".sh-dono").forEach((b) => { b.onclick = () => donateBananasToCreator(short, Number(b.dataset.amt)); });

    const cmtsBox = container.querySelector("#sh-cmts");
    if (!cmts.length) cmtsBox.innerHTML = `<div style="font-size:5.5px;color:#9ca3af;">NO COMMENTS YET</div>`;
    cmts.forEach((c) => { const d = document.createElement("div"); d.style.cssText = `font-size:5.5px;color:${c.text.startsWith("🍌") ? "#ffe135" : "#fbcfe8"};background:rgba(0,0,0,0.5);padding:3px;`; d.textContent = `@${c.authorName}: ${c.text}`; cmtsBox.appendChild(d); });
    container.querySelector("#sh-cmt-btn").onclick = () => { const v = container.querySelector("#sh-cmt-in").value; if (v.trim()) submitPostComment(short.id, v); };
  }

  async function renderCreatePostTab(container) {
    const galleryItems = (await window.getAllGalleryItems?.()) || [];
    const opts = [`<option value="">TEXT BLOG ONLY (NO MEDIA)</option>`].concat(galleryItems.map((g) => `<option value="${g.id}" ${g.id === composerMediaId ? "selected" : ""}>${g.title} (${g.type.toUpperCase()})</option>`)).join("");
    container.innerHTML = `<div style="border:1.5px solid #ff66cc;background:rgba(16,6,14,0.94);padding:10px;display:flex;flex-direction:column;gap:7px;"><div style="font-size:7.5px;color:#ff66cc;">CREATE GLOBAL MONKEGRAM POST</div><input id="mg-new-title" type="text" maxlength="48" placeholder="POST OR VIDEO TITLE..." style="background:#050205;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6.5px;padding:6px;" /><textarea id="mg-new-body" rows="3" maxlength="600" placeholder="WRITE BLOG TEXT OR VIDEO CAPTION..." style="background:#050205;border:1px solid #831843;color:#fff;font-family:inherit;font-size:6.5px;padding:6px;resize:none;"></textarea><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;"><select id="mg-media-sel" class="gtag-select" style="flex:1;font-size:6px;">${opts}</select><label id="mg-short-wrap" style="font-size:6px;color:#ffe135;display:flex;align-items:center;gap:4px;"><input id="mg-is-short" type="checkbox" /> SHOW IN SHORTS</label></div><button id="mg-publish-btn" class="gtag-btn vip-tab-btn" style="font-size:7px;padding:7px;">🚀 PUBLISH PERMANENTLY</button></div>`;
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
