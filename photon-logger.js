(function () {
  function initLogger(targetWin) {
    if (!targetWin || targetWin.__photonLoggerV7Installed) return;
    targetWin.__photonLoggerV7Installed = true;

    const targetDoc = targetWin.document;
    const OrigWS = targetWin.WebSocket;
    if (!OrigWS) return;

    const state = {
      paused: false,
      packets: 0,
      bytesTotal: 0,
      lastOut: "waiting...",
      lastIn: "waiting...",
      logs: []
    };
    targetWin.PhotonLogs = state.logs;

    const panel = targetDoc.createElement("div");
    panel.id = "photon-logger-v7";
    Object.assign(panel.style, {
      position: "fixed",
      bottom: "12px",
      left: "12px",
      width: "470px",
      background: "rgba(5, 16, 10, 0.94)",
      color: "#22c55e",
      border: "1.5px solid #22c55e",
      borderRadius: "8px",
      fontFamily: "monospace",
      fontSize: "11px",
      zIndex: "2147483647",
      boxShadow: "0 4px 16px rgba(0,0,0,0.75)",
      userSelect: "text"
    });

    panel.innerHTML = `
      <div id="pl-header" style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;border-bottom:1px solid #15803d;cursor:move;background:rgba(20,83,45,0.55);user-select:none;">
        <span style="font-weight:bold;">PHOTON RAW DUMP & COORD LOGGER v7</span>
        <div style="display:flex;gap:4px;">
          <button id="pl-clear" style="background:#052e16;color:#4ade80;border:1px solid #22c55e;border-radius:4px;padding:2px 6px;font-family:monospace;font-size:10px;cursor:pointer;">CLEAR</button>
          <button id="pl-pause" style="background:#052e16;color:#4ade80;border:1px solid #22c55e;border-radius:4px;padding:2px 6px;font-family:monospace;font-size:10px;cursor:pointer;">PAUSE</button>
          <button id="pl-save" style="background:#052e16;color:#4ade80;border:1px solid #22c55e;border-radius:4px;padding:2px 6px;font-family:monospace;font-size:10px;cursor:pointer;">SAVE .TXT</button>
          <button id="pl-min" style="background:#052e16;color:#4ade80;border:1px solid #22c55e;border-radius:4px;padding:2px 6px;font-family:monospace;font-size:10px;cursor:pointer;">_</button>
        </div>
      </div>
      <div id="pl-body" style="padding:8px;">
        <div style="margin-bottom:5px;line-height:1.4;border-bottom:1px solid #14532d;padding-bottom:4px;">
          <div><b>FRAMES :</b> <span id="pl-count" style="color:#fde047;">0</span> (<span id="pl-bytes">0</span> B)</div>
          <div><b>OUT(ME):</b> <span id="pl-out" style="color:#86efac;">waiting...</span></div>
          <div><b>IN(ALL):</b> <span id="pl-in" style="color:#93c5fd;">waiting...</span></div>
        </div>
        <div id="pl-feed" style="height:150px;overflow-y:auto;color:#dcfce7;line-height:1.35;word-break:break-all;font-size:10.5px;"></div>
      </div>
    `;

    function mount() {
      if (targetDoc.body && !targetDoc.getElementById("photon-logger-v7")) {
        targetDoc.body.appendChild(panel);
        wireControls();
      }
    }

    function wireControls() {
      const btnClear = panel.querySelector("#pl-clear");
      const btnPause = panel.querySelector("#pl-pause");
      const btnSave = panel.querySelector("#pl-save");
      const btnMin = panel.querySelector("#pl-min");
      const bodyEl = panel.querySelector("#pl-body");
      const headerEl = panel.querySelector("#pl-header");

      btnClear.onclick = (e) => {
        e.stopPropagation();
        state.logs.length = 0;
        renderFeed();
      };

      btnPause.onclick = (e) => {
        e.stopPropagation();
        state.paused = !state.paused;
        btnPause.textContent = state.paused ? "RESUME" : "PAUSE";
        btnPause.style.color = state.paused ? "#fde047" : "#4ade80";
      };

      btnSave.onclick = (e) => {
        e.stopPropagation();
        const blob = new Blob([state.logs.join("\n")], { type: "text/plain" });
        const a = targetDoc.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "photon-raw-v7.txt";
        a.click();
      };

      let minimized = false;
      btnMin.onclick = (e) => {
        e.stopPropagation();
        minimized = !minimized;
        bodyEl.style.display = minimized ? "none" : "block";
        btnMin.textContent = minimized ? "+" : "_";
      };

      let dragging = false, offX = 0, offY = 0;
      headerEl.addEventListener("mousedown", (e) => {
        if (e.target.tagName === "BUTTON") return;
        dragging = true;
        const rect = panel.getBoundingClientRect();
        offX = e.clientX - rect.left;
        offY = e.clientY - rect.top;
        panel.style.bottom = "auto";
        panel.style.right = "auto";
        panel.style.left = rect.left + "px";
        panel.style.top = rect.top + "px";
      });
      targetWin.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        panel.style.left = (e.clientX - offX) + "px";
        panel.style.top = (e.clientY - offY) + "px";
      });
      targetWin.addEventListener("mouseup", () => { dragging = false; });
    }

    function escapeHTML(str) {
      return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function renderFeed() {
      const feedEl = panel.querySelector("#pl-feed");
      const countEl = panel.querySelector("#pl-count");
      const bytesEl = panel.querySelector("#pl-bytes");
      const outEl = panel.querySelector("#pl-out");
      const inEl = panel.querySelector("#pl-in");

      if (countEl) countEl.textContent = String(state.packets);
      if (bytesEl) bytesEl.textContent = String(state.bytesTotal);
      if (outEl) outEl.textContent = state.lastOut;
      if (inEl) inEl.textContent = state.lastIn;
      if (!feedEl) return;

      feedEl.innerHTML = state.logs.slice(-24).map(escapeHTML).join("<br>");
      feedEl.scrollTop = feedEl.scrollHeight;
    }

    function pushLine(line) {
      if (state.paused) return;
      state.logs.push(line);
      if (state.logs.length > 1500) state.logs.shift();
      renderFeed();
    }

    // Decode raw bytes to printable ASCII (gives the classic @ + jumbled Photon string layout!)
    function bytesToAscii(bytes) {
      let out = "";
      const limit = Math.min(bytes.length, 160);
      for (let i = 0; i < limit; i++) {
        const c = bytes[i];
        out += (c >= 32 && c <= 126) ? String.fromCharCode(c) : ".";
      }
      return out;
    }

    function extractAllCoords(buf) {
      const view = new DataView(buf);
      const found = [];
      for (let i = 0; i <= buf.byteLength - 12; i += 2) {
        const x = view.getFloat32(i, false);
        const y = view.getFloat32(i + 4, false);
        const z = view.getFloat32(i + 8, false);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) &&
            Math.abs(x) >= 0.01 && Math.abs(x) <= 500 &&
            Math.abs(y) >= 0.01 && Math.abs(y) <= 500 &&
            Math.abs(z) >= 0.01 && Math.abs(z) <= 500) {
          found.push(`@(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
          i += 10;
        }
      }
      return found.slice(0, 4).join(" ");
    }

    function cloneBytes(data) {
      if (!data) return null;
      if (data instanceof ArrayBuffer) {
        return data.slice(0);
      }
      if (ArrayBuffer.isView(data)) {
        const copy = new Uint8Array(data.byteLength);
        copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        return copy.buffer;
      }
      return null;
    }

    function processFrame(data, dir, srv) {
      const ts = new Date().toLocaleTimeString();

      if (typeof data === "string") {
        state.packets++;
        state.bytesTotal += data.length;
        const summary = `${dir}[${srv}] TXT(${data.length}c): ${data.slice(0, 140)}`;
        if (dir === "OUT") state.lastOut = summary;
        else state.lastIn = summary;
        pushLine(`[${ts}] ${summary}`);
        return;
      }

      if (typeof Blob !== "undefined" && data instanceof Blob) {
        data.arrayBuffer().then((ab) => processFrame(ab, dir, srv)).catch(() => {});
        return;
      }

      const buf = cloneBytes(data);
      if (!buf) return;

      state.packets++;
      state.bytesTotal += buf.byteLength;
      const bytes = new Uint8Array(buf);
      const ascii = bytesToAscii(bytes);
      const coords = extractAllCoords(buf);
      const display = coords ? `${coords} | ${ascii}` : ascii;
      const line = `${dir}[${srv}] ${buf.byteLength}B: ${display}`;

      if (dir === "OUT") {
        state.lastOut = coords || `${buf.byteLength}B: ${ascii.slice(0, 42)}`;
      } else {
        state.lastIn = coords || `${buf.byteLength}B: ${ascii.slice(0, 42)}`;
      }
      pushLine(`[${ts}] ${line}`);
    }

    function shortSrv(url) {
      if (!url) return "WS";
      const u = url.toLowerCase();
      if (u.includes("/game")) return "GAME";
      if (u.includes("/master")) return "MSTR";
      if (u.includes("nameserver")) return "NS";
      if (u.includes("/chat")) return "CHAT";
      return "WS";
    }

    // Subclass WebSocket cleanly (NO Proxy! Emscripten checks native brand/prototype)
    class HookedWebSocket extends OrigWS {
      constructor(url, protocols) {
        if (protocols !== undefined) {
          super(url, protocols);
        } else {
          super(url);
        }
        const srv = shortSrv(url);
        pushLine(`[${new Date().toLocaleTimeString()}] SYS[${srv}] OPEN -> ${url}`);

        // Capture all incoming frames via native addEventListener
        super.addEventListener("message", (ev) => {
          try {
            processFrame(ev.data, "IN", srv);
          } catch (e) {}
        });
      }

      send(data) {
        try {
          processFrame(data, "OUT", shortSrv(this.url));
        } catch (e) {}
        return super.send(data);
      }
    }

    targetWin.WebSocket = HookedWebSocket;

    if (targetDoc.readyState === "loading") {
      targetDoc.addEventListener("DOMContentLoaded", mount);
    } else {
      mount();
    }
  }

  initLogger(window);
  try {
    if (window.parent && window.parent !== window) {
      initLogger(window.parent);
    }
  } catch (e) {}
})();
