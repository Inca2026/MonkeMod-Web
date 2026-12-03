(function initGorillaBananaShopAndDisplaynames() {
  "use strict";

  const SHOP_CATALOG = [
    { id: "theme_default", type: "theme", themeClass: "", title: "CRT PHOSPHOR GREEN", desc: "Classic retro green Gorilla OS terminal bezel.", price: 0 },
    { id: "tag_monke", type: "badge", badgeText: "[BANANA]", title: "[BANANA] CHAT TAG", desc: "Displays a [BANANA] badge beside your name in Stump Chat.", price: 50 },
    { id: "theme_yellow", type: "theme", themeClass: "theme-yellow", title: "BANANA GOLD SHELL", desc: "Warm gold CRT finish for your Gorilla OS device.", price: 75 },
    { id: "reticle_gold", type: "reticle", title: "GOLD RETICLE TINT", desc: "Tints your on-screen crosshair bright banana gold.", price: 100 },
    { id: "tag_og", type: "badge", badgeText: "[OG STUMP]", title: "[OG STUMP] CHAT TAG", desc: "Displays an [OG STUMP] veteran badge in chat.", price: 120 },
    { id: "theme_grid", type: "theme", themeClass: "theme-grid", title: "BLUEPRINT GRID SHELL", desc: "Cyan engineering grid overlay for Gorilla OS.", price: 150 },
    { id: "premium_displayname", type: "displayname", title: "PREMIUM DISPLAYNAME", desc: "Set a custom chat displayname + custom hex name color synced to cloud.", price: 200 },
    { id: "theme_void", type: "theme", themeClass: "theme-void", title: "COSMIC VOID SHELL", desc: "Deep ultraviolet CRT casing with neon violet trim.", price: 250 },
    { id: "tag_custom", type: "custom_badge", title: "CUSTOM CHAT PREFIX", desc: "Unlock a custom 10-character chat tag of your choice.", price: 300 }
  ];

  let dynamicEmojiItems = [];

  async function loadShopEmojis() {
    try {
      const res = await fetch(`./emoji/emojis.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const list = await res.json();
      if (!Array.isArray(list)) return;
      dynamicEmojiItems = list
        .filter((e) => e && e.name && e.file && String(e.shop).toLowerCase() !== "no")
        .map((e) => {
          const cleanName = String(e.name).toLowerCase().replace(/[^a-z0-9_-]/g, "");
          const isNfs = String(e.shop).toLowerCase() === "nfs";
          const price = isNfs ? 0 : Math.max(0, Number(e.shop) || 0);
          return {
            id: `emoji_${cleanName}`,
            type: "emoji",
            emojiFile: `emoji/${e.file}`,
            isNfs,
            title: `:${cleanName.toUpperCase()}: EMOJI`,
            desc: `Unlock the :${cleanName}: custom chat emoji (${e.category || "General"}).`,
            price
          };
        });
      window.renderBananaShopApp?.();
    } catch (_) {}
  }

  if (localStorage.getItem("gtag_bananas") === null) {
    localStorage.setItem("gtag_bananas", "50");
  }

  function getBananas() {
    return Math.max(0, parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0);
  }

  function setBananas(amount) {
    const clean = Math.max(0, Math.floor(Number(amount) || 0));
    localStorage.setItem("gtag_bananas", String(clean));
    updateBananaDisplays();
    return clean;
  }

  function getOwnedItems() {
    try {
      const parsed = JSON.parse(localStorage.getItem("gtag_owned_items") || "[]");
      const set = new Set(Array.isArray(parsed) ? parsed : []);
      set.add("theme_default");
      return set;
    } catch (_) {
      return new Set(["theme_default"]);
    }
  }

  function saveOwnedItems(ownedSet) {
    localStorage.setItem("gtag_owned_items", JSON.stringify(Array.from(ownedSet)));
  }

  function getEquippedState() {
    try {
      return JSON.parse(localStorage.getItem("gtag_equipped_cosmetics") || "{}") || {};
    } catch (_) {
      return {};
    }
  }

  function saveEquippedState(state) {
    localStorage.setItem("gtag_equipped_cosmetics", JSON.stringify(state));
  }

  function formatPlaytime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  function ensureStatsHud() {
    let hud = document.getElementById("gtag-stats-hud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "gtag-stats-hud";
      hud.title = "Drag to move";
      hud.innerHTML = `
        <div class="gtag-stats-header"><span>MONKE STATS</span><span>OS 2.5</span></div>
        <div class="gtag-stat-row"><span>BANANAS:</span><span id="hud-stat-bn" class="gtag-stat-banana">0 BN</span></div>
        <div class="gtag-stat-row"><span>PLAYTIME:</span><span id="hud-stat-time" class="gtag-stat-val">00:00</span></div>
        <div class="gtag-stat-row"><span>CHAT TAG:</span><span id="hud-stat-tag" class="gtag-stat-val">NONE</span></div>
      `;
      document.body.appendChild(hud);
    }
    return hud;
  }

  function updateBananaDisplays() {
    const bn = getBananas();
    const statusPill = document.getElementById("ios-status-bananas");
    if (statusPill) statusPill.textContent = `${bn} BN`;
    const hudBn = document.getElementById("hud-stat-bn");
    if (hudBn) hudBn.textContent = `${bn} BN`;
    const shopHeaderBn = document.getElementById("shop-header-bn-count");
    if (shopHeaderBn) shopHeaderBn.textContent = `${bn} BN`;
    const hudTag = document.getElementById("hud-stat-tag");
    if (hudTag) hudTag.textContent = window.getBananaChatTags() || "NONE";
  }

  window.applyEquippedCosmetics = function () {
    const equipped = getEquippedState();
    const owned = getOwnedItems();
    const terminal = document.querySelector(".gtag-terminal");

    if (terminal) {
      terminal.classList.remove("theme-yellow", "theme-grid", "theme-void");
      const activeThemeId = owned.has(equipped.theme) ? equipped.theme : "theme_default";
      const themeItem = SHOP_CATALOG.find((i) => i.id === activeThemeId);
      if (themeItem?.themeClass) terminal.classList.add(themeItem.themeClass);
    }

    const crosshair = document.getElementById("gtag-crosshair");
    if (crosshair) {
      if (equipped.reticle === "reticle_gold" && owned.has("reticle_gold")) {
        crosshair.style.color = "#ffe135";
        crosshair.style.textShadow = "0 0 8px #ffe135";
      } else {
        crosshair.style.color = "";
        crosshair.style.textShadow = "";
      }
    }
    updateBananaDisplays();
  };

  window.getPremiumNameColor = function () {
    if (!getOwnedItems().has("premium_displayname")) return "";
    const color = (localStorage.getItem("gtag_premium_name_color") || "").trim();
    return /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#ffaa00";
  };

  window.getBananaChatTags = function () {
    const equipped = getEquippedState();
    const owned = getOwnedItems();
    const badgeId = equipped.badge;
    if (!badgeId || !owned.has(badgeId)) return "";
    if (badgeId === "tag_custom") {
      const custom = (localStorage.getItem("gtag_custom_prefix") || "MONKE").replace(/[\[\]|]/g, "").trim().slice(0, 10).toUpperCase();
      return custom ? `[${custom}]` : "";
    }
    const item = SHOP_CATALOG.find((i) => i.id === badgeId);
    return item?.badgeText || "";
  };

  window.handleBananaRelayPacket = function (body) {
    if (!body || !body.startsWith("[BANANA_SET|") || !body.endsWith("]")) return;
    const [target, rawAmt] = body.slice(12, -1).split("|");
    const me = (window.getMyGorillaName?.() || "").toLowerCase();
    const rawUser = (window.getAccountUsername?.() || "").toLowerCase();
    if (!target || (target !== "ALL" && target.toLowerCase() !== me && target.toLowerCase() !== rawUser)) return;
    const newAmt = setBananas(parseInt(rawAmt, 10) || 0);
    window.renderBananaShopApp?.();
    window.triggerModToast?.("BANANAS UPDATED", `YOUR BALANCE IS NOW ${newAmt} BN.`);
  };
  function handleItemAction(item) {
    const owned = getOwnedItems();
    const equipped = getEquippedState();

    if (!owned.has(item.id)) {
      const currentBn = getBananas();
      if (currentBn < item.price) {
        window.playTerminalSfx?.("error");
        window.triggerModToast?.("NOT ENOUGH BN", `NEED ${item.price} BN (EARN +5 BN PER MINUTE IN-GAME).`);
        return;
      }
      setBananas(currentBn - item.price);
      owned.add(item.id);
      saveOwnedItems(owned);
      window.playTerminalSfx?.("open");
      window.triggerModToast?.("ITEM UNLOCKED", `PURCHASED ${item.title}!`);
    } else {
      window.playTerminalSfx?.("click");
    }

    if (item.type === "theme") equipped.theme = item.id;
    else if (item.type === "badge" || item.type === "custom_badge") equipped.badge = equipped.badge === item.id ? "" : item.id;
    else if (item.type === "reticle") equipped.reticle = equipped.reticle === item.id ? "" : item.id;

    saveEquippedState(equipped);
    window.applyEquippedCosmetics();
    window.renderBananaShopApp();
  }

  window.renderBananaShopApp = function () {
    const container = document.getElementById("banana-shop-container");
    if (!container) return;

    const bn = getBananas();
    const owned = getOwnedItems();
    const equipped = getEquippedState();
    const customPrefix = localStorage.getItem("gtag_custom_prefix") || "PRO";
    const savedDisplayname = localStorage.getItem("gtag_premium_displayname") || window.getAccountUsername?.() || "";
    const savedNameColor = localStorage.getItem("gtag_premium_name_color") || "#ffaa00";

    container.innerHTML = "";
    const header = document.createElement("div");
    header.className = "banana-shop-header";
    header.innerHTML = `<span>BANANA COSMETIC SHOP (+5 BN / MIN)</span><span id="shop-header-bn-count">${bn} BN</span>`;
    container.appendChild(header);

    if (owned.has("premium_displayname")) {
      const dnBox = document.createElement("div");
      dnBox.className = "gtag-panel-box";
      dnBox.style.cssText = "padding:8px 10px; margin-bottom:8px; border-color:#ffaa00;";
      dnBox.innerHTML = `
        <div style="font-size:7px; color:#ffaa00; margin-bottom:6px;">[★] PREMIUM DISPLAYNAME &amp; CHAT COLOR</div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <input id="premium-dn-input" type="text" maxlength="18" value="${savedDisplayname.replace(/"/g, "&quot;")}" placeholder="DISPLAYNAME" style="flex:1; min-width:130px; background:#0a0a04; border:1px solid #ffaa00; border-radius:6px; color:#ffdd44; font-family:'Press Start 2P', monospace; font-size:8px; padding:5px;" />
          <input id="premium-dn-color" type="color" value="${savedNameColor}" title="Chat Name Color" style="width:34px; height:26px; background:transparent; border:1px solid #ffaa00; border-radius:6px; cursor:pointer;" />
          <button id="save-premium-dn-btn" class="banana-buy-btn owned" style="white-space:nowrap;">APPLY NAME</button>
          <button id="clear-premium-dn-btn" class="banana-buy-btn" style="white-space:nowrap;">RESET</button>
        </div>
      `;
      container.appendChild(dnBox);

      dnBox.querySelector("#save-premium-dn-btn")?.addEventListener("click", () => {
        const rawName = (dnBox.querySelector("#premium-dn-input")?.value || "").replace(/[\[\]|]/g, "").trim().slice(0, 18);
        const pickedColor = dnBox.querySelector("#premium-dn-color")?.value || "#ffaa00";
        if (rawName) localStorage.setItem("gtag_premium_displayname", rawName);
        else localStorage.removeItem("gtag_premium_displayname");
        localStorage.setItem("gtag_premium_name_color", pickedColor);
        window.refreshAccountHeaderStatus?.();
        window.playTerminalSfx?.("open");
        window.triggerModToast?.("DISPLAYNAME UPDATED", `ACTIVE NAME: ${window.getMyGorillaName()}`);
      });

      dnBox.querySelector("#clear-premium-dn-btn")?.addEventListener("click", () => {
        localStorage.removeItem("gtag_premium_displayname");
        localStorage.setItem("gtag_premium_name_color", "#ffaa00");
        window.refreshAccountHeaderStatus?.();
        window.renderBananaShopApp();
        window.triggerModToast?.("DISPLAYNAME RESET", `REVERTED TO ${window.getAccountUsername()}`);
      });
    }
    if (owned.has("tag_custom")) {
      const customBox = document.createElement("div");
      customBox.className = "gtag-panel-box";
      customBox.style.cssText = "padding:8px 10px; margin-bottom:8px;";
      customBox.innerHTML = `
        <div style="font-size:7px; color:#ffe135; margin-bottom:6px;">CUSTOM CHAT PREFIX (MAX 10 CHARS)</div>
        <div style="display:flex; gap:8px; align-items:center;">
          <input id="banana-prefix-input" type="text" maxlength="10" value="${customPrefix}" placeholder="CUSTOM TAG" />
          <button id="save-custom-prefix-btn" class="banana-buy-btn owned" style="white-space:nowrap;">SAVE TAG</button>
        </div>
      `;
      container.appendChild(customBox);

      customBox.querySelector("#save-custom-prefix-btn")?.addEventListener("click", () => {
        const cleaned = (customBox.querySelector("#banana-prefix-input")?.value || "").replace(/[\[\]|]/g, "").trim().slice(0, 10).toUpperCase();
        localStorage.setItem("gtag_custom_prefix", cleaned || "MONKE");
        equipped.badge = "tag_custom";
        saveEquippedState(equipped);
        window.applyEquippedCosmetics();
        window.renderBananaShopApp();
        window.triggerModToast?.("TAG SAVED", `ACTIVE CHAT PREFIX: [${cleaned || "MONKE"}]`);
      });
    }

    const grid = document.createElement("div");
    grid.className = "banana-grid";

    const visibleItems = [
      ...SHOP_CATALOG,
      ...dynamicEmojiItems.filter((item) => !item.isNfs || owned.has(item.id))
    ];

    visibleItems.forEach((item) => {
      const isOwned = owned.has(item.id);
      const isEquipped =
        (item.type === "theme" && (equipped.theme || "theme_default") === item.id) ||
        ((item.type === "badge" || item.type === "custom_badge") && equipped.badge === item.id) ||
        (item.type === "reticle" && equipped.reticle === item.id) ||
        ((item.type === "displayname" || item.type === "emoji") && isOwned);

      const card = document.createElement("div");
      card.className = "banana-card";

      if (item.emojiFile) {
        const img = document.createElement("img");
        img.src = item.emojiFile;
        img.className = "banana-emoji-preview";
        card.appendChild(img);
      }

      const titleEl = document.createElement("div");
      titleEl.className = "banana-card-title";
      titleEl.textContent = item.title;

      const descEl = document.createElement("div");
      descEl.className = "banana-card-desc";
      descEl.textContent = item.desc;

      const btn = document.createElement("button");
      btn.className = `banana-buy-btn ${isOwned ? "owned" : ""}`;
      if (!isOwned) btn.textContent = `UNLOCK // ${item.price} BN`;
      else if (item.type === "displayname") btn.textContent = "UNLOCKED (EDIT ABOVE)";
      else if (item.type === "emoji") btn.textContent = "OWNED (USE IN CHAT)";
      else if (isEquipped) btn.textContent = item.type === "theme" ? "EQUIPPED" : "EQUIPPED (UNEQUIP)";
      else btn.textContent = "EQUIP";

      btn.addEventListener("click", () => handleItemAction(item));
      card.append(titleEl, descEl, btn);
      grid.appendChild(card);
    });

    container.appendChild(grid);
  };

  setInterval(() => {
    const isConnected = Boolean(window.isMatrixConnected || localStorage.getItem("gtag_mx_token") || localStorage.getItem("gtag_normal_user"));
    if (!isConnected) return;
    const nextSec = (parseInt(localStorage.getItem("gtag_playtime_sec") || "0", 10) || 0) + 1;
    localStorage.setItem("gtag_playtime_sec", String(nextSec));
    const timeEl = document.getElementById("hud-stat-time");
    if (timeEl) timeEl.textContent = formatPlaytime(nextSec);
    if (nextSec % 60 === 0) {
      const updated = setBananas(getBananas() + 5);
      window.triggerModToast?.("+5 BANANAS EARNED", `PLAYTIME REWARD! BALANCE: ${updated} BN.`);
    }
  }, 1000);

  document.addEventListener("DOMContentLoaded", () => {
    ensureStatsHud();
    loadShopEmojis();
    window.applyEquippedCosmetics();
    window.renderBananaShopApp();
  });
})();
