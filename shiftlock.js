(function () {
  let isShiftLocked = false;
  let isSynthetic = false;

  const badge = document.createElement('div');
  badge.textContent = 'HOLD SHIFT: ON';
  Object.assign(badge.style, {
    position: 'fixed',
    bottom: '12px',
    right: '12px',
    padding: '6px 10px',
    background: 'rgba(0, 0, 0, 0.75)',
    color: '#00ff88',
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
    // Dispatch directly to the Unity canvas so window-level UI scripts don't toggle mouse lock
    const canvas = document.querySelector('#unity-canvas') || document.querySelector('canvas') || document;
    canvas.dispatchEvent(new KeyboardEvent(type, opts));
    isSynthetic = false;
  }

  function toggleShiftLock() {
    isShiftLocked = !isShiftLocked;
    badge.style.display = isShiftLocked ? 'block' : 'none';
    sendShift(isShiftLocked ? 'keydown' : 'keyup');
  }

  window.addEventListener('keydown', function (e) {
    if (isSynthetic) return;

    // Use Alt + Backtick (`) so pressing Shift doesn't unlock your mouse first
    const isBacktick = e.code === 'Backquote' || e.key === '`' || e.key === '~';
    if (isBacktick && e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleShiftLock();
      return;
    }

    // While locked, block physical Shift presses from toggling your mouse lock off
    if (isShiftLocked && (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.keyCode === 16)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('keyup', function (e) {
    if (isSynthetic) return;

    if (isShiftLocked && (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.keyCode === 16)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
})();
