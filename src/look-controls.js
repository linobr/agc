// Positive heading turns the camera to the right. Use the inverse rotation
// when translating a world-space waypoint back to a movement key.
export function rotateGround(x, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: x * c - z * s, z: x * s + z * c };
}

export function initLookControls(canvas, active) {
  let drag = null;
  const look = {
    yaw: 0, pitch: 0, firstPerson: false,
    cancel() {
      if (!drag) return;
      const { id } = drag;
      drag = null;
      canvas.style.cursor = 'grab';
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    },
    reset() {
      look.cancel();
      look.yaw = look.pitch = 0;
      look.firstPerson = false;
    },
    toggle() {
      look.cancel();
      look.firstPerson = !look.firstPerson;
      look.pitch = 0;
    },
  };
  function turn(dx, dy, speed) {
    look.yaw = (look.yaw + dx * speed) % (2 * Math.PI);
    // In chase view, pitch is relative to the original downward angle.
    // Stop short of the poles to keep "forward" stable in either view.
    const min = look.firstPerson ? -1.42 : -.69;
    const max = look.firstPerson ? 1.42 : 1.72;
    look.pitch = Math.min(max, Math.max(min, look.pitch - dy * speed));
  }
  canvas.addEventListener('pointerdown', event => {
    // A second finger may be looking around while the first holds Move.
    if (drag || event.button !== 0 || event.ctrlKey || event.metaKey || !active()) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    if (!(event.buttons & 1) || !active()) return look.cancel();
    turn(event.clientX - drag.x, event.clientY - drag.y, event.pointerType === 'touch' ? .009 : .006);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => {
      if (drag?.id === event.pointerId) look.cancel();
    });
  }
  canvas.addEventListener('wheel', event => {
    // Leave browser zoom gestures alone. Trackpads typically report pixels,
    // while some mouse wheels report whole lines or pages.
    if (!active() || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1;
    turn(event.deltaX, event.deltaY, units * .004);
  }, { passive: false });
  return look;
}
