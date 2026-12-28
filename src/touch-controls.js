// The arrow buttons form an inverted T. Read their positions once per
// gesture, not on every pointermove or physics frame.
function steering(buttons) {
  const { w, a, s, d } = Object.fromEntries(buttons.map(button =>
    [button.dataset.key, button.getBoundingClientRect()]));
  const margin = w.width * .3;
  return (x, y) => {
    if (x < a.left - margin || x > d.right + margin ||
        y < w.top - margin || y > s.bottom + margin) return '';
    const side = x < w.left ? 'a' : x > w.right ? 'd' : '';
    if (!side) return y < (w.bottom + s.top) / 2 ? 'w' : 's';
    // Steer diagonally in the upper corners or along the seams next to ↓.
    if (y < a.top + margin / 2) return side + 'w';
    if (x > s.left - margin && x < s.right + margin) return side + 's';
    return side;
  };
}

export function initTouchControls(pad, active, onPress) {
  const buttons = [...pad.querySelectorAll('[data-key]')];
  const fingers = new Map(), held = new Set();
  // Only games with a verified sprint route need the extra thumb target.
  const sprint = document.createElement('button');
  sprint.type = 'button';
  sprint.dataset.key = 'sprintJump';
  sprint.textContent = 'Sprint jump';
  buttons.push(sprint);
  function setSprintJump(enabled) {
    if (enabled) pad.insertBefore(sprint, pad.querySelector('[data-key=jump]'));
    else sprint.remove();
  }

  function refresh() {
    held.clear();
    for (const finger of fingers.values()) {
      if (!finger.steer) held.add(finger.key);
      else for (const key of finger.key) held.add(key);
    }
    for (const button of buttons) button.toggleAttribute('data-held', held.has(button.dataset.key));
  }
  function release(id) {
    if (fingers.delete(id)) refresh();
  }
  function clear() {
    if (!fingers.size) return;
    fingers.clear();
    refresh();
  }
  function press(event) {
    const button = event.target.closest('[data-key]');
    if (!button || event.button !== 0 || !active()) return;
    event.preventDefault();
    if (event.pointerId !== undefined) button.setPointerCapture(event.pointerId);
    const key = button.dataset.key;
    const jump = key === 'jump' || key === 'sprintJump';
    fingers.set(event.pointerId ?? 'mouse', {
      key, steer: jump ? null : steering(buttons),
      x: event.clientX, y: event.clientY,
    });
    refresh();
    onPress(jump ? 'jump' : key);
  }
  function drag(event) {
    const id = event.pointerId ?? 'mouse';
    const finger = fingers.get(id);
    if (!finger) return;
    if (!(event.buttons & 1)) return release(id);
    if (!finger.steer) return;
    // Filter slight thumb drift at the edge of the original arrow.
    if (!finger.moved && Math.hypot(event.clientX - finger.x, event.clientY - finger.y) < 6) return;
    finger.moved = true;
    const key = finger.steer(event.clientX, event.clientY);
    if (finger.key === key) return;
    finger.key = key;
    refresh();
  }

  pad.addEventListener('pointerdown', press);
  pad.addEventListener('pointermove', drag);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    pad.addEventListener(type, event => release(event.pointerId));

  // Firefox can deliver mouse events alone in touch emulation. Preventing
  // pointerdown above suppresses compatibility mouse events on real presses.
  pad.addEventListener('mousedown', press);
  window.addEventListener('mousemove', drag);
  window.addEventListener('mouseup', event => { if (event.button === 0) release('mouse'); });
  window.addEventListener('mouseout', event => { if (!event.relatedTarget) release('mouse'); });
  matchMedia('(orientation: portrait)').addEventListener('change', clear);
  return { held, clear, setSprintJump };
}
