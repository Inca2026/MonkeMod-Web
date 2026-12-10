(function initBananaShop() {
  "use strict";

  const PREFIX_CATALOG = [
    { id: "prefix_og", title: "OG PILL", badgeText: "OG", pillColor: "#38bdf8", rarity: "rare", cost: 45, desc: "Ice-blue OG pill in MonkeCord." },
    { id: "prefix_lava", title: "LAVA PILL", badgeText: "LAVA", pillColor: "#f97316", rarity: "epic", cost: 75, desc: "Molten orange pill in MonkeCord." },
    { id: "prefix_comp", title: "COMP PILL", badgeText: "COMP", pillColor: "#facc15", rarity: "epic", cost: 95, desc: "Gold ranked pill in MonkeCord." },
    { id: "prefix_stump", title: "STUMP PILL", badgeText: "STUMP", pillColor: "#34d399", rarity: "uncommon", cost: 35, desc: "Emerald stump pill." },
    { id: "prefix_ghost", title: "GHOST PILL", badgeText: "GHOST", pillColor: "#c084fc", rarity: "epic", cost: 85, desc: "Violet phantom pill." },
    { id: "prefix_apex", title: "APEX PILL", badgeText: "APEX", pillColor: "#f43f5e", rarity: "legendary", cost: 180, desc: "Crimson Apex Monke pill." },
    { id: "chat_prefix", title: "CUSTOM PILL", badgeText: "", pillColor: "#ffe135", rarity: "mythic", cost: 240, desc: "Write any 12-char tag + pick color." }
  ];

  const SHOP_ITEMS = [
    { id: "msgfx_apex_foil", section: "FEATURED", rarity: "mythic", title: "APEX FOIL CARD", cost: 260, desc: "Foil-trimmed MonkeCord message card.", msgFx: "apex_foil" },
    { id: "premium_displayname", section: "FEATURED", rarity: "legendary", title: "DISPLAYNAME + COLOR", cost: 190, desc: "Custom display name & hex name color." },
    { id: "status_grinding", section: "FEATURED", rarity: "uncommon", title: "STATUS: GRINDING", cost: 40, desc: "Shows GRINDING on ONLINE MONKES.", activity: "GRINDING" },
    { id: "status_chilling", section: "FEATURED", rarity: "uncommon", title: "STATUS: CHILLING", cost: 40, desc: "Shows CHILLING on ONLINE MONKES.", activity: "CHILLING" },
    { id: "status_comp", section: "FEATURED", rarity: "rare", title: "STATUS: COMP", cost: 60, desc: "Shows COMP on ONLINE MONKES.", activity: "COMP" },

    { id: "msgfx_glow_cyan", section: "CHAT FX", rarity: "rare", title: "CYAN GLOW CARD", cost: 65, desc: "Cyan border glow on your chat cards.", msgFx: "glow_cyan" },
    { id: "msgfx_glow_gold", section: "CHAT FX", rarity: "epic", title: "GOLD GLOW CARD", cost: 90, desc: "Gold border glow on your chat cards.", msgFx: "glow_gold" },
    { id: "msgfx_grad_sunset", section: "CHAT FX", rarity: "rare", title: "SUNSET WASH", cost: 70, desc: "Warm sunset tint on chat cards.", msgFx: "grad_sunset" },
    { id: "msgfx_grad_cyber", section: "CHAT FX", rarity: "epic", title: "CYBER VIOLET", cost: 95, desc: "Synth violet tint on chat cards.", msgFx: "grad_cyber" },
    { id: "msgfx_term_mono", section: "CHAT FX", rarity: "uncommon", title: "MONO KERNEL", cost: 50, desc: "Pixel-mono terminal chat styling.", msgFx: "term_mono" },
    { id: "msgfx_prism_edge", section: "CHAT FX", rarity: "epic", title: "PRISM EDGE", cost: 110, desc: "Teal inner prism edge on messages.", msgFx: "prism_edge" },
    { id: "msgfx_velvet_dark", section: "CHAT FX", rarity: "rare", title: "VELVET DARK", cost: 75, desc: "Matte obsidian chat card backing.", msgFx: "velvet_dark" },

    { id: "perk_chat_macros", section: "PERKS", rarity: "uncommon", title: "CHAT MACROS", cost: 95, desc: "4 one-tap callout chips above chat input." },
    { id: "perk_chat_transform", section: "PERKS", rarity: "rare", title: "MESSAGE TRANSFORM", cost: 120, desc: "Filter: SPONGEBOB, REDACTED, MORSE, STUMP." },
    { id: "perk_chat_slash", section: "PERKS", rarity: "uncommon", title: "SLASH COMMANDS", cost: 70, desc: "Expand /shrug, /coin, /roll, /room on send." },
    { id: "perk_chat_draft", section: "PERKS", rarity: "uncommon", title: "DRAFT MEMORY", cost: 55, desc: "Saves unsent input text across reloads." },
    { id: "perk_chat_quote", section: "PERKS", rarity: "rare", title: "QUICK REPLY QUOTE", cost: 80, desc: "Click any timestamp to prepend > snippet." },
    { id: "perk_chat_spoiler", section: "PERKS", rarity: "rare", title: "SPOILER WRAP", cost: 85, desc: "Masks ||spoiler|| text until clicked." },
    { id: "perk_chat_undo", section: "PERKS", rarity: "epic", title: "SLOW-SEND GUARD", cost: 130, desc: "1.5s cancel bar before sending." },
    { id: "perk_chat_shout", section: "PERKS", rarity: "uncommon", title: "SHIFT SHOUT", cost: 50, desc: "Hold Shift + click Send for ALL CAPS." },
    { id: "perk_chat_highlight", section: "PERKS", rarity: "rare", title: "WORD HIGHLIGHTER", cost: 90, desc: "Comma-separated trigger words tint lines." },
    { id: "perk_chat_compact", section: "PERKS", rarity: "uncommon", title: "COMPACT IRC FEED", cost: 65, desc: "Toggle single-line dense chat cards." },

    { id: "perk_lob_watch", section: "PERKS", rarity: "epic", title: "ROOM WATCHLIST", cost: 160, desc: "Alerts when a watched monke hits a code." },
    { id: "perk_lob_diary", section: "PERKS", rarity: "rare", title: "LOBBY DIARY", cost: 110, desc: "Logs visited codes locally." },
    { id: "perk_lob_favs", section: "PERKS", rarity: "uncommon", title: "FAVORITE CODES", cost: 65, desc: "Pin scrim codes with one-click copy." },
    { id: "perk_lob_chime", section: "PERKS", rarity: "rare", title: "FRIEND ARRIVAL CHIME", cost: 85, desc: "Chimes when a friend comes online." },
    { id: "perk_lob_zone", section: "PERKS", rarity: "uncommon", title: "ZONE FILTER", cost: 60, desc: "Filter ONLINE MONKES by zone." },
    { id: "perk_lob_mates", section: "PERKS", rarity: "rare", title: "ROOM-MATE SPOTLIGHT", cost: 80, desc: "Pins players in your code to top." },
    { id: "perk_lob_quiet", section: "PERKS", rarity: "rare", title: "QUIET HOURS HIDE", cost: 90, desc: "Auto-hides room status on a schedule." },
    { id: "perk_lob_scrim", section: "PERKS", rarity: "uncommon", title: "SCRIM CODE ROLLER", cost: 50, desc: "Rolls fresh 4-letter lobby codes." },
    { id: "perk_lob_notes", section: "PERKS", rarity: "rare", title: "NOTE-PER-MONKE", cost: 95, desc: "Private local tag per username." },
    { id: "perk_lob_afk", section: "PERKS", rarity: "uncommon", title: "AFK AUTO-STATUS", cost: 55, desc: "Marks idle sessions TREE AFK." },

    { id: "perk_aud_hotkeys", section: "PERKS", rarity: "epic", title: "SOUNDBOARD HOTKEYS", cost: 140, desc: "Alt+1/2/3 triggers 3 sound clips." },
    { id: "perk_aud_queue", section: "PERKS", rarity: "rare", title: "SOUNDBOARD QUEUE", cost: 85, desc: "Chains 2 clips instead of cutting off." },
    { id: "perk_aud_pitch", section: "PERKS", rarity: "uncommon", title: "PITCH RANDOMIZER", cost: 60, desc: "Slight pitch jitter on sound clips." },
    { id: "perk_aud_morse", section: "PERKS", rarity: "rare", title: "MENTION MORSE", cost: 80, desc: "Beeps your initials on @mention." },
    { id: "perk_aud_metro", section: "PERKS", rarity: "rare", title: "CLIMB METRONOME", cost: 95, desc: "BPM tick for wall & Lucio rhythm." },
    { id: "perk_aud_panic", section: "PERKS", rarity: "uncommon", title: "PANIC MUTE KEY", cost: 55, desc: "Alt+M mutes terminal audio fast." },
    { id: "perk_aud_duck", section: "PERKS", rarity: "rare", title: "FOCUS DUCKING", cost: 75, desc: "Lowers UI audio during pointer lock." },
    { id: "perk_aud_hourly", section: "PERKS", rarity: "uncommon", title: "HOURLY CHIME", cost: 45, desc: "Two-note pip at :00." },
    { id: "perk_aud_clack", section: "PERKS", rarity: "uncommon", title: "TYPING CLACK", cost: 65, desc: "Mechanical tick inside chat input." },
    { id: "perk_aud_combo", section: "PERKS", rarity: "rare", title: "COMBO PITCH CLIMB", cost: 70, desc: "Raises beep pitch on fast clicks." },

    { id: "perk_drl_split", section: "PERKS", rarity: "rare", title: "SPLIT STOPWATCH", cost: 90, desc: "Lap timer for route runs." },
    { id: "perk_drl_pb", section: "PERKS", rarity: "rare", title: "PERSONAL BEST VAULT", cost: 85, desc: "Saves best split per route." },
    { id: "perk_drl_rest", section: "PERKS", rarity: "uncommon", title: "WRIST REST TIMER", cost: 50, desc: "45s/90s break countdown." },
    { id: "perk_drl_tally", section: "PERKS", rarity: "uncommon", title: "TALLY COUNTERS", cost: 60, desc: "3 renameable +1/-1 counters." },
    { id: "perk_drl_goal", section: "PERKS", rarity: "uncommon", title: "SESSION GOAL BAR", cost: 65, desc: "Progress bar toward a self target." },
    { id: "perk_drl_dice", section: "PERKS", rarity: "uncommon", title: "COIN & DICE ROLLER", cost: 45, desc: "Local tie-breaker widget." },
    { id: "perk_drl_rules", section: "PERKS", rarity: "uncommon", title: "MINIGAME RULES", cost: 55, desc: "One-click Crate / Hide / Color rules." },
    { id: "perk_drl_turn", section: "PERKS", rarity: "rare", title: "TURN PICKER", cost: 70, desc: "Picks a random online monke." },
    { id: "perk_drl_bracket", section: "PERKS", rarity: "epic", title: "SCRIM BRACKET", cost: 135, desc: "4/8-player local elim tracker." },
    { id: "perk_drl_warmup", section: "PERKS", rarity: "uncommon", title: "WARMUP CHECKLIST", cost: 50, desc: "Resettable pre-scrim list." },
        { id: "perk_ui_snap", section: "PERKS", rarity: "epic", title: "LOADOUT SNAPSHOTS", cost: 130, desc: "Save/swap 3 shop setups." },
    { id: "perk_ui_saver", section: "PERKS", rarity: "rare", title: "TERMINAL SCREENSAVER", cost: 85, desc: "Bouncing code badge after 45s idle." },
    { id: "perk_ui_jump", section: "PERKS", rarity: "rare", title: "QUICK APP SWITCHER", cost: 90, desc: "Alt+K fuzzy jump prompt." },
    { id: "perk_ui_mini", section: "PERKS", rarity: "rare", title: "MINI STRIP MODE", cost: 95, desc: "Shrinks shell to a corner strip." },
    { id: "perk_ui_opacity", section: "PERKS", rarity: "uncommon", title: "OPACITY SLIDER", cost: 70, desc: "Live shell translucency." },
    { id: "perk_ui_boss", section: "PERKS", rarity: "uncommon", title: "BOSS HIDE KEY", cost: 60, desc: "Alt+H hides shell, keeps scroll." },
    { id: "perk_ui_boot", section: "PERKS", rarity: "uncommon", title: "STARTUP APP PICKER", cost: 55, desc: "Pick default tab on load." },
    { id: "perk_ui_order", section: "PERKS", rarity: "rare", title: "TAB REORDER", cost: 75, desc: "Reorder sidebar nav buttons." },
    { id: "perk_ui_mark", section: "PERKS", rarity: "uncommon", title: "SCROLL BOOKMARK", cost: 50, desc: "Drop & jump to a chat marker." },
    { id: "perk_ui_dim", section: "PERKS", rarity: "uncommon", title: "IDLE DIMMER", cost: 55, desc: "Dims shell after 20s untouched." },

    { id: "perk_not_pad", section: "PERKS", rarity: "uncommon", title: "STICKY SCRATCHPAD", cost: 60, desc: "Persistent local notes pad." },
    { id: "perk_not_gloss", section: "PERKS", rarity: "rare", title: "CALLOUT GLOSSARY", cost: 80, desc: "Editable map-spot dictionary." },
    { id: "perk_not_clips", section: "PERKS", rarity: "rare", title: "CHAT CLIP SAVER", cost: 75, desc: "Save lines to a quote book." },
    { id: "perk_not_qotd", section: "PERKS", rarity: "uncommon", title: "QUOTE HEADER", cost: 50, desc: "Shows a saved quote in shop." },
    { id: "perk_not_sum", section: "PERKS", rarity: "rare", title: "SESSION SUMMARY", cost: 85, desc: "Builds a pasteable recap block." },
    { id: "perk_not_export", section: "PERKS", rarity: "uncommon", title: "JSON BACKUP", cost: 55, desc: "Export perks, notes & diary." },
    { id: "perk_not_import", section: "PERKS", rarity: "uncommon", title: "JSON RESTORE", cost: 55, desc: "Re-import a saved backup." },
    { id: "perk_not_clip", section: "PERKS", rarity: "rare", title: "CLIPBOARD HISTORY", cost: 90, desc: "Remembers last 5 copies." },
    { id: "perk_not_share", section: "PERKS", rarity: "uncommon", title: "CODE-SHARE COPY", cost: 45, desc: "Copies CODE // ZONE // STATUS." },
    { id: "perk_not_kiosk", section: "PERKS", rarity: "rare", title: "KIOSK LOCK", cost: 80, desc: "Blocks accidental clicks." },

    { id: "perk_eco_scratch", section: "PERKS", rarity: "rare", title: "DAILY SCRATCHER", cost: 25, desc: "1/day 25 BN ticket (0–120 BN)." },
    { id: "perk_eco_wish", section: "PERKS", rarity: "uncommon", title: "WISHLIST WATCH", cost: 55, desc: "Flags items you can afford." },
    { id: "perk_eco_rand", section: "PERKS", rarity: "uncommon", title: "LOCKER RANDOMIZER", cost: 65, desc: "Shuffles owned cosmetics." },
    { id: "perk_eco_gift", section: "PERKS", rarity: "uncommon", title: "BUILD SHARE CODE", cost: 45, desc: "Copies a loadout pick snippet." },
    { id: "perk_eco_jar", section: "PERKS", rarity: "rare", title: "SAVINGS JAR", cost: 75, desc: "Locks BN away from impulse buys." },
    { id: "perk_eco_spend", section: "PERKS", rarity: "uncommon", title: "SPEND BREAKDOWN", cost: 50, desc: "Shows owned count by section." },
    { id: "perk_eco_streak", section: "PERKS", rarity: "uncommon", title: "STREAK CALENDAR", cost: 60, desc: "Tracks days opened." },
    { id: "perk_eco_trial", section: "PERKS", rarity: "epic", title: "60S PERK TRIAL", cost: 145, desc: "Test 1 locked perk/day for 60s." },
    { id: "perk_eco_refund", section: "PERKS", rarity: "epic", title: "WEEKLY REFUND", cost: 150, desc: "80% BN back on 1 item/week." },
    { id: "perk_eco_mile", section: "PERKS", rarity: "rare", title: "COLLECTION BADGES", cost: 85, desc: "Tracks unlock tiers per tab." },

    { id: "perk_toy_8ball", section: "PERKS", rarity: "uncommon", title: "STUMP 8-BALL", cost: 45, desc: "Yes/no oracle into chat." },
    { id: "perk_toy_dare", section: "PERKS", rarity: "uncommon", title: "CHALLENGE WHEEL", cost: 60, desc: "Rolls self-imposed lobby rules." },
    { id: "perk_toy_doodle", section: "PERKS", rarity: "rare", title: "16X16 DOODLE PAD", cost: 95, desc: "Tiny local pixel sketcher." },
    { id: "perk_toy_ascii", section: "PERKS", rarity: "rare", title: "ASCII CODE BANNER", cost: 80, desc: "Turns a code into block text." },
    { id: "perk_toy_morse", section: "PERKS", rarity: "uncommon", title: "MORSE TRAINER", cost: 55, desc: "Beep drills for 4-letter codes." },
    { id: "perk_toy_react", section: "PERKS", rarity: "uncommon", title: "REACTION TIMER", cost: 65, desc: "Millisecond check in stump." },
    { id: "perk_toy_rhythm", section: "PERKS", rarity: "rare", title: "RHYTHM TAPPER", cost: 75, desc: "Measures climb tap steadiness." },
    { id: "perk_toy_boot", section: "PERKS", rarity: "uncommon", title: "KERNEL BOOT LOG", cost: 50, desc: "Cosmetic startup toast." },
    { id: "perk_toy_preview", section: "PERKS", rarity: "uncommon", title: "TRANSFORM PREVIEW", cost: 55, desc: "Inspect filter output first." },
    { id: "perk_toy_notes", section: "PERKS", rarity: "uncommon", title: "PATCH READER", cost: 40, desc: "Shows local build notes." },

    ...PREFIX_CATALOG.map((p) => ({
      id: p.id, section: "PREFIXES", rarity: p.rarity, title: p.title,
      cost: p.cost, desc: p.desc, badgeText: p.badgeText, pillColor: p.pillColor
    })),

    { id: "theme_yellow", section: "SHELL & HUD", rarity: "uncommon", title: "SOLAR ACCENT", cost: 55, desc: "Yellow shell accent trim.", themeClass: "theme-yellow" },
    { id: "theme_grid", section: "SHELL & HUD", rarity: "epic", title: "CYBER GRID SHELL", cost: 115, desc: "Cyan accent + subtle grid overlay.", themeClass: "theme-grid" },
    { id: "theme_void", section: "SHELL & HUD", rarity: "legendary", title: "VOID VIOLET SHELL", cost: 150, desc: "Violet shell accent trim.", themeClass: "theme-void" },
    { id: "hud_minimal", section: "SHELL & HUD", rarity: "uncommon", title: "HUD: MINIMAL", cost: 45, desc: "Hides bottom hotkey hint.", hudPreset: "hud_minimal" },
    { id: "hud_streamer", section: "SHELL & HUD", rarity: "rare", title: "HUD: STREAMER", cost: 70, desc: "Moves stats card to bottom-right.", hudPreset: "hud_streamer" },
    { id: "hud_compact", section: "SHELL & HUD", rarity: "rare", title: "HUD: COMPACT", cost: 70, desc: "Stacks stats under ONLINE MONKES.", hudPreset: "hud_compact" },
    { id: "hud_cinema", section: "SHELL & HUD", rarity: "epic", title: "HUD: CINEMA", cost: 85, desc: "Softens HUD card opacity.", hudPreset: "hud_cinema" }
  ];
  const SHOP_TABS = ["ALL", "OWNED", "FEATURED", "PERKS", "CHAT FX", "PREFIXES", "SHELL & HUD", "EMOJIS"];
  let activeShopTab = "ALL";
  let shopEmojiItems = [];
  let earnSeconds = 0;

  function getBananas() { return Math.max(0, parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0); }
  function setBananas(val) {
    localStorage.setItem("gtag_bananas", String(Math.max(0, Math.floor(Number(val) || 0))));
    window.renderBananaShopApp?.();
  }
  function getOwned() {
    try { const a = JSON.parse(localStorage.getItem("gtag_owned_items") || "[]"); return Array.isArray(a) ? a : []; } catch (_) { return []; }
  }
  function saveOwned(arr) { localStorage.setItem("gtag_owned_items", JSON.stringify([...new Set(arr)])); }
  function getEquipped() {
    try { const o = JSON.parse(localStorage.getItem("gtag_shop_equipped") || "{}"); return o && typeof o === "object" ? o : {}; } catch (_) { return {}; }
  }
  function saveEquipped(o) { localStorage.setItem("gtag_shop_equipped", JSON.stringify(o)); }

  window.getShopPrefixCatalog = () => PREFIX_CATALOG;
  window.hasShopUnlock = (id) => getOwned().includes(id);

  window.getBananaChatTagMeta = function () {
    const eq = getEquipped();
    const pid = eq.prefix;
    if (!pid || !getOwned().includes(pid)) return null;
    if (pid === "chat_prefix") {
      const txt = (localStorage.getItem("gtag_custom_prefix") || "").replace(/[\[\]|]/g, "").trim().toUpperCase().slice(0, 12);
      const col = localStorage.getItem("gtag_custom_prefix_color") || "#ffe135";
      return txt ? { text: txt, color: /^#[0-9a-fA-F]{6}$/.test(col) ? col : "#ffe135" } : null;
    }
    const found = PREFIX_CATALOG.find((p) => p.id === pid);
    return found?.badgeText ? { text: found.badgeText, color: found.pillColor } : null;
  };

  window.getEquippedMsgFx = function () {
    const eq = getEquipped();
    if (!eq.msgFx) return "";
    const item = SHOP_ITEMS.find((i) => i.msgFx === eq.msgFx);
    return item && getOwned().includes(item.id) ? eq.msgFx : "";
  };

  window.getEquippedStatusActivity = function () {
    const eq = getEquipped();
    if (!eq.activity) return "";
    const item = SHOP_ITEMS.find((i) => i.activity === eq.activity);
    return item && getOwned().includes(item.id) ? eq.activity : "";
  };

  window.getPremiumNameColor = function () {
    if (!getOwned().includes("premium_displayname")) return "";
    const c = (localStorage.getItem("gtag_premium_namecolor") || "").trim();
    return /^#[0-9a-fA-F]{6}$/.test(c) ? c : "";
  };

  window.applyEquippedShellAndHud = function () {
    const eq = getEquipped();
    const owned = getOwned();
    const shell = document.querySelector(".gtag-terminal");
    if (shell) {
      shell.classList.remove("theme-yellow", "theme-grid", "theme-void");
      const tItem = SHOP_ITEMS.find((i) => i.themeClass === eq.themeClass);
      if (tItem && owned.includes(tItem.id)) shell.classList.add(tItem.themeClass);
    }
    const hItem = SHOP_ITEMS.find((i) => i.hudPreset === eq.hudPreset);
    if (hItem && owned.includes(hItem.id)) document.body.setAttribute("data-hud-preset", hItem.hudPreset);
    else document.body.removeAttribute("data-hud-preset");
  };

  async function loadShopEmojis() {
    try {
      const res = await fetch(`./emoji/emojis.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const list = await res.json();
      if (!Array.isArray(list)) return;
      shopEmojiItems = list
        .filter((e) => {
          const s = String(e?.shop ?? "no").trim().toLowerCase();
          return s !== "no" && s !== "nfs" && Number(s) > 0;
        })
        .map((e) => {
          const name = String(e.name || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
          const file = String(e.file || "").replace(/[^a-zA-Z0-9._-]/g, "");
          const cost = Math.max(1, parseInt(e.shop, 10) || 25);
          return {
            id: `emoji_${name}`, section: "EMOJIS", rarity: cost >= 100 ? "epic" : "rare",
            title: `:${name.toUpperCase()}:`, cost, desc: "Custom MonkeCord emoji.", emojiSrc: `emoji/${file}`
          };
        });
    } catch (_) {}
  }

  function findShopItem(id) {
    return SHOP_ITEMS.find((x) => x.id === id) || shopEmojiItems.find((x) => x.id === id) || null;
  }
  window.setBananaShopTab = function (tab) {
    activeShopTab = SHOP_TABS.includes(tab) ? tab : "ALL";
    window.playTerminalSfx?.("tab");
    window.renderBananaShopApp?.();
  };

  window.buyOrEquipShopItem = function (id) {
    const item = findShopItem(id);
    if (!item) return;
    const owned = getOwned();
    if (!owned.includes(id)) {
      const bn = getBananas();
      if (bn < item.cost) {
        window.playTerminalSfx?.("error");
        window.triggerModToast?.("NEED MORE BN", `${item.title} COSTS ${item.cost} BN.`);
        return;
      }
      owned.push(id);
      saveOwned(owned);
      setBananas(bn - item.cost);
      window.playTerminalSfx?.("open");
      window.triggerModToast?.("UNLOCKED", `${item.title} ADDED TO LOCKER.`);
    }
    const eq = getEquipped();
    if (item.section === "PREFIXES") eq.prefix = eq.prefix === id ? "" : id;
    else if (item.msgFx) eq.msgFx = eq.msgFx === item.msgFx ? "" : item.msgFx;
    else if (item.activity) eq.activity = eq.activity === item.activity ? "" : item.activity;
    else if (item.themeClass) eq.themeClass = eq.themeClass === item.themeClass ? "" : item.themeClass;
    else if (item.hudPreset) eq.hudPreset = eq.hudPreset === item.hudPreset ? "" : item.hudPreset;
    saveEquipped(eq);
    window.applyEquippedShellAndHud();
    window.renderBananaShopApp?.();
    window.dispatchEvent(new Event("gorilla:shopchange"));
    window.GorillaStorage?.pushToCloud?.();
  };

  window.saveShopCustomizers = function () {
    const pTxt = document.getElementById("banana-prefix-input")?.value;
    const pCol = document.getElementById("banana-prefix-color")?.value;
    const dn = document.getElementById("premium-dn-input")?.value;
    const nc = document.getElementById("premium-dn-color")?.value;
    if (typeof pTxt === "string") localStorage.setItem("gtag_custom_prefix", pTxt.replace(/[\[\]|]/g, "").trim().slice(0, 12));
    if (pCol && /^#[0-9a-fA-F]{6}$/.test(pCol)) localStorage.setItem("gtag_custom_prefix_color", pCol);
    if (typeof dn === "string") localStorage.setItem("gtag_premium_displayname", dn.replace(/[\[\]|]/g, "").trim().slice(0, 16));
    if (nc && /^#[0-9a-fA-F]{6}$/.test(nc)) localStorage.setItem("gtag_premium_namecolor", nc);
    window.refreshAccountHeaderStatus?.();
    window.triggerModToast?.("LOCKER SAVED", "PROFILE & PREFIX UPDATED.");
    window.GorillaStorage?.pushToCloud?.();
  };

  window.handleBananaRelayPacket = function (body) {
    const m = String(body || "").match(/^\[BANANA_SET\|([^|\]]+)\|(\d+)\]$/);
    if (!m) return;
    const target = m[1].toLowerCase(), amt = parseInt(m[2], 10);
    const me = (window.getMyGorillaName?.() || "").toLowerCase();
    const raw = (window.getAccountUsername?.() || "").toLowerCase();
    if (target === "all" || target === me || target === raw) setBananas(amt);
  };

  function isItemEquipped(item, eq) {
    if (item.section === "PREFIXES") return eq.prefix === item.id;
    if (item.msgFx) return eq.msgFx === item.msgFx;
    if (item.activity) return eq.activity === item.activity;
    if (item.themeClass) return eq.themeClass === item.themeClass;
    if (item.hudPreset) return eq.hudPreset === item.hudPreset;
    return false;
  }

  function renderCard(item, owned, eq) {
    const has = owned.includes(item.id);
    const equipped = has && isItemEquipped(item, eq);
    const equippable = item.section === "PREFIXES" || Boolean(item.msgFx || item.activity || item.themeClass || item.hudPreset);
    const btnLabel = !has ? `${item.cost} BN` : equipped ? "EQUIPPED" : equippable ? "EQUIP" : "OWNED";
    const preview = item.emojiSrc
      ? `<img src="${item.emojiSrc}" class="banana-emoji-preview" alt="" />`
      : item.badgeText
        ? `<span class="mc-prefix-pill" style="--pill-color:${item.pillColor};margin-bottom:4px;">${item.badgeText}</span>`
        : "";
    return `
      <div class="fn-shop-card rarity-${item.rarity || "common"}">
        <div class="fn-rarity-bar"><span>${(item.rarity || "COMMON").toUpperCase()}</span><span>${item.section}</span></div>
        <div class="fn-card-body">
          ${preview}
          <div class="banana-card-title">${item.title}</div>
          <div class="banana-card-desc">${item.desc}</div>
        </div>
        <button type="button" class="banana-buy-btn ${has ? "owned" : ""} ${equipped ? "equipped" : ""}" onclick="buyOrEquipShopItem('${item.id}')">${btnLabel}</button>
      </div>`;
  }

  window.renderBananaShopApp = function () {
    const root = document.getElementById("banana-shop-container");
    if (!root) return;
    const bn = getBananas(), owned = getOwned(), eq = getEquipped();
    const spotlight = findShopItem("msgfx_apex_foil");
    const allItems = [...SHOP_ITEMS, ...shopEmojiItems];
    const tabsHtml = SHOP_TABS.map((t) =>
      `<button type="button" class="fn-tab-btn ${activeShopTab === t ? "active" : ""}" onclick="setBananaShopTab('${t}')">${t}</button>`
    ).join("");

       const isOwnedTab = activeShopTab === "OWNED";
    const pool = isOwnedTab ? allItems.filter((i) => owned.includes(i.id)) : allItems;
    const sections = (activeShopTab === "ALL" || isOwnedTab)
      ? ["FEATURED", "PERKS", "CHAT FX", "PREFIXES", "SHELL & HUD", "EMOJIS"]
      : [activeShopTab];
    const sectionsHtml = sections.map((sec) => {
      const list = pool.filter((i) => i.section === sec);
      if (!list.length) return "";
      return `<div class="fn-section-head"><span>${sec}</span><span>${list.length} ITEMS</span></div>
        <div class="fn-shop-grid">${list.map((i) => renderCard(i, owned, eq)).join("")}</div>`;
    }).join("") || (isOwnedTab
      ? `<div class="banana-card-desc" style="padding:12px 0;">NOTHING OWNED YET.</div>`
      : "");

    const customizers = (owned.includes("chat_prefix") || owned.includes("premium_displayname")) ? `
      <div class="gtag-panel-box" style="border-color:#ffe135;margin-top:8px;">
        <div style="font-size:7px;color:#ffe135;margin-bottom:6px;">LOCKER CUSTOMIZER</div>
        ${owned.includes("chat_prefix") ? `<div style="display:flex;gap:6px;margin-bottom:6px;">
          <input id="banana-prefix-input" type="text" maxlength="12" placeholder="CUSTOM PILL" value="${localStorage.getItem("gtag_custom_prefix") || ""}" />
          <input id="banana-prefix-color" type="color" value="${localStorage.getItem("gtag_custom_prefix_color") || "#ffe135"}" />
        </div>` : ""}
        ${owned.includes("premium_displayname") ? `<div style="display:flex;gap:6px;margin-bottom:6px;">
          <input id="premium-dn-input" type="text" maxlength="16" placeholder="DISPLAY NAME" value="${localStorage.getItem("gtag_premium_displayname") || ""}" />
          <input id="premium-dn-color" type="color" value="${localStorage.getItem("gtag_premium_namecolor") || "#38bdf8"}" />
        </div>` : ""}
        <button type="button" class="banana-buy-btn" style="width:100%;" onclick="saveShopCustomizers()">SAVE LOCKER</button>
      </div>` : "";

    root.innerHTML = `
      <div class="banana-shop-header">
        <span>ITEM SHOP // ROTATION</span>
        <span>🍌 ${bn} BN</span>
      </div>
      ${spotlight && (activeShopTab === "ALL" || activeShopTab === "FEATURED") ? `
        <div class="fn-spotlight rarity-mythic">
          <div>
            <div class="fn-spot-kicker">MYTHIC SPOTLIGHT</div>
            <div class="fn-spot-title">${spotlight.title}</div>
            <div class="banana-card-desc">${spotlight.desc}</div>
          </div>
          <button type="button" class="banana-buy-btn ${owned.includes(spotlight.id) ? "owned" : ""}" onclick="buyOrEquipShopItem('${spotlight.id}')">
            ${!owned.includes(spotlight.id) ? `${spotlight.cost} BN` : eq.msgFx === spotlight.msgFx ? "EQUIPPED" : "EQUIP"}
          </button>
        </div>` : ""}
      <div class="fn-tab-bar">${tabsHtml}</div>
      <div class="fn-shop-scroll">${sectionsHtml}${customizers}</div>
    `;
  };

  setInterval(() => {
    earnSeconds += 10;
    if (earnSeconds >= 60) {
      earnSeconds = 0;
      setBananas(getBananas() + 5);
    }
  }, 10000);

  document.addEventListener("DOMContentLoaded", async () => {
    await loadShopEmojis();
    window.applyEquippedShellAndHud();
    window.renderBananaShopApp();
  });
})();

