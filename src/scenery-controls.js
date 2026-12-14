import { sceneryFloor } from './scenery.js';
import { propAction } from './prop-actions.js';
import { sceneryName } from './scenery-layer.js';
const $ = id => document.getElementById(id);
const smallScreen = () => matchMedia('(max-width: 980px)').matches;

// Decorations and scans share selection, but a decoration never attaches to
// the scan transform gizmo. Both Move buttons enter this same placement mode.
export function sceneryControls({ read, change, highlight, notify, showTool, previewAction }) {
  const manager = $('sceneryManager'), select = $('scenerySelect'), size = $('scenerySize');
  const action = $('propAction');
  const move = $('sceneryMove'), cancel = $('cancelSceneryMove');
  let previous, moving = false, visible = false;
  function arm(value) {
    if (moving !== value) showTool(value ? 'translate' : 'select');
    moving = value;
    move.setAttribute('aria-pressed', String(value));
    move.textContent = value ? 'Cancel' : 'Move';
    $('sceneryMoveHint').hidden = cancel.hidden = !value;
    $('sceneCanvas').classList.toggle('placing-scenery', value);
    if (value) {
      $('sceneCanvas').focus({ preventScroll:true });
      if (smallScreen()) $('sceneCanvas').scrollIntoView({ block: 'center' });
      notify('Choose a spot on the ground for ' + select.selectedOptions[0].text + '.');
    }
  }
  function selected() {
    return read().scenery.find(item => item.id === select.value);
  }
  function choose(id) {
    arm(false);
    select.value = id;
    const target = selected();
    $('sceneryActions').hidden = !target;
    highlight(visible && target?.id);
    if (!target) return;
    action.value = propAction(read(), target.id);
    size.value = target.scale;
    $('sceneryScale').textContent = Number(target.scale.toFixed(2)) + '×';
  }
  function refresh(active) {
    const { scenery, walk } = read();
    const next = !!active && !!scenery.length;
    manager.hidden = !next;
    move.disabled = !walk?.spawn;
    action.disabled = !walk?.spawn;
    if (next && selected()) action.value = propAction(read(), select.value);
    if (move.disabled && moving) arm(false);
    if (previous === scenery && visible === next) return;
    visible = next;
    const current = selected()?.id;
    const added = previous && scenery.length > previous.length;
    if (previous !== scenery) {
      const none = new Option('Choose an object', '');
      none.disabled = true;
      select.replaceChildren(none, ...scenery.map((o, index) => new Option(sceneryName(o, index), o.id)));
      previous = scenery;
    }
    // Closing a preview or returning from a test is not a new selection.
    // In particular, never replace a selected scan with the last decoration.
    choose(added ? scenery.at(-1).id : current || '');
  }
  function edit(patch) {
    const current = selected();
    if (!current || !visible) return;
    arm(false);
    const { scenery } = read();
    const applied = change(patch ? scenery.map(o => o === current ? { ...o, ...patch } : o)
      : scenery.filter(o => o !== current));
    if (applied === false) choose(current.id);
  }
  function returnToControls() {
    if (!visible) return;
    move.focus({preventScroll:true});
    manager.scrollIntoView({block:'nearest'});
  }
  action.onchange = () => {
    if (!visible || !selected()) return;
    arm(false);
    const type = action.value;
    action.value = propAction(read(), select.value);
    previewAction(select.value, type);
  };
  select.onchange = () => choose(select.value);
  move.onclick = () => arm(!moving);
  cancel.onclick = () => { arm(false); returnToControls(); };
  $('sceneryRotate').onclick = () => edit({ yaw: (selected().yaw + Math.PI / 4) % (Math.PI * 2) });
  $('sceneryRemove').onclick = () => edit(null);
  size.oninput = () => { $('sceneryScale').textContent = size.value + '×'; };
  size.onchange = () => edit({ scale: Number(size.value) });
  return {
    refresh, choose,
    get selectionId() { return selected()?.id; },
    get activeId() { return visible && selected()?.id; },
    get moving() { return moving; },
    stop() { arm(false); },
    clear() { if (select.value) choose(''); },
    tool(name) {
      if (!visible || !selected()) return false;
      if (name === 'translate') {
        if (move.disabled) notify('Recalculate the walkable floor before moving this object.');
        else move.click();
      } else {
        arm(false);
        if (name === 'rotate') $('sceneryRotate').click();
        if (name === 'scale') {
          size.focus({preventScroll:true});
          manager.scrollIntoView({block:'nearest'});
        }
      }
      return true;
    },
    place(point) {
      if (!visible || !moving) return;
      const { walk } = read();
      const floor = point && walk?.support(point, .1, .15);
      if (!sceneryFloor(floor)) return notify('Choose a point on the walkable ground.');
      edit({ position: [point.x, floor.height, point.z] });
      if (smallScreen()) returnToControls();
    },
  };
}
