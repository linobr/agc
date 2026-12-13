import { parseProject } from './project.js';
import { containsKey } from './prompt-plan.mjs';

const $ = id => document.getElementById(id);
const prefix = 'agc.draft.v1.';
const preference = 'agc.disableDrafts';
const downloadCopy = 'agc.lastDownload.v1';
const isDownload = key => key === downloadCopy || key.startsWith(downloadCopy + '.');
const maxDownloads = 8;

// Camera navigation and tool selection are saved, but are not edits by themselves.
function signature({ editor, ...settings }) {
  return JSON.stringify(settings);
}

// Only a reload may reuse this tab's slots. New tabs, including duplicated
// tabs with cloned sessionStorage, must never take ownership of the originals.
export function initDrafts({ read, serialize, open, save, newId, busy }) {
  const button = $('draftsBtn'), panel = $('draftsDialog'), guard = $('unsavedDialog');
  let baseline = signature(read()), slot = null, timer, enabled = true, dirty = false;
  let failed = false, last = baseline;
  let owner = newId();
  try {
    if (performance.getEntriesByType('navigation')[0]?.type === 'reload')
      owner = sessionStorage.getItem('agc.tab') || owner;
    sessionStorage.setItem('agc.tab', owner);
  } catch { /* An isolated slot still works when tab storage is unavailable. */ }
  // Repeat saves of this working scene replace its own copy. Starting another
  // scene must not erase the only backup of a cancelled download in this tab.
  const newDownloadKey = () => downloadCopy + '.' + newId();
  let downloadKey = newDownloadKey(), backup = null;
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
    const raw = JSON.stringify({ time: Date.now(), owner, project: data });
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
  function verifyBackup() {
    // The browser never confirms a download. If its local fallback vanished,
    // protect the scene again without re-creating a deliberately deleted copy.
    if (!backup || isCurrent(backup)) return;
    backup = null;
    baseline = null;
    dirty = true;
    status();
  }
  function check() {
    clearTimeout(timer);
    verifyBackup();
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
  function beginScene(restored = null) {
    // A tab recovering its own download resumes that specific scene. Copies
    // opened from other tabs keep a separate identity even across reloads.
    downloadKey = restored && isDownload(restored.key) && JSON.parse(restored.raw).owner === owner
      ? restored.key : newDownloadKey();
    markSaved(restored);
  }
  function beginEditedScene() {
    // A new scan with retained objects needs its own download backup.
    // Keep those objects recoverable as unsaved work, even before the next edit.
    downloadKey = newDownloadKey();
    backup = null;
    baseline = last = null;
    check();
    render();
  }
  function markSaved(restored = null, download = null) {
    clearTimeout(timer);
    backup = download;
    if (!restored || restored.key !== slot?.key) release();
    // A restoration is a new working copy unless this tab owns the draft.
    // Saving or discarding it cannot release another tab's recovery slot.
    slot = restored && !isDownload(restored.key) && JSON.parse(restored.raw).owner === owner ? restored : null;
    last = signature(read());
    baseline = restored ? null : last;
    dirty = !!restored;
    if (restored && !slot) {
      last = null;
      check();
    }
    status();
    render();
  }
  function exported(keepDraft = false) {
    // A download click cannot tell us whether the browser saved the file.
    // Without a recoverable copy, keep the ordinary unsaved-change guard.
    let download;
    try {
      if (!canStore()) {
        check();
        return false;
      }
      const copies = Object.keys(localStorage).filter(isDownload);
      if (!copies.includes(downloadKey) && copies.length >= maxDownloads) throw new Error();
      const data = read(), raw = snapshot(data), unchanged = signature(data) === baseline;
      localStorage.setItem(downloadKey, raw);
      // An unchanged imported project still has its original file.
      if (backup || !unchanged) download = { key: downloadKey, raw };
      if (keepDraft && unchanged) backup = download;
      failed = false;
    } catch {
      // Keep any existing recovery slot and the unsaved-change warning.
      dirty = signature(read()) !== baseline;
      failed = true;
      status();
      return false;
    }
    if (keepDraft) check();
    else markSaved(null, download);
    return true;
  }
  function isCurrent(item) {
    if (!item) return true;
    try { return localStorage.getItem(item.key) === item.raw; }
    catch { return false; }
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
      for (const key of Object.keys(localStorage).filter(key => key.startsWith(prefix) || isDownload(key))) {
        const raw = localStorage.getItem(key);
        try {
          const { time, project } = JSON.parse(raw);
          const text = JSON.stringify(project);
          if (containsKey(text)) throw new Error();
          const validated = parseProject(text);
          // Bad or missing metadata must not block recovery of a valid project.
          const modified = Number.isFinite(time) && Number.isFinite(new Date(time).getTime()) ? time : 0;
          items.push({ key, raw, time: modified, project: validated, text });
        } catch { items.push({ key, raw, time: 0 }); }
      }
      for (const item of items.sort((a, b) => b.time - a.time)) {
        const row = document.createElement('div'), title = document.createElement('span');
        const restore = document.createElement('button'), remove = document.createElement('button');
        const model = item.project?.objects.find(entry => entry.kind === 'model');
        const copy = isDownload(item.key), active = item.key === slot?.key;
        const date = item.time ? ' · ' + new Date(item.time).toLocaleString() : '';
        const name = item.project ? (model?.name || item.project.objects[0]?.name || 'Scene') + date
          : 'Unreadable draft';
        title.textContent = (copy ? 'Last download · ' : active ? 'Current draft · ' : '') + name;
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
            verifyBackup();
            render();
          } catch { list.textContent = 'Storage unavailable.'; }
        };
        // Offer the last valid snapshot even when recent edits cannot be stored.
        row.append(title, restore);
        if (!active) row.append(remove);
        list.append(row);
      }
      if (!items.length) list.textContent = 'No saved drafts yet.';
      if (items.filter(item => isDownload(item.key)).length >= maxDownloads)
        list.prepend('Download backup limit reached. Delete an older copy to make room for a new project.');
      $('recoverDraft').hidden = !items.some(item => !isDownload(item.key) && item.key !== slot?.key);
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
      if (!enabled) for (const key of Object.keys(localStorage).filter(isDownload)) localStorage.removeItem(key);
      failed = false;
    } catch { failed = true; }
    check();
    render();
  };
  for (const event of ['click', 'change', 'pointerup', 'keyup']) {
    document.addEventListener(event, schedule, true);
  }
  window.addEventListener('storage', event => {
    if (event.key === downloadKey || event.key === null) verifyBackup();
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
  function flush() {
    // A reload can happen before a focused inspector field fires change.
    // Commit through the editor's validation. Never touch prompt or key input.
    const field = document.activeElement;
    if (field?.matches('.inspector input:is([type="number"],[type="text"],:not([type]))')) field.blur();
    return check();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', event => {
    if (flush()) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  status();
  render();
  return { schedule, beginScene, beginEditedScene, exported, check, isCurrent, confirmReplacement, fingerprint: () => signature(read()) };
}
