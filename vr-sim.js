// vr-sim.js (Part 1 of 2) - Keybinds, Mode Toggle Button & Input State
(function () {
  // ==========================================
  // 1. EDITABLE KEYBINDS & SETTINGS
  // ==========================================
  const CONFIG = {
    toggleModeKey: "Backquote",   // Press ` (tilde) OR click the button to switch modes
    togglePointerLockKey: "Tab",  // Lock/unlock mouse in VR Limb Mode

    // Head / Body movement (Active in VR Limb Mode)
    moveForward: "KeyW",
    moveBackward: "KeyS",
    moveLeft: "KeyA",
    moveRight: "KeyD",
    moveUp: "Space",
    moveDown: "ShiftLeft",

    // Left Hand controls (Hold Q + move mouse)
    leftHandModifier: "KeyQ",
    leftReachForward: "KeyR",
    leftReachBack: "KeyF",
    leftTrigger: "KeyZ",
    leftGrip: "KeyX",

    // Right Hand controls (Hold E + move mouse)
    rightHandModifier: "KeyE",
    rightReachForward: "KeyT",
    rightReachBack: "KeyG",
    rightTrigger: "KeyC",
    rightGrip: "KeyV",

    // Sensitivity & Arm Offsets
    mouseSensitivity: 0.0025,
    handSwingSensitivity: 0.003,
    moveSpeed: 0.04,
    armLengthMultiplier: 1.0
  };

  // ==========================================
  // 2. INTERNAL POSE & MODE STATE
  // ==========================================
  const keys = {};
  const state = {
    vrLimbMode: true, // true = VR Limb Controls, false = Normal Keyboard/Mouse
    head: { x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0 },
    leftHand: { x: -0.25, y: 1.2, z: -0.35, pitch: 0, yaw: 0, roll: 0, trigger: false, grip: false },
    rightHand: { x: 0.25, y: 1.2, z: -0.35, pitch: 0, yaw: 0, roll: 0, trigger: false, grip: false }
  };

  window.VRSim = { CONFIG, state, toggleMode };

  // ==========================================
  // 3. ON-SCREEN TOGGLE BUTTON UI
  // ==========================================
  let toggleBtn = null;

  function updateButtonUI() {
    if (!toggleBtn) return;
    if (state.vrLimbMode) {
      toggleBtn.textContent = "Mode: VR Limb Controls (`)";
      toggleBtn.style.background = "#16a34a"; // Green
    } else {
      toggleBtn.textContent = "Mode: Normal KB/Mouse (`)";
      toggleBtn.style.background = "#2563eb"; // Blue
    }
  }

  function toggleMode() {
    state.vrLimbMode = !state.vrLimbMode;
    // Clear stuck keys when switching modes
    for (const k in keys) keys[k] = false;
    state.leftHand.trigger = false;
    state.leftHand.grip = false;
    state.rightHand.trigger = false;
    state.rightHand.grip = false;
    updateButtonUI();
  }

  function injectToggleButton() {
    if (document.getElementById("vrsim-mode-toggle")) return;
    toggleBtn = document.createElement("button");
    toggleBtn.id = "vrsim-mode-toggle";
    Object.assign(toggleBtn.style, {
      position: "fixed",
      top: "12px",
      right: "12px",
      zIndex: "999999",
      padding: "8px 14px",
      color: "#ffffff",
      border: "2px solid rgba(255,255,255,0.4)",
      borderRadius: "8px",
      fontFamily: "sans-serif",
      fontSize: "13px",
      fontWeight: "bold",
      cursor: "pointer",
      boxShadow: "0 4px 10px rgba(0,0,0,0.4)"
    });
    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMode();
      const canvas = document.querySelector("canvas");
      if (canvas) canvas.focus();
    });
    document.body.appendChild(toggleBtn);
    updateButtonUI();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectToggleButton);
  } else {
    injectToggleButton();
  }

  // ==========================================
  // 4. KEYBOARD & MOUSE LISTENERS
  // ==========================================
  window.addEventListener("keydown", (e) => {
    if (e.code === CONFIG.toggleModeKey) {
      e.preventDefault();
      toggleMode();
      return;
    }

    // Do not intercept inputs when in Normal Keyboard/Mouse mode
    if (!state.vrLimbMode) return;

    keys[e.code] = true;
    if (e.code === CONFIG.togglePointerLockKey) {
      e.preventDefault();
      if (document.pointerLockElement) {
        document.exitPointerLock();
      } else {
        const canvas = document.querySelector("canvas");
        if (canvas) canvas.requestPointerLock();
      }
    }
    state.leftHand.trigger = !!keys[CONFIG.leftTrigger];
    state.leftHand.grip = !!keys[CONFIG.leftGrip];
    state.rightHand.trigger = !!keys[CONFIG.rightTrigger];
    state.rightHand.grip = !!keys[CONFIG.rightGrip];
  });

  window.addEventListener("keyup", (e) => {
    if (!state.vrLimbMode) return;
    keys[e.code] = false;
    state.leftHand.trigger = !!keys[CONFIG.leftTrigger];
    state.leftHand.grip = !!keys[CONFIG.leftGrip];
    state.rightHand.trigger = !!keys[CONFIG.rightTrigger];
    state.rightHand.grip = !!keys[CONFIG.rightGrip];
  });

  window.addEventListener("mousemove", (e) => {
    if (!state.vrLimbMode || !document.pointerLockElement) return;

    if (keys[CONFIG.leftHandModifier]) {
      state.leftHand.x += e.movementX * CONFIG.handSwingSensitivity;
      state.leftHand.y -= e.movementY * CONFIG.handSwingSensitivity;
    } else if (keys[CONFIG.rightHandModifier]) {
      state.rightHand.x += e.movementX * CONFIG.handSwingSensitivity;
      state.rightHand.y -= e.movementY * CONFIG.handSwingSensitivity;
    } else {
      state.head.yaw -= e.movementX * CONFIG.mouseSensitivity;
      state.head.pitch = Math.max(-1.4, Math.min(1.4, state.head.pitch - e.movementY * CONFIG.mouseSensitivity));
    }
  });

  function updateSimulation() {
    if (!state.vrLimbMode) return;

    const forwardX = -Math.sin(state.head.yaw);
    const forwardZ = -Math.cos(state.head.yaw);
    const rightX = Math.cos(state.head.yaw);
    const rightZ = -Math.sin(state.head.yaw);

    if (keys[CONFIG.moveForward]) { state.head.x += forwardX * CONFIG.moveSpeed; state.head.z += forwardZ * CONFIG.moveSpeed; }
    if (keys[CONFIG.moveBackward]) { state.head.x -= forwardX * CONFIG.moveSpeed; state.head.z -= forwardZ * CONFIG.moveSpeed; }
    if (keys[CONFIG.moveLeft]) { state.head.x -= rightX * CONFIG.moveSpeed; state.head.z -= rightZ * CONFIG.moveSpeed; }
    if (keys[CONFIG.moveRight]) { state.head.x += rightX * CONFIG.moveSpeed; state.head.z += rightZ * CONFIG.moveSpeed; }
    if (keys[CONFIG.moveUp]) state.head.y += CONFIG.moveSpeed;
    if (keys[CONFIG.moveDown]) state.head.y -= CONFIG.moveSpeed;

    if (keys[CONFIG.leftReachForward]) state.leftHand.z -= 0.02;
    if (keys[CONFIG.leftReachBack]) state.leftHand.z += 0.02;
    if (keys[CONFIG.rightReachForward]) state.rightHand.z -= 0.02;
    if (keys[CONFIG.rightReachBack]) state.rightHand.z += 0.02;
  }

  function eulerToQuat(pitch, yaw, roll) {
    const cy = Math.cos(yaw * 0.5), sy = Math.sin(yaw * 0.5);
    const cp = Math.cos(pitch * 0.5), sp = Math.sin(pitch * 0.5);
    const cr = Math.cos(roll * 0.5), sr = Math.sin(roll * 0.5);
    return {
      x: sr * cp * cy - cr * sp * sy,
      y: cr * sp * cy + sr * cp * sy,
      z: cr * cp * sy - sr * sp * cy,
      w: cr * cp * cy + sr * sp * sy
    };
  }

  function createMatrix(pos, q) {
    const x2 = q.x + q.x, y2 = q.y + q.y, z2 = q.z + q.z;
    const xx = q.x * x2, xy = q.x * y2, xz = q.x * z2;
    const yy = q.y * y2, yz = q.y * z2, zz = q.z * z2;
    const wx = q.w * x2, wy = q.w * y2, wz = q.w * z2;

    return new Float32Array([
      1 - (yy + zz), xy + wz, xz - wy, 0,
      xy - wz, 1 - (xx + zz), yz + wx, 0,
      xz + wy, yz - wx, 1 - (xx + yy), 0,
      pos.x, pos.y, pos.z, 1
    ]);
  }
  // ==========================================
  // 5. MOCK WEBXR API (vr-sim.js Part 2 of 2)
  // ==========================================
  function makeXRSpace(type) {
    return { _type: type };
  }

  function makeGamepad(handState) {
    return {
      id: "Oculus Touch (Simulated)",
      index: 0,
      connected: true,
      mapping: "xr-standard",
      axes:,
      buttons: [
        { pressed: handState.trigger, touched: handState.trigger, value: handState.trigger ? 1 : 0 },
        { pressed: handState.grip, touched: handState.grip, value: handState.grip ? 1 : 0 },
        { pressed: false, touched: false, value: 0 },
        { pressed: false, touched: false, value: 0 },
        { pressed: false, touched: false, value: 0 },
        { pressed: false, touched: false, value: 0 }
      ]
    };
  }

  const leftSpace = makeXRSpace("left");
  const rightSpace = makeXRSpace("right");
  const headSpace = makeXRSpace("head");

  const inputSources = [
    { handedness: "left", targetRayMode: "tracked-pointer", gripSpace: leftSpace, targetRaySpace: leftSpace, profiles: ["oculus-touch-v3"], get gamepad() { return makeGamepad(state.leftHand); } },
    { handedness: "right", targetRayMode: "tracked-pointer", gripSpace: rightSpace, targetRaySpace: rightSpace, profiles: ["oculus-touch-v3"], get gamepad() { return makeGamepad(state.rightHand); } }
  ];

  function getWorldTransform(spaceType) {
    const mult = CONFIG.armLengthMultiplier;
    if (spaceType === "head") {
      const q = eulerToQuat(state.head.pitch, state.head.yaw, 0);
      return { position: { x: state.head.x, y: state.head.y, z: state.head.z, w: 1 }, orientation: q };
    }
    const hand = spaceType === "left" ? state.leftHand : state.rightHand;
    const cosY = Math.cos(state.head.yaw);
    const sinY = Math.sin(state.head.yaw);
    const worldX = state.head.x + (hand.x * mult * cosY + hand.z * mult * sinY);
    const worldY = state.head.y + (hand.y - 1.6) * mult;
    const worldZ = state.head.z + (-hand.x * mult * sinY + hand.z * mult * cosY);
    const q = eulerToQuat(hand.pitch, state.head.yaw + hand.yaw, hand.roll);
    return { position: { x: worldX, y: worldY, z: worldZ, w: 1 }, orientation: q };
  }

  const mockXR = {
    isSessionSupported: async (mode) => mode === "immersive-vr" || mode === "inline",
    requestSession: async (mode) => {
      const listeners = {};
      const session = {
        mode,
        inputSources,
        renderState: { baseLayer: null, depthNear: 0.1, depthFar: 1000 },
        addEventListener: (ev, cb) => { (listeners[ev] = listeners[ev] || []).push(cb); },
        removeEventListener: (ev, cb) => { listeners[ev] = (listeners[ev] || []).filter(fn => fn !== cb); },
        updateRenderState: (newState) => Object.assign(session.renderState, newState),
        requestReferenceSpace: async () => headSpace,
        end: async () => {},
        requestAnimationFrame: (callback) => {
          return window.requestAnimationFrame((time) => {
            updateSimulation();
            const frame = {
              session,
              getViewerPose: () => {
                const t = getWorldTransform("head");
                const mat = createMatrix(t.position, t.orientation);
                return {
                  transform: { position: t.position, orientation: t.orientation, matrix: mat, inverse: { matrix: mat } },
                  views: [
                    { eye: "left", projectionMatrix: new Float32Array([1.4,0,0,0, 0,1.4,0,0, 0,0,-1.002,-1, 0,0,-0.2,0]), transform: { position: t.position, orientation: t.orientation, matrix: mat } },
                    { eye: "right", projectionMatrix: new Float32Array([1.4,0,0,0, 0,1.4,0,0, 0,0,-1.002,-1, 0,0,-0.2,0]), transform: { position: t.position, orientation: t.orientation, matrix: mat } }
                  ]
                };
              },
              getPose: (space) => {
                const t = getWorldTransform(space._type || "head");
                const mat = createMatrix(t.position, t.orientation);
                return { transform: { position: t.position, orientation: t.orientation, matrix: mat } };
              }
            };
            callback(time, frame);
          });
        },
        cancelAnimationFrame: (id) => window.cancelAnimationFrame(id)
      };
      console.log("[VRSim] Mock WebXR Session Started!");
      return session;
    }
  };

  Object.defineProperty(navigator, "xr", { value: mockXR, configurable: true });
  console.log("[VRSim] WebXR Simulator injected and ready.");
})();
