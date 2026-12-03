(function () {
  const api = window.GorillaModAPI || {
    playSound: (name) => window.playMonkeSound?.(name),
    toast: (title, msg) => window.triggerModToast?.(title, msg),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    onUnload: () => {}
  };

  const STORAGE_KEY = "gtag_options_plus_v2";
  const parentDoc = window.parent ? window.parent.document : document;

  const DEFAULTS = {
    accent: "#33ff33",
    secondary: "#ffaa00",
    opacity: 94,
    radius: 26,
    glow: 30,
    scanlines: true,
    menuKey: "Control",
    hudScale: 100,
    hideHints: false
  };

  let state = { ...DEFAULTS };
  let shiftLocked = false;
  let listeningForKey = false;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && typeof saved === "object") {
      state = { ...DEFAULTS, ...saved };
    }
  } catch (_) {}

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  let styleEl = parentDoc.getElementById("options-plus-injected-css");
  if (!styleEl) {
    styleEl = parentDoc.createElement("style");
    styleEl.id = "options-plus-injected-css";
    parentDoc.head.appendChild(styleEl);
  }

  function formatKeyLabel(k) {
    if (!k) return "CTRL";
    if (k === "Control") return "CTRL";
    if (k === " ") return "SPACE";
    return k.toUpperCase();
  }

  function applyInterfaceStyles() {
    const alpha = (state.opacity / 100).toFixed(2);
    const scale = (state.hudScale / 100).toFixed(2);

    styleEl.textContent = `
      .gtag-terminal.ios-device-shell {
        border-color: ${state.accent} !important;
        border-radius: ${state.radius}px !important;
        background: rgba(11, 17, 11, ${alpha}) !important;
        box-shadow: 0 0 ${state.glow}px ${state.accent}55, inset 0 0 24px rgba(0, 0, 0, 0.85) !important;
        color: ${state.accent} !important;
      }
      .ios-app-title, .gtag-lb-header, .chat-user {
        color: ${state.secondary} !important;
      }
      .ios-back-btn, .ios-close-btn, .gtag-btn {
        border-color: ${state.accent} !important;
        color: ${state.accent} !important;
      }
      .ios-back-btn:hover, .ios-close-btn:hover, .gtag-btn:hover, .gtag-btn.active {
        background: ${state.accent} !important;
        color: #0b110b !important;
      }
      .ios-home-indicator { background: ${state.accent} !important; }
      .crt-scanline-layer { display: ${state.scanlines ? "block" : "none"} !important; }
      #gtag-leaderboard, #gtag-stats-hud, #gtag-keystrokes, #gtag-perf-hud {
        transform: scale(${scale});
        transform-origin: top left;
        border-color: ${state.accent} !important;
      }
      #gtag-leaderboard { transform-origin: top right; }
      #gtag-keystrokes { transform-origin: bottom left; }
      #gtag-hud-hint {
        display: ${state.hideHints ? "none" : "block"} !important;
        border-color: ${state.accent} !important;
        color: ${state.accent} !important;
      }
    `;

    const panel = document.getElementById("options-plus-panel");
    const header = document.getElementById("options-header");
    if (panel) panel.style.borderColor = state.accent;
    if (header) header.style.color = state.accent;
  }

  function dispatchShiftEvent(type) {
    const target = parentDoc.getElementById("unity-canvas") || parentDoc;
    const evt = new KeyboardEvent(type, {
      key: "Shift",
      code: "ShiftLeft",
      keyCode: 16,
      which: 16,
      shiftKey: type === "keydown",
      bubbles: true,
      cancelable: true
    });
    target.dispatchEvent(evt);
    window.dispatchEvent(evt);
  }

  function setShiftLock(enabled) {
    shiftLocked = Boolean(enabled);
    if (shiftLocked) {
      dispatchShiftEvent("keydown");
    } else {
      dispatchShiftEvent("keyup");
    }
    syncControls();
  }

  const shiftMaintainTimer = api.setInterval(() => {
    if (!shiftLocked) return;
    const overlay = parentDoc.getElementById("gtag-overlay");
    if (overlay && !overlay.classList.contains("gtag-hidden")) return;
    dispatchShiftEvent("keydown");
  }, 150);
  function syncControls() {
    const panel = document.getElementById("options-plus-panel");
    if (!panel) return;

    document.getElementById("os-accent-color").value = state.accent;
    document.getElementById("os-secondary-color").value = state.secondary;

    document.getElementById("os-opacity").value = state.opacity;
    document.getElementById("val-opacity").textContent = `${state.opacity}%`;

    document.getElementById("os-radius").value = state.radius;
    document.getElementById("val-radius").textContent = `${state.radius}px`;

    document.getElementById("os-glow").value = state.glow;
    document.getElementById("val-glow").textContent = `${state.glow}px`;

    document.getElementById("os-hud-scale").value = state.hudScale;
    document.getElementById("val-hud-scale").textContent = `${state.hudScale}%`;

    const keyLabel = formatKeyLabel(state.menuKey);
    document.getElementById("header-bind-badge").textContent = `[${keyLabel}]`;
    document.getElementById("val-menu-key").textContent = keyLabel;

    const rebindBtn = document.getElementById("btn-rebind-menu");
    rebindBtn.textContent = listeningForKey ? "PRESS ANY KEY..." : "REBIND MENU KEY";
    rebindBtn.classList.toggle("active", listeningForKey);

    const shiftBtn = document.getElementById("toggle-shift-lock");
    shiftBtn.textContent = `SHIFT LOCK (HOLD SHIFT): ${shiftLocked ? "ON" : "OFF"}`;
    shiftBtn.classList.toggle("active", shiftLocked);

    document.getElementById("shift-lock-pill")?.classList.toggle("op-hidden", !shiftLocked);

    const scanBtn = document.getElementById("toggle-scanlines");
    scanBtn.textContent = `OS SCANLINES: ${state.scanlines ? "ON" : "OFF"}`;
    scanBtn.classList.toggle("active", state.scanlines);

    const hintBtn = document.getElementById("toggle-hide-hints");
    hintBtn.textContent = `HIDE BOTTOM KEY HINT: ${state.hideHints ? "ON" : "OFF"}`;
    hintBtn.classList.toggle("active", state.hideHints);
  }

  document.querySelectorAll("#options-plus-panel .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#options-plus-panel .tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll("#options-plus-panel .tab-content").forEach((c) => c.classList.add("op-hidden"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`)?.classList.remove("op-hidden");
      api.playSound("computer");
    });
  });

  document.getElementById("os-accent-color")?.addEventListener("input", (e) => {
    state.accent = e.target.value;
    applyInterfaceStyles();
    saveState();
  });

  document.getElementById("os-secondary-color")?.addEventListener("input", (e) => {
    state.secondary = e.target.value;
    applyInterfaceStyles();
    saveState();
  });

  document.getElementById("os-opacity")?.addEventListener("input", (e) => {
    state.opacity = Number(e.target.value);
    syncControls();
    applyInterfaceStyles();
    saveState();
  });

  document.getElementById("os-radius")?.addEventListener("input", (e) => {
    state.radius = Number(e.target.value);
    syncControls();
    applyInterfaceStyles();
    saveState();
  });

  document.getElementById("os-glow")?.addEventListener("input", (e) => {
    state.glow = Number(e.target.value);
    syncControls();
    applyInterfaceStyles();
    saveState();
  });

  document.getElementById("os-hud-scale")?.addEventListener("input", (e) => {
    state.hudScale = Number(e.target.value);
    syncControls();
    applyInterfaceStyles();
    saveState();
  });

  document.getElementById("toggle-scanlines")?.addEventListener("click", () => {
    state.scanlines = !state.scanlines;
    api.playSound("computer");
    syncControls();
    applyInterfaceStyles();
    saveState();
  });

  document.getElementById("toggle-shift-lock")?.addEventListener("click", () => {
    setShiftLock(!shiftLocked);
    api.playSound("computer");
    api.toast("SHIFT LOCK", shiftLocked ? "Shift key held ON." : "Shift key released.");
  });

  document.getElementById("btn-rebind-menu")?.addEventListener("click", () => {
    listeningForKey = !listeningForKey;
    api.playSound("computer");
    syncControls();
  });

  document.getElementById("toggle-hide-hints")?.addEventListener("click", () => {
    state.hideHints = !state.hideHints;
    api.playSound("computer");
    syncControls();
    applyInterfaceStyles();
    saveState();
  });

  document.querySelectorAll("#options-plus-panel .preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.dataset.preset;
      if (p === "cyber") Object.assign(state, { accent: "#00e5ff", secondary: "#ff66c4", opacity: 92, radius: 18, glow: 35, scanlines: true });
      else if (p === "crimson") Object.assign(state, { accent: "#ff4444", secondary: "#ffdd44", opacity: 96, radius: 10, glow: 40, scanlines: true });
      else if (p === "stealth") Object.assign(state, { accent: "#a8dadc", secondary: "#f1faee", opacity: 68, radius: 28, glow: 10, scanlines: false });
      else if (p === "reset") state = { ...DEFAULTS };
      api.playSound("roundstart");
      syncControls();
      applyInterfaceStyles();
      saveState();
      api.toast("OPTIONS+", `Applied ${p.toUpperCase()} theme.`);
    });
  });

  const panel = document.getElementById("options-plus-panel");

  ["mousedown", "mouseup", "click", "pointerdown", "pointerup"].forEach((evtName) => {
    panel?.addEventListener(evtName, (e) => {
      e.stopPropagation();
    });
  });

  const onKeyDown = (e) => {
    if (listeningForKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key !== "Escape") {
        state.menuKey = e.key;
        saveState();
        api.toast("KEYBOUND", `Menu toggle set to [${formatKeyLabel(e.key)}]`);
      }
      listeningForKey = false;
      syncControls();
      return;
    }

    const pressed = (e.key || "").toLowerCase();
    const bound = (state.menuKey || "Control").toLowerCase();
    const isMatch = pressed === bound || (bound === "control" && (e.code === "ControlLeft" || e.code === "ControlRight"));

    if (isMatch && !e.repeat) {
      e.preventDefault();
      panel?.classList.toggle("op-hidden");
      api.playSound("computer");
    }
  };

  document.addEventListener("keydown", onKeyDown, true);

  const header = document.getElementById("options-header");
  let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;

  header?.addEventListener("mousedown", (e) => {
    dragging = true;
    const rect = panel.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    origLeft = rect.left;
    origTop = rect.top;
    panel.style.right = "auto";
    panel.style.bottom = "auto";
    panel.style.transform = "none";
    panel.style.left = `${origLeft}px`;
    panel.style.top = `${origTop}px`;
    e.preventDefault();
  });

  const onMouseMove = (e) => {
    if (!dragging || !panel) return;
    const maxLeft = Math.max(0, window.innerWidth - panel.offsetWidth);
    const maxTop = Math.max(0, window.innerHeight - panel.offsetHeight);
    panel.style.left = `${Math.max(0, Math.min(maxLeft, origLeft + (e.clientX - startX)))}px`;
    panel.style.top = `${Math.max(0, Math.min(maxTop, origTop + (e.clientY - startY)))}px`;
  };

  const onMouseUp = () => { dragging = false; };

  window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("mouseup", onMouseUp);

  api.onUnload(() => {
    clearInterval(shiftMaintainTimer);
    if (shiftLocked) setShiftLock(false);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
    styleEl?.remove();
  });

  syncControls();
  applyInterfaceStyles();
})();
