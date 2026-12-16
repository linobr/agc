const minimumAge = 15 * 60 * 1000;
const editorEntry = /^\/agc\/assets\/index-[\w-]+\.js$/;

// Only check on returning to a long-lived Pages tab. Local editors, exported
// games and embedded pages must not contact the site for updates.
export function watchEditorUpdate() {
  if (window !== window.top || location.origin !== 'https://linobr.github.io' ||
      !['/agc/', '/agc/index.html'].includes(location.pathname)) return;
  const loaded = new URL(import.meta.url).pathname;
  if (!editorEntry.test(loaded)) return;
  let lastCheck = Date.now();
  async function onReturn() {
    if (document.hidden || !navigator.onLine || Date.now() - lastCheck < minimumAge) return;
    lastCheck = Date.now();
    try {
      const response = await fetch('/agc/editor-version.json', {
        cache: 'no-cache', mode: 'same-origin', redirect: 'error', credentials: 'omit',
        referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return;
      const entry = (await response.json())?.['index.html'];
      if (entry?.isEntry !== true || typeof entry.file !== 'string') return;
      const deployed = '/agc/' + entry.file;
      if (!editorEntry.test(deployed) || loaded === deployed) return;
    } catch {
      // A missing manifest or an offline tab does not indicate an update.
      return;
    }
    document.removeEventListener('visibilitychange', onReturn);
    showUpdate();
  }
  document.addEventListener('visibilitychange', onReturn);
}

function showUpdate() {
  const notice = document.createElement('div');
  notice.id = 'editorUpdate';
  notice.className = 'project-notice';
  const message = document.createElement('span');
  message.setAttribute('role', 'status');
  message.textContent = 'AGC update available. Save your project and copy any unsent prompt before refreshing.';
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.textContent = 'Dismiss';
  dismiss.onclick = () => notice.remove();
  notice.append(message, dismiss);
  document.querySelector('.topbar').after(notice);
}
