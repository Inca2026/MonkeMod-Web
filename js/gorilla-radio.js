(function initGorillaRadio() {
  "use strict";

  const REGIONAL_BACKUP = {
    FM: [
      { freq: 89.7, name: "89.7 WKSU KENT / NE OHIO NPR", url: "https://streamguys1.com" },
      { freq: 90.5, name: "90.5 WESA PITTSBURGH / OHIO VALLEY", url: "https://streamguys1.com" },
      { freq: 91.3, name: "91.3 WYSO DAYTON / OHIO PUBLIC", url: "https://streamguys1.com" },
      { freq: 94.7, name: "94.7 GROOVE SALAD US-EAST", url: "https://somafm.com" },
      { freq: 98.3, name: "98.3 DEF CON RADIO FM", url: "https://somafm.com" },
      { freq: 104.9, name: "104.9 SPACE STATION FM", url: "https://somafm.com" }
    ],
    AM: [
      { freq: 610, name: "610 AM WTVN / NPR NEWS TALK", url: "https://streamguys1.com" },
      { freq: 820, name: "820 AM WOSU COLUMBUS TALK", url: "https://streamguys1.com" },
      { freq: 1020, name: "1020 AM KDKA / WNYC NEWS", url: "https://wnyc.org" },
      { freq: 1280, name: "1280 AM CLASSIC 70s HITS", url: "https://somafm.com" }
    ]
  };

  let stations = { FM: [], AM: [] }, currentBand = "FM", currentFreq = 89.7;
  let isPowerOn = false, radioVolume = 0.75, activeStation = null, tuneDebounce = null, seekInterval = null, knobAngle = 0;
  const streamAudio = new Audio(); streamAudio.preload = "none";
  let staticCtx = null, staticGain = null, staticStarted = false;

  function ensureStaticEngine() {
    if (staticStarted) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    window.__isGorillaOsAudio = true; staticCtx = new Ctx(); window.__isGorillaOsAudio = false;
    const buf = staticCtx.createBuffer(1, staticCtx.sampleRate * 2, staticCtx.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = staticCtx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const bp = staticCtx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1400; bp.Q.value = 0.9;
    staticGain = staticCtx.createGain(); staticGain.gain.value = 0;
    noise.connect(bp); bp.connect(staticGain); staticGain.connect(staticCtx.destination); noise.start(); staticStarted = true;
  }

  function setStaticLevel(level) {
    if (!staticCtx || !staticGain) return;
    if (staticCtx.state === "suspended") staticCtx.resume().catch(() => {});
    staticGain.gain.setTargetAtTime(isPowerOn ? Math.max(0, Math.min(0.16, level * radioVolume)) : 0, staticCtx.currentTime, 0.05);
  }

  function fetchWithTimeout(url, ms = 4500) {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms);
    return fetch(url, { signal: ctrl.signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null).finally(() => clearTimeout(t));
  }

  window.scanOhioAirwaves = async function () {
    const statusEl = document.getElementById("gr-api-status");
    if (statusEl) statusEl.textContent = "SCANNING OH / PA AIRWAVES...";
    const mirrors = ["de1", "fi1", "at1"].map((s) => `https://${s}.api.radio-browser.info`);
    const path = "/json/stations/search?countrycode=US&state=Ohio&hidebroken=true&order=votes&reverse=true&limit=40";
    let rawList = [];
    for (const host of mirrors) { const res = await fetchWithTimeout(`${host}${path}`, 4000); if (Array.isArray(res) && res.length) { rawList = res; break; } }
    const fm = [], am = []; let nextFm = 88.3, nextAm = 560;
    rawList.filter((s) => /^https:\/\//i.test(s?.url_resolved || "")).forEach((st) => {
      const name = String(st.name || "OHIO RADIO").replace(/\s+/g, " ").trim().slice(0, 28).toUpperCase();
      if (am.length < 6 && /\b(am|news|talk|sports)\b/i.test(name)) { am.push({ freq: nextAm, name: `${nextAm} AM ${name}`, url: st.url_resolved }); nextAm += 140; }
      else if (fm.length < 16) { const f = Number(nextFm.toFixed(1)); fm.push({ freq: f, name: `${f} ${name}`, url: st.url_resolved }); nextFm += 1.1; }
    });
    stations.FM = fm.length ? fm : [...REGIONAL_BACKUP.FM];
    stations.AM = am.length ? am : [...REGIONAL_BACKUP.AM];
    if (statusEl) statusEl.textContent = `BAND READY (${stations.FM.length} FM / ${stations.AM.length} AM)`;
    renderPresetChips(); updateDialVisuals();
  };
  const getBandRange = () => currentBand === "FM" ? { min: 88.0, max: 108.0, step: 0.2, tolerance: 0.45 } : { min: 540, max: 1600, step: 10, tolerance: 28 };

  function findStationAtFreq(freq) {
    const { tolerance } = getBandRange(); let best = null, bestDiff = Infinity;
    for (const st of stations[currentBand]) { const d = Math.abs(st.freq - freq); if (d <= tolerance && d < bestDiff) { best = st; bestDiff = d; } }
    return best ? { station: best, clarity: Math.max(0, 1 - bestDiff / tolerance) } : null;
  }

  function updateDialVisuals() {
    const { min, max } = getBandRange(), pct = Math.max(0, Math.min(100, ((currentFreq - min) / (max - min)) * 100));
    const needle = document.getElementById("gr-dial-needle"), freqReadout = document.getElementById("gr-freq-readout");
    const stationReadout = document.getElementById("gr-station-name"), signalLed = document.getElementById("gr-stereo-led"), knob = document.getElementById("gr-tuner-knob");
    if (needle) needle.style.left = `${pct}%`;
    if (freqReadout) freqReadout.textContent = currentBand === "FM" ? `${currentFreq.toFixed(1)} MHz` : `${Math.round(currentFreq)} kHz`;
    if (knob) knob.style.transform = `rotate(${knobAngle}deg)`;
    if (!isPowerOn) { if (stationReadout) stationReadout.textContent = "RADIO POWER OFF"; signalLed?.classList.remove("locked"); return; }
    const match = findStationAtFreq(currentFreq);
    if (stationReadout) stationReadout.textContent = match ? match.station.name : "~ STATIC / SPIN KNOB ~";
    signalLed?.classList.toggle("locked", Boolean(match && match.clarity > 0.55));
  }

  function tuneToFrequency(newFreq, deltaSteps = 0, immediate = false) {
    const { min, max, step } = getBandRange(), clamped = Math.max(min, Math.min(max, Number(newFreq)));
    currentFreq = currentBand === "FM" ? Number(clamped.toFixed(1)) : Math.round(clamped / step) * step;
    knobAngle = (knobAngle + deltaSteps * 14) % 3600; updateDialVisuals();
    if (!isPowerOn) return; ensureStaticEngine();
    const match = findStationAtFreq(currentFreq);
    if (!match) { activeStation = null; streamAudio.pause(); setStaticLevel(0.75); return; }
    setStaticLevel((1 - match.clarity) * 0.55);
    streamAudio.volume = Math.max(0, Math.min(1, radioVolume * (0.55 + match.clarity * 0.45)));
    if (activeStation?.url !== match.station.url || streamAudio.paused) {
      activeStation = match.station; clearTimeout(tuneDebounce);
      const playFn = () => { streamAudio.src = match.station.url; streamAudio.play().catch(() => setStaticLevel(0.6)); };
      if (immediate) playFn(); else tuneDebounce = setTimeout(() => { if (isPowerOn && activeStation?.url === match.station.url) playFn(); }, 160);
    }
  }

  window.seekGorillaRadio = (dir = 1) => {
    const sorted = [...(stations[currentBand] || [])].sort((a, b) => a.freq - b.freq);
    if (!sorted.length) return; if (!isPowerOn) window.toggleGorillaRadioPower();
    const target = dir > 0 ? (sorted.find((s) => s.freq > currentFreq + 0.05) || sorted[0]) : ([...sorted].reverse().find((s) => s.freq < currentFreq - 0.05) || sorted[sorted.length - 1]);
    tuneToFrequency(target.freq, dir * 4, true);
  };

  window.toggleGorillaRadioPower = () => {
    isPowerOn = !isPowerOn; clearInterval(seekInterval);
    const pwrBtn = document.getElementById("gr-power-btn");
    if (pwrBtn) { pwrBtn.textContent = isPowerOn ? "PWR: ON" : "PWR: OFF"; pwrBtn.classList.toggle("active", isPowerOn); }
    document.getElementById("gr-radio-chassis")?.classList.toggle("powered-on", isPowerOn);
    if (isPowerOn) { ensureStaticEngine(); tuneToFrequency(currentFreq, 0, true); } else { activeStation = null; streamAudio.pause(); setStaticLevel(0); updateDialVisuals(); }
  };

  window.switchGorillaRadioBand = (band) => {
    currentBand = band === "AM" ? "AM" : "FM";
    document.getElementById("gr-band-fm")?.classList.toggle("active", currentBand === "FM");
    document.getElementById("gr-band-am")?.classList.toggle("active", currentBand === "AM");
    renderPresetChips(); const first = stations[currentBand][0]; tuneToFrequency(first ? first.freq : (currentBand === "FM" ? 89.7 : 820), 4, true);
  };

  window.updateGorillaRadioVolume = (val) => { radioVolume = Math.max(0, Math.min(1, Number(val) / 100)); streamAudio.volume = radioVolume; const l = document.getElementById("gr-vol-val"); if (l) l.textContent = `${Math.round(radioVolume * 100)}%`; };

  function renderPresetChips() {
    const wrap = document.getElementById("gr-preset-list"); if (!wrap) return; wrap.innerHTML = "";
    stations[currentBand].forEach((st) => {
      const btn = document.createElement("button"); btn.type = "button"; btn.className = "gr-preset-chip";
      btn.textContent = currentBand === "FM" ? st.freq.toFixed(1) : String(st.freq); btn.title = st.name;
      btn.onclick = () => { if (!isPowerOn) window.toggleGorillaRadioPower(); tuneToFrequency(st.freq, 6, true); };
      wrap.appendChild(btn);
    });
  }

  window.initGorillaRadioUI = () => { renderPresetChips(); updateDialVisuals(); };
  document.addEventListener("DOMContentLoaded", () => {
    const knob = document.getElementById("gr-tuner-knob");
    if (knob) {
      let dragging = false, lastAngle = 0;
      const getAng = (e) => { const r = knob.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, x = e.touches ? e.touches[0].clientX : e.clientX, y = e.touches ? e.touches[0].clientY : e.clientY; return Math.atan2(y - cy, x - cx) * (180 / Math.PI); };
      const start = (e) => { dragging = true; lastAngle = getAng(e); e.preventDefault(); };
      const move = (e) => { if (!dragging) return; const a = getAng(e); let d = a - lastAngle; if (d > 180) d -= 360; if (d < -180) d += 360; lastAngle = a; const { step } = getBandRange(); if (Math.abs(d / 9) >= 0.15) tuneToFrequency(currentFreq + (d / 9) * step, d / 9, false); };
      knob.addEventListener("mousedown", start); knob.addEventListener("touchstart", start, { passive: false });
      window.addEventListener("mousemove", move); window.addEventListener("touchmove", move, { passive: false });
      window.addEventListener("mouseup", () => { dragging = false; }); window.addEventListener("touchend", () => { dragging = false; });
      knob.addEventListener("wheel", (e) => { e.preventDefault(); const { step } = getBandRange(); tuneToFrequency(currentFreq + (e.deltaY < 0 ? 1 : -1) * step, e.deltaY < 0 ? 1 : -1, false); }, { passive: false });
    }
    window.initGorillaRadioUI(); window.scanOhioAirwaves();
  });
})();
