(function initGorillaRadio() {
  "use strict";

  const REGIONAL_BACKUP = {
    FM: [
      { freq: 89.7, name: "89.7 WKSU KENT / NE OHIO NPR", url: "https://streamguys1.com" },
      { freq: 90.5, name: "90.5 WESA PITTSBURGH / OHIO VALLEY", url: "https://streamguys1.com" },
      { freq: 91.3, name: "91.3 WYSO DAYTON / OHIO PUBLIC", url: "https://streamguys1.com" },
      { freq: 91.7, name: "91.7 WVXU CINCINNATI PUBLIC FM", url: "https://streamguys1.com" },
      { freq: 94.7, name: "94.7 GROOVE SALAD US-EAST", url: "https://somafm.com" },
      { freq: 98.3, name: "98.3 DEF CON RADIO FM", url: "https://somafm.com" },
      { freq: 101.1, name: "101.1 WOSU COLUMBUS CLASSICAL", url: "https://streamguys1.com" },
      { freq: 104.9, name: "104.9 SPACE STATION FM", url: "https://somafm.com" }
    ],
    AM: [
      { freq: 610, name: "610 AM WTVN / NPR NEWS TALK", url: "https://streamguys1.com" },
      { freq: 820, name: "820 AM WOSU COLUMBUS TALK", url: "https://streamguys1.com" },
      { freq: 1020, name: "1020 AM KDKA / WNYC NEWS", url: "https://wnyc.org" },
      { freq: 1280, name: "1280 AM CLASSIC 70s HITS", url: "https://somafm.com" },
      { freq: 1520, name: "1520 AM LOUNGE & STANDARDS", url: "https://somafm.com" }
    ]
  };

  let stations = { FM: [], AM: [] };
  let currentBand = "FM";
  let currentFreq = 89.7;
  let isPowerOn = false;
  let radioVolume = 0.75;
  let activeStation = null;
  let tuneDebounce = null;
  let seekInterval = null;
  let knobAngle = 0;

  const streamAudio = new Audio();
  streamAudio.preload = "none";

  let staticCtx = null;
  let staticGain = null;
  let staticStarted = false;

  function ensureStaticEngine() {
    if (staticStarted) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    window.__isGorillaOsAudio = true;
    staticCtx = new Ctx();
    window.__isGorillaOsAudio = false;

    const bufferSize = staticCtx.sampleRate * 2;
    const noiseBuffer = staticCtx.createBuffer(1, bufferSize, staticCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

    const noise = staticCtx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    const bandpass = staticCtx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.value = 1400;
    bandpass.Q.value = 0.9;

    staticGain = staticCtx.createGain();
    staticGain.gain.value = 0;

    noise.connect(bandpass);
    bandpass.connect(staticGain);
    staticGain.connect(staticCtx.destination);
    noise.start();
    staticStarted = true;
  }

  function setStaticLevel(level) {
    if (!staticCtx || !staticGain) return;
    if (staticCtx.state === "suspended") staticCtx.resume().catch(() => {});
    const target = isPowerOn ? Math.max(0, Math.min(0.16, level * radioVolume)) : 0;
    staticGain.gain.setTargetAtTime(target, staticCtx.currentTime, 0.05);
  }
  function fetchWithTimeout(url, ms = 4500) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    return fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .finally(() => clearTimeout(timer));
  }

  function extractDialFrequency(name, tags) {
    const combined = `${name} ${tags}`;
    const fmMatch = combined.match(/\b(8[89]\.\d|9\d\.\d|10[0-7]\.\d)\b/);
    if (fmMatch) return { band: "FM", freq: Number(parseFloat(fmMatch[1]).toFixed(1)) };
    const amMatch = combined.match(/\b(5[4-9]0|[6-9]\d0|1[0-5]\d0|1600)\b/);
    if (amMatch && /\b(am|khz|news|talk|sports|wwva|wtam|wlw|kdka|wtvn|wkkx|wstv)\b/i.test(combined)) {
      return { band: "AM", freq: Math.round(parseInt(amMatch[1], 10) / 10) * 10 };
    }
    return null;
  }

  window.scanOhioAirwaves = async function () {
    const statusEl = document.getElementById("gr-api-status");
    if (statusEl) statusEl.textContent = "SCANNING OH / WV / PA AIRWAVES...";

    const mirrors = ["de1", "fi1", "at1"].map((sub) => "https://" + sub + ".api.radio-browser.info");
    const ohPath = "/json/stations/search?countrycode=US&state=Ohio&hidebroken=true&order=votes&reverse=true&limit=50";
    const paPath = "/json/stations/search?countrycode=US&state=Pennsylvania&hidebroken=true&order=votes&reverse=true&limit=30";

    let rawList = [];
    for (const host of mirrors) {
      const res = await Promise.all([
        fetchWithTimeout(`${host}${ohPath}`, 4000),
        fetchWithTimeout(`${host}${paPath}`, 4000)
      ]);
      rawList = [...(res[0] || []), ...(res[1] || [])];
      if (rawList.length > 0) break;
    }

    if (rawList.length === 0) {
      const targetApi = "https://" + "de1.api.radio-browser.info" + ohPath;
      const proxyUrl = "https://" + "api.allorigins.win/raw?url=" + encodeURIComponent(targetApi);
      const proxyData = await fetchWithTimeout(proxyUrl, 5000);
      if (Array.isArray(proxyData)) rawList = proxyData;
    }

    const seenUrls = new Set();
    const valid = rawList.filter((s) => {
      const u = s?.url_resolved || "";
      if (!/^https:\/\//i.test(u) || seenUrls.has(u)) return false;
      seenUrls.add(u);
      return !s.codec || /mp3|aac|ogg/i.test(s.codec);
    });

    const fmStations = [];
    const amStations = [];
    const usedFm = new Set();
    const usedAm = new Set();
    const unmapped = [];

    valid.forEach((st) => {
      const cleanName = String(st.name || "OHIO RADIO").replace(/\s+/g, " ").trim().slice(0, 30).toUpperCase();
      const tags = String(st.tags || "");
      const parsed = extractDialFrequency(cleanName, tags);
      if (parsed?.band === "FM" && !usedFm.has(parsed.freq)) {
        usedFm.add(parsed.freq);
        fmStations.push({ freq: parsed.freq, name: cleanName, url: st.url_resolved });
      } else if (parsed?.band === "AM" && !usedAm.has(parsed.freq)) {
        usedAm.add(parsed.freq);
        amStations.push({ freq: parsed.freq, name: cleanName, url: st.url_resolved });
      } else {
        const isAmStyle = /\b(am|news|talk|sports|public|country|classic|oldies)\b/i.test(`${cleanName} ${tags}`);
        unmapped.push({ name: cleanName, url: st.url_resolved, isAm: isAmStyle });
      }
    });

    let nextFm = 88.3;
    let nextAm = 560;
    unmapped.forEach((item) => {
      if ((item.isAm || amStations.length < 6) && amStations.length < 14) {
        while (usedAm.has(nextAm) && nextAm <= 1600) nextAm += 70;
        if (nextAm <= 1600) { usedAm.add(nextAm); amStations.push({ freq: nextAm, name: `${nextAm} AM ${item.name}`, url: item.url }); }
      } else if (fmStations.length < 20) {
        while (usedFm.has(Number(nextFm.toFixed(1))) && nextFm <= 107.9) nextFm += 0.8;
        if (nextFm <= 107.9) { const f = Number(nextFm.toFixed(1)); usedFm.add(f); fmStations.push({ freq: f, name: `${f} ${item.name}`, url: item.url }); }
      }
    });

    if (fmStations.length === 0) fmStations.push(...REGIONAL_BACKUP.FM);
    if (amStations.length === 0) amStations.push(...REGIONAL_BACKUP.AM);

    fmStations.sort((a, b) => a.freq - b.freq);
    amStations.sort((a, b) => a.freq - b.freq);
    stations.FM = fmStations;
    stations.AM = amStations;

    if (statusEl) {
      statusEl.textContent = valid.length > 0
        ? `LIVE OH/PA AIRWAVES (${fmStations.length} FM / ${amStations.length} AM)`
        : `OHIO VALLEY BAND (${fmStations.length} FM / ${amStations.length} AM)`;
    }

    renderPresetChips();
    const list = stations[currentBand];
    if (list.length > 0 && !findStationAtFreq(currentFreq)) {
      tuneToFrequency(list[0].freq, 3, true);
    } else {
      updateDialVisuals();
    }
  };
  function getBandRange() {
    return currentBand === "FM"
      ? { min: 88.0, max: 108.0, step: 0.2, tolerance: 0.45 }
      : { min: 540, max: 1600, step: 10, tolerance: 28 };
  }

  function findStationAtFreq(freq) {
    const { tolerance } = getBandRange();
    let best = null;
    let bestDiff = Infinity;
    for (const st of stations[currentBand]) {
      const diff = Math.abs(st.freq - freq);
      if (diff <= tolerance && diff < bestDiff) { best = st; bestDiff = diff; }
    }
    return best ? { station: best, clarity: Math.max(0, 1 - bestDiff / tolerance) } : null;
  }

  function updateDialVisuals() {
    const { min, max } = getBandRange();
    const pct = Math.max(0, Math.min(100, ((currentFreq - min) / (max - min)) * 100));
    const needle = document.getElementById("gr-dial-needle");
    const freqReadout = document.getElementById("gr-freq-readout");
    const stationReadout = document.getElementById("gr-station-name");
    const signalLed = document.getElementById("gr-stereo-led");
    const knob = document.getElementById("gr-tuner-knob");

    if (needle) needle.style.left = `${pct}%`;
    if (freqReadout) freqReadout.textContent = currentBand === "FM" ? `${currentFreq.toFixed(1)} MHz` : `${Math.round(currentFreq)} kHz`;
    if (knob) knob.style.transform = `rotate(${knobAngle}deg)`;

    const match = findStationAtFreq(currentFreq);
    if (!isPowerOn) {
      if (stationReadout) stationReadout.textContent = "RADIO POWER OFF";
      signalLed?.classList.remove("locked");
      return;
    }

    if (match) {
      if (stationReadout) stationReadout.textContent = match.station.name;
      signalLed?.classList.toggle("locked", match.clarity > 0.55);
    } else {
      if (stationReadout) stationReadout.textContent = "~ STATIC / SPIN KNOB ~";
      signalLed?.classList.remove("locked");
    }
  }

  function playStationStream(station) {
    streamAudio.src = station.url;
    streamAudio.play().catch(() => {
      const stEl = document.getElementById("gr-station-name");
      if (stEl) stEl.textContent = "OFFLINE STREAM — SPIN KNOB";
      setStaticLevel(0.6);
    });
  }

  function tuneToFrequency(newFreq, deltaSteps = 0, immediate = false) {
    const { min, max, step } = getBandRange();
    const clamped = Math.max(min, Math.min(max, Number(newFreq)));
    currentFreq = currentBand === "FM" ? Number(clamped.toFixed(1)) : Math.round(clamped / step) * step;
    knobAngle = (knobAngle + deltaSteps * 14) % 3600;
    updateDialVisuals();

    if (!isPowerOn) return;
    ensureStaticEngine();

    const match = findStationAtFreq(currentFreq);
    if (!match) {
      activeStation = null;
      streamAudio.pause();
      setStaticLevel(0.75);
      return;
    }

    setStaticLevel((1 - match.clarity) * 0.55);
    streamAudio.volume = Math.max(0, Math.min(1, radioVolume * (0.55 + match.clarity * 0.45)));

    if (activeStation?.url !== match.station.url || streamAudio.paused) {
      activeStation = match.station;
      clearTimeout(tuneDebounce);
      if (immediate) {
        playStationStream(match.station);
      } else {
        tuneDebounce = setTimeout(() => {
          if (isPowerOn && activeStation?.url === match.station.url) playStationStream(match.station);
        }, 160);
      }
    }
  }

  window.seekGorillaRadio = function (dir = 1) {
    const list = stations[currentBand];
    if (!list || list.length === 0) return;
    if (!isPowerOn) window.toggleGorillaRadioPower();

    const sorted = [...list].sort((a, b) => a.freq - b.freq);
    const target = dir > 0
      ? sorted.find((s) => s.freq > currentFreq + 0.05) || sorted[0]
      : [...sorted].reverse().find((s) => s.freq < currentFreq - 0.05) || sorted[sorted.length - 1];

    clearInterval(seekInterval);
    const { step } = getBandRange();
    seekInterval = setInterval(() => {
      const diff = target.freq - currentFreq;
      if (Math.abs(diff) <= step * 1.5) {
        clearInterval(seekInterval);
        tuneToFrequency(target.freq, dir * 2, true);
      } else {
        tuneToFrequency(currentFreq + Math.sign(diff) * step * 2, Math.sign(diff) * 2, false);
      }
    }, 30);
  };

  window.toggleGorillaRadioPower = function () {
    isPowerOn = !isPowerOn;
    clearInterval(seekInterval);
    const pwrBtn = document.getElementById("gr-power-btn");
    const face = document.getElementById("gr-radio-chassis");
    if (pwrBtn) { pwrBtn.textContent = isPowerOn ? "PWR: ON" : "PWR: OFF"; pwrBtn.classList.toggle("active", isPowerOn); }
    face?.classList.toggle("powered-on", isPowerOn);
    window.playTerminalSfx?.(isPowerOn ? "open" : "close");

    if (isPowerOn) {
      ensureStaticEngine();
      tuneToFrequency(currentFreq, 0, true);
    } else {
      activeStation = null;
      streamAudio.pause();
      setStaticLevel(0);
      updateDialVisuals();
    }
  };

  window.switchGorillaRadioBand = function (band) {
    currentBand = band === "AM" ? "AM" : "FM";
    clearInterval(seekInterval);
    document.getElementById("gr-band-fm")?.classList.toggle("active", currentBand === "FM");
    document.getElementById("gr-band-am")?.classList.toggle("active", currentBand === "AM");
    window.playTerminalSfx?.("tab");
    renderScaleTicks();
    renderPresetChips();
    const first = stations[currentBand][0];
    tuneToFrequency(first ? first.freq : (currentBand === "FM" ? 89.7 : 820), 4, true);
  };

  window.updateGorillaRadioVolume = function (val) {
    radioVolume = Math.max(0, Math.min(1, Number(val) / 100));
    streamAudio.volume = radioVolume;
    const lbl = document.getElementById("gr-vol-val");
    if (lbl) lbl.textContent = `${Math.round(radioVolume * 100)}%`;
    if (isPowerOn && !activeStation) setStaticLevel(0.75);
  };
  function renderScaleTicks() {
    const scale = document.getElementById("gr-scale-numbers");
    if (!scale) return;
    const labels = currentBand === "FM"
      ? ["88", "92", "96", "100", "104", "108 MHz"]
      : ["540", "750", "1000", "1300", "1600 kHz"];
    scale.innerHTML = labels.map((t) => `<span>${t}</span>`).join("");
  }

  function renderPresetChips() {
    const wrap = document.getElementById("gr-preset-list");
    if (!wrap) return;
    wrap.innerHTML = "";
    if (stations[currentBand].length === 0) {
      wrap.innerHTML = `<span style="font-size:6px; color:#b89058;">NO ${currentBand} STATIONS SCANNED YET</span>`;
      return;
    }
    stations[currentBand].forEach((st) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gr-preset-chip";
      btn.textContent = currentBand === "FM" ? `${st.freq.toFixed(1)}` : `${st.freq}`;
      btn.title = st.name;
      btn.onclick = () => {
        clearInterval(seekInterval);
        if (!isPowerOn) window.toggleGorillaRadioPower();
        tuneToFrequency(st.freq, 6, true);
      };
      wrap.appendChild(btn);
    });
  }

  function initRotaryTunerKnob() {
    const knob = document.getElementById("gr-tuner-knob");
    if (!knob) return;
    let dragging = false;
    let lastAngle = 0;

    function getPointerAngle(e) {
      const rect = knob.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI);
    }

    function onStart(e) {
      dragging = true;
      clearInterval(seekInterval);
      lastAngle = getPointerAngle(e);
      e.preventDefault();
    }

    function onMove(e) {
      if (!dragging) return;
      const angle = getPointerAngle(e);
      let delta = angle - lastAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      lastAngle = angle;

      const { step } = getBandRange();
      const stepsMoved = delta / 9;
      if (Math.abs(stepsMoved) >= 0.15) {
        tuneToFrequency(currentFreq + stepsMoved * step, stepsMoved, false);
      }
    }

    function onEnd() { dragging = false; }

    knob.addEventListener("mousedown", onStart);
    knob.addEventListener("touchstart", onStart, { passive: false });
    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("mouseup", onEnd);
    window.addEventListener("touchend", onEnd);

    knob.addEventListener("wheel", (e) => {
      e.preventDefault();
      clearInterval(seekInterval);
      const { step } = getBandRange();
      const dir = e.deltaY < 0 ? 1 : -1;
      tuneToFrequency(currentFreq + dir * step, dir, false);
    }, { passive: false });
  }

  window.initGorillaRadioUI = function () {
    renderScaleTicks();
    renderPresetChips();
    updateDialVisuals();
  };

  document.addEventListener("DOMContentLoaded", () => {
    initRotaryTunerKnob();
    window.initGorillaRadioUI();
    window.scanOhioAirwaves();
  });
})();
