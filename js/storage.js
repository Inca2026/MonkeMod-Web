(function initGorillaCloudStorage() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const STATE_EVENT_TYPE = "com.gorillaos.playerdata";

  const SYNCED_KEYS = new Set([
    "gtag_bananas", "gtag_owned_items", "gtag_equipped_cosmetics",
    "gtag_custom_prefix", "gtag_custom_prefix_color",
    "gtag_premium_displayname", "gtag_premium_name_color",
    "gtag_playtime_sec", "gtag_mod_config", "gtag_keybinds",
    "gtag_hud_positions", "gtag_injector_mods",
    "gtag_friends", "gtag_ui_prefs", "gtag_share_room_status",
    "gtag_elo", "gtag_daily_quests"
  ]);

  const origSetItem = Storage.prototype.setItem;
  const origRemoveItem = Storage.prototype.removeItem;
  let cachedDataRoomId = "", isApplyingRemote = false;
  let pushDebounceTimer = null, hasPendingPush = false;

  async function getSession() {
    if (typeof window.loadGorillaTokens === "function") await window.loadGorillaTokens();
    if (typeof window.getGorillaSessionAuth === "function") return window.getGorillaSessionAuth();
    return {
      server: "https://matrix.org", token: "", userId: "",
      isNormalAccount: false, accountUsername: "", displayName: "MONKE"
    };
  }

  function getPlayerStateKey(auth) {
    if (!auth) return "";
    if (!auth.isNormalAccount && auth.userId) {
      return `vip_${auth.userId.toLowerCase().replace(/[^a-z0-9@._:-]/g, "_")}`;
    }
    const clean = (auth.accountUsername || localStorage.getItem("gtag_normal_user") || "")
      .toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    return clean ? `stump_${clean}` : "";
  }

  async function resolveDataRoomId(auth) {
    if (!auth?.token) return "";
    if (cachedDataRoomId) return cachedDataRoomId;
    try {
      const url = `${auth.server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`;
      const lookup = await fetch(url, { headers: { Authorization: `Bearer ${auth.token}` } });
      if (!lookup.ok) return "";
      const roomId = (await lookup.json()).room_id || "";
      if (!roomId) return "";
      await fetch(`${auth.server}/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
        body: "{}"
      }).catch(() => {});
      cachedDataRoomId = roomId;
      return roomId;
    } catch (_) { return ""; }
  }

  function collectLocalSnapshot() {
    const snapshot = {};
    SYNCED_KEYS.forEach((key) => {
      const val = localStorage.getItem(key);
      if (val !== null) snapshot[key] = val;
    });
    return snapshot;
  }

  function applySnapshotToLocal(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return;
    isApplyingRemote = true;
    try {
      SYNCED_KEYS.forEach((key) => {
        if (typeof snapshot[key] === "string") origSetItem.call(localStorage, key, snapshot[key]);
      });
    } finally { isApplyingRemote = false; }
    const bnPill = document.getElementById("ios-status-bananas");
    if (bnPill) bnPill.textContent = `${localStorage.getItem("gtag_bananas") || "0"} BN`;
    window.syncModUI?.();
    window.applyEquippedCosmetics?.();
    window.renderBananaShopApp?.();
    window.applyUiPrefs?.();
    window.applyShellStylePref?.();
    window.renderFriendsList?.();
    window.refreshAccountHeaderStatus?.();
    window.renderEloApp?.();
    window.renderEventsApp?.();
  }
  async function pushToCloud(useKeepalive = false) {
    const auth = await getSession();
    if (!auth?.token) return false;
    const roomId = await resolveDataRoomId(auth);
    const stateKey = getPlayerStateKey(auth);
    if (!roomId || !stateKey) return false;
    hasPendingPush = false;
    const payload = {
      updatedAt: Date.now(),
      accountType: auth.isNormalAccount ? "stump" : "vip",
      username: auth.accountUsername || auth.userId,
      displayName: auth.displayName,
      data: collectLocalSnapshot()
    };
    const url = `${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}`
      + `/state/${encodeURIComponent(STATE_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`;
    try {
      const res = await fetch(url, {
        method: "PUT",
        keepalive: useKeepalive,
        headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      return res.ok;
    } catch (_) { return false; }
  }

  async function pullFromCloud() {
    const auth = await getSession();
    if (!auth?.token) return false;
    const roomId = await resolveDataRoomId(auth);
    const stateKey = getPlayerStateKey(auth);
    if (!roomId || !stateKey) return false;
    const url = `${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}`
      + `/state/${encodeURIComponent(STATE_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`;
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${auth.token}` } });
      if (res.status === 404) return await pushToCloud(false);
      if (!res.ok) return false;
      const body = await res.json();
      if (body?.data && typeof body.data === "object") {
        applySnapshotToLocal(body.data);
        return true;
      }
      return false;
    } catch (_) { return false; }
  }

  function scheduleDebouncedPush(delayMs = 2500) {
    hasPendingPush = true;
    clearTimeout(pushDebounceTimer);
    pushDebounceTimer = setTimeout(() => pushToCloud(false), delayMs);
  }

  Storage.prototype.setItem = function (key) {
    origSetItem.apply(this, arguments);
    if (this === localStorage && !isApplyingRemote && SYNCED_KEYS.has(key)) {
      scheduleDebouncedPush(key === "gtag_playtime_sec" ? 20000 : 2000);
    }
  };

  Storage.prototype.removeItem = function (key) {
    origRemoveItem.apply(this, arguments);
    if (this === localStorage && !isApplyingRemote && SYNCED_KEYS.has(key)) {
      scheduleDebouncedPush(2000);
    }
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && hasPendingPush) {
      clearTimeout(pushDebounceTimer);
      pushToCloud(true);
    }
  });

  window.GorillaStorage = {
    pullFromCloud,
    pushToCloud: () => pushToCloud(false),
    syncNow: async () => {
      clearTimeout(pushDebounceTimer);
      return await pushToCloud(false);
    }
  };
})();
