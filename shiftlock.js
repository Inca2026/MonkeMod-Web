(function () {
  let isShiftLocked = false;
  let isSynthetic = false;

  // Create an on-screen badge so you know immediately when it toggles
  const badge = document.createElement('div');
  badge.textContent = 'SHIFT LOCK: OFF';
  Object.assign(badge.style, {
    position: 'fixed',
    bottom: '12px',
    right: '12px',
    padding: '6px 10px',
    background: 'rgba(0, 0, 0, 0.7)',
    color: '#fff',
    fontFamily: 'monospace',
    fontSize: '12px',
    borderRadius: '4px',
    zIndex: '999999',
    pointerEvents: 'none',
    display: 'none'
  });
  window.addEventListener('DOMContentLoaded', () => document.body.appendChild(badge));

  function sendShift(type) {
    isSynthetic = true;
    const opts = {
      key: 'Shift',
      code: 'ShiftLeft',
      location: 1,
      keyCode: 16,
      which: 16,
      shiftKey: type === 'keydown',
      bubbles: true,
      cancelable: true
    };
    // Unity WebGL (Emscripten) binds listeners to document and window
    document.dispatchEvent(new KeyboardEvent(type, opts));
    window.dispatchEvent(new KeyboardEvent(type, opts));
    isSynthetic = false;
  }

  function toggleShiftLock() {
    isShiftLocked = !isShiftLocked;
    badge.style.display = isShiftLocked ? 'block' : 'none';
    badge.textContent = isShiftLocked ? 'SHIFT LOCK: ON' : 'SHIFT LOCK: OFF';

    if (isShiftLocked) {
      sendShift('keydown');
    } else {
      sendShift('keyup');
    }
  }

  // Capture phase (true) ensures this runs BEFORE Unity or ui-keybinds.js
  window.addEventListener('keydown', function (e) {
    if (isSynthetic) return;

    // Match Shift + Backtick (`) or Tilde (~)
    const isBacktick = e.code === 'Backquote' || e.key === '`' || e.key === '~';
    if (isBacktick && e.shiftKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleShiftLock();
      return;
    }

    // Block physical Shift keydown from interfering once locked
    if (isShiftLocked && (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.keyCode === 16)) {
      e.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('keyup', function (e) {
    if (isSynthetic) return;

    // Block physical Shift release while locked
    if (isShiftLocked && (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.keyCode === 16)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  // Re-assert keydown when the game window regains focus
  window.addEventListener('focus', function () {
    if (isShiftLocked) sendShift('keydown');
  });
})();
