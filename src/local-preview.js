import { checkPlan, containsKey, missionHelp, validKey, validMission } from './prompt-plan.mjs';
import './local-preview.css';

const site = 'https://linobr.github.io';
const loopback = 'http://127.0.0.1:41683';
const popupUrl = loopback + '/agc/#confirm-preview';
const $ = id => document.getElementById(id);
export const canLink = window === window.top && location.origin === site &&
  ['/agc/', '/agc/index.html'].includes(location.pathname);
export const inPopup = window === window.top && location.href === popupUrl;

const errors = {
  unavailable: 'Start the latest AGC Local on 127.0.0.1:41683 and try again. If it shows another port, use the local editor directly.',
  cancelled: 'Local preview cancelled. Your game is unchanged.',
  invalid: 'AGC Local could not return a supported edit. Try a local command.',
  key: 'OpenAI rejected the key. Check it in AGC Local.',
  access: 'Check model access and key permissions in your OpenAI project.',
  busy: 'Check your OpenAI credits and request limits, or try again later.',
  timeout: 'The preview timed out. Reopen AGC Local to try again.',
  failed: 'OpenAI could not complete the preview. Try again later or preview locally.',
};
const validText = text => typeof text === 'string' && text.trim() && text.length <= 400 &&
  text.isWellFormed() && !containsKey(text);
function validResult(plan, mission) {
  try { return mission ? validMission(plan) : !!checkPlan(plan); }
  catch { return false; }
}

// Always open a fresh window from the user's preview click. No key, token,
// prompt, or scene data belongs in a URL, a window name or browser storage.
export function requestLocalPreview(prompt, signal, mission) {
  if (!canLink || !validText(prompt) || signal.aborted) throw new Error(errors.cancelled);
  const id = crypto.randomUUID();
  let popup;
  try { popup = window.open(popupUrl, '_blank', 'popup,width=510,height=720'); }
  catch { /* Some browsers throw instead of returning null when pop-ups are blocked. */ }
  if (!popup) throw new Error('Allow pop-ups for this site to confirm a preview in AGC Local.');
  return new Promise((resolve, reject) => {
    let sent = false, timer = setTimeout(() => finish('unavailable'), 15000);
    const closed = setInterval(() => {
      if (popup.closed) finish(sent ? 'cancelled' : 'unavailable');
    }, 350);
    const cancel = () => {
      if (!sent || popup.closed) return finish('cancelled');
      // Leave the window alive long enough to finish a pending key import
      // (5 seconds) and disconnect its session (3 seconds).
      popup.postMessage({ type: 'agc:cancel', id }, loopback);
      timer = setTimeout(() => finish('cancelled'), 9000);
    };
    function finish(code, plan) {
      clearTimeout(timer);
      clearInterval(closed);
      window.removeEventListener('message', receive);
      signal.removeEventListener('abort', cancel);
      popup.close();
      if (plan) resolve({ plan, source: 'OpenAI via AGC Local' });
      else if (mission && code === 'invalid') reject(new Error(missionHelp));
      else reject(new Error(typeof code === 'string' && Object.hasOwn(errors, code) ? errors[code] : errors.failed));
    }
    function receive({ origin, source, data }) {
      if (origin !== loopback || source !== popup || !data) return;
      if (!sent && data.type === 'agc:ready') {
        sent = true;
        clearTimeout(timer);
        popup.postMessage({ type: 'agc:preview', id, prompt, mission }, loopback);
      } else if (sent && data.id === id) {
        if (signal.aborted) return finish('cancelled');
        if (data.type === 'agc:error') finish(data.code);
        if (data.type === 'agc:plan') {
          if (validResult(data.plan, mission)) finish(null, data.plan);
          else finish('invalid');
        }
      }
    }
    window.addEventListener('message', receive);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

// This side runs only in the local editor. A browser origin can host other
// projects, so approval always requires a local click on the displayed text.
export function confirmLocalPreview({ prepareImport, clear, showError, post, submit, revoke }) {
  const owner = window.opener;
  const dialog = $('aiDialog'), key = $('aiKey'), enable = $('aiEnable');
  const controller = new AbortController();
  let request, opening, token, done = false;
  document.title = 'AGC Local · Confirm preview';
  $('aiTitle').textContent = 'Confirm one preview';
  $('aiPrivacy').textContent = 'Waiting for a prompt from the AGC web editor…';
  $('aiLater').textContent = 'Cancel';
  $('aiSingle').checked = true;
  $('aiNote').textContent = 'Your key stays in AGC Local for this request. A cancelled or failed request can still use API credits.';
  enable.textContent = 'Confirm and preview with OpenAI';
  key.onkeydown = null;
  dialog.showModal();

  const timer = setTimeout(() => finish('timeout'), 180000);
  const closed = setInterval(() => { if (!owner || owner.closed) finish('cancelled'); }, 500);
  async function finish(code, plan) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    clearInterval(closed);
    controller.abort();
    window.removeEventListener('message', receive);
    clear();
    $('aiReviewPrompt').textContent = '';
    $('aiReviewPrompt').hidden = true;
    $('aiImport').hidden = enable.hidden = true;
    $('aiPrivacy').textContent = 'Closing this local session…';
    // Keepalive alone is unreliable on popup close. Wait for the bounded
    // cleanup, even on cancellation, without losing a valid result on error.
    const session = token || (opening && await opening.catch(() => null));
    token = opening = null;
    if (session) await revoke(session);
    if (request && !owner.closed) {
      const id = request.id;
      owner.postMessage(plan ? { type: 'agc:plan', id, plan } : { type: 'agc:error', id, code }, site);
    }
    request = null;
    // The owner closes the popup after receiving the result.
    setTimeout(() => window.close(), 1000);
  }
  const cancel = () => finish('cancelled');
  window.addEventListener('pagehide', cancel, { once: true });
  $('aiLater').onclick = $('aiClose').onclick = cancel;
  dialog.oncancel = event => { event.preventDefault(); cancel(); };

  async function receive({ origin, source, data }) {
    if (origin !== site || !owner || source !== owner || done) return;
    if (request && data?.type === 'agc:cancel' && data.id === request.id) return cancel();
    if (request || data?.type !== 'agc:preview' || typeof data.id !== 'string' || data.id.length !== 36 ||
        typeof data.mission !== 'boolean' || !validText(data.prompt)) return;
    request = data;
    if (request.mission) $('aiTitle').textContent = 'Confirm one mission preview';
    $('aiPrivacy').textContent = 'Check this prompt from linobr.github.io. Confirming sends it to OpenAI and may use API credits. Your scan stays in the editor.';
    $('aiReviewPrompt').textContent = request.prompt;
    $('aiReviewPrompt').hidden = false;
    await prepareImport();
    $('aiSingle').disabled = true;
    if (key.disabled) finish('unavailable');
  }
  enable.onclick = async event => {
    if (!event.isTrusted || key.disabled || !request || done) return;
    if (!validKey(key.value.trim())) {
      showError('Paste one project key starting with sk- or import a plain text file.');
      key.select();
      return;
    }
    opening = post({ key: key.value.trim(), single: true }, AbortSignal.timeout(5000)).then(async response => {
      const id = response.ok && (await response.json()).token;
      return typeof id === 'string' ? id : null;
    });
    clear();
    enable.disabled = $('aiChoose').disabled = true;
    enable.textContent = 'Requesting preview…';
    try {
      token = await opening;
      if (done || owner.closed) return finish('cancelled');
      if (!token) return finish('unavailable');
      const response = await submit(token, request.prompt, controller.signal, request.mission);
      if (!response.ok) return finish(({ 401: 'key', 403: 'access', 422: 'invalid', 429: 'busy', 504: 'timeout' })[response.status] || 'failed');
      const { plan } = await response.json();
      if (!done && validResult(plan, request.mission)) finish(null, plan);
      else finish('invalid');
    } catch { finish('failed'); }
  };
  window.addEventListener('message', receive);
  owner?.postMessage({ type: 'agc:ready' }, site);
}
