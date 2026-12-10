(function initGorillaBananaShopAndDisplaynames() {
  "use strict";

  const BASE_CATALOG = [
    { id: "theme_default", type: "theme", themeClass: "", title: "CRT PHOSPHOR GREEN", desc: "Classic green terminal shell.", price: 0 },
    { id: "tag_monke", type: "badge", badgeText: "BANANA", pillColor: "#ffe135", title: "BANANA PILL", desc: "Yellow chat prefix pill.", price: 50 },
    { id: "theme_yellow", type: "theme", themeClass: "theme-yellow", title: "BANANA GOLD SHELL", desc: "Warm gold device shell.", price: 75 },
    { id: "reticle_gold", type: "reticle", color: "#ffe135", glyph: "+", title: "GOLD RETICLE", desc: "Banana gold crosshair.", price: 100 },
    { id: "tag_og", type: "badge", badgeText: "OG STUMP", pillColor: "#33ff33", title: "OG STUMP PILL", desc: "Veteran green prefix pill.", price: 120 },
    { id: "theme_grid", type: "theme", themeClass: "theme-grid", title: "BLUEPRINT GRID", desc: "Cyan engineering grid shell.", price: 150 },
    { id: "premium_displayname", type: "displayname", title: "PREMIUM DISPLAYNAME", desc: "Custom chat name + hex color.", price: 200 },
    { id: "theme_void", type: "theme", themeClass: "theme-void", title: "COSMIC VOID SHELL", desc: "Ultraviolet device finish.", price: 250 },
    { id: "tag_custom", type: "custom_badge", pillColor: "#ffaa00", title: "CUSTOM PREFIX PILL", desc: "10-char tag + custom pill color.", price: 300 }
  ];

  const THEMES = [
    ["obsidian", "OLED OBSIDIAN", "#94a3b8", 180], ["vapor", "VAPORWAVE", "#f472b6", 260],
    ["glacier", "GLACIER GLASS", "#38bdf8", 310], ["crimson", "CRIMSON CORE", "#f87171", 360],
    ["amber", "AMBER DECK", "#fbbf24", 410], ["mint", "MINT CHROME", "#34d399", 460],
    ["cobalt", "COBALT PRO", "#60a5fa", 520], ["sunset", "SUNSET TITANIUM", "#fb923c", 590],
    ["graphite", "GRAPHITE STUDIO", "#cbd5e1", 660], ["sakura", "SAKURA SHELL", "#fda4af", 740],
    ["toxic", "ACID LIME", "#a3e635", 820], ["copper", "BRUSHED COPPER", "#d97706", 920],
    ["arctic", "ARCTIC CERAMIC", "#e2e8f0", 1100], ["aurora", "AURORA PRISM", "#2dd4bf", 1450],
    ["monolith", "MATTE MONOLITH", "#a78bfa", 1900], ["solar", "SOLAR APEX", "#facc15", 2600]
  ];
  const BADGES = [
    ["TAGGER", "#fb7185", 110], ["BRANCHER", "#4ade80", 130], ["LUCIO", "#38bdf8", 160],
    ["JUKER", "#facc15", 190], ["WALLRUN", "#2dd4bf", 220], ["CLUTCH", "#fb923c", 260],
    ["PINCHER", "#a78bfa", 300], ["HOSPITAL", "#f472b6", 340], ["SLIP", "#60a5fa", 390],
    ["SCALER", "#a3e635", 440], ["ELEVATOR", "#c084fc", 500], ["CANYONS", "#f59e0b", 570],
    ["CLOUDS", "#bae6fd", 650], ["MINES", "#94a3b8", 740], ["CITY", "#818cf8", 840],
    ["BASEMENT", "#f87171", 960], ["SWAMP", "#34d399", 1100], ["MOUNTAIN", "#7dd3fc", 1280],
    ["SWEAT", "#ef4444", 1500], ["FOUNDER", "#eab308", 2200]
  ];
  const RETICLES = [
    ["cyan_dot", "CYAN DIAMOND", "#22d3ee", "◆", 140], ["rose_x", "ROSE X-MARK", "#fb7185", "×", 180],
    ["lime_ring", "LIME TARGET", "#4ade80", "◎", 220], ["amber_tri", "AMBER DELTA", "#fbbf24", "▲", 270],
    ["violet_aim", "VIOLET SIGHT", "#c084fc", "⌖", 330], ["ice_plus", "ICE HAIRLINE", "#7dd3fc", "+", 390],
    ["lava_dia", "LAVA SHARD", "#fb923c", "◆", 460], ["mint_ring", "MINT ORBIT", "#34d399", "◎", 540],
    ["white_x", "PRO CROSS", "#f8fafc", "×", 640], ["pink_aim", "NEON LOCK", "#f472b6", "⌖", 780],
    ["gold_tri", "APEX PRISM", "#fde047", "▲", 980], ["crimson_aim", "RED DOT PRO", "#ef4444", "⌖", 1300]
  ];
  const NAMECOLORS = [
    ["nc_sky", "SKY BLUE", "#38bdf8", 120], ["nc_mint", "MINT", "#34d399", 150],
    ["nc_rose", "CORAL ROSE", "#fb7185", 180], ["nc_amber", "AMBER", "#fbbf24", 210],
    ["nc_violet", "LAVENDER", "#c084fc", 250], ["nc_lime", "ELECTRIC LIME", "#a3e635", 290],
    ["nc_peach", "PEACH", "#fdba74", 340], ["nc_aqua", "AQUA", "#2dd4bf", 400],
    ["nc_crimson", "CRIMSON", "#f87171", 480], ["nc_ice", "GLACIER WHITE", "#e2e8f0", 580],
    ["nc_indigo", "INDIGO", "#818cf8", 720], ["nc_gold", "BULLION", "#fde047", 950]
  ];
  const MSGFX = [
    ["glow_cyan", "CYAN GLOW CARD", 350], ["glow_gold", "GOLD TRIM CARD", 520],
    ["grad_sunset", "SUNSET BORDER", 720], ["grad_cyber", "CYBER GRADIENT", 960],
    ["term_mono", "KERNEL CARD", 1250], ["prism_edge", "PRISM FRAME", 1650],
    ["velvet_dark", "OBSIDIAN CARD", 2100], ["apex_foil", "APEX FOIL CARD", 2900]
  ];
  const STINGERS = [
    ["chime_coin", "ARCADE COIN", 250], ["chime_sonar", "SUB SONAR", 360],
    ["chime_chord", "SYNTH CHORD", 490], ["chime_laser", "PULSE ZAP", 640],
    ["chime_bell", "GLASS BELL", 820], ["chime_drop", "SUB DROP", 1050],
    ["chime_fanfare", "SEASON FANFARE", 1400]
  ];
  const STATUSES = [
    ["HUNTING", 200], ["BRANCHING", 260], ["COMP GRIND", 340], ["JUKING", 420],
    ["CHILLING", 510], ["FILMING", 620], ["COACHING", 760], ["AFK", 900]
  ];
  const RETICLEFX = [
    ["rfx_pulse", "SPACE PULSE RETICLE", 420], ["rfx_move", "WASD EXPAND RETICLE", 680],
    ["rfx_invert", "INVERT CONTRAST AIM", 980], ["rfx_dual", "PULSE + WASD AIM", 1450]
  ];
  const HUDPRESETS = [
    ["hud_default", "DEFAULT CORNERS", 0], ["hud_minimal", "MINIMAL CLEAN", 340],
    ["hud_streamer", "STREAMER STACK", 620], ["hud_compact", "COMPACT RIGHT", 950],
    ["hud_cinema", "WIDE FOCUS", 1350]
  ];
  const SFXPACKS = [
    ["sfx_arcade", "8-BIT ARCADE PACK", 540], ["sfx_bass", "SUB BASS PACK", 880],
    ["sfx_sonar", "RADAR SONAR PACK", 1250], ["sfx_crystal", "CRYSTAL FM PACK", 1750]
  ];
  const EDPRESETS = [
    ["ed_montage", "MONTAGE RECIPE", 480], ["ed_vhs", "VHS EDIT RECIPE", 780],
    ["ed_deepfry", "CHAOS EDIT RECIPE", 1120], ["ed_clean", "CLEAN PRO RECIPE", 1550]
  ];
  const PERKS = [
    ["perk_drip_6", "+6 BN / MIN DRIP", 6, 850], ["perk_drip_7", "+7 BN / MIN DRIP", 7, 1500],
    ["perk_drip_8", "+8 BN / MIN DRIP", 8, 2400], ["perk_drip_10", "+10 BN / MIN DRIP", 10, 3800]
  ];

  const SHOP_CATALOG = [
    ...BASE_CATALOG,
    ...THEMES.map(([k, t, c, p]) => ({ id: `th_${k}`, type: "theme", accent: c, title: t, desc: "Device shell finish.", price: p })),
    ...BADGES.map(([txt, c, p]) => ({ id: `bg_${txt.toLowerCase().replace(/\s+/g, "_")}`, type: "badge", badgeText: txt, pillColor: c, title: `${txt} PILL`, desc: "Colored chat prefix pill.", price: p })),
    ...RETICLES.map(([k, t, color, glyph, p]) => ({ id: `rt_${k}`, type: "reticle", color, glyph, title: t, desc: `Reticle ${glyph} tint.`, price: p })),
    ...NAMECOLORS.map(([id, t, color, p]) => ({ id, type: "namecolor", color, title: `${t} NAME`, desc: "Chat name color swatch.", price: p })),
    ...MSGFX.map(([id, t, p]) => ({ id: `fx_${id}`, fxKey: id, type: "msgfx", title: t, desc: "Styles your MonkeCord cards.", price: p })),
    ...STINGERS.map(([id, t, p]) => ({ id: `st_${id}`, stingerKey: id, type: "stinger", title: `${t} STINGER`, desc: "Plays on tag & room join.", price: p })),
    ...STATUSES.map(([label, p]) => ({ id: `act_${label.toLowerCase().replace(/\s+/g, "_")}`, type: "status", statusText: label, title: `${label} STATUS`, desc: "Shows on ONLINE MONKES.", price: p })),
    ...RETICLEFX.map(([id, t, p]) => ({ id, type: "reticlefx", title: t, desc: "Dynamic reticle behavior.", price: p })),
    ...HUDPRESETS.map(([id, t, p]) => ({ id, type: "hudpreset", title: t, desc: "One-click HUD layout.", price: p })),
    ...SFXPACKS.map(([id, t, p]) => ({ id, type: "sfxpack", title: t, desc: "Unlocks soundboard pack.", price: p })),
    ...EDPRESETS.map(([id, t, p]) => ({ id, type: "edpreset", title: t, desc: "One-click Studio Editor recipe.", price: p })),
    ...PERKS.map(([id, t, drip, p]) => ({ id, type: "perk", drip, title: t, desc: "Raises playtime BN drip.", price: p }))
  ];

  const CAT_TYPES = {
    all: null,
    themes: new Set(["theme"]),
    pills: new Set(["badge", "custom_badge", "namecolor"]),
    aim: new Set(["reticle", "reticlefx"]),
    features: new Set(["msgfx", "stinger", "status", "hudpreset", "sfxpack", "edpreset", "perk", "displayname"]),
    emojis: new Set(["emoji"])
  };

  let activeCat = "all";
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
            desc: `Custom chat emoji (${e.category || "General"}).`,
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
    try {
      const s = new Set(JSON.parse(localStorage.getItem("gtag_owned_items") || "[]"));
      s.add("theme_default");
      s.add("hud_default");
      return s;
    } catch (_) { return new Set(["theme_default", "hud_default"]); }
  }
  const saveOwnedItems = (s) => localStorage.setItem("gtag_owned_items", JSON.stringify(Array.from(s)));
  const getEquipped = () => {
    try { return JSON.parse(localStorage.getItem("gtag_equipped_cosmetics") || "{}") || {}; }
    catch (_) { return {}; }
  };
  const saveEquipped = (st) => localStorage.setItem("gtag_equipped_cosmetics", JSON.stringify(st));

  function getDripPerMin() {
    const owned = getOwnedItems();
    let best = 5;
    PERKS.forEach(([id, , drip]) => { if (owned.has(id)) best = Math.max(best, drip); });
    return best;
  }

  window.getShopPrefixCatalog = () => SHOP_CATALOG.filter((i) => i.badgeText && i.pillColor);
  window.getEquippedShopFeature = (slot) => {
    const eq = getEquipped(), owned = getOwnedItems();
    return eq[slot] && owned.has(eq[slot]) ? eq[slot] : "";
  };
  window.getEquippedStatusActivity = () => {
    const id = window.getEquippedShopFeature("status");
    return SHOP_CATALOG.find((i) => i.id === id)?.statusText || "";
  };
  window.getEquippedMsgFx = () => {
    const id = window.getEquippedShopFeature("msgfx");
    return SHOP_CATALOG.find((i) => i.id === id)?.fxKey || "";
  };
  window.getEquippedStinger = () => {
    const id = window.getEquippedShopFeature("stinger");
    return SHOP_CATALOG.find((i) => i.id === id)?.stingerKey || "";
  };
  window.getEquippedReticleFx = () => window.getEquippedShopFeature("reticlefx");
  window.getOwnedSfxPacks = () => {
    const owned = getOwnedItems();
    return SFXPACKS.filter(([id]) => owned.has(id)).map(([id]) => id);
  };
  window.getOwnedEditorPresets = () => {
    const owned = getOwnedItems();
    return EDPRESETS.filter(([id]) => owned.has(id)).map(([id, title]) => ({ id, title }));
  };

  window.getBananaChatTagMeta = () => {
    const eq = getEquipped(), owned = getOwnedItems(), badgeId = eq.badge;
    if (!badgeId || !owned.has(badgeId)) return null;
    if (badgeId === "tag_custom") {
      const text = (localStorage.getItem("gtag_custom_prefix") || "MONKE")
        .replace(/[\[\]|]/g, "").trim().slice(0, 10).toUpperCase();
      const rawCol = (localStorage.getItem("gtag_custom_prefix_color") || "#ffaa00").trim();
      const color = /^#[0-9a-fA-F]{6}$/.test(rawCol) ? rawCol : "#ffaa00";
      return text ? { text, color } : null;
    }
    const found = SHOP_CATALOG.find((i) => i.id === badgeId);
    return found?.badgeText ? { text: found.badgeText, color: found.pillColor || "#ffe135" } : null;
  };
  window.getBananaChatTags = () => {
    const m = window.getBananaChatTagMeta();
    return m ? `[${m.text}]` : "";
  };

  window.getPremiumNameColor = () => {
    const owned = getOwnedItems(), eq = getEquipped();
    if (owned.has("premium_displayname")) {
      const c = (localStorage.getItem("gtag_premium_name_color") || "").trim();
      if (/^#[0-9a-fA-F]{6}$/.test(c)) return c;
    }
    if (eq.namecolor && owned.has(eq.namecolor)) {
      return SHOP_CATALOG.find((i) => i.id === eq.namecolor)?.color || "";
    }
    return "";
  };

  function updateBananaDisplays() {
    const bn = getBananas();
    const tagMeta = window.getBananaChatTagMeta();
    [
      ["ios-status-bananas", `${bn} BN`],
      ["hud-stat-bn", `${bn} BN`],
      ["shop-header-bn-count", `${bn} BN`],
      ["hud-stat-tag", tagMeta ? tagMeta.text : "NONE"]
    ].forEach(([id, txt]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    });
  }

  window.applyEquippedCosmetics = function () {
    const eq = getEquipped(), owned = getOwnedItems();
    const terminal = document.querySelector(".gtag-terminal");
    if (terminal) {
      terminal.classList.remove("theme-yellow", "theme-grid", "theme-void");
      const themeId = owned.has(eq.theme) ? eq.theme : "theme_default";
      const item = SHOP_CATALOG.find((i) => i.id === themeId);
      if (item?.themeClass) terminal.classList.add(item.themeClass);
      if (item?.accent) terminal.style.setProperty("--os-accent", item.accent);
      else terminal.style.removeProperty("--os-accent");
    }
    const ch = document.getElementById("gtag-crosshair");
    if (ch) {
      const retId = owned.has(eq.reticle) ? eq.reticle : "";
      const retItem = SHOP_CATALOG.find((i) => i.id === retId);
      ch.style.color = retItem?.color || "";
      ch.style.textShadow = retItem?.color ? `0 0 8px ${retItem.color}` : "";
      if (!window.gtagMods?.vipreticle) ch.textContent = retItem?.glyph || "+";
    }
    const hudPreset = owned.has(eq.hudpreset) ? eq.hudpreset : "hud_default";
    document.body.dataset.hudPreset = hudPreset;
    updateBananaDisplays();
  };

  window.handleBananaRelayPacket = function (body) {
    if (!body || !body.startsWith("[BANANA_SET|") || !body.endsWith("]")) return;
    const [target, rawAmt] = body.slice(12, -1).split("|");
    const me = (window.getMyGorillaName?.() || "").toLowerCase();
    const rawUser = (window.getAccountUsername?.() || "").toLowerCase();
    if (!target || (target !== "ALL" && target.toLowerCase() !== me && target.toLowerCase() !== rawUser)) return;
    const newAmt = setBananas(parseInt(rawAmt, 10) || 0);
    window.renderBananaShopApp?.();
    window.triggerModToast?.("BANANAS UPDATED", `BALANCE: ${newAmt} BN.`);
  };

  const EQUIP_SLOT = {
    theme: "theme", badge: "badge", custom_badge: "badge", reticle: "reticle",
    namecolor: "namecolor", msgfx: "msgfx", stinger: "stinger", status: "status",
    reticlefx: "reticlefx", hudpreset: "hudpreset"
  };

  function handleItemAction(item) {
    const owned = getOwnedItems(), eq = getEquipped();
    if (!owned.has(item.id)) {
      if (getBananas() < item.price) {
        window.playTerminalSfx?.("error");
        window.triggerModToast?.("NOT ENOUGH BN", `NEED ${item.price} BN.`);
        return;
      }
      setBananas(getBananas() - item.price);
      owned.add(item.id);
      saveOwnedItems(owned);
      window.playTerminalSfx?.("open");
      window.triggerModToast?.("UNLOCKED", item.title);
    } else window.playTerminalSfx?.("click");

    const slot = EQUIP_SLOT[item.type];
    if (slot === "theme" || slot === "hudpreset") eq[slot] = item.id;
    else if (slot) eq[slot] = eq[slot] === item.id ? "" : item.id;
    saveEquipped(eq);
    window.applyEquippedCosmetics();
    window.renderBananaShopApp();
  }

  window.renderBananaShopApp = function () {
    const container = document.getElementById("banana-shop-container");
    if (!container) return;
    const bn = getBananas(), owned = getOwnedItems(), eq = getEquipped();
    const all = [...SHOP_CATALOG, ...dynamicEmojiItems.filter((i) => !i.isNfs || owned.has(i.id))];
    const allowed = CAT_TYPES[activeCat];
    const shown = allowed ? all.filter((i) => allowed.has(i.type)) : all;

    container.innerHTML = `
      <div class="banana-shop-header">
        <span>BN SHOP (+${getDripPerMin()} BN/MIN • ${all.length} ITEMS)</span>
        <span id="shop-header-bn-count">${bn} BN</span>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">
        ${Object.keys(CAT_TYPES).map((c) => `
          <button class="gtag-btn ${activeCat === c ? "active" : ""}" data-shop-cat="${c}" style="font-size:6px;padding:4px 6px;">
            ${c.toUpperCase()}
          </button>`).join("")}
      </div>`;

    container.querySelectorAll("[data-shop-cat]").forEach((b) => {
      b.onclick = () => { activeCat = b.dataset.shopCat; window.renderBananaShopApp(); };
    });

    if (owned.has("tag_custom")) {
      const pTxt = localStorage.getItem("gtag_custom_prefix") || "MONKE";
      const pCol = localStorage.getItem("gtag_custom_prefix_color") || "#ffaa00";
      const box = document.createElement("div");
      box.className = "gtag-panel-box";
      box.style.cssText = "padding:8px;margin-bottom:8px;";
      box.innerHTML = `<div style="font-size:6.5px;margin-bottom:5px;">CUSTOM PREFIX PILL</div>
        <div style="display:flex;gap:6px;align-items:center;">
          <input id="banana-prefix-input" type="text" maxlength="10" value="${pTxt.replace(/"/g, "&quot;")}" />
          <input id="banana-prefix-color" type="color" value="${pCol}" />
          <button id="save-custom-pfx" class="banana-buy-btn owned">APPLY</button>
        </div>`;
      container.appendChild(box);
      box.querySelector("#save-custom-pfx")?.addEventListener("click", () => {
        const clean = (box.querySelector("#banana-prefix-input")?.value || "")
          .replace(/[\[\]|]/g, "").trim().slice(0, 10).toUpperCase();
        localStorage.setItem("gtag_custom_prefix", clean || "MONKE");
        localStorage.setItem("gtag_custom_prefix_color", box.querySelector("#banana-prefix-color")?.value || "#ffaa00");
        updateBananaDisplays();
        window.triggerModToast?.("PREFIX UPDATED", clean || "MONKE");
      });
    }

    if (owned.has("premium_displayname")) {
      const savedDn = localStorage.getItem("gtag_premium_displayname") || window.getAccountUsername?.() || "";
      const savedCol = localStorage.getItem("gtag_premium_name_color") || "#ffaa00";
      const dnBox = document.createElement("div");
      dnBox.className = "gtag-panel-box";
      dnBox.style.cssText = "padding:8px;margin-bottom:8px;border-color:#ffaa00;";
      dnBox.innerHTML = `<div style="font-size:6.5px;color:#ffaa00;margin-bottom:5px;">PREMIUM DISPLAYNAME</div>
        <div style="display:flex;gap:6px;align-items:center;">
          <input id="premium-dn-input" type="text" maxlength="18" value="${savedDn.replace(/"/g, "&quot;")}" style="flex:1;" />
          <input id="premium-dn-color" type="color" value="${savedCol}" />
          <button id="save-premium-dn-btn" class="banana-buy-btn owned">APPLY</button>
        </div>`;
      container.appendChild(dnBox);
      dnBox.querySelector("#save-premium-dn-btn")?.addEventListener("click", () => {
        const raw = (dnBox.querySelector("#premium-dn-input")?.value || "").replace(/[\[\]|]/g, "").trim().slice(0, 18);
        if (raw) localStorage.setItem("gtag_premium_displayname", raw);
        else localStorage.removeItem("gtag_premium_displayname");
        localStorage.setItem("gtag_premium_name_color", dnBox.querySelector("#premium-dn-color")?.value || "#ffaa00");
        window.refreshAccountHeaderStatus?.();
      });
    }

    const grid = document.createElement("div");
    grid.className = "banana-grid";
    shown.forEach((item) => {
      const isOwned = owned.has(item.id);
      const slot = EQUIP_SLOT[item.type];
      const isEq = Boolean(slot && (eq[slot] || (slot === "theme" ? "theme_default" : "")) === item.id);
      const card = document.createElement("div");
      card.className = "banana-card";
      if (item.emojiFile) {
        const img = document.createElement("img");
        img.src = item.emojiFile;
        img.className = "banana-emoji-preview";
        card.appendChild(img);
      }
      if (item.badgeText) {
        const pill = document.createElement("span");
        pill.className = "mc-prefix-pill";
        pill.style.setProperty("--pill-color", item.pillColor || "#ffe135");
        pill.textContent = item.badgeText;
        card.appendChild(pill);
      }
      const t = document.createElement("div");
      t.className = "banana-card-title";
      t.textContent = item.title;
      const d = document.createElement("div");
      d.className = "banana-card-desc";
      d.textContent = item.desc;
      const btn = document.createElement("button");
      btn.className = `banana-buy-btn ${isOwned ? "owned" : ""}`;
      btn.textContent = !isOwned ? `BUY // ${item.price} BN` : (!slot ? "OWNED" : isEq ? "EQUIPPED" : "EQUIP");
      btn.onclick = () => handleItemAction(item);
      card.append(t, d, btn);
      grid.appendChild(card);
    });
    container.appendChild(grid);
  };

  setInterval(() => {
    if (!window.isMatrixConnected && !localStorage.getItem("gtag_mx_token") && !localStorage.getItem("gtag_normal_user")) return;
    const nextSec = (parseInt(localStorage.getItem("gtag_playtime_sec") || "0", 10) || 0) + 1;
    localStorage.setItem("gtag_playtime_sec", String(nextSec));
    const tEl = document.getElementById("hud-stat-time");
    if (tEl) tEl.textContent = `${String(Math.floor(nextSec / 60)).padStart(2, "0")}:${String(nextSec % 60).padStart(2, "0")}`;
    if (nextSec % 60 === 0) {
      const add = getDripPerMin();
      setBananas(getBananas() + add);
      window.triggerModToast?.(`+${add} BANANAS`, `BALANCE: ${getBananas()} BN`);
    }
  }, 1000);

  document.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("gtag-stats-hud")) {
      const hud = document.createElement("div");
      hud.id = "gtag-stats-hud";
      hud.innerHTML = `<div class="gtag-stats-header"><span>MONKE STATS</span><span>GGS1</span></div>
        <div class="gtag-stat-row"><span>BANANAS:</span><span id="hud-stat-bn" class="gtag-stat-banana">0 BN</span></div>
        <div class="gtag-stat-row"><span>ELO:</span><span id="hud-stat-elo" class="gtag-stat-val">0</span></div>
        <div class="gtag-stat-row"><span>PLAYTIME:</span><span id="hud-stat-time" class="gtag-stat-val">00:00</span></div>
        <div class="gtag-stat-row"><span>PREFIX:</span><span id="hud-stat-tag" class="gtag-stat-val">NONE</span></div>`;
      document.body.appendChild(hud);
    }
    loadShopEmojis();
    window.applyEquippedCosmetics();
    window.renderBananaShopApp();
  });
})();
