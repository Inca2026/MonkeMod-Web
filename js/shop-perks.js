(function initShopPerks() {
  "use strict";

  const K = {
    draft: "gtag_perk_draft", transform: "gtag_perk_transform",
    highlights: "gtag_perk_highlights", compact: "gtag_perk_compact",
    watch: "gtag_perk_watch", diary: "gtag_perk_diary", favs: "gtag_perk_favs",
    notes: "gtag_perk_notes", quiet: "gtag_perk_quiet", pb: "gtag_perk_pb",
    tally: "gtag_perk_tally", goal: "gtag_perk_goal", warmup: "gtag_perk_warmup",
    bracket: "gtag_perk_bracket", snaps: "gtag_perk_snaps", opacity: "gtag_perk_opacity",
    boot: "gtag_perk_boot", pad: "gtag_perk_pad", gloss: "gtag_perk_gloss",
    clips: "gtag_perk_clips", cliphist: "gtag_perk_cliphist", scratch: "gtag_perk_scratch",
    jar: "gtag_perk_jar", streak: "gtag_perk_streak", refund: "gtag_perk_refund",
    trial: "gtag_perk_trial", doodle: "gtag_perk_doodle"
  };

  const MACROS = ["TREE", "CAMPING", "CODE?", "GG"];
  const TRANSFORMS = ["off", "spongebob", "redacted", "morse", "stump"];
  const RULES = {
    CRATE: "CRATE: Stay on stump crates. Lava tags from ground only.",
    HIDE: "HIDE: 20s count in stump. No out-of-map glitches.",
    COLOR: "COLOR RUSH: Call a color; last monke touching it is it."
  };
  const DARES = ["LEFT HAND ONLY", "NO BRANCHES", "FLOOR IS LAVA", "CALL EVERY JUKE", "NO WALLS"];
  const ORACLE = ["STUMP SAYS YES", "LAVA DOUBTS IT", "ASK IN PRIVATE", "BRANCHES ALIGN", "NOT THIS LOBBY"];
  const MORSE = {
    a: ".-", b: "-...", c: "-.-.", d: "-..", e: ".", f: "..-.", g: "--.", h: "....",
    i: "..", j: ".---", k: "-.-", l: ".-..", m: "--", n: "-.", o: "---", p: ".--.",
    q: "--.-", r: ".-.", s: "...", t: "-", u: "..-", v: "...-", w: ".--", x: "-..-",
    y: "-.--", z: "--..", 0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-",
    5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----."
  };

  let pendingTimer = null, bypassUndo = false, shiftHeld = false;
  let muted = false, kiosk = false, metroTimer = null, idleTimer = null, saverTimer = null;
  let splitStart = 0, restTimer = null, reactStart = 0, taps = [], clickStreak = 0, lastClickAt = 0;
  let seenOnline = new Set(), watchHits = new Set(), lastRoom = "NONE", roomEnteredAt = 0;

  const today = () => new Date().toISOString().slice(0, 10);
  const readJson = (k, fb) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? fb; } catch (_) { return fb; } };
  const writeJson = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  function activeTrialId() {
    const t = readJson(K.trial, null);
    return t && t.until > Date.now() ? t.id : "";
  }
  const has = (id) => Boolean(window.hasShopUnlock?.(id)) || activeTrialId() === id;

  function beep(freq = 660, ms = 60) {
    if (muted) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = beep.ctx || (beep.ctx = new AC());
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    const locked = Boolean(document.pointerLockElement);
    const vol = has("perk_aud_duck") && locked ? 0.02 : 0.06;
    const climb = has("perk_aud_combo") ? Math.min(clickStreak * 28, 320) : 0;
    osc.frequency.value = freq + climb;
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + ms / 1000);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + ms / 1000 + 0.01);
  }

  function rememberCopy(str) {
    const clean = String(str || "").trim();
    if (!clean) return;
    navigator.clipboard?.writeText(clean).catch(() => {});
    if (!has("perk_not_clip")) return;
    const hist = readJson(K.cliphist, []).filter((x) => x !== clean);
    hist.unshift(clean);
    writeJson(K.cliphist, hist.slice(0, 5));
  }

  function applyTransform(text, mode) {
    const s = String(text || "").slice(0, 80);
    if (mode === "spongebob") { let i = 0; return s.replace(/[a-z]/gi, (c) => (i++ % 2 ? c.toUpperCase() : c.toLowerCase())); }
    if (mode === "redacted") return s.split(/\s+/).map((w, i) => (i % 2 ? "█".repeat(Math.min(w.length, 6)) : w)).join(" ");
    if (mode === "morse") return s.toLowerCase().split("").map((c) => (c === " " ? "/" : MORSE[c] || "")).filter(Boolean).join(" ");
    if (mode === "stump") return `[STUMP-LOG] ${s} // OOH-AAH`;
    return String(text || "");
  }

  function expandSlash(text) {
    const t = String(text || "").trim();
    if (t === "/shrug") return "¯\\_(ツ)_/¯";
    if (t === "/coin") return Math.random() < 0.5 ? "[COIN] HEADS" : "[COIN] TAILS";
    if (t === "/roll") return `[D20] ${Math.floor(Math.random() * 20) + 1}`;
    if (t === "/room") return `LOBBY: ${window.currentPhotonTelemetry?.code || "NONE"}`;
    return text;
  }

  function playClipSmart(name) {
    if (muted) return;
    const play = () => window.playMonkeSound?.(name, false);
    if (has("perk_aud_queue")) {
      playClipSmart.q = (playClipSmart.q || Promise.resolve()).then(() => {
        play();
        return new Promise((r) => setTimeout(r, 420));
      });
    } else play();
    if (has("perk_aud_pitch")) window.triggerModToast?.("PITCH JITTER", `${(0.9 + Math.random() * 0.22).toFixed(2)}X`);
  }

  function decorateMessages() {
    const box = document.getElementById("chat-messages");
    if (!box) return;
    box.classList.toggle("perk-compact-feed", has("perk_chat_compact") && localStorage.getItem(K.compact) === "1");
    const words = has("perk_chat_highlight")
      ? (localStorage.getItem(K.highlights) || "").split(",").map((w) => w.trim().toLowerCase()).filter(Boolean)
      : [];

    box.querySelectorAll(".chat-line").forEach((line) => {
      const body = line.querySelector(".mc-msg-body"), time = line.querySelector(".chat-time");
      if (!body) return;
      if (has("perk_chat_quote") && time && !time.dataset.perkQuote) {
        time.dataset.perkQuote = "1";
        time.style.cursor = "pointer";
        time.onclick = () => {
          const inp = document.getElementById("chat-input");
          if (!inp || inp.disabled) return;
          const snip = (body.textContent || "").trim().replace(/\s+/g, " ").slice(0, 42);
          if (has("perk_not_clips")) {
            const clips = readJson(K.clips, []);
            if (snip && !clips.includes(snip)) { clips.unshift(snip); writeJson(K.clips, clips.slice(0, 12)); }
          }
          inp.value = `> ${snip} ${inp.value}`.trimStart();
          inp.focus();
        };
      }
      if (has("perk_chat_spoiler") && !body.dataset.perkSpoiler && (body.textContent || "").includes("||")) {
        body.dataset.perkSpoiler = "1";
        const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), nodes = [];
        while (w.nextNode()) nodes.push(w.currentNode);
        nodes.forEach((n) => {
          if (!/\|\|[^|]+\|\|/.test(n.nodeValue || "")) return;
          const frag = document.createDocumentFragment();
          (n.nodeValue || "").split(/(\|\|[^|]+\|\|)/g).forEach((p) => {
            if (/^\|\|[^|]+\|\|$/.test(p)) {
              const sp = document.createElement("span");
              sp.className = "perk-spoiler";
              sp.textContent = p.slice(2, -2);
              sp.onclick = () => sp.classList.add("revealed");
              frag.appendChild(sp);
            } else if (p) frag.appendChild(document.createTextNode(p));
          });
          n.parentNode?.replaceChild(frag, n);
        });
      }
      const low = (body.textContent || "").toLowerCase();
      line.classList.toggle("perk-word-hit", words.length > 0 && words.some((w) => low.includes(w)));
      if (has("perk_aud_morse") && line.classList.contains("mc-mentioned-line") && !line.dataset.perkMorse) {
        line.dataset.perkMorse = "1";
        beep(880, 70);
        setTimeout(() => beep(660, 120), 110);
      }
    });
  }
  function addChip(parent, label, onClick, cls = "") {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `perk-chip ${cls}`.trim();
    b.textContent = label;
    b.onclick = onClick;
    parent.appendChild(b);
  }

  function renderPerkBar() {
    const input = document.getElementById("chat-input");
    if (!input) return;
    let bar = document.getElementById("perk-chat-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "perk-chat-bar";
      bar.className = "perk-chat-bar";
      input.parentElement?.insertAdjacentElement("beforebegin", bar);
    }
    bar.innerHTML = "";

    if (has("perk_chat_macros")) {
      MACROS.forEach((w) => addChip(bar, w, () => {
        if (input.disabled) return;
        input.value = `${input.value}${input.value && !input.value.endsWith(" ") ? " " : ""}${w} `;
        input.focus();
      }));
    }
    if (has("perk_chat_transform")) {
      const cur = localStorage.getItem(K.transform) || "off";
      addChip(bar, `FX:${cur.toUpperCase()}`, () => {
        localStorage.setItem(K.transform, TRANSFORMS[(TRANSFORMS.indexOf(cur) + 1) % TRANSFORMS.length]);
        renderPerkBar();
      }, cur !== "off" ? "active" : "");
    }
    if (has("perk_chat_highlight")) {
      addChip(bar, "WATCH", () => {
        const next = prompt("Highlight words (comma-separated):", localStorage.getItem(K.highlights) || "");
        if (next !== null) { localStorage.setItem(K.highlights, next); decorateMessages(); }
      });
    }
    if (has("perk_chat_compact")) {
      const on = localStorage.getItem(K.compact) === "1";
      addChip(bar, "IRC", () => {
        localStorage.setItem(K.compact, on ? "0" : "1");
        renderPerkBar(); decorateMessages();
      }, on ? "active" : "");
    }
    if (has("perk_ui_mark")) {
      addChip(bar, "MARK", () => {
        const box = document.getElementById("chat-messages");
        if (!box) return;
        const existing = box.querySelector(".perk-bookmark");
        if (existing) { existing.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
        const mk = document.createElement("div");
        mk.className = "perk-bookmark";
        mk.textContent = "── BOOKMARK ──";
        mk.onclick = () => mk.remove();
        box.appendChild(mk);
      });
    }

    const owned = readJson("gtag_owned_items", []);
    if (owned.some((id) => String(id).startsWith("perk_")) || activeTrialId()) {
      const drawer = document.getElementById("perk-drawer");
      addChip(bar, "PERKS", () => {
        const d = ensureDrawer();
        d.classList.toggle("open");
        renderDrawer(d);
      }, drawer?.classList.contains("open") ? "active" : "");
    }

    bar.style.display = bar.children.length ? "flex" : "none";
  }

  function ensureDrawer() {
    let d = document.getElementById("perk-drawer");
    if (!d) {
      d = document.createElement("div");
      d.id = "perk-drawer";
      d.className = "perk-drawer";
      document.getElementById("perk-chat-bar")?.insertAdjacentElement("afterend", d);
    }
    return d;
  }

  function renderDrawer(d) {
    d.innerHTML = "";
    const add = (label, fn, cls = "") => addChip(d, label, fn, cls);

    if (has("perk_lob_watch")) add("WATCHLIST", () => {
      const cur = readJson(K.watch, {});
      const name = prompt("Monke name to watch:", "");
      if (!name) return;
      const code = prompt("Alert when in code (blank removes):", cur[name.toLowerCase()] || "");
      if (code && code.trim()) cur[name.toLowerCase()] = code.trim().toUpperCase();
      else delete cur[name.toLowerCase()];
      writeJson(K.watch, cur);
    });
    if (has("perk_lob_diary")) add("DIARY", () => {
      const list = readJson(K.diary, []);
      window.triggerModToast?.("LOBBY DIARY", list.slice(0, 4).map((x) => `${x.code} (${x.sec}s)`).join(" • ") || "EMPTY");
    });
    if (has("perk_lob_favs")) add("FAVS", () => {
      const list = readJson(K.favs, []);
      const next = prompt(`Favs: ${list.join(", ") || "none"}. Add code:`, "");
      if (next?.trim()) {
        list.unshift(next.trim().toUpperCase().slice(0, 12));
        writeJson(K.favs, [...new Set(list)].slice(0, 8));
      } else if (list[0]) { rememberCopy(list[0]); window.triggerModToast?.("COPIED", list[0]); }
    });
    if (has("perk_lob_scrim")) add("SCRIM CODE", () => {
      const c = "BCDFGHJKLMNPQRSTVWXZ", v = "AEIOU";
      const code = c[Math.random() * c.length | 0] + v[Math.random() * v.length | 0]
        + c[Math.random() * c.length | 0] + c[Math.random() * c.length | 0];
      rememberCopy(code);
      window.triggerModToast?.("SCRIM CODE", code);
    });
    if (has("perk_lob_notes")) add("MONKE NOTE", () => {
      const map = readJson(K.notes, {});
      const who = (prompt("Username:", "") || "").trim().toLowerCase();
      if (!who) return;
      const note = prompt(`Note for ${who}:`, map[who] || "");
      if (note !== null) { map[who] = note.slice(0, 60); writeJson(K.notes, map); }
    });
    if (has("perk_lob_quiet")) add("QUIET HRS", () => {
      const hrs = prompt("Hide room status hours (e.g. 22-7, blank off):", localStorage.getItem(K.quiet) || "");
      if (hrs !== null) localStorage.setItem(K.quiet, hrs.trim());
    });
    if (has("perk_lob_zone") || has("perk_lob_mates")) add("LOBBY SCAN", () => {
      const meRoom = window.currentPhotonTelemetry?.code || "NONE";
      const list = Array.from(window.GorillaOnlinePlayers?.values?.() || []);
      const mates = list.filter((p) => p.room === meRoom).map((p) => p.name);
      window.triggerModToast?.("IN YOUR CODE", mates.join(", ") || "NONE");
    });

    if (has("perk_aud_metro")) add("BPM", () => {
      if (metroTimer) { clearInterval(metroTimer); metroTimer = null; }
      else metroTimer = setInterval(() => beep(520, 30), 460);
      renderDrawer(d);
    }, metroTimer ? "active" : "");
    if (has("perk_aud_panic")) add(muted ? "UNMUTE" : "MUTE", () => { muted = !muted; renderDrawer(d); }, muted ? "active" : "");

    if (has("perk_drl_split")) add(splitStart ? "LAP" : "SPLIT", () => {
      if (!splitStart) { splitStart = performance.now(); window.triggerModToast?.("SPLIT", "TIMER STARTED"); }
      else {
        const sec = Number(((performance.now() - splitStart) / 1000).toFixed(2));
        splitStart = 0;
        if (has("perk_drl_pb")) {
          const pb = Number(localStorage.getItem(K.pb) || "0") || 0;
          if (!pb || sec < pb) localStorage.setItem(K.pb, String(sec));
        }
        window.triggerModToast?.("SPLIT", `${sec}S (PB ${localStorage.getItem(K.pb) || sec}S)`);
      }
      renderDrawer(d);
    }, splitStart ? "active" : "");
    if (has("perk_drl_rest")) add("REST 45S", () => {
      clearTimeout(restTimer);
      window.triggerModToast?.("REST", "SHAKE WRISTS — 45S");
      restTimer = setTimeout(() => { beep(880, 120); window.triggerModToast?.("REST DONE", "BACK IN"); }, 45000);
    });
    if (has("perk_drl_tally")) {
      const n = Number(localStorage.getItem(K.tally) || "0") || 0;
      add(`TALLY:${n}`, () => { localStorage.setItem(K.tally, String(n + 1)); renderDrawer(d); });
    }
    if (has("perk_drl_goal")) add("GOAL", () => {
      const target = Math.max(1, Number(localStorage.getItem(K.goal) || "10") || 10);
      const cur = Number(localStorage.getItem(K.tally) || "0") || 0;
      const next = prompt(`Progress ${cur}/${target}. Set new goal:`, String(target));
      if (next && Number(next) > 0) localStorage.setItem(K.goal, String(Math.round(Number(next))));
    });
    if (has("perk_drl_dice")) add("ROLL", () => window.triggerModToast?.("ROLL", `${Math.random() < 0.5 ? "HEADS" : "TAILS"} • D6=${(Math.random() * 6 | 0) + 1}`));
    if (has("perk_drl_rules")) add("RULES", () => {
      const key = (prompt("CRATE, HIDE, or COLOR?", "CRATE") || "").trim().toUpperCase();
      const inp = document.getElementById("chat-input");
      if (inp && RULES[key]) { inp.value = RULES[key]; inp.focus(); }
    });
    if (has("perk_drl_turn")) add("PICK MONKE", () => {
      const names = Array.from(window.GorillaOnlinePlayers?.values?.() || []).map((p) => p.name);
      window.triggerModToast?.("TURN PICKER", names.length ? names[Math.random() * names.length | 0] : "NO PLAYERS");
    });
    if (has("perk_drl_bracket")) add("BRACKET", () => {
      const cur = localStorage.getItem(K.bracket) || "";
      const next = prompt("Matchups (e.g. A>B, C>D):", cur);
      if (next !== null) localStorage.setItem(K.bracket, next.slice(0, 160));
    });
    if (has("perk_drl_warmup")) add("WARMUP", () => {
      const done = readJson(K.warmup, 0);
      const next = (done + 1) % 4;
      writeJson(K.warmup, next);
      window.triggerModToast?.("WARMUP", `${next}/3 (BRANCH • WALL • LUCIO)`);
    });

    if (has("perk_ui_snap")) add("SNAPSHOT", () => {
      const snaps = readJson(K.snaps, {});
      const slot = (prompt("Slot 1, 2, or 3:", "1") || "1").slice(0, 1);
      const act = (prompt("SAVE or LOAD?", "LOAD") || "").trim().toUpperCase();
      if (act === "SAVE") { snaps[slot] = readJson("gtag_shop_equipped", {}); writeJson(K.snaps, snaps); }
      else if (snaps[slot]) { writeJson("gtag_shop_equipped", snaps[slot]); window.applyEquippedShellAndHud?.(); window.renderBananaShopApp?.(); }
    });
    if (has("perk_ui_mini")) add("MINI", () => document.querySelector(".gtag-terminal")?.classList.toggle("perk-mini-shell"));
    if (has("perk_ui_opacity")) add("OPACITY", () => {
      const cur = Number(localStorage.getItem(K.opacity) || "1") || 1;
      const next = cur <= 0.65 ? 1 : Number((cur - 0.15).toFixed(2));
      localStorage.setItem(K.opacity, String(next));
      const shell = document.querySelector(".gtag-terminal");
      if (shell) shell.style.opacity = String(next);
    });
    if (has("perk_ui_boot")) add("BOOT TAB", () => {
      const tab = prompt("Default app id (e.g. chat, shop, elo):", localStorage.getItem(K.boot) || "chat");
      if (tab !== null) localStorage.setItem(K.boot, tab.trim().toLowerCase());
    });
    if (has("perk_ui_order")) add("FLIP NAV", () => {
      const nav = document.querySelector(".gtag-nav, .gtag-sidebar");
      if (nav) nav.style.flexDirection = nav.style.flexDirection === "column-reverse" ? "" : "column-reverse";
    });
    if (has("perk_not_pad")) add("PAD", () => {
      const next = prompt("Sticky scratchpad:", localStorage.getItem(K.pad) || "");
      if (next !== null) localStorage.setItem(K.pad, next.slice(0, 1000));
    });
    if (has("perk_not_gloss")) add("CALLOUTS", () => {
      const g = readJson(K.gloss, {});
      const term = (prompt("Spot name:", "") || "").trim();
      if (!term) return;
      const def = prompt(`Meaning for ${term}:`, g[term] || "");
      if (def !== null) { g[term] = def.slice(0, 80); writeJson(K.gloss, g); }
    });
    if (has("perk_not_qotd")) add("QUOTE", () => {
      const clips = readJson(K.clips, []);
      window.triggerModToast?.("CLIP", clips[Math.random() * clips.length | 0] || "CLICK A TIMESTAMP FIRST");
    });
    if (has("perk_not_sum")) add("RECAP", () => {
      const t = window.currentPhotonTelemetry || {};
      const recap = `ROOM ${t.code || "NONE"} | ELO ${window.getMyEloDisplay?.() ?? 0} | TALLY ${localStorage.getItem(K.tally) || 0}`;
      rememberCopy(recap);
      window.triggerModToast?.("COPIED RECAP", recap);
    });
    if (has("perk_not_export")) add("BACKUP", () => {
      rememberCopy(JSON.stringify({ owned: readJson("gtag_owned_items", []), pad: localStorage.getItem(K.pad) || "", favs: readJson(K.favs, []) }));
      window.triggerModToast?.("BACKUP", "JSON COPIED");
    });
    if (has("perk_not_import")) add("RESTORE", () => {
      const raw = prompt("Paste backup JSON:", "");
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.owned)) writeJson("gtag_owned_items", parsed.owned);
        if (typeof parsed.pad === "string") localStorage.setItem(K.pad, parsed.pad);
        if (Array.isArray(parsed.favs)) writeJson(K.favs, parsed.favs);
        window.renderBananaShopApp?.(); renderPerkBar();
      } catch (_) { window.triggerModToast?.("RESTORE", "INVALID JSON"); }
    });
    if (has("perk_not_clip")) add("CLIPS", () => {
      window.triggerModToast?.("CLIPBOARD", readJson(K.cliphist, []).join(" | ") || "EMPTY");
    });
    if (has("perk_not_share")) add("SHARE CODE", () => {
      const t = window.currentPhotonTelemetry || {};
      const out = `${t.code || "NONE"} // ${t.zone || "STUMP"} // ${window.getEquippedStatusActivity?.() || "ONLINE"}`;
      rememberCopy(out);
      window.triggerModToast?.("COPIED", out);
    });
    if (has("perk_not_kiosk")) add(kiosk ? "UNLOCK UI" : "KIOSK", () => {
      kiosk = !kiosk;
      document.body.classList.toggle("perk-kiosk", kiosk);
      renderDrawer(d);
    }, kiosk ? "active" : "");

    if (has("perk_eco_scratch")) add("SCRATCH", () => {
      if (localStorage.getItem(K.scratch) === today()) { window.triggerModToast?.("SCRATCHER", "1/DAY USED"); return; }
      const bn = parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0;
      if (bn < 25) { window.triggerModToast?.("SCRATCHER", "NEED 25 BN"); return; }
      const prize = [0, 20, 45, 120][Math.random() * 4 | 0];
      localStorage.setItem(K.scratch, today());
      localStorage.setItem("gtag_bananas", String(bn - 25 + prize));
      window.renderBananaShopApp?.();
      window.triggerModToast?.("SCRATCHER", `WON ${prize} BN`);
    });
    if (has("perk_eco_jar")) add("JAR +25", () => {
      const bn = parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0;
      const jar = Number(localStorage.getItem(K.jar) || "0") || 0;
      if (bn >= 25) {
        localStorage.setItem("gtag_bananas", String(bn - 25));
        localStorage.setItem(K.jar, String(jar + 25));
        window.renderBananaShopApp?.();
      }
      window.triggerModToast?.("SAVINGS JAR", `${localStorage.getItem(K.jar) || 0} BN LOCKED`);
    });
    if (has("perk_eco_rand")) add("SHUFFLE", () => {
      const owned = readJson("gtag_owned_items", []);
      const prefixes = owned.filter((id) => String(id).startsWith("prefix_"));
      if (prefixes.length) {
        const eq = readJson("gtag_shop_equipped", {});
        eq.prefix = prefixes[Math.random() * prefixes.length | 0];
        writeJson("gtag_shop_equipped", eq);
        window.renderBananaShopApp?.();
      }
    });
    if (has("perk_eco_gift")) add("BUILD", () => {
      const eq = readJson("gtag_shop_equipped", {});
      rememberCopy(`BUILD ${JSON.stringify(eq)}`);
      window.triggerModToast?.("COPIED", "LOADOUT SNIPPET");
    });
    if (has("perk_eco_spend") || has("perk_eco_mile") || has("perk_eco_wish")) add("STATS", () => {
      const owned = readJson("gtag_owned_items", []);
      const days = readJson(K.streak, []).length;
      window.triggerModToast?.("LOCKER", `${owned.length} OWNED • ${days}D STREAK`);
    });
    if (has("perk_eco_trial")) add("TRIAL 60S", () => {
      const cur = readJson(K.trial, null);
      if (cur && cur.day === today()) { window.triggerModToast?.("TRIAL", "1/DAY USED"); return; }
      const id = (prompt("Perk ID to test 60s:", "perk_chat_macros") || "").trim();
      if (!id) return;
      writeJson(K.trial, { id, day: today(), until: Date.now() + 60000 });
      renderPerkBar();
    });
    if (has("perk_eco_refund")) add("REFUND", () => {
      const week = `${new Date().getFullYear()}-W${Math.ceil(new Date().getDate() / 7)}`;
      if (localStorage.getItem(K.refund) === week) { window.triggerModToast?.("REFUND", "1/WEEK USED"); return; }
      const owned = readJson("gtag_owned_items", []);
      const id = (prompt("Owned ID to refund (40 BN):", owned[owned.length - 1] || "") || "").trim();
      if (!owned.includes(id)) return;
      writeJson("gtag_owned_items", owned.filter((x) => x !== id));
      localStorage.setItem(K.refund, week);
      const bn = parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0;
      localStorage.setItem("gtag_bananas", String(bn + 40));
      window.renderBananaShopApp?.(); renderPerkBar();
    });

    if (has("perk_toy_8ball")) add("8BALL", () => {
      const inp = document.getElementById("chat-input");
      if (inp) { inp.value = `[8BALL] ${ORACLE[Math.random() * ORACLE.length | 0]}`; inp.focus(); }
    });
    if (has("perk_toy_dare")) add("DARE", () => window.triggerModToast?.("DARE", DARES[Math.random() * DARES.length | 0]));
    if (has("perk_toy_doodle")) add("DOODLE", () => {
      const next = prompt("16-char pixel row:", localStorage.getItem(K.doodle) || "..##..##..####..");
      if (next !== null) localStorage.setItem(K.doodle, next.slice(0, 64));
    });
    if (has("perk_toy_ascii")) add("BANNER", () => {
      const code = (window.currentPhotonTelemetry?.code || "STMP").slice(0, 6);
      const inp = document.getElementById("chat-input");
      if (inp) { inp.value = `[ ${code.split("").join(" ")} ]`; inp.focus(); }
    });
    if (has("perk_toy_morse")) add("MORSE DRILL", () => {
      const code = (window.currentPhotonTelemetry?.code || "QOGF").toLowerCase();
      window.triggerModToast?.("MORSE", applyTransform(code, "morse"));
    });
    if (has("perk_toy_react")) add(reactStart ? "STOP!" : "REACT", () => {
      if (!reactStart) {
        window.triggerModToast?.("WAIT...", "CLICK AGAIN ON BEEP");
        setTimeout(() => { beep(980, 70); reactStart = performance.now(); }, 900 + Math.random() * 1400);
      } else {
        const ms = Math.round(performance.now() - reactStart);
        reactStart = 0;
        window.triggerModToast?.("REACTION", `${ms} MS`);
      }
      renderDrawer(d);
    });
    if (has("perk_toy_rhythm")) add("TAP", () => {
      const now = performance.now();
      taps = [...taps.filter((t) => now - t < 3000), now];
      if (taps.length >= 3) {
        const bpm = Math.round(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)));
        window.triggerModToast?.("RHYTHM", `${bpm} BPM`);
      }
    });
    if (has("perk_toy_preview")) add("PREVIEW", () => {
      const inp = document.getElementById("chat-input");
      const mode = localStorage.getItem(K.transform) || "off";
      window.triggerModToast?.(`FX:${mode.toUpperCase()}`, applyTransform(inp?.value || "stump check", mode));
    });
    if (has("perk_toy_notes")) add("PATCH", () => window.triggerModToast?.("GORILLA OS", "PERK BUS ACTIVE (80 UNLOCKS)"));
  }
  function installSendPipeline() {
    const orig = window.sendStumpChatInput;
    if (!orig || orig._perkWrapped) return;
    const wrapped = async function (...args) {
      const input = document.getElementById("chat-input");
      if (!input || input.disabled) return orig.apply(this, args);
      let text = (input.value || "").trim();
      if (!text) return;

      if (has("perk_chat_slash")) text = expandSlash(text);
      if (has("perk_chat_shout") && shiftHeld) text = text.toUpperCase();
      if (has("perk_chat_transform")) text = applyTransform(text, localStorage.getItem(K.transform) || "off");
      input.value = text;

      if (has("perk_chat_undo") && !bypassUndo) {
        clearTimeout(pendingTimer);
        const queued = input.value;
        input.value = "";
        localStorage.removeItem(K.draft);
        let canceled = false;
        const bar = document.getElementById("perk-chat-bar");
        if (bar) {
          bar.style.display = "flex";
          addChip(bar, "UNDO (1.5S)", () => {
            canceled = true; clearTimeout(pendingTimer);
            input.value = queued; input.focus(); renderPerkBar();
          }, "perk-undo");
        }
        pendingTimer = setTimeout(async () => {
          if (canceled) return;
          bypassUndo = true; input.value = queued;
          try { await orig.apply(this, args); } finally { bypassUndo = false; renderPerkBar(); }
        }, 1500);
        return;
      }
      localStorage.removeItem(K.draft);
      return orig.apply(this, args);
    };
    wrapped._perkWrapped = true;
    window.sendStumpChatInput = wrapped;
  }

  function pollPresenceAndTimers() {
    const players = Array.from(window.GorillaOnlinePlayers?.values?.() || []);
    const nowOnline = new Set(players.map((p) => p.name.toLowerCase()));
    if (has("perk_lob_chime")) {
      nowOnline.forEach((n) => { if (seenOnline.size && !seenOnline.has(n)) beep(784, 70); });
    }
    seenOnline = nowOnline;

    if (has("perk_lob_watch")) {
      const watch = readJson(K.watch, {});
      players.forEach((p) => {
        const want = watch[p.name.toLowerCase()];
        const key = `${p.name.toLowerCase()}@${want}`;
        if (want && p.room === want && !watchHits.has(key)) {
          watchHits.add(key);
          window.triggerModToast?.("WATCHLIST", `${p.name.toUpperCase()} IN ${want}`);
        }
      });
    }

    const curRoom = window.currentPhotonTelemetry?.code || "NONE";
    if (has("perk_lob_diary") && curRoom !== lastRoom) {
      if (lastRoom !== "NONE" && roomEnteredAt) {
        const diary = readJson(K.diary, []);
        diary.unshift({ code: lastRoom, sec: Math.round((Date.now() - roomEnteredAt) / 1000) });
        writeJson(K.diary, diary.slice(0, 20));
      }
      lastRoom = curRoom;
      roomEnteredAt = curRoom === "NONE" ? 0 : Date.now();
    }

    if (has("perk_aud_hourly") && new Date().getMinutes() === 0 && new Date().getSeconds() < 5) beep(880, 60);
    if (has("perk_lob_quiet")) {
      const m = (localStorage.getItem(K.quiet) || "").match(/^(\d{1,2})-(\d{1,2})$/);
      if (m) {
        const h = new Date().getHours(), a = Number(m[1]), b = Number(m[2]);
        const quiet = a <= b ? (h >= a && h < b) : (h >= a || h < b);
        if (quiet && window.isRoomStatusEnabled?.()) window.toggleRoomStatusSetting?.();
      }
    }
  }

  function bumpIdle() {
    const shell = document.querySelector(".gtag-terminal");
    if (!shell) return;
    shell.classList.remove("perk-idle-dim");
    shell.querySelector(".perk-saver")?.remove();
    clearTimeout(idleTimer);
    clearTimeout(saverTimer);
    if (has("perk_ui_dim")) idleTimer = setTimeout(() => shell.classList.add("perk-idle-dim"), 20000);
    if (has("perk_ui_saver")) saverTimer = setTimeout(() => {
      const badge = document.createElement("div");
      badge.className = "perk-saver";
      badge.textContent = window.currentPhotonTelemetry?.code || "STUMP";
      shell.appendChild(badge);
    }, 45000);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const input = document.getElementById("chat-input");
    const sendBtn = document.getElementById("chat-send-btn");
    const box = document.getElementById("chat-messages");

    if (input && has("perk_chat_draft") && !input.value) input.value = localStorage.getItem(K.draft) || "";
    input?.addEventListener("input", () => {
      if (has("perk_chat_draft")) localStorage.setItem(K.draft, input.value);
      if (has("perk_aud_clack")) beep(1400, 18);
    });
    sendBtn?.addEventListener("click", (ev) => { shiftHeld = Boolean(ev.shiftKey); }, true);

    document.addEventListener("click", () => {
      const now = Date.now();
      clickStreak = now - lastClickAt < 700 ? clickStreak + 1 : 0;
      lastClickAt = now;
    }, true);

    document.addEventListener("keydown", (ev) => {
      if (!ev.altKey) return;
      const k = ev.key.toLowerCase();
      if (k === "m" && has("perk_aud_panic")) { muted = !muted; window.triggerModToast?.("AUDIO", muted ? "MUTED" : "UNMUTED"); }
      if (k === "h" && has("perk_ui_boss")) document.querySelector(".gtag-terminal")?.classList.toggle("gtag-hidden");
      if (k === "k" && has("perk_ui_jump")) {
        const id = (prompt("Jump to tab id:", "chat") || "").trim().toLowerCase();
        if (id) window.toggleOverlay?.(true, id);
      }
      if (["1", "2", "3"].includes(k) && has("perk_aud_hotkeys") && document.activeElement !== input) {
        playClipSmart(["vine", "bruh", "banshee"][Number(k) - 1]);
      }
    });

    if (has("perk_eco_streak")) {
      const days = readJson(K.streak, []);
      if (!days.includes(today())) { days.push(today()); writeJson(K.streak, days.slice(-30)); }
    }
    if (has("perk_toy_boot")) window.triggerModToast?.("STUMP KERNEL", "PERK BUS ONLINE.");
    if (has("perk_lob_afk")) setTimeout(() => { if (has("perk_lob_afk")) window.triggerModToast?.("AFK", "IDLE -> TREE AFK"); }, 180000);
    if (has("perk_ui_opacity")) {
      const saved = localStorage.getItem(K.opacity);
      const shell = document.querySelector(".gtag-terminal");
      if (shell && saved) shell.style.opacity = saved;
    }

    installSendPipeline();
    renderPerkBar();
    decorateMessages();
    bumpIdle();
    setInterval(pollPresenceAndTimers, 5000);
    ["pointerdown", "keydown"].forEach((e) => document.addEventListener(e, bumpIdle, { passive: true }));
    if (box && window.MutationObserver) new MutationObserver(() => decorateMessages()).observe(box, { childList: true });
    window.addEventListener("gorilla:shopchange", () => { renderPerkBar(); decorateMessages(); bumpIdle(); });
  });
})();
