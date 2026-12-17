import { checkPlan, validPrompt, chatContextLimit, keyIdleMs, missionHelp, sceneryHelp, validKey, validMission, validSceneryPlan, validChatPlan, chatHelp } from './prompt-plan.mjs';
import './local-preview.css';

const site = 'https://linobr.github.io';
const loopback = 'http://127.0.0.1:41683';
const popupUrl = loopback + '/agc/#confirm-preview';
const reviewMs = 180000;
// The local service allows up to 90 s for a custom design. Allow time for
// opening the key session (5 s), request transit and receipt of the plan.
const requestMs = 105000;
const cleanupMs = 9000;
const $ = id => document.getElementById(id);
export const canLink = window === window.top && location.origin === site &&
  ['/agc/', '/agc/index.html'].includes(location.pathname);
export const inPopup = window === window.top && location.href === popupUrl;
export const sceneryUpdate = 'Update AGC Local and restart it to preview scenery with OpenAI. You can still use local scenery commands.';

export const chatUpdate = 'Update AGC Local and restart it to use free-form chat with OpenAI.';

const errors = {
  outdated: sceneryUpdate,
  shortContext: 'Update AGC Local for longer conversations or retry without extra context. Nothing was sent.',
  unavailable: 'Start the latest AGC Local on 127.0.0.1:41683 and try again. If it shows another port, use the local editor directly.',
  cancelled: 'Local preview cancelled. Your game is unchanged.',
  invalid: 'AGC Local could not return a supported edit. Try a local command.',
  key: 'OpenAI rejected the key. Check it in AGC Local.',
  sessionExpired: 'AGC Local session expired. Preview again to reconnect. Nothing was sent to OpenAI.',
  access: 'Check model access and key permissions in your OpenAI project.',
  quota: 'Check your OpenAI API credits and spending limit.',
  busy: 'OpenAI is busy. Wait and try again.',
  expired: 'Confirmation expired. No request was sent to OpenAI. Your prompt is still here. Choose Preview with OpenAI to try again.',
  timeout: 'The preview timed out. A confirmed request may have used API credits. AGC did not retry it.',
  failed: 'OpenAI could not complete the preview. Try again later or preview locally.',
};
function validResult(plan, mode) {
  if (mode === 'chat') return validChatPlan(plan);
  if (mode === 'scenery') return validSceneryPlan(plan);
  try { return mode === true ? validMission(plan) : !!checkPlan(plan); }
  catch { return false; }
}

// Both windows render the same absolute deadline. Background tabs may be
// throttled, so never infer how much time is left from the number of ticks.
function reviewClock(anchor, expires) {
  const clock = document.createElement('span');
  clock.className = 'review-clock';
  clock.setAttribute('role', 'timer');
  clock.setAttribute('aria-label', 'Time left to confirm');
  anchor.after(clock);
  function draw() {
    const seconds = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
    clock.textContent = 'Confirm within ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    clock.classList.toggle('urgent', seconds <= 30);
  }
  draw();
  const ticks = setInterval(draw, 1000);
  document.addEventListener('visibilitychange', draw);
  return () => {
    clearInterval(ticks);
    document.removeEventListener('visibilitychange', draw);
    clock.remove();
  };
}

// The key and server token stay in AGC Local. An optional, limited chat
// grant uses a private MessagePort bound to this document. A WindowProxy
// alone would survive navigation to a different project on the same origin.
const quickLimit = 5;
let companion = null, chatPort = null, remaining = 0, quickContext = false;
export const quickPreviewsLeft = () => companion && !companion.closed && chatPort ? remaining : 0;
function clearGrant() {
  chatPort?.close();
  chatPort = null;
  quickContext = false;
  remaining = 0;
}
export function disconnectLocalPreview() {
  clearGrant();
  const popup = companion;
  companion = null;
  if (popup && !popup.closed) popup.postMessage({ type: 'agc:disconnect' }, loopback);
}

export function requestLocalPreview(prompt, signal, mode, event) {
  if (!canLink || !validPrompt(prompt, mode === 'chat') || signal.aborted || ![false, true, 'scenery', 'chat'].includes(mode))
    throw new Error(errors.cancelled);
  const id = crypto.randomUUID();
  const resume = companion && !companion.closed;
  if (!resume) clearGrant();
  const direct = mode === 'chat' && quickPreviewsLeft() > 0;
  if (direct && !(event instanceof MouseEvent && event.type === 'click' && event.isTrusted &&
      event.currentTarget === $('previewPrompt') && !event.currentTarget.disabled))
    throw new Error('Click Preview with OpenAI to send this chat.');
  // Older popups silently ignore prompts above 400 UTF-16 units. Check
  // capability before sharing text, including on a previously granted port.
  if (direct && prompt.length > 400 && !quickContext) throw new Error(errors.shortContext);
  let popup = resume ? companion : null;
  try {
    if (resume && !direct) popup.focus();
    if (!resume) popup = window.open(popupUrl, '_blank', 'popup,width=510,height=720');
  }
  catch { /* Some browsers throw instead of returning null when pop-ups are blocked. */ }
  if (!popup) throw new Error('Allow pop-ups for this site to confirm a preview in AGC Local.');
  return new Promise((resolve, reject) => {
    let sent = false, checking = false, supportsReuse = false, finished = false;
    const status = $('promptStatus');
    let stopClock, showLocal;
    if (status && !direct) status.textContent = 'Connecting to AGC Local…';
    function showReview() {
      if (!status) return;
      status.textContent = 'Review in AGC Local · 127.0.0.1:41683';
      showLocal = document.createElement('button');
      showLocal.type = 'button';
      showLocal.className = 'primary-button';
      showLocal.textContent = 'Show AGC Local';
      // Only refocus the pending review. Never resend, reopen or grant consent.
      showLocal.onclick = () => {
        if (finished || signal.aborted || popup.closed) return;
        try { popup.focus(); } catch { /* Some browsers require switching tabs manually. */ }
        status.textContent = 'If the window stays hidden, switch to the AGC Local tab at 127.0.0.1:41683.';
      };
      $('cancelPrompt')?.before(showLocal);
    }
    function hideReview() {
      stopClock?.();
      showLocal?.remove();
      showLocal = null;
    }
    let offered = null, supportsContext = false;
    let timer = setTimeout(() => finish('unavailable'), 15000);
    const closed = setInterval(() => {
      if (popup.closed) finish(sent ? 'cancelled' : 'unavailable');
    }, 350);
    const cancel = () => {
      hideReview();
      if (!sent || popup.closed) return finish('cancelled');
      // Leave the window alive long enough to finish a pending key import
      // (5 seconds) and disconnect its session (3 seconds).
      clearTimeout(timer);
      popup.postMessage({ type: 'agc:cancel', id }, loopback);
      timer = setTimeout(() => finish('cancelled'), cleanupMs);
    };
    function finish(code, plan, keep = false, left = 0) {
      if (finished) return;
      finished = true;
      hideReview();
      clearTimeout(timer);
      clearInterval(closed);
      window.removeEventListener('message', receive);
      signal.removeEventListener('abort', cancel);
      if (keep && supportsReuse && !signal.aborted && !popup.closed) {
        companion = popup;
        if (offered && left === quickLimit) {
          clearGrant();
          chatPort = offered;
          quickContext = supportsContext;
          offered = null;
        }
        remaining = chatPort && Number.isInteger(left) && left > 0 && left <= quickLimit ? left : 0;
        if (!remaining) clearGrant();
        if (!direct) try { window.focus(); } catch { /* The popup also has a Back button. */ }
      } else {
        if (popup === companion) disconnectLocalPreview();
        popup.close();
      }
      offered?.close();
      if (plan) resolve({ plan, source: 'OpenAI via AGC Local' });
      else if (mode === 'chat' && code === 'outdated') reject(new Error(chatUpdate));
      else if (mode === 'chat' && code === 'invalid') reject(new Error(chatHelp));
      else if (mode === 'scenery' && code === 'invalid') reject(new Error(sceneryHelp));
      else if (mode === true && code === 'invalid') reject(new Error(missionHelp));
      else reject(new Error(typeof code === 'string' && Object.hasOwn(errors, code) ? errors[code] : errors.failed));
    }
    function receive({ origin, source, data }) {
      if (origin !== loopback || source !== popup || !data) return;
      if (!sent) {
        if (checking) {
          if (data.type !== 'agc:' + mode + '-ready' || data.id !== id) return;
          if (mode === 'chat') {
            supportsContext = Number.isInteger(data.contextLimit) && data.contextLimit >= chatContextLimit;
            if (prompt.length > 400 && !supportsContext) return finish('shortContext', null, resume);
          }
        } else {
          if (data.type !== 'agc:ready' || (resume && data.id !== id)) return;
          supportsReuse = data.supportsReuse === true;
        }
        if (!checking && (mode === 'scenery' || mode === 'chat')) {
          // Older AGC Local only knows missions and ordinary edits. Check the
          // popup before sharing any text.
          checking = true;
          clearTimeout(timer);
          timer = setTimeout(() => finish('outdated'), 5000);
          const channel = mode === 'chat' && supportsReuse && typeof MessageChannel === 'function' ? new MessageChannel() : null;
          offered = channel?.port1;
          popup.postMessage({ type: 'agc:' + mode + '-check', id }, loopback, channel ? [channel.port2] : []);
          return;
        }
        sent = true;
        clearTimeout(timer);
        // The popup owns both phases. This fallback covers an unresponsive
        // window even if confirmation happens at the very end of review.
        timer = setTimeout(() => finish('timeout'), reviewMs + requestMs + cleanupMs);
        const option = mode === 'chat' ? { chat: true } : mode === 'scenery' ? { scenery: true } : { mission: mode };
        if (supportsReuse) option.allowReuse = true;
        showReview();
        popup.postMessage({ type: 'agc:preview', id, prompt, ...option }, loopback);
      } else if (data.id === id) {
        if (signal.aborted) return finish('cancelled');
        if (showLocal && data.type === 'agc:reviewing' && !stopClock &&
            Number.isSafeInteger(data.expires) && data.expires <= Date.now() + reviewMs)
          stopClock = reviewClock(status, data.expires);
        if (showLocal && data.type === 'agc:sending') {
          hideReview();
          status.textContent = 'Confirmed in AGC Local. Requesting your preview…';
          if (!quickPreviewsLeft() && $('promptUsage'))
            $('promptUsage').textContent = 'This preview may use API credits. AGC won’t retry automatically.';
        }
        if (data.type === 'agc:error') finish(data.code, null, data.keep === true, data.remaining);
        if (data.type === 'agc:plan') {
          if (validResult(data.plan, mode)) finish(null, data.plan, data.keep === true, data.remaining);
          else finish('invalid');
        }
      }
    }
    window.addEventListener('message', receive);
    signal.addEventListener('abort', cancel, { once: true });
    if (direct) {
      sent = supportsReuse = true;
      clearTimeout(timer);
      timer = setTimeout(() => finish('timeout'), requestMs + cleanupMs);
      chatPort.postMessage({ type: 'agc:quick', id, prompt });
    } else if (resume) popup.postMessage({ type: 'agc:resume', id }, loopback);
  });
}

// Each regular preview needs its own local approval. A separate, explicit
// approval can delegate five subsequent chat submissions to the linked page.
export function confirmLocalPreview({ prepareImport, clear, showError, post, submit, revoke }) {
  const owner = window.opener;
  const dialog = $('aiDialog'), key = $('aiKey'), enable = $('aiEnable');
  const remember = $('aiRemember'), single = $('aiSingle'), review = $('aiReviewPrompt');
  const disconnect = $('aiDisconnect'), back = $('aiDone'), cancel = $('aiLater');
  const quick = $('aiQuick'), options = $('aiSessionOptions');
  let offer = null, granted = null, left = 0, idleDeadline = 0;
  const used = new Set();
  let request = null, session = null, opening = null, ended = false, idle, reviewDeadline, timer;
  let resumedId = null;
  document.title = 'AGC Local · Confirm preview';
  $('aiTitle').textContent = 'Confirm one preview';
  $('aiPrivacy').textContent = 'Waiting for a prompt from the AGC web editor…';
  cancel.textContent = 'Cancel';
  single.checked = true;
  key.onkeydown = null;
  back.textContent = 'Back to editor';
  back.onclick = () => owner?.focus();
  dialog.showModal();

  const closed = setInterval(() => { if (!owner || owner.closed) end('cancelled'); }, 500);
  function expireReview() {
    // Timing out one review must not shorten the independent idle limit.
    if (session && request && !request.sent) finish(request, 'expired');
    else end('expired');
  }
  function deadline() {
    clearTimeout(timer);
    reviewDeadline = Date.now() + reviewMs;
    timer = setTimeout(expireReview, reviewMs);
  }
  deadline();

  // Key reuse and a grant to send paid chats are separate choices. Only an
  // explicit selection on this review can issue a new grant.
  function updateOptions() {
    const reuse = request.allowReuse && remember.checked;
    const canGrant = reuse && request.mode === 'chat' && offer?.id === request.id && !left;
    if (!canGrant) quick.checked = false;
    $('aiQuickOption').hidden = $('aiQuickNote').hidden = !canGrant;
    const note = session ? $('aiUsage') : $('aiNote');
    note.hidden = false;
    if (!request.allowReuse)
      note.textContent = 'One request only. Reload the updated web editor to enable key reuse.';
    else if (!reuse)
      note.textContent = 'This request only. AGC Local will clear the key afterwards.';
    else if (quick.checked)
      note.textContent = 'This preview also allows 5 more paid chats from this editor tab.';
    else
      note.textContent = session ? 'Key active in this window. No need to enter it again.' :
        'Keep this window open. Your key will be reused for this tab until you disconnect or leave it idle for 8 hours.';
  }
  function showOptions() {
    options.hidden = !request.allowReuse;
    options.open = false;
    remember.checked = request.allowReuse;
    quick.checked = false;
    updateOptions();
  }
  remember.onchange = quick.onchange = () => {
    if (request && !request.sent) updateOptions();
  };
  function resetReview() {
    request?.stopClock?.();
    offer?.port.close();
    offer = null;
    quick.checked = false;
    options.hidden = true;
    $('aiQuickOption').hidden = $('aiQuickNote').hidden = true;
    clearTimeout(timer);
    clear();
    review.textContent = '';
    review.hidden = $('aiImport').hidden = enable.hidden = true;
    disconnect.hidden = back.hidden = true;
    request?.controller.abort();
    request = null;
  }
  function reply(id, code, plan, keep) {
    if (!id || !owner || owner.closed) return;
    const message = plan ? { type: 'agc:plan', id, plan } : { type: 'agc:error', id, code };
    if (keep) message.keep = true;
    if (keep && left) message.remaining = left;
    owner.postMessage(message, site);
  }
  async function end(code, plan, pendingId) {
    if (ended) return;
    ended = true;
    granted?.close();
    granted = null;
    left = 0;
    clearTimeout(idle);
    clearInterval(closed);
    window.removeEventListener('message', receive);
    const id = request?.id ?? pendingId;
    resetReview();
    $('aiPrivacy').textContent = 'Closing this local session…';
    const token = session || (opening && await opening.catch(() => null));
    session = opening = null;
    if (token) await revoke(token);
    reply(id, code, plan, false);
    if (!id) window.close();
    else setTimeout(() => window.close(), 1000);
  }
  function finish(current, code, plan) {
    if (ended || current !== request) return;
    if (!session || !current.reuse || ['key', 'sessionExpired', 'unavailable', 'outdated'].includes(code))
      return end(code, plan);
    resetReview();
    $('aiTitle').textContent = 'Ready for your next prompt';
    $('aiPrivacy').textContent = left
      ? 'Keep this window open. Chat previews left without another local confirmation: ' + left + '. Each can use API credits.'
      : 'Keep this window open. Return to the editor to write your next prompt. Confirm the next request here.';
    $('aiUsage').textContent = 'Disconnect here or in the editor. Your key expires after 8 hours of inactivity.';
    $('aiUsage').hidden = disconnect.hidden = back.hidden = false;
    cancel.hidden = true;
    reply(current.id, code, plan, true);
    if (!current.direct) try { owner.focus(); } catch { /* Browser focus preferences apply. */ }
  }
  function cancelReview() {
    if (request && !request.sent && session) finish(request, 'cancelled');
    else end('cancelled');
  }
  window.addEventListener('pagehide', () => end('cancelled'), { once: true });
  disconnect.onclick = $('aiClose').onclick = () => end('cancelled');
  cancel.onclick = cancelReview;
  dialog.oncancel = event => { event.preventDefault(); cancelReview(); };

  async function receive({ origin, source, data, ports }) {
    if (origin !== site || !owner || source !== owner || ended || !data) return;
    if (data.type === 'agc:disconnect') return end('cancelled');
    if (request && data.type === 'agc:cancel' && data.id === request.id) return end('cancelled');
    if (request || typeof data.id !== 'string' || data.id.length !== 36) return;
    if (data.type === 'agc:resume' && session) {
      resumedId = data.id;
      owner.postMessage({ type: 'agc:ready', id: data.id, supportsReuse: true }, site);
      return;
    }
    if (session && resumedId !== data.id) return;
    if (data.type === 'agc:chat-check' || data.type === 'agc:scenery-check') {
      offer?.port.close();
      offer = data.type === 'agc:chat-check' && ports?.length === 1 ? { id: data.id, port: ports[0] } : null;
      const ready = { type: data.type.replace('-check', '-ready'), id: data.id };
      if (data.type === 'agc:chat-check') ready.contextLimit = chatContextLimit;
      owner.postMessage(ready, site);
      return;
    }
    const allowed = data.allowReuse === true;
    if (data.type !== 'agc:preview' || Object.keys(data).length !== (allowed ? 5 : 4) ||
        (session && !allowed) || !validPrompt(data.prompt, data.chat === true) ||
        (data.chat !== true && data.scenery !== true && typeof data.mission !== 'boolean')) return;
    resumedId = null;
    if (session && Date.now() >= idleDeadline) return end('sessionExpired', null, data.id);
    const current = request = {
      id: data.id, prompt: data.prompt, controller: new AbortController(), reuse: !!session,
      allowReuse: allowed,
      mode: data.chat === true ? 'chat' : data.scenery === true ? 'scenery' : data.mission,
    };
    deadline();
    const expires = session ? Math.min(reviewDeadline, idleDeadline) : reviewDeadline;
    current.stopClock = reviewClock($('aiPrivacy'), expires);
    owner.postMessage({ type: 'agc:reviewing', id: current.id, expires }, site);
    $('aiTitle').textContent = current.mode === 'chat' ? 'Confirm one chat request' :
      current.mode === 'scenery' ? 'Confirm one scenery preview' :
      current.mode ? 'Confirm one mission preview' : 'Confirm one preview';
    $('aiPrivacy').textContent = 'Check this prompt from linobr.github.io. Confirming sends it to OpenAI and may use API credits. Your scan stays in the editor.';
    review.textContent = current.prompt;
    review.hidden = cancel.hidden = false;
    back.hidden = true;
    enable.textContent = 'Confirm and preview with OpenAI';
    showOptions();
    if (session) {
      enable.hidden = enable.disabled = false;
      // A repeated Enter press must not authorize a newly arrived prompt.
      review.focus();
      return;
    }
    single.parentElement.hidden = allowed;
    await prepareImport();
    single.disabled = true;
    if (!ended && current === request && key.disabled) end('unavailable');
  }

  function grant(port) {
    granted = port;
    left = quickLimit;
    used.clear();
    port.onmessage = ({ data }) => {
      if (ended || granted !== port || !left || !session || request || resumedId ||
          data?.type !== 'agc:quick' || typeof data.id !== 'string' || data.id.length !== 36 ||
          used.has(data.id) || !validPrompt(data.prompt, true)) return;
      if (!owner || owner.closed) return end('cancelled');
      if (Date.now() >= idleDeadline) return end('sessionExpired', null, data.id);
      // A failed or cancelled request may have been billed. Spend the slot
      // before dispatch, never on receipt of a successful response.
      used.add(data.id);
      if (!--left) {
        port.close();
        granted = null;
      }
      const current = request = { id: data.id, prompt: data.prompt, mode: 'chat',
        direct: true, reuse: true, controller: new AbortController() };
      $('aiTitle').textContent = 'Requesting chat preview…';
      $('aiPrivacy').textContent = 'Sent from the linked editor. This request may use API credits.';
      $('aiUsage').hidden = true;
      void send(current);
    };
  }
  enable.onclick = event => {
    const current = request;
    if (!event.isTrusted || !current || current.sent || ended || (!session && key.disabled)) return;
    if (Date.now() >= reviewDeadline) return expireReview();
    if (!session && !validKey(key.value.trim())) {
      showError('Paste one project key starting with sk- or import a plain text file.');
      key.select();
      return;
    }
    if (session && Date.now() >= idleDeadline) return end('sessionExpired');
    current.reuse = current.allowReuse && remember.checked;
    if (current.reuse && quick.checked && current.mode === 'chat' && !left && offer?.id === current.id) {
      grant(offer.port);
      offer = null;
    }
    void send(current);
  };
  async function send(current) {
    current.sent = true;
    current.stopClock?.();
    if (!current.direct && !owner.closed) owner.postMessage({ type: 'agc:sending', id: current.id }, site);
    options.hidden = true;
    clearTimeout(timer);
    timer = setTimeout(() => end('timeout'), requestMs);
    if (!session) {
      const body = { key: key.value.trim(), ...(!current.reuse && { single: true }) };
      opening = post(body, AbortSignal.timeout(5000)).then(async response => {
        const id = response.ok && (await response.json()).token;
        return typeof id === 'string' ? id : null;
      });
    }
    clear();
    enable.disabled = $('aiChoose').disabled = true;
    enable.textContent = 'Requesting preview…';
    try {
      if (!session) {
        const token = await opening;
        if (ended) return;
        opening = null;
        session = token;
      }
      if (owner.closed) return end('cancelled');
      if (!session) return end('unavailable');
      clearTimeout(idle);
      idleDeadline = Date.now() + keyIdleMs;
      idle = setTimeout(() => end('expired'), keyIdleMs);
      const response = await submit(session, current.prompt, current.controller.signal, current.mode);
      if (ended) return;
      if (['chat', 'scenery'].includes(current.mode) && [400, 404, 413].includes(response.status)) return end('outdated');
      if (response.status === 429) {
        const error = await response.json().catch(() => null);
        return finish(current, error?.error === 'quota' ? 'quota' : 'busy');
      }
      if (response.status === 401) {
        const error = await response.json().catch(() => null);
        return finish(current, error?.error === 'key' ? 'key' : 'sessionExpired');
      }
      if (!response.ok) return finish(current, ({ 403: 'access', 422: 'invalid', 504: 'timeout' })[response.status] || 'failed');
      const { plan } = await response.json();
      if (validResult(plan, current.mode)) finish(current, null, plan);
      else finish(current, 'invalid');
    } catch { finish(current, 'failed'); }
  }
  window.addEventListener('message', receive);
  owner?.postMessage({ type: 'agc:ready', supportsReuse: true }, site);
}
