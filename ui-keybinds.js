(function initGorillaKeybindsAndHudStudio() {
  "use strict";

  const DEFAULT_KEYBINDS = { toggle: "Tab", chat: "t", sounds: "b" };
  let keybinds = { ...DEFAULT_KEYBINDS };
  let listeningForBind = null;
  let isEditingHud = false;

  try {
    const savedBinds = localStorage.getItem("gtag_keybinds");
    if (savedBinds) keybinds = { ...DEFAULT_KEYBINDS, ...JSON.parse(savedBinds) };
  } catch (_) {}

  window.getGtagKeybinds = () => keybinds;

  function isUserSignedIn() {
    return Boolean(
      window.isMatrixConnected ||
      localStorage.getItem("gtag_mx_token") ||
      (localStorage.getItem("gtag_normal_user") && localStorage.getItem("gtag_normal_hash"))
    );
  }

  // === HUD STUDIO: POINTER DRAG & DROP BLOCKS + VARIABLES ENGINE ===
  const DEFAULT_STUDIO_PROJECT = {
    title: "MY CUSTOM HUD",
    accent: "#4cc9f0",
    liveEnabled: true,
    pos: { left: "14px", top: "95px" },
    variables: {
      speedBoost: "1.0",
      tagCount: "0",
      statusText: "READY"
    },
    blocks: [
      {
        id: "blk_1",
        type: "toggle",
        label: "NIGHT VISION",
        varName: "nightVisionOn",
        actionType: "toggle_mod",
        actionTarget: "nightvision"
      },
      {
        id: "blk_2",
        type: "slider",
        label: "FOV ZOOM",
        varName: "speedBoost",
        min: 0.7,
        max: 1.6,
        step: 0.05,
        actionType: "set_slider_mod",
        actionTarget: "fov"
      },
      {
        id: "blk_3",
        type: "var_text",
        label: "STATUS",
        varName: "statusText"
      },
      {
        id: "blk_4",
        type: "stat_bn",
        label: "BANANAS"
      }
    ]
  };

  let studioProject = loadStudioProject();
  let selectedBlockId = studioProject.blocks[0]?.id || null;
  let pendingDrag = null;
  let suppressNextPaletteClick = false;

  function loadStudioProject() {
    try {
      const raw = JSON.parse(localStorage.getItem("gtag_hud_studio") || "null");
      if (raw && typeof raw === "object" && Array.isArray(raw.blocks)) {
        return {
          title: String(raw.title || "MY CUSTOM HUD").slice(0, 22),
          accent: /^#[0-9a-fA-F]{6}$/.test(raw.accent) ? raw.accent : "#4cc9f0",
          liveEnabled: raw.liveEnabled !== false,
          pos: raw.pos && typeof raw.pos === "object" ? raw.pos : { left: "14px", top: "95px" },
          variables: raw.variables && typeof raw.variables === "object" ? { ...raw.variables } : {},
          blocks: raw.blocks
        };
      }
    } catch (_) {}
    return JSON.parse(JSON.stringify(DEFAULT_STUDIO_PROJECT));
  }
  function saveStudioProject() {
    localStorage.setItem("gtag_hud_studio", JSON.stringify(studioProject));
    renderLiveCustomHud();
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function createDefaultBlock(type) {
    const id = `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const firstVar = Object.keys(studioProject.variables)[0] || "myVar";

    switch (type) {
      case "toggle":
        return {
          id,
          type: "toggle",
          label: "CUSTOM TOGGLE",
          varName: firstVar,
          actionType: "toggle_var",
          actionTarget: "nightvision"
        };
      case "button":
        return {
          id,
          type: "button",
          label: "RUN ACTION",
          varName: firstVar,
          actionType: "inc_var",
          actionTarget: "tag"
        };
      case "slider":
        return {
          id,
          type: "slider",
          label: "CUSTOM SLIDER",
          varName: firstVar,
          min: 0,
          max: 100,
          step: 1,
          actionType: "set_var",
          actionTarget: "fov"
        };
      case "var_text":
        return { id, type: "var_text", label: "VAR VALUE", varName: firstVar };
      case "stat_bn":
        return { id, type: "stat_bn", label: "BANANA BALANCE" };
      case "stat_clock":
        return { id, type: "stat_clock", label: "LOCAL TIME" };
      default:
        return { id, type: "var_text", label: "BLOCK", varName: firstVar };
    }
  }

  function isPointInsideRect(x, y, rect, pad = 8) {
    return (
      x >= rect.left - pad &&
      x <= rect.right + pad &&
      y >= rect.top - pad &&
      y <= rect.bottom + pad
    );
  }

  function getCanvasDropIndexAtPoint(x, y) {
    const canvasEl = document.getElementById("hudstudio-drop-canvas");
    if (!canvasEl) return studioProject.blocks.length;
    const blockEls = Array.from(canvasEl.querySelectorAll(".hs-canvas-block"));
    for (let i = 0; i < blockEls.length; i++) {
      const r = blockEls[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) return i;
    }
    return blockEls.length;
  }

  function executeCustomBlockAction(block, overrideValue = null) {
    if (!block) return;

    if (block.type === "toggle") {
      if (block.actionType === "toggle_mod" && block.actionTarget && typeof window.toggleMod === "function") {
        window.toggleMod(block.actionTarget);
        if (block.varName) {
          studioProject.variables[block.varName] = window.gtagMods?.[block.actionTarget] ? "ON" : "OFF";
        }
      } else if (block.varName) {
        const cur = String(studioProject.variables[block.varName] || "OFF").toUpperCase();
        studioProject.variables[block.varName] = cur === "ON" || cur === "TRUE" || cur === "1" ? "OFF" : "ON";
      }
      saveStudioProject();
      if (!document.getElementById("tab-hudstudio")?.classList.contains("gtag-hidden")) {
        renderStudioVariables();
      }
      return;
    }

    if (block.type === "slider" && overrideValue !== null) {
      if (block.varName) {
        studioProject.variables[block.varName] = String(overrideValue);
      }
      if (block.actionType === "set_slider_mod" && block.actionTarget && typeof window.updateSliderMod === "function") {
        window.updateSliderMod(block.actionTarget, Number(overrideValue));
      }
      saveStudioProject();
      if (!document.getElementById("tab-hudstudio")?.classList.contains("gtag-hidden")) {
        renderStudioVariables();
      }
      return;
    }

    if (block.type === "button") {
      window.playTerminalSfx?.("click");
      if (block.actionType === "inc_var" && block.varName) {
        const num = parseFloat(studioProject.variables[block.varName] || "0") || 0;
        studioProject.variables[block.varName] = String(Number((num + 1).toFixed(2)));
      } else if (block.actionType === "reset_var" && block.varName) {
        studioProject.variables[block.varName] = "0";
      } else if (block.actionType === "play_sound") {
        window.playMonkeSound?.(block.actionTarget || "tag");
      } else if (block.actionType === "toggle_mod") {
        window.toggleMod?.(block.actionTarget || "nightvision");
      } else if (block.actionType === "toast") {
        window.triggerModToast?.(studioProject.title, block.actionTarget || block.label);
      }
      saveStudioProject();
      if (!document.getElementById("tab-hudstudio")?.classList.contains("gtag-hidden")) {
        renderStudioVariables();
      }
    }
  }
  // === LIVE FLOATING CUSTOM HUD RENDERER ===
  function renderLiveCustomHud() {
    const layer = document.getElementById("gtag-custom-hud-layer");
    if (!layer) return;

    if (!studioProject.liveEnabled || studioProject.blocks.length === 0) {
      layer.innerHTML = "";
      return;
    }

    const accent = studioProject.accent || "#4cc9f0";
    let card = document.getElementById("gtag-custom-hud-card");
    if (!card) {
      card = document.createElement("div");
      card.id = "gtag-custom-hud-card";
      card.className = "custom-hud-floating-card";
      layer.appendChild(card);
    }

    card.style.borderColor = accent;
    card.style.left = studioProject.pos?.left || "14px";
    card.style.top = studioProject.pos?.top || "95px";
    card.innerHTML = "";

    const header = document.createElement("div");
    header.className = "custom-hud-card-header";
    header.style.borderBottomColor = accent;
    header.style.color = accent;
    header.innerHTML = `<span>${escapeHtml(studioProject.title)}</span><span style="font-size:6px; opacity:0.8;">DRAG</span>`;
    card.appendChild(header);

    let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;
    header.onmousedown = (e) => {
      dragging = true;
      const rect = card.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      e.preventDefault();
    };
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      const nextL = `${Math.max(0, Math.min(window.innerWidth - 90, origLeft + (e.clientX - startX)))}px`;
      const nextT = `${Math.max(0, Math.min(window.innerHeight - 40, origTop + (e.clientY - startY)))}px`;
      card.style.left = nextL;
      card.style.top = nextT;
      studioProject.pos = { left: nextL, top: nextT };
    });
    window.addEventListener("mouseup", () => {
      if (!dragging) return;
      dragging = false;
      localStorage.setItem("gtag_hud_studio", JSON.stringify(studioProject));
    });

    const body = document.createElement("div");
    body.className = "custom-hud-card-body";

    studioProject.blocks.forEach((blk) => {
      const row = document.createElement("div");
      row.className = "custom-hud-row";

      if (blk.type === "toggle") {
        const isOn =
          blk.actionType === "toggle_mod"
            ? Boolean(window.gtagMods?.[blk.actionTarget])
            : ["ON", "TRUE", "1"].includes(String(studioProject.variables[blk.varName] || "").toUpperCase());

        const btn = document.createElement("button");
        btn.className = `custom-hud-btn ${isOn ? "active" : ""}`;
        btn.style.borderColor = accent;
        if (isOn) {
          btn.style.backgroundColor = accent;
          btn.style.color = "#081014";
        }
        btn.textContent = `${blk.label}: ${isOn ? "ON" : "OFF"}`;
        btn.onclick = () => executeCustomBlockAction(blk);
        row.appendChild(btn);
      } else if (blk.type === "button") {
        const btn = document.createElement("button");
        btn.className = "custom-hud-btn";
        btn.style.borderColor = accent;
        btn.textContent = blk.label;
        btn.onclick = () => executeCustomBlockAction(blk);
        row.appendChild(btn);
      } else if (blk.type === "slider") {
        const curVal =
          blk.actionType === "set_slider_mod" && window.gtagMods?.[blk.actionTarget] !== undefined
            ? window.gtagMods[blk.actionTarget]
            : studioProject.variables[blk.varName] ?? blk.min ?? 0;

        const top = document.createElement("div");
        top.className = "custom-hud-slider-top";
        top.innerHTML = `<span>${escapeHtml(blk.label)}</span><span style="color:${accent};">${escapeHtml(curVal)}</span>`;

        const input = document.createElement("input");
        input.type = "range";
        input.min = blk.min ?? 0;
        input.max = blk.max ?? 100;
        input.step = blk.step ?? 1;
        input.value = curVal;
        input.style.accentColor = accent;
        input.oninput = (e) => {
          top.lastChild.textContent = e.target.value;
          executeCustomBlockAction(blk, e.target.value);
        };

        row.appendChild(top);
        row.appendChild(input);
      } else if (blk.type === "var_text") {
        const val = blk.varName in studioProject.variables ? studioProject.variables[blk.varName] : "—";
        row.className = "custom-hud-stat-row";
        row.innerHTML = `<span>${escapeHtml(blk.label)}:</span><span style="color:${accent};">${escapeHtml(val)}</span>`;
      } else if (blk.type === "stat_bn") {
        const bn = localStorage.getItem("gtag_bananas") || "0";
        row.className = "custom-hud-stat-row";
        row.innerHTML = `<span>${escapeHtml(blk.label)}:</span><span style="color:#ffe135;">${escapeHtml(bn)} BN</span>`;
      } else if (blk.type === "stat_clock") {
        const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        row.className = "custom-hud-stat-row";
        row.innerHTML = `<span>${escapeHtml(blk.label)}:</span><span style="color:${accent};">${nowStr}</span>`;
      }

      body.appendChild(row);
    });

    card.appendChild(body);
  }
  function renderStudioVariables() {
    const listEl = document.getElementById("hudstudio-var-list");
    if (!listEl) return;
    listEl.innerHTML = "";

    const entries = Object.entries(studioProject.variables);
    if (entries.length === 0) {
      listEl.innerHTML = `<div style="font-size:6px; color:#778899;">NO VARIABLES YET</div>`;
      return;
    }

    entries.forEach(([k, v]) => {
      const chip = document.createElement("div");
      chip.className = "hs-var-chip";
      chip.innerHTML = `<span>$${escapeHtml(k)} = ${escapeHtml(v)}</span>`;
      const del = document.createElement("button");
      del.textContent = "×";
      del.title = "Delete Variable";
      del.onclick = () => {
        delete studioProject.variables[k];
        saveStudioProject();
        renderStudioVariables();
        renderStudioInspector();
      };
      chip.appendChild(del);
      listEl.appendChild(chip);
    });
  }

  function renderStudioCanvas() {
    const canvasEl = document.getElementById("hudstudio-drop-canvas");
    if (!canvasEl) return;
    canvasEl.innerHTML = "";

    if (studioProject.blocks.length === 0) {
      canvasEl.innerHTML = `<div class="hs-canvas-empty">DRAG BLOCKS HERE OR CLICK + ON THE LEFT TO BUILD YOUR HUD MENU</div>`;
      return;
    }

    studioProject.blocks.forEach((blk, idx) => {
      const item = document.createElement("div");
      item.className = `hs-canvas-block ${blk.id === selectedBlockId ? "selected" : ""}`;
      item.dataset.blockIndex = String(idx);

      const badgeMap = {
        toggle: "TOGGLE",
        button: "BUTTON",
        slider: "SLIDER",
        var_text: "VAR",
        stat_bn: "BANANAS",
        stat_clock: "CLOCK"
      };

      const meta = blk.varName ? `$${blk.varName}` : badgeMap[blk.type] || blk.type.toUpperCase();
      item.innerHTML = `
        <div class="hs-block-info">
          <span class="hs-block-badge">${badgeMap[blk.type] || "BLOCK"}</span>
          <span class="hs-block-title">${escapeHtml(blk.label)}</span>
          <span class="hs-block-meta">${escapeHtml(meta)}</span>
        </div>
      `;

      const controls = document.createElement("div");
      controls.className = "hs-block-actions";

      const delBtn = document.createElement("button");
      delBtn.textContent = "✕";
      delBtn.title = "Remove Block";
      delBtn.onclick = (e) => {
        e.stopPropagation();
        studioProject.blocks.splice(idx, 1);
        if (selectedBlockId === blk.id) {
          selectedBlockId = studioProject.blocks[0]?.id || null;
        }
        saveStudioProject();
        renderStudioCanvas();
        renderStudioInspector();
      };
      controls.appendChild(delBtn);
      item.appendChild(controls);

      item.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || e.target.closest("button")) return;
        e.preventDefault();
        pendingDrag = {
          source: "canvas",
          fromIndex: idx,
          blockId: blk.id,
          label: blk.label,
          startX: e.clientX,
          startY: e.clientY,
          active: false,
          ghostEl: null
        };
      });

      canvasEl.appendChild(item);
    });
  }
  function renderStudioInspector() {
    const panel = document.getElementById("hudstudio-prop-inspector");
    if (!panel) return;

    const blk = studioProject.blocks.find((b) => b.id === selectedBlockId);
    if (!blk) {
      panel.innerHTML = `<div style="font-size:6.5px; color:#88a8b8; line-height:1.5;">SELECT A BLOCK IN THE CANVAS TO EDIT ITS LABEL, VARIABLE, OR ACTION.</div>`;
      return;
    }

    const varNames = Object.keys(studioProject.variables);
    const varOptions = varNames
      .map((v) => `<option value="${escapeHtml(v)}" ${blk.varName === v ? "selected" : ""}>$${escapeHtml(v)}</option>`)
      .join("");

    let html = `
      <label class="hs-prop-label">BLOCK LABEL</label>
      <input id="hs-prop-label-in" class="hs-prop-input" type="text" maxlength="20" value="${escapeHtml(blk.label)}" />
    `;

    if (["toggle", "button", "slider", "var_text"].includes(blk.type)) {
      html += `
        <label class="hs-prop-label">BOUND VARIABLE</label>
        <select id="hs-prop-var-sel" class="hs-prop-select">
          <option value="">(NONE)</option>
          ${varOptions}
        </select>
      `;
    }

    if (blk.type === "toggle") {
      html += `
        <label class="hs-prop-label">ON CLICK ACTION</label>
        <select id="hs-prop-act-sel" class="hs-prop-select">
          <option value="toggle_var" ${blk.actionType === "toggle_var" ? "selected" : ""}>FLIP VARIABLE (ON/OFF)</option>
          <option value="toggle_mod" ${blk.actionType === "toggle_mod" ? "selected" : ""}>TOGGLE GAME MOD</option>
        </select>
        <label class="hs-prop-label">MOD KEY (IF MOD)</label>
        <input id="hs-prop-target-in" class="hs-prop-input" type="text" value="${escapeHtml(blk.actionTarget || "nightvision")}" placeholder="nightvision, crt, rainbow..." />
      `;
    } else if (blk.type === "button") {
      html += `
        <label class="hs-prop-label">BUTTON ACTION</label>
        <select id="hs-prop-act-sel" class="hs-prop-select">
          <option value="inc_var" ${blk.actionType === "inc_var" ? "selected" : ""}>VARIABLE +1</option>
          <option value="reset_var" ${blk.actionType === "reset_var" ? "selected" : ""}>RESET VARIABLE TO 0</option>
          <option value="play_sound" ${blk.actionType === "play_sound" ? "selected" : ""}>PLAY SOUNDBOARD SFX</option>
          <option value="toggle_mod" ${blk.actionType === "toggle_mod" ? "selected" : ""}>TOGGLE GAME MOD</option>
          <option value="toast" ${blk.actionType === "toast" ? "selected" : ""}>SHOW TOAST ALERT</option>
        </select>
        <label class="hs-prop-label">ACTION PARAM</label>
        <input id="hs-prop-target-in" class="hs-prop-input" type="text" value="${escapeHtml(blk.actionTarget || "tag")}" placeholder="tag, win, nightvision..." />
      `;
    } else if (blk.type === "slider") {
      html += `
        <label class="hs-prop-label">SLIDER TARGET</label>
        <select id="hs-prop-act-sel" class="hs-prop-select">
          <option value="set_var" ${blk.actionType === "set_var" ? "selected" : ""}>UPDATE VARIABLE</option>
          <option value="set_slider_mod" ${blk.actionType === "set_slider_mod" ? "selected" : ""}>CONTROL MOD SLIDER</option>
        </select>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:4px; margin-top:4px;">
          <div><label class="hs-prop-label">MIN</label><input id="hs-prop-min" class="hs-prop-input" type="number" step="any" value="${blk.min ?? 0}" /></div>
          <div><label class="hs-prop-label">MAX</label><input id="hs-prop-max" class="hs-prop-input" type="number" step="any" value="${blk.max ?? 100}" /></div>
          <div><label class="hs-prop-label">STEP</label><input id="hs-prop-step" class="hs-prop-input" type="number" step="any" value="${blk.step ?? 1}" /></div>
        </div>
        <label class="hs-prop-label">MOD SLIDER (fov/contrast/bright)</label>
        <input id="hs-prop-target-in" class="hs-prop-input" type="text" value="${escapeHtml(blk.actionTarget || "fov")}" />
      `;
    }

    panel.innerHTML = html;

    panel.querySelector("#hs-prop-label-in")?.addEventListener("input", (e) => {
      blk.label = e.target.value || "BLOCK";
      saveStudioProject();
      renderStudioCanvas();
    });
    panel.querySelector("#hs-prop-var-sel")?.addEventListener("change", (e) => {
      blk.varName = e.target.value;
      saveStudioProject();
      renderStudioCanvas();
    });
    panel.querySelector("#hs-prop-act-sel")?.addEventListener("change", (e) => {
      blk.actionType = e.target.value;
      saveStudioProject();
    });
    panel.querySelector("#hs-prop-target-in")?.addEventListener("input", (e) => {
      blk.actionTarget = e.target.value.trim();
      saveStudioProject();
    });
    panel.querySelector("#hs-prop-min")?.addEventListener("change", (e) => {
      blk.min = Number(e.target.value);
      saveStudioProject();
    });
    panel.querySelector("#hs-prop-max")?.addEventListener("change", (e) => {
      blk.max = Number(e.target.value);
      saveStudioProject();
    });
    panel.querySelector("#hs-prop-step")?.addEventListener("change", (e) => {
      blk.step = Number(e.target.value) || 1;
      saveStudioProject();
    });
  }
  window.renderHudStudioWorkspace = function () {
    studioProject = loadStudioProject();
    if (!studioProject.blocks.some((b) => b.id === selectedBlockId)) {
      selectedBlockId = studioProject.blocks[0]?.id || null;
    }

    const nameIn = document.getElementById("hudstudio-menu-name");
    if (nameIn) nameIn.value = studioProject.title;

    const colorIn = document.getElementById("hudstudio-accent-color");
    if (colorIn) colorIn.value = studioProject.accent;

    const liveBtn = document.getElementById("hudstudio-live-toggle");
    if (liveBtn) {
      liveBtn.textContent = `HUD: ${studioProject.liveEnabled ? "ON" : "OFF"}`;
      liveBtn.classList.toggle("active", studioProject.liveEnabled);
    }

    renderStudioVariables();
    renderStudioCanvas();
    renderStudioInspector();
    renderLiveCustomHud();
  };

  window.addHudStudioBlock = function (type, insertAtIndex = null) {
    if (suppressNextPaletteClick) {
      suppressNextPaletteClick = false;
      return;
    }
    const newBlk = createDefaultBlock(type);
    if (typeof insertAtIndex === "number" && insertAtIndex >= 0 && insertAtIndex <= studioProject.blocks.length) {
      studioProject.blocks.splice(insertAtIndex, 0, newBlk);
    } else {
      studioProject.blocks.push(newBlk);
    }
    selectedBlockId = newBlk.id;
    window.playTerminalSfx?.("click");
    saveStudioProject();
    renderStudioCanvas();
    renderStudioInspector();
  };

  window.createHudStudioVariable = function () {
    const nameEl = document.getElementById("hs-new-var-name");
    const valEl = document.getElementById("hs-new-var-val");
    const cleanName = (nameEl?.value || "").trim().replace(/[^a-zA-Z0-9_]/g, "").slice(0, 12);
    if (!cleanName) {
      window.triggerModToast?.("HUD STUDIO", "ENTER A VALID VARIABLE NAME.");
      return;
    }
    studioProject.variables[cleanName] = (valEl?.value || "0").trim().slice(0, 16);
    if (nameEl) nameEl.value = "";
    if (valEl) valEl.value = "";
    window.playTerminalSfx?.("click");
    saveStudioProject();
    renderStudioVariables();
    renderStudioInspector();
  };

  window.clearHudStudioCanvas = function () {
    studioProject.blocks = [];
    selectedBlockId = null;
    window.playTerminalSfx?.("close");
    saveStudioProject();
    renderStudioCanvas();
    renderStudioInspector();
  };

  window.toggleHudStudioLiveMenu = function () {
    studioProject.liveEnabled = !studioProject.liveEnabled;
    window.playTerminalSfx?.("click");
    saveStudioProject();
    window.renderHudStudioWorkspace();
  };

  window.downloadHudStudioMenu = function () {
    const payload = {
      gorillaHudStudioVersion: "2.6",
      type: "hud_menu",
      author: window.getMyGorillaName?.() || "MONKE",
      ...studioProject
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (studioProject.title || "custom-hud").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.href = url;
    a.download = `${slug}.hud.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    window.playTerminalSfx?.("open");
    window.triggerModToast?.("HUD DOWNLOADED", `SAVED ${slug}.hud.json!`);
  };

  window.shareHudStudioMenuToChat = async function () {
    const compact = {
      title: studioProject.title,
      accent: studioProject.accent,
      variables: studioProject.variables,
      blocks: studioProject.blocks
    };
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(compact))));
    if (typeof window.sendSharedHudMenuPacket === "function") {
      const ok = await window.sendSharedHudMenuPacket(studioProject.title, encoded);
      if (ok) {
        window.playTerminalSfx?.("open");
        window.triggerModToast?.("HUD SHARED", `SHARED "${studioProject.title}" IN MONKECORD!`);
        window.openGorillaApp?.("chat");
        return;
      }
    }
    window.triggerModToast?.("SHARE FAILED", "SIGN IN TO MONKECORD FIRST TO SHARE HUDS.");
  };

  window.importSharedHudMenu = function (encodedOrObj) {
    try {
      const parsed =
        typeof encodedOrObj === "string"
          ? JSON.parse(decodeURIComponent(escape(atob(encodedOrObj))))
          : encodedOrObj;

      if (!parsed || !Array.isArray(parsed.blocks)) return false;

      studioProject = {
        title: String(parsed.title || "SHARED HUD").slice(0, 22),
        accent: /^#[0-9a-fA-F]{6}$/.test(parsed.accent) ? parsed.accent : "#4cc9f0",
        liveEnabled: true,
        pos: studioProject.pos || { left: "14px", top: "95px" },
        variables: parsed.variables && typeof parsed.variables === "object" ? { ...parsed.variables } : {},
        blocks: parsed.blocks
      };
      selectedBlockId = studioProject.blocks[0]?.id || null;
      saveStudioProject();
      window.renderHudStudioWorkspace();
      window.triggerModToast?.("HUD INSTALLED", `LOADED "${studioProject.title}" INTO HUD STUDIO!`);
      return true;
    } catch (_) {
      window.triggerModToast?.("IMPORT ERROR", "INVALID SHARED HUD DATA.");
      return false;
    }
  };
  window.applyHudStudioSettings = function () { studioProject = loadStudioProject(); renderLiveCustomHud(); };
  window.syncHudStudioUI = function () { window.renderHudStudioWorkspace(); };

  function bindHudStudioDragAndInputs() {
    document.getElementById("tab-hudstudio")?.addEventListener("dragstart", (e) => e.preventDefault());
    document.querySelectorAll(".hs-palette-block").forEach((el) => {
      el.removeAttribute("draggable");
      el.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        pendingDrag = { source: "palette", blockType: el.dataset.blockType || "toggle", label: el.textContent.trim(), startX: e.clientX, startY: e.clientY, active: false, ghostEl: null };
      });
    });

    window.addEventListener("mousemove", (e) => {
      if (!pendingDrag) return;
      if (!pendingDrag.active && Math.hypot(e.clientX - pendingDrag.startX, e.clientY - pendingDrag.startY) > 5) {
        pendingDrag.active = true;
        const ghost = document.createElement("div");
        ghost.className = "hs-drag-ghost";
        ghost.textContent = pendingDrag.label;
        document.body.appendChild(ghost);
        pendingDrag.ghostEl = ghost;
      }
      if (!pendingDrag.active) return;
      if (pendingDrag.ghostEl) { pendingDrag.ghostEl.style.left = `${e.clientX + 12}px`; pendingDrag.ghostEl.style.top = `${e.clientY + 12}px`; }
      const dropCanvas = document.getElementById("hudstudio-drop-canvas");
      if (dropCanvas) {
        const overCanvas = isPointInsideRect(e.clientX, e.clientY, dropCanvas.getBoundingClientRect(), 10);
        dropCanvas.classList.toggle("drag-over", overCanvas);
        const blocks = Array.from(dropCanvas.querySelectorAll(".hs-canvas-block"));
        blocks.forEach((b) => b.classList.remove("drop-target-hover"));
        if (overCanvas && blocks.length > 0) { const idx = getCanvasDropIndexAtPoint(e.clientX, e.clientY); if (blocks[idx]) blocks[idx].classList.add("drop-target-hover"); }
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (!pendingDrag) return;
      const drag = pendingDrag; pendingDrag = null; drag.ghostEl?.remove();
      const dropCanvas = document.getElementById("hudstudio-drop-canvas");
      dropCanvas?.classList.remove("drag-over");
      dropCanvas?.querySelectorAll(".hs-canvas-block").forEach((b) => b.classList.remove("drop-target-hover"));
      if (drag.source === "palette" && drag.active) {
        suppressNextPaletteClick = true; setTimeout(() => { suppressNextPaletteClick = false; }, 80);
        if (dropCanvas && isPointInsideRect(e.clientX, e.clientY, dropCanvas.getBoundingClientRect(), 12)) {
          suppressNextPaletteClick = false; window.addHudStudioBlock(drag.blockType, getCanvasDropIndexAtPoint(e.clientX, e.clientY));
        }
      } else if (drag.source === "canvas") {
        if (!drag.active) { selectedBlockId = drag.blockId; renderStudioCanvas(); renderStudioInspector(); return; }
        if (dropCanvas && isPointInsideRect(e.clientX, e.clientY, dropCanvas.getBoundingClientRect(), 12)) {
          let toIdx = getCanvasDropIndexAtPoint(e.clientX, e.clientY); if (toIdx > drag.fromIndex) toIdx -= 1;
          if (toIdx !== drag.fromIndex && toIdx >= 0 && toIdx < studioProject.blocks.length) {
            const [moved] = studioProject.blocks.splice(drag.fromIndex, 1); studioProject.blocks.splice(toIdx, 0, moved); saveStudioProject(); renderStudioCanvas();
          }
        }
      }
    });

    document.getElementById("hudstudio-menu-name")?.addEventListener("input", (e) => { studioProject.title = (e.target.value || "MY CUSTOM HUD").slice(0, 22); saveStudioProject(); });
    document.getElementById("hudstudio-accent-color")?.addEventListener("input", (e) => { studioProject.accent = e.target.value || "#4cc9f0"; saveStudioProject(); });
  }

  setInterval(() => { if (studioProject.liveEnabled && studioProject.blocks.some((b) => b.type === "stat_clock" || b.type === "stat_bn")) renderLiveCustomHud(); }, 1000);

  function updateKeybindUI() {
    ["toggle", "chat", "sounds"].forEach((action) => {
      const btn = document.getElementById(`bind-btn-${action}`);
      if (btn) { btn.textContent = listeningForBind === action ? "PRESS ANY KEY..." : `[${keybinds[action].toUpperCase()}]`; btn.classList.toggle("active", listeningForBind === action); }
    });
    const hintEl = document.getElementById("gtag-hud-hint");
    if (hintEl) hintEl.textContent = `[${keybinds.toggle.toUpperCase()}] HOME | [${keybinds.chat.toUpperCase()}] MONKECORD | [${keybinds.sounds.toUpperCase()}] SFX`;
    if (typeof syncModUI === "function") syncModUI();
  }

  window.startRebind = function (action) { listeningForBind = action; window.playTerminalSfx?.("click"); updateKeybindUI(); };
  window.resetKeybinds = function () { keybinds = { ...DEFAULT_KEYBINDS }; listeningForBind = null; localStorage.removeItem("gtag_keybinds"); updateKeybindUI(); window.triggerModToast?.("KEYBINDS RESET", "RESTORED [TAB], [T], AND [B]."); };

  const DRAGGABLE_IDS = ["gtag-keystrokes", "gtag-leaderboard", "gtag-hud-hint", "gtag-stats-hud"];
  function initDraggableModules() {
    try {
      const saved = JSON.parse(localStorage.getItem("gtag_hud_positions") || "{}");
      DRAGGABLE_IDS.forEach((id) => {
        const el = document.getElementById(id), pos = saved[id];
        if (el && pos && pos.left && pos.top && pos.left !== "auto" && pos.top !== "auto") { el.style.left = pos.left; el.style.top = pos.top; el.style.right = "auto"; el.style.bottom = "auto"; }
      });
    } catch (_) {}
    DRAGGABLE_IDS.forEach((id) => {
      const el = document.getElementById(id); if (!el) return;
      let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;
      el.addEventListener("mousedown", (e) => {
        if (!isEditingHud) return; dragging = true; const rect = el.getBoundingClientRect(); startX = e.clientX; startY = e.clientY; origLeft = rect.left; origTop = rect.top;
        el.style.left = `${origLeft}px`; el.style.top = `${origTop}px`; el.style.right = "auto"; el.style.bottom = "auto"; e.preventDefault();
      });
      window.addEventListener("mousemove", (e) => { if (dragging) { el.style.left = `${Math.max(0, Math.min(window.innerWidth - 60, origLeft + (e.clientX - startX)))}px`; el.style.top = `${Math.max(0, Math.min(window.innerHeight - 30, origTop + (e.clientY - startY)))}px`; } });
      window.addEventListener("mouseup", () => { if (dragging) { dragging = false; const saved = JSON.parse(localStorage.getItem("gtag_hud_positions") || "{}"); saved[id] = { left: el.style.left, top: el.style.top }; localStorage.setItem("gtag_hud_positions", JSON.stringify(saved)); } });
    });
  }
  window.toggleHudEditMode = function (forceState = null) {
    const overlay = document.getElementById("gtag-overlay");
    isEditingHud = forceState !== null ? forceState : !isEditingHud;
    document.getElementById("gtag-hud-edit-banner")?.classList.toggle("gtag-hidden", !isEditingHud);
    if (isEditingHud) {
      overlay?.classList.add("gtag-hidden"); if (document.pointerLockElement) document.exitPointerLock();
      DRAGGABLE_IDS.forEach((id) => { const el = document.getElementById(id); if (el) { el.dataset.wasHidden = el.classList.contains("gtag-hidden") ? "1" : "0"; el.classList.remove("gtag-hidden"); el.classList.add("hud-draggable-active"); } });
    } else {
      DRAGGABLE_IDS.forEach((id) => { const el = document.getElementById(id); if (el) { el.classList.remove("hud-draggable-active"); if (el.dataset.wasHidden === "1") el.classList.add("gtag-hidden"); } });
      overlay?.classList.remove("gtag-hidden");
    }
    const toggleBtn = document.getElementById("btn-edit-hud");
    if (toggleBtn) toggleBtn.textContent = isEditingHud ? "DONE MOVING HUD" : "MOVE HUD";
  };

  window.resetHudPositions = function () {
    localStorage.removeItem("gtag_hud_positions");
    DRAGGABLE_IDS.forEach((id) => { const el = document.getElementById(id); if (el) { el.style.left = ""; el.style.top = ""; el.style.right = ""; el.style.bottom = ""; } });
    window.triggerModToast?.("HUD RESET", "ALL HUD MODULES RETURNED TO DEFAULT CORNERS.");
  };

  function isTerminalOpen() { const overlay = document.getElementById("gtag-overlay"); return Boolean(overlay && !overlay.classList.contains("gtag-hidden")); }
  window.switchTab = function (tabName) { updateKeybindUI(); window.openGorillaApp?.(tabName || "home"); };

  window.toggleOverlay = function (forceOpen = null, tab = null) {
    const overlay = document.getElementById("gtag-overlay"), unityCanvas = document.getElementById("unity-canvas");
    if (!overlay) return; if (isEditingHud) window.toggleHudEditMode(false);
    const shouldOpen = forceOpen !== null ? forceOpen : !isTerminalOpen();
    if (shouldOpen) {
      overlay.classList.remove("gtag-hidden"); updateKeybindUI(); window.playTerminalSfx?.("open");
      if (document.pointerLockElement) document.exitPointerLock();
      if (!isUserSignedIn()) window.openGorillaApp?.("chat"); else window.openGorillaApp?.(tab || "home");
    } else {
      if (window.gorillaOsOnlyMode) { window.triggerModToast?.("GORILLA OS ONLY", "BOOTED IN OS-ONLY MODE (NO UNITY INSTANCE)."); return; }
      if (!isUserSignedIn()) { window.triggerModToast?.("SIGN IN REQUIRED", "SIGN IN OR REGISTER A STUMP ACCOUNT TO PLAY!"); return; }
      listeningForBind = null; overlay.classList.add("gtag-hidden"); window.playTerminalSfx?.("close");
      document.activeElement?.blur(); unityCanvas?.focus(); if (unityCanvas?.requestPointerLock) unityCanvas.requestPointerLock();
    }
  };

  let uiPrefs = { shiftLock: false, hudScale: 100, crtMode: "animated" };
  try { const savedPrefs = JSON.parse(localStorage.getItem("gtag_ui_prefs") || "null"); if (savedPrefs) uiPrefs = { ...uiPrefs, ...savedPrefs }; } catch (_) {}

  window.getCrtOverlayMode = () => uiPrefs.crtMode || "animated";

  window.applyUiPrefs = function () {
    document.documentElement.style.setProperty("--hud-scale", String((uiPrefs.hudScale || 100) / 100));
    const slBtn = document.getElementById("btn-shift-lock");
    if (slBtn) { slBtn.textContent = uiPrefs.shiftLock ? "ON" : "OFF"; slBtn.classList.toggle("active", Boolean(uiPrefs.shiftLock)); }
    const scVal = document.getElementById("val-hudscale"), scSlider = document.getElementById("slider-hudscale");
    if (scVal) scVal.textContent = `${uiPrefs.hudScale}%`; if (scSlider) scSlider.value = uiPrefs.hudScale;

    const mode = uiPrefs.crtMode || "animated";
    const crtSelect = document.getElementById("select-crt-mode");
    if (crtSelect) crtSelect.value = mode;

    const crtFullscreen = document.getElementById("crt-overlay");
    const crtShellLayer = document.querySelector(".crt-scanline-layer");
    [crtFullscreen, crtShellLayer].forEach((el) => {
      if (!el) return;
      el.classList.remove("crt-animated", "crt-static");
      if (mode === "off") {
        el.classList.add("gtag-hidden");
      } else {
        el.classList.remove("gtag-hidden");
        el.classList.add(mode === "animated" ? "crt-animated" : "crt-static");
      }
    });
  };

  window.updateCrtModeSetting = function (val) {
    const clean = ["animated", "static", "off"].includes(val) ? val : "animated";
    uiPrefs.crtMode = clean;
    localStorage.setItem("gtag_ui_prefs", JSON.stringify(uiPrefs));
    window.applyUiPrefs();
    window.playTerminalSfx?.("click");
    window.triggerModToast?.("OLD TV OVERLAY", `SET TO ${clean.toUpperCase()}.`);
  };

  window.toggleShiftLockSetting = function () {
    uiPrefs.shiftLock = !uiPrefs.shiftLock; localStorage.setItem("gtag_ui_prefs", JSON.stringify(uiPrefs)); window.applyUiPrefs();
    window.playTerminalSfx?.("click"); window.triggerModToast?.("SHIFT LOCK", uiPrefs.shiftLock ? "ENABLED — PRESS SHIFT IN-GAME." : "DISABLED.");
  };

  window.updateHudScaleSetting = function (val) {
    uiPrefs.hudScale = Math.max(65, Math.min(150, Number(val) || 100)); localStorage.setItem("gtag_ui_prefs", JSON.stringify(uiPrefs)); window.applyUiPrefs();
  };

  window.addEventListener("keydown", (e) => {
    if (listeningForBind) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key !== "Escape") { keybinds[listeningForBind] = e.key; localStorage.setItem("gtag_keybinds", JSON.stringify(keybinds)); }
      listeningForBind = null; updateKeybindUI(); return;
    }
    if (!e.key) return;
    if (uiPrefs.shiftLock && e.key === "Shift" && !e.repeat && !isTerminalOpen() && !isEditingHud) {
      const canvas = document.getElementById("unity-canvas");
      if (document.pointerLockElement) document.exitPointerLock(); else if (canvas?.requestPointerLock) canvas.requestPointerLock();
      return;
    }
    if (e.key.toLowerCase() === keybinds.toggle.toLowerCase()) { e.preventDefault(); e.stopImmediatePropagation(); window.toggleOverlay(); return; }
    if (isTerminalOpen()) {
      if (e.key === "Escape") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (document.getElementById("tab-home")?.classList.contains("gtag-hidden") && isUserSignedIn()) window.openGorillaApp?.("home"); else window.toggleOverlay(false);
        return;
      }
      if (e.key === "Enter" || e.code === "Enter" || e.code === "NumpadEnter") {
        const id = document.activeElement?.id;
        if (id === "chat-input") { e.preventDefault(); e.stopImmediatePropagation(); window.sendStumpChatInput?.(); return; }
        if (id === "friend-add-input") { e.preventDefault(); e.stopImmediatePropagation(); window.sendFriendRequest?.(); return; }
        if (id === "vip-flare-input") { e.preventDefault(); e.stopImmediatePropagation(); window.sendVipBroadcastFlare?.(); return; }
        if (id === "mod-flare-input") { e.preventDefault(); e.stopImmediatePropagation(); window.sendModBroadcastFlare?.(); return; }
        if (id === "mod-ban-reason" || id === "mod-ban-amount") { e.preventDefault(); e.stopImmediatePropagation(); window.triggerTempBan?.(); return; }
        if (id === "modfeatures-code-input") { e.preventDefault(); e.stopImmediatePropagation(); window.unlockModFeatures?.(); return; }
        if (id === "matrix-pass-input" || id === "matrix-user-input") { e.preventDefault(); e.stopImmediatePropagation(); window.loginElementAccount?.(); return; }
        if (id === "normal-user-input" || id === "normal-pass-input") { e.preventDefault(); e.stopImmediatePropagation(); window.loginNormalAccount?.(); return; }
        if (["normal-reg-user", "normal-reg-pass", "normal-reg-confirm"].includes(id)) { e.preventDefault(); e.stopImmediatePropagation(); window.registerNormalAccount?.(); return; }
        if (id === "hs-new-var-name" || id === "hs-new-var-val") { e.preventDefault(); e.stopImmediatePropagation(); window.createHudStudioVariable?.(); return; }
      }
      e.stopImmediatePropagation();
      if (!document.getElementById("tab-sounds")?.classList.contains("gtag-hidden")) {
        const soundMap = { "1": "tag", "2": "roundstart", "3": "monke", "4": "lava", "5": "computer", "6": "win", "7": "banshee", "8": "airhorn", "9": "shinyrock" };
        if (soundMap[e.key] && typeof playMonkeSound === "function") { e.preventDefault(); playMonkeSound(soundMap[e.key]); }
      }
    } else if (!isEditingHud) {
      if (e.key.toLowerCase() === keybinds.chat.toLowerCase()) { e.preventDefault(); e.stopImmediatePropagation(); window.toggleOverlay(true, "chat"); }
      else if (e.key.toLowerCase() === keybinds.sounds.toLowerCase()) { e.preventDefault(); e.stopImmediatePropagation(); window.toggleOverlay(true, "sounds"); }
    }
  }, true);

  ["keyup", "keypress"].forEach((evtName) => window.addEventListener(evtName, (e) => { if (isTerminalOpen()) e.stopImmediatePropagation(); }, true));

  document.addEventListener("DOMContentLoaded", () => {
    initDraggableModules(); bindHudStudioDragAndInputs(); updateKeybindUI(); window.applyUiPrefs(); window.renderHudStudioWorkspace(); window.renderFriendsList?.();
  });
})();
