(function initGorillaEloAndEvents() {
  "use strict";

  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";
  const ELO_EVENT = "com.gorillaos.elo";
  const EVT_EVENT = "com.gorillaos.event";
  const DEFAULT_RANKS = [
    { id: "sub_zero", name: "FROZEN MONKE", min: null, max: -1, color: "#60a5fa", badge: "[ICE]" },
    { id: "stump", name: "STUMP MONKE", min: 0, max: 49, color: "#a3e635", badge: "[STUMP]" },
    { id: "forest", name: "FOREST RUNNER", min: 50, max: 149, color: "#33ff33", badge: "[FOREST]" },
    { id: "lava", name: "LAVA MONKE", min: 150, max: 299, color: "#fb923c", badge: "[LAVA]" },
    { id: "apex", name: "APEX GORILLA", min: 300, max: null, color: "#ffe135", badge: "[APEX]" }
  ];
  const BUILTIN_SEASON = {
    id: "evt_gorilla_games_s1",
    title: "Gorilla Games Season 1",
    desc: "Climb data/rank.json in 3+ player lobbies. Event boosts positive time ELO & quest BN.",
    startTime: Date.UTC(2026, 0, 1),
    endTime: Date.UTC(2027, 0, 1),
    roomCode: "GGS1",
    eloMultiplier: 1.5,
    bnMultiplier: 1.5,
    createdBy: "STUMP-OS",
    builtin: true
  };

  let rankTiers = [...DEFAULT_RANKS];
  let cachedRoomId = "";
  let boardMap = new Map();
  let eventsMap = new Map([[BUILTIN_SEASON.id, BUILTIN_SEASON]]);
  let eloLog = [];
  let dirtyElo = false;
  let lastPushMs = 0;
  let lastGotTaggedMs = 0;

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]
    ));
  }

  function getAuth() {
    const a = window.getGorillaSessionAuth?.() || {};
    const key = (a.accountUsername || localStorage.getItem("gtag_normal_user") || "monke")
      .toLowerCase().replace(/[^a-z0-9_-]/g, "");
    return {
      server: a.server || "https://matrix.org",
      token: a.token || "",
      userKey: key || "monke",
      displayName: window.getMyGorillaName?.() || key || "MONKE"
    };
  }

  function isMod() {
    return Boolean(window.isModPortalUnlocked
      ? window.isModPortalUnlocked()
      : localStorage.getItem("gtag_mod_portal_unlocked") === "1");
  }

  function loadLocalElo() {
    const base = {
      eloExact: 0, tags: 0, taggedCount: 0, roundsPlayed: 0,
      roundTimeDelta: 0, cleanSec: 0, itSec: 0
    };
    try { return { ...base, ...(JSON.parse(localStorage.getItem("gtag_elo") || "{}") || {}) }; }
    catch (_) { return base; }
  }

  let st = loadLocalElo();
  function saveLocalElo() {
    localStorage.setItem("gtag_elo", JSON.stringify(st));
    const el = document.getElementById("hud-stat-elo");
    if (el) el.textContent = String(Math.round(st.eloExact));
  }

  function pushLog(msg) {
    const t = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    eloLog.unshift(`${t} ${msg}`);
    eloLog = eloLog.slice(0, 12);
  }

  function normalizeRanks(list) {
    if (!Array.isArray(list) || !list.length) return [...DEFAULT_RANKS];
    return list
      .filter((r) => r && r.name)
      .map((r) => ({
        id: String(r.id || r.name).toLowerCase().replace(/[^a-z0-9_-]/g, "_"),
        name: String(r.name),
        min: typeof r.min === "number" ? r.min : null,
        max: typeof r.max === "number" ? r.max : null,
        color: /^#[0-9a-fA-F]{6}$/.test(r.color || "") ? r.color : "#33ff33",
        badge: String(r.badge || "[RANK]")
      }))
      .sort((a, b) => (a.min ?? -Infinity) - (b.min ?? -Infinity));
  }
  window.loadGorillaRanks = async function () {
    try {
      const res = await fetch(`./data/rank.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) rankTiers = normalizeRanks(await res.json());
    } catch (_) {}
    return rankTiers;
  };

  window.resolveEloRank = function (eloVal) {
    const v = Math.round(Number(eloVal) || 0);
    for (const r of rankTiers) {
      const geMin = r.min === null || v >= r.min;
      const leMax = r.max === null || v <= r.max;
      if (geMin && leMax) return r;
    }
    let fallback = rankTiers[0];
    for (const r of rankTiers) {
      if (r.min !== null && v >= r.min) fallback = r;
    }
    return fallback || DEFAULT_RANKS[1];
  };

  window.getMyEloDisplay = () => Math.round(st.eloExact);

  function getActiveEvents() {
    const now = Date.now();
    return Array.from(eventsMap.values()).filter((e) => (
      !e.deleted && now >= (e.startTime || 0) && now <= (e.endTime || Infinity)
    ));
  }

  function getMultipliers() {
    let eloMult = 1, bnMult = 1;
    getActiveEvents().forEach((e) => {
      eloMult = Math.max(eloMult, Number(e.eloMultiplier) || 1);
      bnMult = Math.max(bnMult, Number(e.bnMultiplier) || 1);
    });
    return { eloMult, bnMult };
  }

  function utcDateKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    let x = seed || 123456789;
    return () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 4294967296;
    };
  }

  function randomRoomCode(rng) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 5; i++) out += chars[Math.floor(rng() * chars.length)];
    return out.endsWith("US") ? `${out.slice(0, 4)}X` : out;
  }

  function buildDailyQuests(dateKey, userKey) {
    const rng = makeRng(hashSeed(`${dateKey}:${userKey}:gorilla_games_s1`));
    const tagN = 4 + Math.floor(rng() * 7);
    const gotN = 4 + Math.floor(rng() * 7);
    const survN = (2 + Math.floor(rng() * 4)) * 60;
    const code = randomRoomCode(rng);
    const pool = [
      { id: "q_tag", type: "tag", label: `TAG ${tagN} MONKES`, target: tagN, eloBonus: 12, bnBonus: 45 },
      { id: "q_tagged", type: "tagged", label: `GET TAGGED ${gotN} TIMES`, target: gotN, eloBonus: 8, bnBonus: 35 },
      { id: "q_surv", type: "survive", label: `SURVIVE ${survN}S NOT IT`, target: survN, eloBonus: 10, bnBonus: 40 },
      { id: "q_room", type: "room", label: `JOIN CODE ${code}`, target: 1, roomTarget: code, eloBonus: 6, bnBonus: 30 }
    ];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 3).map((q) => ({ ...q, progress: 0, claimed: false }));
  }

  function getDailyQuestState() {
    const dk = utcDateKey();
    const { userKey } = getAuth();
    try {
      const cur = JSON.parse(localStorage.getItem("gtag_daily_quests") || "null");
      if (cur && cur.dateKey === dk && cur.userKey === userKey && Array.isArray(cur.quests)) {
        return cur;
      }
    } catch (_) {}
    const fresh = { dateKey: dk, userKey, quests: buildDailyQuests(dk, userKey) };
    localStorage.setItem("gtag_daily_quests", JSON.stringify(fresh));
    return fresh;
  }
  function bumpQuest(type, delta, roomCode = "") {
    const dq = getDailyQuestState();
    let changed = false;
    dq.quests.forEach((q) => {
      if (q.claimed || q.type !== type) return;
      if (type === "room") {
        if (roomCode && roomCode === q.roomTarget && q.progress < q.target) {
          q.progress = q.target;
          changed = true;
        }
        return;
      }
      const next = Math.min(q.target, (q.progress || 0) + delta);
      if (next !== q.progress) {
        q.progress = next;
        changed = true;
      }
    });
    if (changed) localStorage.setItem("gtag_daily_quests", JSON.stringify(dq));
  }

  function applyTimeDelta(rawStep) {
    const away = (rawStep > 0 && st.eloExact >= 0) || (rawStep < 0 && st.eloExact <= 0);
    const damp = away ? (1 / (1 + Math.abs(st.eloExact) / 400)) : 1;
    const mult = rawStep > 0 ? getMultipliers().eloMult : 1;
    const step = rawStep * damp * mult;
    const nextRound = Math.max(-20, Math.min(20, st.roundTimeDelta + step));
    const applied = nextRound - st.roundTimeDelta;
    if (!applied) return;
    st.roundTimeDelta = nextRound;
    st.eloExact += applied;
    dirtyElo = true;
    pushLog(`${applied >= 0 ? "+" : ""}${applied.toFixed(2)} TIME`);
  }

  function resetRoundBucket(countRound) {
    if (countRound && (st.cleanSec > 0 || st.itSec > 0)) st.roundsPlayed += 1;
    st.roundTimeDelta = 0;
    st.cleanSec = 0;
    st.itSec = 0;
    saveLocalElo();
  }

  window.addEventListener("gorilla:tagevent", (ev) => {
    const d = ev.detail || {};
    if (d.kind === "room") {
      resetRoundBucket(false);
      if (d.room && d.room !== "NONE") bumpQuest("room", 1, d.room);
      return;
    }
    if (d.kind === "round_reset") {
      resetRoundBucket(true);
      syncEloToCloud(true);
      return;
    }
    const tel = window.currentPhotonTelemetry || {};
    if (!tel.eloEligible) return;
    if (d.kind === "tagged_other") {
      st.eloExact += 12;
      st.tags += 1;
      dirtyElo = true;
      pushLog("+12 TAG");
      bumpQuest("tag", 1);
      saveLocalElo();
      syncEloToCloud(true);
    } else if (d.kind === "got_tagged") {
      if (Date.now() - lastGotTaggedMs < 3000) return;
      lastGotTaggedMs = Date.now();
      st.eloExact -= 10;
      st.taggedCount += 1;
      dirtyElo = true;
      pushLog("-10 TAGGED");
      bumpQuest("tagged", 1);
      saveLocalElo();
      syncEloToCloud(true);
    }
  });

  setInterval(() => {
    if (document.hidden) return;
    const tel = window.currentPhotonTelemetry || {};
    if (!tel.eloEligible) return;
    if (tel.isTagged) {
      st.itSec += 1;
      if (st.itSec % 30 === 0) applyTimeDelta(-1);
    } else {
      st.cleanSec += 1;
      bumpQuest("survive", 1);
      if (st.cleanSec % 30 === 0) applyTimeDelta(1);
    }
    saveLocalElo();
    if (dirtyElo && Date.now() - lastPushMs >= 20000) syncEloToCloud(false);
  }, 1000);
  async function ensureRoom() {
    if (cachedRoomId) return cachedRoomId;
    const { server, token } = getAuth();
    if (!token) return "";
    try {
      const r = await fetch(
        `${server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!r.ok) return "";
      cachedRoomId = (await r.json()).room_id || "";
      if (cachedRoomId) {
        await fetch(`${server}/_matrix/client/v3/join/${encodeURIComponent(cachedRoomId)}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: "{}"
        }).catch(() => {});
      }
    } catch (_) {}
    return cachedRoomId;
  }

  async function putState(type, key, body) {
    const { server, token } = getAuth();
    const roomId = await ensureRoom();
    if (!token || !roomId) return false;
    const url = `${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}`
      + `/state/${encodeURIComponent(type)}/${encodeURIComponent(key)}`;
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      return res.ok;
    } catch (_) { return false; }
  }

  async function syncEloToCloud(force) {
    const { token, userKey, displayName } = getAuth();
    if (!token || (!force && !dirtyElo)) return;
    dirtyElo = false;
    lastPushMs = Date.now();
    const rec = {
      userKey, displayName, elo: Math.round(st.eloExact),
      tags: st.tags, taggedCount: st.taggedCount,
      roundsPlayed: st.roundsPlayed, updatedAt: Date.now()
    };
    boardMap.set(userKey, rec);
    await putState(ELO_EVENT, `elo_${userKey}`, rec);
  }

  window.syncEloAndEvents = async function () {
    await window.loadGorillaRanks();
    const { server, token } = getAuth();
    const roomId = await ensureRoom();
    if (!token || !roomId) return;
    try {
      const res = await fetch(`${server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return;
      const evs = await res.json();
      boardMap.clear();
      eventsMap = new Map([[BUILTIN_SEASON.id, BUILTIN_SEASON]]);
      evs.forEach((ev) => {
        const c = ev.content || {};
        if (ev.type === ELO_EVENT && c.userKey) boardMap.set(c.userKey, c);
        if (ev.type === EVT_EVENT && c.id) eventsMap.set(c.id, c);
      });
    } catch (_) {}
  };

  function claimQuest(questId) {
    const dq = getDailyQuestState();
    const q = dq.quests.find((x) => x.id === questId);
    if (!q || q.claimed || (q.progress || 0) < q.target) return;
    q.claimed = true;
    localStorage.setItem("gtag_daily_quests", JSON.stringify(dq));
    const bnAdd = Math.round(q.bnBonus * getMultipliers().bnMult);
    const curBn = parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0;
    localStorage.setItem("gtag_bananas", String(curBn + bnAdd));
    st.eloExact += q.eloBonus;
    dirtyElo = true;
    pushLog(`+${q.eloBonus} QUEST`);
    saveLocalElo();
    syncEloToCloud(true);
    window.playTerminalSfx?.("open");
    window.triggerModToast?.("QUEST CLAIMED", `+${bnAdd} BN & +${q.eloBonus} ELO`);
    window.renderEventsApp?.();
  }
  window.renderEloApp = async function (skipFetch = false) {
    const root = document.getElementById("elo-app-root");
    if (!root) return;
    if (!skipFetch) await window.syncEloAndEvents();
    const { userKey, displayName } = getAuth();
    const myElo = Math.round(st.eloExact);
    boardMap.set(userKey, {
      userKey, displayName, elo: myElo,
      tags: st.tags, taggedCount: st.taggedCount, roundsPlayed: st.roundsPlayed
    });
    const myRank = window.resolveEloRank(myElo);
    const nextRank = rankTiers.find((r) => r.min !== null && r.min > myElo) || null;
    const tel = window.currentPhotonTelemetry || {};
    const rows = Array.from(boardMap.values()).sort((a, b) => (b.elo || 0) - (a.elo || 0));

    root.innerHTML = `
      <div class="gtag-panel-box" style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <span class="mc-prefix-pill" style="--pill-color:${myRank.color};">${esc(myRank.badge)}</span>
            <strong style="color:${myRank.color};font-size:8px;">${esc(myRank.name)}</strong>
          </div>
          <span style="font-size:9px;color:#fff;">${myElo} ELO</span>
        </div>
        <div style="font-size:6.5px;margin-top:6px;opacity:0.85;">
          GATE: ${tel.eloEligible ? "ACTIVE (3+)" : `PAUSED (${tel.actorCount || 1}/3)`}
          • ROUND TIME: ${st.roundTimeDelta >= 0 ? "+" : ""}${st.roundTimeDelta.toFixed(1)} / ±20
          ${nextRank ? ` • NEXT: ${esc(nextRank.name)} (${nextRank.min})` : " • TOP TIER"}
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:8px;">
        <div class="gtag-panel-box" style="margin:0;max-height:210px;overflow-y:auto;">
          <div style="font-size:7px;margin-bottom:6px;">GLOBAL ELO LEADERBOARD</div>
          ${rows.map((r, i) => {
            const rk = window.resolveEloRank(r.elo);
            return `<div class="lb-row" style="padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.08);">
              <span>#${i + 1} <span class="mc-prefix-pill" style="--pill-color:${rk.color};">${esc(rk.badge)}</span> ${esc(r.displayName || r.userKey)}</span>
              <span>${Math.round(r.elo || 0)}</span>
            </div>`;
          }).join("")}
        </div>
        <div class="gtag-panel-box" style="margin:0;max-height:210px;overflow-y:auto;">
          <div style="font-size:7px;margin-bottom:6px;">RANKS (data/rank.json)</div>
          ${rankTiers.map((r) => `<div class="lb-row" style="padding:3px 0;">
            <span style="color:${r.color};">${esc(r.badge)} ${esc(r.name)}</span>
            <span>${r.min ?? "-∞"}..${r.max ?? "+∞"}</span>
          </div>`).join("")}
          <div style="font-size:6.5px;margin-top:8px;opacity:0.8;">${eloLog.slice(0, 5).map(esc).join("<br/>")}</div>
        </div>
      </div>`;
  };

  window.renderEventsApp = async function (skipFetch = false) {
    const root = document.getElementById("events-app-root");
    if (!root) return;
    if (!skipFetch) await window.syncEloAndEvents();
    const dq = getDailyQuestState();
    const evList = Array.from(eventsMap.values()).filter((e) => !e.deleted);
    const nextUtc = Date.UTC(
      new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1
    );
    const remMin = Math.max(1, Math.floor((nextUtc - Date.now()) / 60000));

    root.innerHTML = `
      <div class="gtag-panel-box" style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-size:7px;margin-bottom:6px;">
          <span>DAILY QUEST BOARD</span>
          <span>RESETS ${Math.floor(remMin / 60)}H ${remMin % 60}M UTC</span>
        </div>
        ${dq.quests.map((q) => {
          const done = (q.progress || 0) >= q.target;
          return `<div class="lb-row" style="padding:5px 0;align-items:center;gap:6px;">
            <span>${esc(q.label)} (${q.progress || 0}/${q.target}) • +${q.bnBonus} BN +${q.eloBonus} ELO</span>
            <button class="gtag-btn ${q.claimed ? "" : "active"}" data-qclaim="${q.id}" ${q.claimed || !done ? "disabled" : ""}>
              ${q.claimed ? "CLAIMED" : done ? "CLAIM" : "ACTIVE"}
            </button>
          </div>`;
        }).join("")}
      </div>
      <div class="gtag-panel-box" style="margin-bottom:8px;">
        <div style="font-size:7px;margin-bottom:6px;">LIVE &amp; UPCOMING EVENTS</div>
        ${evList.map((e) => `<div style="padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.08);font-size:6.5px;">
          <strong style="color:#ffe135;">${esc(e.title)}</strong> • ROOM: ${esc(e.roomCode || "ANY")} • ${e.eloMultiplier || 1}x TIME ELO • ${e.bnMultiplier || 1}x QUEST BN
          <div style="opacity:0.8;margin-top:3px;">${esc(e.desc || "")}</div>
        </div>`).join("")}
      </div>
      ${isMod() ? `<div class="gtag-panel-box" style="margin:0;">
        <div style="font-size:7px;margin-bottom:6px;">MOD // ADD EVENT</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <input id="evt-new-title" type="text" placeholder="Event title" style="flex:1;min-width:120px;" />
          <input id="evt-new-code" type="text" placeholder="Room" style="width:76px;" />
          <button id="evt-create-btn" class="gtag-btn modfeat-tab-btn">PUBLISH</button>
        </div>
      </div>` : ""}`;

    root.querySelectorAll("[data-qclaim]").forEach((b) => {
      b.onclick = () => claimQuest(b.dataset.qclaim);
    });
    root.querySelector("#evt-create-btn")?.addEventListener("click", async () => {
      const title = (root.querySelector("#evt-new-title")?.value || "").trim().slice(0, 40);
      if (!title) return;
      const roomCode = (root.querySelector("#evt-new-code")?.value || "EVENT").trim().toUpperCase().slice(0, 10);
      const id = `evt_${Date.now()}`;
      const obj = {
        id, title, desc: "Moderator community event.", roomCode,
        startTime: Date.now() - 1000, endTime: Date.now() + 7 * 86400000,
        eloMultiplier: 1.5, bnMultiplier: 1.5, createdBy: getAuth().displayName
      };
      eventsMap.set(id, obj);
      await putState(EVT_EVENT, id, obj);
      window.renderEventsApp(true);
    });
  };

  document.addEventListener("DOMContentLoaded", () => {
    window.loadGorillaRanks();
    saveLocalElo();
  });
})();
