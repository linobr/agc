import { parseProject } from './project.js';
import { containsKey } from './prompt-plan.mjs';

const $ = id => document.getElementById(id);
const prefix = 'agc.draft.v1.';
const preference = 'agc.disableDrafts';
const downloadCopy = 'agc.lastDownload.v1';

// Camera navigation and tool selection are saved, but are not edits by themselves.
function signature({ editor, ...settings }) {
  return JSON.stringify(settings);
}

// Each new scene gets its own slot. If another tab changes a restored copy,
// fork the next edit instead of overwriting that tab's work.
export function initDrafts({ read, serialize, open, save, newId, busy }) {
  const button = $('draftsBtn'), panel = $('draftsDialog'), guard = $('unsavedDialog');
  let baseline = signature(read()), slot = null, timer, enabled = true, dirty = false;
  let failed = false, last = baseline;
  try { enabled = localStorage.getItem(preference) !== '1'; } catch { failed = true; }
  const status = () => {
    button.textContent = failed ? 'Draft unavailable' : !enabled ? 'Drafts off'
      : dirty && slot ? 'Draft saved' : 'Drafts';
    button.classList.toggle('draft-warning', failed);
    $('draftsEnabled').checked = enabled;
    $('saveState').textContent = dirty ? 'EDITED' : 'LOCAL';
  };
  function release() {
    if (!slot) return;
    try {
      if (localStorage.getItem(slot.key) === slot.raw) localStorage.removeItem(slot.key);
    } catch { failed = true; }
    slot = null;
  }
  function snapshot(data) {
    const raw = JSON.stringify({ time: Date.now(), project: data });
    // Avoid persisting a credential accidentally pasted into an object name.
    if (containsKey(raw)) throw new Error();
    return raw;
  }
  function canStore() {
    // A suspended tab may resume before the preference event arrives.
    if (enabled && localStorage.getItem(preference) === '1') {
      enabled = false;
      release();
    }
    return enabled;
  }
  function check() {
    clearTimeout(timer);
    try {
      const data = read(), current = signature(data);
      dirty = current !== baseline;
      if (!dirty) release();
      else if (canStore()) {
        const stored = slot && localStorage.getItem(slot.key);
        // Respect deletion in another tab until this scene actually changes.
        if (stored === null) slot = null;
        const fork = slot && stored !== slot.raw;
        if (last !== current || failed || fork) {
          serialize(data);
          const key = slot && !fork ? slot.key : prefix + newId();
          const raw = snapshot(data);
          localStorage.setItem(key, raw);
          slot = { key, raw };
          failed = false;
        }
      }
      last = current;
    } catch {
      // Even if the draft cannot be written, protect the in-memory scene.
      dirty = true;
      failed = true;
    }
    status();
    return dirty;
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!busy()) check(); }, 450);
  }
  function saved(restored = null) {
    clearTimeout(timer);
    release();
    slot = restored?.key === downloadCopy ? null : restored;
    last = signature(read());
    baseline = restored ? null : last;
    dirty = !!restored;
    if (restored && !slot) {
      // Editing the restored scene must never overwrite the download copy.
      last = null;
      check();
    }
    status();
    render();
  }
  function exported() {
    // A download click cannot tell us whether the browser saved the file.
    // Retain one validated copy before releasing this tab's active draft.
    try {
      if (canStore()) {
        localStorage.setItem(downloadCopy, snapshot(read()));
        failed = false;
      }
    } catch {
      // Keep any existing recovery slot and the unsaved-change warning.
      dirty = signature(read()) !== baseline;
      failed = true;
      status();
      return;
    }
    saved();
  }
  function confirmReplacement() {
    if (!check()) return Promise.resolve(true);
    $('finishChange').hidden = true;
    $('discardChange').hidden = false;
    $('changeConfirm').hidden = true;
    guard.returnValue = '';
    guard.showModal();
    return new Promise(resolve => {
      guard.addEventListener('close', () => resolve(guard.returnValue === 'continue'), { once: true });
    });
  }
  $('cancelChange').onclick = () => guard.close('cancel');
  $('discardChange').onclick = () => guard.close('continue');
  $('finishChange').onclick = () => guard.close('continue');
  $('saveChange').onclick = () => {
    // Browsers do not confirm that a download reached the user's disk.
    // Keep this scene and its recovery slot until the user confirms.
    const downloaded = save();
    $('changeError').hidden = !!downloaded;
    if (!downloaded) return;
    $('changeConfirm').hidden = $('finishChange').hidden = false;
    $('discardChange').hidden = true;
    $('cancelChange').focus();
  };
  guard.onclose = () => { $('changeError').hidden = true; };

  function render() {
    const list = $('draftList');
    list.replaceChildren();
    try {
      const items = [];
      for (const key of Object.keys(localStorage).filter(key => key.startsWith(prefix) || key === downloadCopy)) {
        if (key === slot?.key) continue;
        const raw = localStorage.getItem(key);
        try {
          const { time, project } = JSON.parse(raw);
          const text = JSON.stringify(project);
          const validated = parseProject(text);
          items.push({ key, raw, time, project: validated, text });
        } catch { items.push({ key, raw, time: 0 }); }
      }
      for (const item of items.sort((a, b) => b.time - a.time)) {
        const row = document.createElement('div'), title = document.createElement('span');
        const restore = document.createElement('button'), remove = document.createElement('button');
        const model = item.project?.objects.find(entry => entry.kind === 'model');
        const copy = item.key === downloadCopy;
        const name = item.project ? (model?.name || 'Scene') + ' · ' + new Date(item.time).toLocaleString()
          : 'Unreadable draft';
        title.textContent = (copy ? 'Last download · ' : '') + name;
        restore.textContent = copy ? 'Recover copy' : 'Restore';
        restore.disabled = !item.project;
        restore.onclick = () => {
          try {
            if (localStorage.getItem(item.key) !== item.raw) {
              render();
              list.prepend('This copy changed in another tab. Check the updated list.');
              return;
            }
          } catch { list.textContent = 'Storage unavailable.'; return; }
          panel.close();
          open(new File([item.text], 'draft.agc', { type: 'application/json' }), { key: item.key, raw: item.raw });
        };
        remove.textContent = 'Delete';
        remove.onclick = () => {
          if (!window.confirm(copy ? 'Delete the local copy of your last download?' : 'Delete this local draft?')) return;
          try {
            if (localStorage.getItem(item.key) === item.raw) localStorage.removeItem(item.key);
            render();
          } catch { list.textContent = 'Storage unavailable.'; }
        };
        row.append(title, restore, remove);
        list.append(row);
      }
      if (!items.length) list.textContent = slot ? 'This scene has a local draft.' : 'No saved drafts yet.';
      $('recoverDraft').hidden = !items.some(item => item.key !== downloadCopy);
    } catch { list.textContent = 'Storage unavailable. Use Save Project to keep your work.'; }
  }
  button.onclick = $('recoverDraft').onclick = () => {
    if (busy()) return;
    check();
    render();
    panel.showModal();
  };
  $('draftsClose').onclick = () => panel.close();
  $('draftsEnabled').onchange = e => {
    enabled = e.target.checked;
    if (!enabled) release();
    else last = null;
    try {
      localStorage.setItem(preference, enabled ? '0' : '1');
      if (!enabled) localStorage.removeItem(downloadCopy);
      failed = false;
    } catch { failed = true; }
    check();
    render();
  };
  for (const event of ['click', 'change', 'pointerup', 'keyup']) {
    document.addEventListener(event, schedule, true);
  }
  window.addEventListener('storage', event => {
    if (event.key === preference) {
      enabled = event.newValue !== '1';
      if (!enabled) release();
      else last = null;
      check();
      render();
      return;
    }
    if (event.key === slot?.key || event.key === null) schedule();
    if (event.key?.startsWith(prefix) || event.key === null) {
      try { $('recoverDraft').hidden = !Object.keys(localStorage).some(key => key.startsWith(prefix) && key !== slot?.key); }
      catch { /* Opening the drafts panel reports storage failures. */ }
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) check(); });
  window.addEventListener('pagehide', check);
  window.addEventListener('beforeunload', event => {
    if (check()) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  status();
  render();
  return { schedule, saved, exported, check, confirmReplacement, fingerprint: () => signature(read()) };
}
