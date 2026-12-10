(function initEloAndEvents() {
  "use strict";

  const ELO_EVENT_TYPE = "com.gorillaos.elo";
  const EVENTS_EVENT_TYPE = "com.gorillaos.events";
  const DATA_ROOM_ALIAS = "#stump-network-data:matrix.org";

  const RANKS = [
    { id: "bronze", name: "BRONZE", min: 0, badge: "🥉", color: "#cd7f32" },
    { id: "silver", name: "SILVER", min: 150, badge: "🥈", color: "#cbd5e1" },
    { id: "gold", name: "GOLD", min: 350, badge: "🥇", color: "#facc15" },
    { id: "plat", name: "PLATINUM", min: 600, badge: "💠", color: "#38bdf8" },
    { id: "diamond", name: "DIAMOND", min: 950, badge: "💎", color: "#818cf8" },
    { id: "lava", name: "LAVA KING", min: 1400, badge: "🔥", color: "#f97316" },
    { id: "apex", name: "APEX MONKE", min: 2000, badge: "👑", color: "#f43f5e" }
  ];

  const DEFAULT_EVENTS = [
    {
      id: "gorilla_games_s1",
      title: "GORILLA GAMES // SEASON 1",
      desc: "Ranked 3+ player lobbies earn 1.5x ELO and double daily quest BN!",
      eloMult: 1.5,
      bnMult: 2,
      active: true,
      code: "GGS1",
      codeReward: 150
    }
  ];

  let eloState = { elo: 0, wins: 0, tags: 0, taggedCount: 0, season: "S1", updatedAt: 0 };
  let serverEvents = [...DEFAULT_EVENTS];
  let eloBoard = [];
  let cachedDataRoomId = "";

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function loadLocalElo() {
    try {
      const raw = JSON.parse(localStorage.getItem("gtag_elo_state") || "{}");
      if (raw && typeof raw === "object") eloState = { ...eloState, ...raw };
    } catch (_) {}
  }

  function saveLocalElo() {
    eloState.updatedAt = Date.now();
    localStorage.setItem("gtag_elo_state", JSON.stringify(eloState));
    window.renderEloApp?.();
  }

  function loadQuests() {
    const tk = todayKey();
    try {
      const saved = JSON.parse(localStorage.getItem("gtag_daily_quests") || "{}");
      if (saved.date === tk && Array.isArray(saved.items)) return saved;
    } catch (_) {}
    const fresh = {
      date: tk,
      redeemedCodes: [],
      items: [
        { id: "q_play", title: "LOBBY RUNNER", desc: "Spend 3 mins in a 3+ player lobby", goal: 6, progress: 0, reward: 60, claimed: false },
        { id: "q_tag", title: "LAVA HUNTER", desc: "Tag 3 monkes in a 3+ player lobby", goal: 3, progress: 0, reward: 90, claimed: false },
        { id: "q_elo", title: "RANK CLIMBER", desc: "Gain 25 ELO today", goal: 25, progress: 0, reward: 110, claimed: false }
      ]
    };
    localStorage.setItem("gtag_daily_quests", JSON.stringify(fresh));
    return fresh;
  }

  function saveQuests(q) {
    localStorage.setItem("gtag_daily_quests", JSON.stringify(q));
    window.renderEventsApp?.();
  }

  function bumpQuest(id, delta) {
    const q = loadQuests();
    const item = q.items.find((x) => x.id === id);
    if (!item || item.claimed) return;
    item.progress = Math.min(item.goal, (item.progress || 0) + delta);
    saveQuests(q);
  }

  window.resolveEloRank = function (pts) {
    const val = Number(pts) || 0;
    let cur = RANKS[0];
    for (const r of RANKS) if (val >= r.min) cur = r;
    return cur;
  };

  window.getMyEloDisplay = () => Math.max(0, Math.round(eloState.elo || 0));

  function getActiveMultipliers() {
    let eloMult = 1, bnMult = 1;
    serverEvents.filter((e) => e.active).forEach((e) => {
      eloMult = Math.max(eloMult, Number(e.eloMult) || 1);
      bnMult = Math.max(bnMult, Number(e.bnMult) || 1);
    });
    return { eloMult, bnMult };
  }

  function isLobbyEligible() {
    const t = window.currentPhotonTelemetry;
    return Boolean(t && t.code && t.code !== "NONE" && (Number(t.actorCount) || 0) >= 3);
  }

  function applyEloDelta(baseDelta, reason) {
    if (!isLobbyEligible()) return;
    const { eloMult } = getActiveMultipliers();
    const delta = baseDelta > 0 ? Math.round(baseDelta * eloMult) : Math.round(baseDelta);
    eloState.elo = Math.max(0, (Number(eloState.elo) || 0) + delta);
    saveLocalElo();
    if (delta > 0) bumpQuest("q_elo", delta);
    window.triggerModToast?.("ELO UPDATE", `${delta >= 0 ? "+" : ""}${delta} ELO (${reason})`);
    pushEloToMatrix();
  }
  setInterval(() => {
    if (!isLobbyEligible()) return;
    const t = window.currentPhotonTelemetry;
    if (t.isTagged) {
      applyEloDelta(-1, "IT PENALTY");
    } else {
      bumpQuest("q_play", 1);
      applyEloDelta(1, "SURVIVED 30S");
    }
  }, 30000);

  window.addEventListener("gorilla:tagevent", (ev) => {
    const kind = ev?.detail?.kind;
    if (!isLobbyEligible()) return;
    if (kind === "tagged_other") {
      eloState.tags = (eloState.tags || 0) + 1;
      bumpQuest("q_tag", 1);
      applyEloDelta(12, "TAGGED MONKE");
    } else if (kind === "got_tagged") {
      eloState.taggedCount = (eloState.taggedCount || 0) + 1;
      applyEloDelta(-10, "GOT TAGGED");
    }
  });

  async function ensureDataRoom(auth) {
    if (cachedDataRoomId) return cachedDataRoomId;
    const res = await fetch(`${auth.server}/_matrix/client/v3/directory/room/${encodeURIComponent(DATA_ROOM_ALIAS)}`, {
      headers: { Authorization: `Bearer ${auth.token}` }
    });
    if (!res.ok) return "";
    cachedDataRoomId = (await res.json()).room_id || "";
    return cachedDataRoomId;
  }

  async function pushEloToMatrix() {
    const auth = window.getGorillaSessionAuth?.();
    if (!auth?.token || !auth.accountUsername) return;
    const roomId = await ensureDataRoom(auth);
    if (!roomId) return;
    const key = `elo_${auth.accountUsername.toLowerCase()}`;
    const payload = {
      username: auth.accountUsername,
      displayName: auth.displayName || auth.accountUsername,
      elo: window.getMyEloDisplay(),
      tags: eloState.tags || 0,
      updatedAt: Date.now()
    };
    await fetch(`${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(ELO_EVENT_TYPE)}/${encodeURIComponent(key)}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).catch(() => {});
  }

  window.syncEloAndEvents = async function () {
    loadLocalElo();
    const auth = window.getGorillaSessionAuth?.();
    if (!auth?.token) { window.renderEloApp?.(); window.renderEventsApp?.(); return; }
    const roomId = await ensureDataRoom(auth);
    if (!roomId) return;
    try {
      const res = await fetch(`${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state`, {
        headers: { Authorization: `Bearer ${auth.token}` }
      });
      if (!res.ok) return;
      const stateEvents = await res.json();
      const rows = [];
      for (const ev of stateEvents) {
        if (ev.type === ELO_EVENT_TYPE && ev.content?.username) {
          rows.push(ev.content);
          if (ev.content.username.toLowerCase() === auth.accountUsername.toLowerCase() && (ev.content.updatedAt || 0) > (eloState.updatedAt || 0)) {
            eloState.elo = Number(ev.content.elo) || 0;
            eloState.tags = Number(ev.content.tags) || 0;
            saveLocalElo();
          }
        } else if (ev.type === EVENTS_EVENT_TYPE && ev.state_key === "active_events" && Array.isArray(ev.content?.events)) {
          serverEvents = ev.content.events;
        }
      }
      rows.sort((a, b) => (b.elo || 0) - (a.elo || 0));
      eloBoard = rows;
    } catch (_) {}
    await pushEloToMatrix();
    window.renderEloApp?.();
    window.renderEventsApp?.();
  };

  window.claimDailyQuest = function (qId) {
    const q = loadQuests();
    const item = q.items.find((x) => x.id === qId);
    if (!item || item.claimed || item.progress < item.goal) return;
    const { bnMult } = getActiveMultipliers();
    const payout = Math.round(item.reward * bnMult);
    item.claimed = true;
    saveQuests(q);
    const curBn = parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0;
    localStorage.setItem("gtag_bananas", String(curBn + payout));
    window.playTerminalSfx?.("open");
    window.triggerModToast?.("QUEST CLAIMED", `+${payout} BN (${bnMult}x EVENT)`);
    window.GorillaStorage?.pushToCloud?.();
  };

  window.redeemEventCode = function (eventId) {
    const ev = serverEvents.find((e) => e.id === eventId);
    if (!ev || !ev.code) return;
    const q = loadQuests();
    if (q.redeemedCodes.includes(ev.id)) return;
    q.redeemedCodes.push(ev.id);
    saveQuests(q);
    const curBn = parseInt(localStorage.getItem("gtag_bananas") || "0", 10) || 0;
    localStorage.setItem("gtag_bananas", String(curBn + (Number(ev.codeReward) || 100)));
    window.triggerModToast?.("EVENT REWARD", `CLAIMED +${ev.codeReward || 100} BN FOR ${ev.title}!`);
    window.GorillaStorage?.pushToCloud?.();
  };
  window.publishModEvent = async function () {
    if (!window.isModPortalUnlocked?.()) {
      window.playTerminalSfx?.("error");
      window.triggerModToast?.("MOD ONLY", "UNLOCK MOD PORTAL TO EDIT EVENTS.");
      return;
    }
    const title = (document.getElementById("evt-new-title")?.value || "").trim().toUpperCase();
    const code = (document.getElementById("evt-new-code")?.value || "").trim().toUpperCase();
    const eloMult = Math.max(1, Math.min(5, Number(document.getElementById("evt-new-emult")?.value || "1.5")));
    const bnMult = Math.max(1, Math.min(5, Number(document.getElementById("evt-new-bmult")?.value || "2")));
    if (!title) return;
    serverEvents.unshift({
      id: `evt_${Date.now()}`,
      title,
      desc: `${eloMult}x ELO & ${bnMult}x Quest BN live across all 3+ player lobbies.`,
      eloMult,
      bnMult,
      active: true,
      code: code || "EVENT",
      codeReward: 120
    });
    const auth = window.getGorillaSessionAuth?.();
    const roomId = auth?.token ? await ensureDataRoom(auth) : "";
    if (roomId) {
      await fetch(`${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(EVENTS_EVENT_TYPE)}/active_events`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ events: serverEvents })
      }).catch(() => {});
    }
    window.renderEventsApp?.();
    window.triggerModToast?.("EVENT PUBLISHED", `${title} IS NOW LIVE!`);
  };

  window.toggleModEventActive = async function (eventId) {
    if (!window.isModPortalUnlocked?.()) {
      window.playTerminalSfx?.("error");
      window.triggerModToast?.("MOD ONLY", "UNLOCK MOD PORTAL TO EDIT EVENTS.");
      return;
    }
    const ev = serverEvents.find((e) => e.id === eventId);
    if (!ev) return;
    ev.active = !ev.active;
    const auth = window.getGorillaSessionAuth?.();
    const roomId = auth?.token ? await ensureDataRoom(auth) : "";
    if (roomId) {
      await fetch(`${auth.server}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(EVENTS_EVENT_TYPE)}/active_events`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ events: serverEvents })
      }).catch(() => {});
    }
    window.renderEventsApp?.();
  };

  window.renderEloApp = function () {
    const root = document.getElementById("elo-app-root");
    if (!root) return;
    const pts = window.getMyEloDisplay();
    const rank = window.resolveEloRank(pts);
    const nextRank = RANKS.find((r) => r.min > pts);
    const t = window.currentPhotonTelemetry || {};
    const eligible = isLobbyEligible();
    const ladderHtml = (eloBoard.length ? eloBoard : [{ displayName: window.getMyGorillaName?.() || "YOU", elo: pts, tags: eloState.tags || 0 }])
      .slice(0, 15)
      .map((row, i) => {
        const rk = window.resolveEloRank(row.elo);
        return `<div class="lb-row"><span>#${i + 1} ${rk.badge} ${row.displayName || row.username}</span><span style="color:${rk.color};">${Math.round(row.elo || 0)} ELO</span></div>`;
      }).join("");
    root.innerHTML = `
      <div class="gtag-panel-box" style="border-color:${rank.color};">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span style="font-size:10px;color:${rank.color};">${rank.badge} ${rank.name}</span>
          <span style="font-size:10px;color:#fff;">${pts} ELO</span>
        </div>
        <div style="font-size:7px;color:#cbd5e1;margin-bottom:6px;">${nextRank ? `NEXT: ${nextRank.name} AT ${nextRank.min} ELO` : "MAX TIER REACHED"}</div>
        <div style="font-size:6.5px;color:${eligible ? "#34d399" : "#f87171"};">
          LOBBY GATE (3+ PLAYERS): ${eligible ? `ACTIVE (${t.actorCount} IN ${t.code})` : `INACTIVE (${t.actorCount || 0}/3 IN ${t.code || "NONE"})`}
        </div>
        <div style="font-size:6px;color:#94a3b8;margin-top:5px;">+1/30S ALIVE • -1/30S IT • +12 TAG • -10 TAGGED</div>
      </div>
      <div class="gtag-panel-box">
        <div style="font-size:7.5px;color:#facc15;margin-bottom:8px;">GLOBAL SEASON 1 LADDER</div>
        <div style="display:flex;flex-direction:column;gap:5px;max-height:155px;overflow-y:auto;">${ladderHtml}</div>
      </div>
    `;
  };

  window.renderEventsApp = function () {
    const root = document.getElementById("events-app-root");
    if (!root) return;
    const q = loadQuests();
    const { bnMult } = getActiveMultipliers();
    const isMod = Boolean(window.isModPortalUnlocked?.());
    const evHtml = serverEvents.map((ev) => {
      const claimed = q.redeemedCodes.includes(ev.id);
      return `<div class="gtag-panel-box" style="border-color:${ev.active ? "#34d399" : "#475569"};margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;">
          <span style="font-size:8px;color:#34d399;">${ev.active ? "● " : ""}${ev.title}</span>
          <div style="display:flex;gap:4px;align-items:center;">
            ${ev.active ? `<button class="gtag-btn" style="font-size:6px;padding:4px 6px;" ${claimed ? "disabled" : ""} onclick="redeemEventCode('${ev.id}')">${claimed ? "CLAIMED" : `CLAIM +${ev.codeReward || 100} BN`}</button>` : ""}
            ${isMod ? `<button class="gtag-btn modfeat-tab-btn" style="font-size:6px;padding:4px 6px;" onclick="toggleModEventActive('${ev.id}')">${ev.active ? "END" : "START"}</button>` : ""}
          </div>
        </div>
        <div style="font-size:6.5px;color:#cbd5e1;line-height:1.5;">${ev.desc}</div>
      </div>`;
    }).join("");
    const qHtml = q.items.map((item) => {
      const done = item.progress >= item.goal;
      const payout = Math.round(item.reward * bnMult);
      return `<div class="lb-row" style="align-items:center;padding:5px 0;border-bottom:1px solid rgba(255,255,255,0.08);">
        <div>
          <div style="font-size:7px;color:#fff;">${item.title} (${item.progress}/${item.goal})</div>
          <div style="font-size:6px;color:#94a3b8;">${item.desc}</div>
        </div>
        <button class="gtag-btn" style="font-size:6px;padding:4px 7px;" ${item.claimed || !done ? "disabled" : ""} onclick="claimDailyQuest('${item.id}')">${item.claimed ? "DONE" : `+${payout} BN`}</button>
      </div>`;
    }).join("");
    const modBuilder = isMod ? `
      <div class="gtag-panel-box" style="border-color:#ff4444;">
        <div style="font-size:7px;color:#ff6666;margin-bottom:6px;">MOD EVENT CREATOR</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px;">
          <input id="evt-new-title" type="text" placeholder="EVENT TITLE..." style="flex:2;min-width:120px;" />
          <input id="evt-new-code" type="text" placeholder="CODE" style="width:70px;" />
          <input id="evt-new-emult" type="number" step="0.5" min="1" max="5" value="1.5" title="ELO Mult" style="width:52px;background:#090d14;color:#fff;border:1px solid #ff4444;font-size:7px;padding:4px;" />
          <input id="evt-new-bmult" type="number" step="0.5" min="1" max="5" value="2" title="BN Mult" style="width:52px;background:#090d14;color:#fff;border:1px solid #ff4444;font-size:7px;padding:4px;" />
          <button class="gtag-btn modfeat-tab-btn" style="font-size:6.5px;" onclick="publishModEvent()">LAUNCH</button>
        </div>
      </div>` : "";
    root.innerHTML = `${evHtml}<div class="gtag-panel-box"><div style="font-size:7.5px;color:#facc15;margin-bottom:6px;">DAILY QUESTS (${bnMult}X EVENT PAYOUT)</div>${qHtml}</div>${modBuilder}`;
  };

  loadLocalElo();
})();
