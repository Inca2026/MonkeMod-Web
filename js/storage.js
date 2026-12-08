(function initGorillaCloudStorage() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const STATE_EVENT_TYPE = "com.gorillaos.playerdata";

  const SYNCED_KEYS = new Set([
    "gtag_bananas",
    "gtag_owned_items",
    "gtag_equipped_cosmetics",
    "gtag_custom_prefix",
    "gtag_premium_displayname",
    "gtag_premium_name_color",
    "gtag_playtime_sec",
    "gtag_mod_config",
    "gtag_keybinds",
    "gtag_hud_positions",
    "gtag_hud_studio",
    "gtag_injector_mods",
    "gtag_friends",
    "gtag_ui_prefs"
  ]);

  const origSetItem = Storage.prototype.setItem;
  const origRemoveItem = Storage.prototype.removeItem;

  let cachedDataRoomId = "";
  let isApplyingRemote = false;
  let pushDebounceTimer = null;
  let hasPendingPush = false;

  async function getSession() {
    if (typeof window.loadGorillaTokens === "function") {
      await window.loadGorillaTokens();
    }
    if (typeof window.getGorillaSessionAuth === "function") {
      return window.getGorillaSessionAuth();
    }
    return {
      server: "https://matrix.org",
      token: "",
      userId: "",
      isNormalAccount: false,
      accountUsername: "",
      displayName: "MONKE"
    };
  }

  function getPlayerStateKey(auth) {
    if (!auth) return "";
    if (!auth.isNormalAccount && auth.userId) {
      return `vip_${auth.userId.toLowerCase().replace(/[^a-z0-9@._:-]/g, "_")}`;
    }
    const cleanUser = (auth.accountUsername || localStorage.getItem("gtag_normal_user") || "")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "_");
    return cleanUser ? `stump_${cleanUser}` : "";
  }

  async function resolveDataRoomId(auth) {
    if (!auth?.token) return "";
    if (cachedDataRoomId) return cachedDataRoomId;

    try {
      const lookup = await fetch(
        `${auth.server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`,
        { headers: { Authorization: `Bearer ${auth.token}` } }
      );
      if (!lookup.ok) return "";
      const data = await lookup.json();
      const roomId = data.room_id || "";
      if (!roomId) return "";

      await fetch(`${auth.server}/_matrix/client/v3/join/${encodeURIComponent(roomId)}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.token}`,
          "Content-Type": "application/json"
        },
        body: "{}"
      }).catch(() => {});

      cachedDataRoomId = roomId;
      return roomId;
    } catch (_) {
      return "";
    }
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
        if (typeof snapshot[key] === "string") {
          origSetItem.call(localStorage, key, snapshot[key]);
        }
      });
    } finally {
      isApplyingRemote = false;
    }

    const bnPill = document.getElementById("ios-status-bananas");
    if (bnPill) bnPill.textContent = `${localStorage.getItem("gtag_bananas") || "0"} BN`;

    window.syncModUI?.();
    window.applyEquippedCosmetics?.();
    window.renderBananaShopApp?.();
    window.applyHudStudioSettings?.();
    window.syncHudStudioUI?.();
    window.applyUiPrefs?.();
    window.renderFriendsList?.();
    window.refreshAccountHeaderStatus?.();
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

    try {
      const res = await fetch(
        `${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(STATE_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`,
        {
          method: "PUT",
          keepalive: useKeepalive,
          headers: {
            Authorization: `Bearer ${auth.token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        }
      );
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async function pullFromCloud() {
    const auth = await getSession();
    if (!auth?.token) return false;

    const roomId = await resolveDataRoomId(auth);
    const stateKey = getPlayerStateKey(auth);
    if (!roomId || !stateKey) return false;

    try {
      const res = await fetch(
        `${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(STATE_EVENT_TYPE)}/${encodeURIComponent(stateKey)}`,
        {
          headers: { Authorization: `Bearer ${auth.token}` }
        }
      );

      if (res.status === 404) return await pushToCloud(false);
      if (!res.ok) return false;

      const body = await res.json();
      if (body?.data && typeof body.data === "object") {
        applySnapshotToLocal(body.data);
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  function scheduleDebouncedPush(delayMs = 2500) {
    hasPendingPush = true;
    clearTimeout(pushDebounceTimer);
    pushDebounceTimer = setTimeout(() => pushToCloud(false), delayMs);
  }

  Storage.prototype.setItem = function (key, value) {
    origSetItem.apply(this, arguments);
    if (this === localStorage && !isApplyingRemote && SYNCED_KEYS.has(key)) {
      const delay = key === "gtag_playtime_sec" ? 20000 : 2000;
      scheduleDebouncedPush(delay);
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
    syncNow: async function () {
      clearTimeout(pushDebounceTimer);
      return await pushToCloud(false);
    }
  };
})();
