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
          return {
            id: `emoji_${cleanName}`, type: "emoji", emojiFile: `emoji/${e.file}`, isNfs,
            title: `:${cleanName.toUpperCase()}: EMOJI`,
            desc: `Unlock the :${cleanName}: custom chat emoji (${e.category || "General"}).`,
            price: isNfs ? 0 : Math.max(0, Number(e.shop) || 0)
          };
        });
      window.renderBananaShopApp?.();
    } catch (_) {}
  }

  if (localStorage.getItem("gtag_bananas") === null) localStorage.setItem("gtag_bananas", "50");
  const getBananas = () => Math.max(0, parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0);
  function setBananas(amount) {
    const clean = Math.max(0, Math.floor(Number(amount) || 0));
    localStorage.setItem("gtag_bananas", String(clean));
    updateBananaDisplays();
    return clean;
  }
  function getOwnedItems() {
    try { const s = new Set(JSON.parse(localStorage.getItem("gtag_owned_items") || "[]")); s.add("theme_default"); return s; }
    catch (_) { return new Set(["theme_default"]); }
  }
  const saveOwnedItems = (s) => localStorage.setItem("gtag_owned_items", JSON.stringify(Array.from(s)));
  const getEquippedState = () => { try { return JSON.parse(localStorage.getItem("gtag_equipped_cosmetics") || "{}") || {}; } catch (_) { return {}; } };
  const saveEquippedState = (st) => localStorage.setItem("gtag_equipped_cosmetics", JSON.stringify(st));

  function updateBananaDisplays() {
    const bn = getBananas();
    [["ios-status-bananas", `${bn} BN`], ["hud-stat-bn", `${bn} BN`], ["shop-header-bn-count", `${bn} BN`], ["hud-stat-tag", window.getBananaChatTags() || "NONE"]]
      .forEach(([id, txt]) => { const el = document.getElementById(id); if (el) el.textContent = txt; });
  }

  window.applyEquippedCosmetics = function () {
    const equipped = getEquippedState(), owned = getOwnedItems(), terminal = document.querySelector(".gtag-terminal");
    if (terminal) {
      terminal.classList.remove("theme-yellow", "theme-grid", "theme-void");
      const activeThemeId = owned.has(equipped.theme) ? equipped.theme : "theme_default";
      const themeItem = SHOP_CATALOG.find((i) => i.id === activeThemeId);
      if (themeItem?.themeClass) terminal.classList.add(themeItem.themeClass);
    }
    const ch = document.getElementById("gtag-crosshair");
    if (ch) {
      const gold = equipped.reticle === "reticle_gold" && owned.has("reticle_gold");
      ch.style.color = gold ? "#ffe135" : ""; ch.style.textShadow = gold ? "0 0 8px #ffe135" : "";
    }
    updateBananaDisplays();
  };

  window.getPremiumNameColor = () => {
    if (!getOwnedItems().has("premium_displayname")) return "";
    const c = (localStorage.getItem("gtag_premium_name_color") || "").trim();
    return /^#[0-9a-fA-F]{6}$/.test(c) ? c : "#ffaa00";
  };

  window.getBananaChatTags = () => {
    const equipped = getEquippedState(), owned = getOwnedItems(), badgeId = equipped.badge;
    if (!badgeId || !owned.has(badgeId)) return "";
    if (badgeId === "tag_custom") {
      const custom = (localStorage.getItem("gtag_custom_prefix") || "MONKE").replace(/[\[\]|]/g, "").trim().slice(0, 10).toUpperCase();
      return custom ? `[${custom}]` : "";
    }
    return SHOP_CATALOG.find((i) => i.id === badgeId)?.badgeText || "";
  };
  window.handleBananaRelayPacket = function (body) {
    if (!body || !body.startsWith("[BANANA_SET|") || !body.endsWith("]")) return;
    const [target, rawAmt] = body.slice(12, -1).split("|");
    const me = (window.getMyGorillaName?.() || "").toLowerCase(), rawUser = (window.getAccountUsername?.() || "").toLowerCase();
    if (!target || (target !== "ALL" && target.toLowerCase() !== me && target.toLowerCase() !== rawUser)) return;
    const newAmt = setBananas(parseInt(rawAmt, 10) || 0);
    window.renderBananaShopApp?.();
    window.triggerModToast?.("BANANAS UPDATED", `YOUR BALANCE IS NOW ${newAmt} BN.`);
  };

  function handleItemAction(item) {
    const owned = getOwnedItems(), equipped = getEquippedState();
    if (!owned.has(item.id)) {
      if (getBananas() < item.price) { window.playTerminalSfx?.("error"); window.triggerModToast?.("NOT ENOUGH BN", `NEED ${item.price} BN.`); return; }
      setBananas(getBananas() - item.price); owned.add(item.id); saveOwnedItems(owned);
      window.playTerminalSfx?.("open"); window.triggerModToast?.("ITEM UNLOCKED", `PURCHASED ${item.title}!`);
    } else window.playTerminalSfx?.("click");
    if (item.type === "theme") equipped.theme = item.id;
    else if (item.type === "badge" || item.type === "custom_badge") equipped.badge = equipped.badge === item.id ? "" : item.id;
    else if (item.type === "reticle") equipped.reticle = equipped.reticle === item.id ? "" : item.id;
    saveEquippedState(equipped); window.applyEquippedCosmetics(); window.renderBananaShopApp();
  }

  window.renderBananaShopApp = function () {
    const container = document.getElementById("banana-shop-container");
    if (!container) return;
    const bn = getBananas(), owned = getOwnedItems(), equipped = getEquippedState();
    container.innerHTML = `<div class="banana-shop-header"><span>BANANA COSMETIC SHOP (+5 BN / MIN)</span><span id="shop-header-bn-count">${bn} BN</span></div>`;

    if (owned.has("premium_displayname")) {
      const savedDn = localStorage.getItem("gtag_premium_displayname") || window.getAccountUsername?.() || "";
      const savedCol = localStorage.getItem("gtag_premium_name_color") || "#ffaa00";
      const dnBox = document.createElement("div"); dnBox.className = "gtag-panel-box"; dnBox.style.cssText = "padding:8px 10px;margin-bottom:8px;border-color:#ffaa00;";
      dnBox.innerHTML = `<div style="font-size:7px;color:#ffaa00;margin-bottom:6px;">[★] PREMIUM DISPLAYNAME &amp; COLOR</div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;"><input id="premium-dn-input" type="text" maxlength="18" value="${savedDn.replace(/"/g, "&quot;")}" style="flex:1;min-width:130px;background:#0a0a04;border:1px solid #ffaa00;border-radius:6px;color:#ffdd44;font-family:'Press Start 2P',monospace;font-size:8px;padding:5px;" /><input id="premium-dn-color" type="color" value="${savedCol}" style="width:34px;height:26px;background:transparent;border:1px solid #ffaa00;border-radius:6px;cursor:pointer;" /><button id="save-premium-dn-btn" class="banana-buy-btn owned">APPLY</button></div>`;
      container.appendChild(dnBox);
      dnBox.querySelector("#save-premium-dn-btn")?.addEventListener("click", () => {
        const raw = (dnBox.querySelector("#premium-dn-input")?.value || "").replace(/[\[\]|]/g, "").trim().slice(0, 18);
        if (raw) localStorage.setItem("gtag_premium_displayname", raw); else localStorage.removeItem("gtag_premium_displayname");
        localStorage.setItem("gtag_premium_name_color", dnBox.querySelector("#premium-dn-color")?.value || "#ffaa00");
        window.refreshAccountHeaderStatus?.(); window.triggerModToast?.("DISPLAYNAME UPDATED", `ACTIVE: ${window.getMyGorillaName()}`);
      });
    }

    const grid = document.createElement("div"); grid.className = "banana-grid";
    [...SHOP_CATALOG, ...dynamicEmojiItems.filter((i) => !i.isNfs || owned.has(i.id))].forEach((item) => {
      const isOwned = owned.has(item.id);
      const isEq = (item.type === "theme" && (equipped.theme || "theme_default") === item.id) || ((item.type === "badge" || item.type === "custom_badge") && equipped.badge === item.id) || (item.type === "reticle" && equipped.reticle === item.id);
      const card = document.createElement("div"); card.className = "banana-card";
      if (item.emojiFile) { const img = document.createElement("img"); img.src = item.emojiFile; img.className = "banana-emoji-preview"; card.appendChild(img); }
      card.innerHTML += `<div class="banana-card-title">${item.title}</div><div class="banana-card-desc">${item.desc}</div>`;
      const btn = document.createElement("button"); btn.className = `banana-buy-btn ${isOwned ? "owned" : ""}`;
      btn.textContent = !isOwned ? `UNLOCK // ${item.price} BN` : item.type === "emoji" ? "OWNED" : isEq ? "EQUIPPED" : "EQUIP";
      btn.onclick = () => handleItemAction(item); card.appendChild(btn); grid.appendChild(card);
    });
    container.appendChild(grid);
  };

  setInterval(() => {
    if (!window.isMatrixConnected && !localStorage.getItem("gtag_mx_token") && !localStorage.getItem("gtag_normal_user")) return;
    const nextSec = (parseInt(localStorage.getItem("gtag_playtime_sec") || "0", 10) || 0) + 1;
    localStorage.setItem("gtag_playtime_sec", String(nextSec));
    const tEl = document.getElementById("hud-stat-time");
    if (tEl) tEl.textContent = `${String(Math.floor(nextSec / 60)).padStart(2, "0")}:${String(nextSec % 60).padStart(2, "0")}`;
    if (nextSec % 60 === 0) { const u = setBananas(getBananas() + 5); window.triggerModToast?.("+5 BANANAS", `BALANCE: ${u} BN`); }
  }, 1000);

  document.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("gtag-stats-hud")) {
      const hud = document.createElement("div"); hud.id = "gtag-stats-hud";
      hud.innerHTML = `<div class="gtag-stats-header"><span>MONKE STATS</span><span>OS 2.6</span></div><div class="gtag-stat-row"><span>BANANAS:</span><span id="hud-stat-bn" class="gtag-stat-banana">0 BN</span></div><div class="gtag-stat-row"><span>PLAYTIME:</span><span id="hud-stat-time" class="gtag-stat-val">00:00</span></div><div class="gtag-stat-row"><span>CHAT TAG:</span><span id="hud-stat-tag" class="gtag-stat-val">NONE</span></div>`;
      document.body.appendChild(hud);
    }
    loadShopEmojis(); window.applyEquippedCosmetics(); window.renderBananaShopApp();
  });
})();
