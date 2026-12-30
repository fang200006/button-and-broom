// Keyboard and mouse, translated into game intentions. The main loop owns
// the state; this module only reports what the player's hands are doing.

export function attachInput(canvas, handlers) {
  const toLogical = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  canvas.addEventListener('pointermove', (event) => {
    handlers.onMove(toLogical(event));
  });
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    handlers.onPress(toLogical(event));
  });
  canvas.addEventListener('pointerup', (event) => {
    handlers.onRelease(toLogical(event));
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      if (handlers.onWheel) handlers.onWheel(Math.sign(event.deltaY));
    },
    { passive: false },
  );

  const keys = new Set();
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      event.preventDefault();
    }
    if (event.repeat) return;
    keys.add(key);
    handlers.onKey(key, true);
  });
  window.addEventListener('keyup', (event) => {
    const key = event.key.toLowerCase();
    keys.delete(key);
    handlers.onKey(key, false);
  });

  return { keys, handlers };
}
