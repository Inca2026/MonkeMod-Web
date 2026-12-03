(function () {
  let isShiftLocked = false;
  let isSyntheticEvent = false;

  // Helper to dispatch synthetic Shift events to the window and Unity canvas
  function triggerShiftEvent(type) {
    isSyntheticEvent = true;
    const eventInit = {
      key: 'Shift',
      code: 'ShiftLeft',
      keyCode: 16,
      which: 16,
      shiftKey: type === 'keydown',
      bubbles: true,
      cancelable: true
    };

    const target = document.querySelector('canvas') || document;
    target.dispatchEvent(new KeyboardEvent(type, eventInit));
    window.dispatchEvent(new KeyboardEvent(type, eventInit));
    isSyntheticEvent = false;
  }

  // Toggle Shift Lock when pressing Shift + Backtick (`)
  window.addEventListener('keydown', function (e) {
    if (isSyntheticEvent) return;

    // Check if Backtick (`) is pressed while Shift is held
    if (e.code === 'Backquote' && e.shiftKey) {
      e.preventDefault();
      isShiftLocked = !isShiftLocked;

      if (isShiftLocked) {
        triggerShiftEvent('keydown');
        console.log('[Shift Lock] ON');
      } else {
        triggerShiftEvent('keyup');
        console.log('[Shift Lock] OFF');
      }
      return;
    }

    // Prevent physical Shift release from canceling Shift Lock
    if (isShiftLocked && (e.key === 'Shift' || e.code === 'ShiftLeft' || e.code === 'ShiftRight')) {
      e.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('keyup', function (e) {
    if (isSyntheticEvent) return;

    if (isShiftLocked && (e.key === 'Shift' || e.code === 'ShiftLeft' || e.code === 'ShiftRight')) {
      e.stopImmediatePropagation();
      e.preventDefault();
      // Re-assert keydown in case the engine resets state on any keyup
      triggerShiftEvent('keydown');
    }
  }, true);

  // Force e.shiftKey to return true on all other key/mouse events while locked
  const originalShiftKeyGetter = Object.getOwnPropertyDescriptor(KeyboardEvent.prototype, 'shiftKey').get;
  Object.defineProperty(KeyboardEvent.prototype, 'shiftKey', {
    get: function () {
      return isShiftLocked || originalShiftKeyGetter.call(this);
    }
  });

  const originalMouseShiftGetter = Object.getOwnPropertyDescriptor(MouseEvent.prototype, 'shiftKey').get;
  Object.defineProperty(MouseEvent.prototype, 'shiftKey', {
    get: function () {
      return isShiftLocked || originalMouseShiftGetter.call(this);
    }
  });
})();
