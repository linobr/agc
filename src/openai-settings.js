import { missionHelp, sceneryHelp, unsupported, keyIdleMs, validKey, validSceneryPlan, validChatPlan, chatHelp } from './prompt-plan.mjs';
import { canLink, inPopup, quickPreviewsLeft, requestLocalPreview, confirmLocalPreview, disconnectLocalPreview, sceneryUpdate, chatUpdate } from './local-preview.js';

const $ = id => document.getElementById(id);
const endpoint = import.meta.env.BASE_URL + 'api/openai';
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) && window === window.top;
const dismissed = 'agc.openai.dismissed';
const options = { mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store' };

function post(body, signal, keepalive = false) {
  if (!local) throw new Error('OpenAI requires AGC Local.');
  return fetch(endpoint, {
    ...options, method: 'POST', signal, keepalive,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

function submit(token, prompt, signal, mode) {
  const option = mode === 'chat' ? { chat: true } : mode === 'scenery' ? { scenery: true } : mode === true ? { mission: true } : {};
  return post({ token, prompt, ...option }, signal);
}

// No login state or credentials in browser storage, projects or game exports.
export function initOpenAiSettings(onChange) {
  const dialog = $('aiDialog'), key = $('aiKey'), file = $('aiFile'), enable = $('aiEnable');
  const settings = $('aiSettings'), welcome = $('aiWelcome'), error = $('aiError');
  const limit = $('aiSingle');
  let returnToPrompt = false, singleInFlight = false, idleDeadline = 0;
  let token = null, generation = 0, verified = false, expiry, single = false, attempts = 0, linked = false;
  const limited = () => single && attempts > 0;
  // A failed request still counts. Never suggest a second attempt in a
  // session that can now only preview commands locally.
  const retry = (cause, advice) => cause + ' ' + (limited() ? 'Reconnect in AI settings for another OpenAI request.' : advice);
  const timeoutMessage = () => linked ? 'AGC Local timed out. Open a new preview and confirm it in the local window.'
    : retry('OpenAI timed out.', 'Try a shorter prompt.');
  function usage() {
    if (linked && quickPreviewsLeft()) return 'Chat previews left in this tab: ' + quickPreviewsLeft() + ' · Uses API credits. Other previews need local confirmation.';
    if (linked) return 'Confirm in AGC Local. For up to 5 more chats, open Advanced options there.';
    if (limited()) return 'One-request limit reached. Use local previews or reconnect in AI settings.';
    if (single) return 'One OpenAI request available in this session.';
    return 'OpenAI requests in this session · ' + attempts;
  }
  function renewExpiry() {
    clearTimeout(expiry);
    idleDeadline = Date.now() + keyIdleMs;
    expiry = setTimeout(() => {
      if (!token) return;
      disconnect('OpenAI session expired. Reconnect in AI settings.');
    }, keyIdleMs);
  }
  try { welcome.hidden = localStorage.getItem(dismissed) === '1'; } catch { welcome.hidden = false; }
  function skip() {
    welcome.hidden = true;
    try { localStorage.setItem(dismissed, '1'); } catch { /* Private browsing. */ }
  }
  function showError(text = '') {
    error.textContent = text;
    error.hidden = !text;
  }
  function clear() {
    generation++;
    key.value = file.value = '';
    $('aiChecking').hidden = true;
    key.disabled = true;
    showError();
  }
  function close(toPrompt = false) {
    returnToPrompt = toPrompt;
    clear();
    dialog.close();
  }
  function render() {
    const active = !!token || linked;
    const spent = !!token && limited();
    $('aiSettingsLabel').textContent = active ? 'OpenAI' : 'AI setup';
    settings.title = spent ? 'One-request limit reached' : linked ? 'OpenAI via AGC Local' : active ? (verified ? 'OpenAI connected' : 'OpenAI key loaded · Unverified') : 'AI settings';
    settings.classList.toggle('unverified', !!token && (!verified || spent));
    $('aiKeyStatus').textContent = token ? (verified ? 'API connection verified' : spent ? 'API connection unverified' : 'Key loaded · Not verified yet') : '';
    $('aiKeyStatus').hidden = !token;
    settings.classList.toggle('connected', active);
    $('aiTitle').textContent = spent ? 'One-request limit reached' : linked ? 'OpenAI via AGC Local' : active ? (verified ? 'OpenAI connected' : 'Key loaded') : 'Use OpenAI';
    $('aiDisconnect').hidden = $('aiDone').hidden = !active;
    $('aiUsage').hidden = !token;
    $('aiActive').hidden = !token || spent;
    $('aiLinked').hidden = !linked;
    $('aiUsage').textContent = active ? usage() : '';
    $('aiImport').hidden = $('aiDownload').hidden = true;
    // Keep Done and Disconnect available while a preview is underway. Once
    // settled, the spent session can be replaced without closing the dialog.
    enable.hidden = !spent || singleInFlight;
    enable.textContent = spent ? 'Reconnect' : 'Use OpenAI';
    if (spent) enable.disabled = singleInFlight;
    $('aiLater').hidden = active;
  }
  async function open(event) {
    if (dialog.open) return;
    // Pointer clicks do not always focus buttons in WebKit. Record the
    // invoking control explicitly before the modal takes over focus.
    const opener = event.currentTarget;
    returnToPrompt = false;
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      if (returnToPrompt && $('promptPanel')?.hidden === false) {
        const tab = document.querySelector('[data-panel="promptPanel"]:enabled');
        if (tab) return tab.click();
      }
      (opener.getClientRects().length ? opener : settings).focus({ preventScroll: true });
    }, { once: true });
    clear();
    render();
    $('aiKeyHelp').open = $('aiAdvanced').open = false;
    dialog.showModal();
    if (token || linked) return $('aiDone').focus();
    await prepareImport();
  }
  async function prepareImport() {
    if (import.meta.env.VITE_AGC_STATIC_KIT==='1') {
      showError('This offline editor uses built-in rules. Open the full AGC Local editor for OpenAI.');
      return;
    }
    if (!local) {
      $('aiSaveScene').textContent = 'Save Project';
      $('aiDownload').hidden = false;
      return;
    }
    const version = generation;
    try {
      // A large scene can delay processing the loopback response during
      // startup. This is a read-only check, never repeat a paid request.
      $('aiChecking').hidden = false;
      const res = await fetch(endpoint, { ...options, signal: AbortSignal.timeout(15000) });
      if (!res.ok || (await res.json()).available !== true) throw new Error();
      if (generation !== version || !dialog.open) return;
      $('aiImport').hidden = enable.hidden = false;
      limit.disabled = key.disabled = enable.disabled = $('aiChoose').disabled = false;
      key.focus();
    } catch {
      if (generation === version) showError('Local AI service unavailable. Start AGC Local and try again.');
    } finally {
      if (generation === version) $('aiChecking').hidden = true;
    }
  }
  function revoke(id) {
    if (id) return post({ token: id, disconnect: true }, AbortSignal.timeout(3000), true).catch(() => {});
  }
  function endSession(reason) {
    if (!token && !linked) return;
    clearTimeout(expiry);
    if (linked) disconnectLocalPreview();
    revoke(token);
    token = null;
    linked = false;
    singleInFlight = false;
    verified = false;
    render();
    onChange(typeof reason === 'string' ? reason : undefined);
  }
  function disconnect(reason) {
    close();
    endSession(reason);
  }
  enable.onclick = async () => {
    if (token && limited() && !singleInFlight) {
      clear();
      endSession();
      return prepareImport();
    }
    if (key.disabled) return;
    if (!validKey(key.value.trim())) {
      showError('Paste one OpenAI project key starting with sk- or import a plain text file.');
      key.select();
      return;
    }
    const version = ++generation;
    limit.disabled = key.disabled = enable.disabled = $('aiChoose').disabled = true;
    const oneRequest = limit.checked;
    showError();
    try {
      const request = post({ key: key.value.trim(), ...(oneRequest && { single: true }) }, AbortSignal.timeout(5000));
      key.value = '';
      const res = await request;
      const id = res.ok && (await res.json()).token;
      if (!id || typeof id !== 'string') throw new Error();
      if (generation !== version || !dialog.open) return revoke(id);
      token = id;
      attempts = 0;
      single = oneRequest;
      verified = false;
      renewExpiry();
      close(true);
      skip();
      render();
      onChange();
    } catch {
      if (generation !== version) return;
      limit.disabled = key.disabled = enable.disabled = $('aiChoose').disabled = false;
      showError('Could not start a session. Check your local server and try again.');
    }
  };
  $('aiChoose').onclick = () => file.click();
  file.onchange = async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected || key.disabled) return;
    const version = ++generation;
    key.value = '';
    try {
      if (selected.size > 1024 || !/\.txt$/i.test(selected.name)) throw new Error();
      const value = (await selected.text()).trim();
      if (generation !== version) return;
      if (!validKey(value)) throw new Error();
      key.value = value;
      showError();
      enable.focus();
    } catch {
      if (generation === version) showError('Choose a .txt file under 1 KB containing only your API key.');
    }
  };
  key.oninput = () => { generation++; showError(); };
  key.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) enable.click(); };
  dialog.oncancel = clear;
  $('aiClose').onclick = $('aiDone').onclick = () => close();
  $('aiSetup').onclick = settings.onclick = $('promptMode').onclick = open;
  $('aiLater').onclick = () => { close(true); skip(); };
  $('aiSkip').onclick = () => { skip(); settings.focus(); };
  $('aiDisconnect').onclick = disconnect;
  if (local) $('aiContext').textContent = 'AGC LOCAL · THIS DEVICE';
  $('aiKeyHelp').hidden = inPopup;
  if ($('testOpenAiLink') && location.hash === '#test-openai')
    $('testOpenAiLink').parentElement.textContent = 'Pine Island is ready. Expect a lighthouse and a palm tree. The one-request limit is selected for this test.';
  // Only release builds that ship the signed Mac archive advertise it.
  // No device probing or extra requests just to open settings.
  if (!local && import.meta.env.VITE_AGC_MAC_APP === '1') {
    $('aiMacDownload').href = './agc-local-mac.zip';
    $('aiMacStart').hidden = false;
    const summary = $('aiAdvanced').querySelector('summary');
    summary.textContent = 'Windows, Node.js & setup help';
    summary.after($('aiPortableStart'));
  }
  if (canLink) {
    $('aiLocalIntro').hidden = true;
    $('aiLinkPanel').hidden = $('aiOtherPort').hidden = false;
    $('aiPrivacy').textContent = 'AGC Local keeps your API key off this website. Each preview you confirm sends your prompt to OpenAI and may use API credits. Your scan stays here.';
    $('aiLink').onclick = () => {
      linked = true;
      close(true);
      skip();
      render();
      onChange();
    };
  }
  if (inPopup) confirmLocalPreview({ prepareImport, clear, showError, post, submit, revoke });
  else window.addEventListener('pagehide', disconnect);

  async function plan(prompt, signal, mode = false, event) {
    if (![false, true, 'scenery', 'chat'].includes(mode)) throw new Error(unsupported);
    if (linked) return requestLocalPreview(prompt, signal, mode, event);
    if (token && Date.now() >= idleDeadline) {
      disconnect('OpenAI session expired. Reconnect in AI settings.');
      throw new Error('OpenAI session expired. Reconnect in AI settings.');
    }
    const id = token;
    if (!id || limited()) throw new Error('Reconnect in AI settings to send another request.');
    attempts++;
    if (single) {
      singleInFlight = true;
      render();
    }
    $('aiUsage').textContent = usage();
    $('promptUsage').textContent = usage();
    let res, data;
    try {
      renewExpiry();
      res = await submit(id, prompt, signal, mode);
      // Some older local servers send HTML or an empty body for errors.
      if (res.ok) data = await res.json();
      else if ([401, 409, 429].includes(res.status)) data = await res.json().catch(() => null);
    } catch { throw new Error(retry('Local AI service unavailable.', 'Check your connection and try again.')); }
    finally {
      if (token === id && single) {
        singleInFlight = false;
        render();
      }
    }
    if (signal.aborted || token !== id) throw new Error('Preview cancelled.');
    if (mode === 'chat') {
      if ([400, 404, 413].includes(res.status)) throw new Error(chatUpdate);
      if (res.status === 422 || (res.ok && !validChatPlan(data?.plan))) throw new Error(chatHelp);
    }
    if (mode === 'scenery') {
      if (res.status === 400 || res.status === 404) throw new Error(sceneryUpdate);
      if (res.status === 422 || (res.ok && !validSceneryPlan(data?.plan))) throw new Error(sceneryHelp);
    }
    if (res.ok && data?.plan) {
      verified = true;
      render();
      return { plan: data.plan, source: 'OpenAI' };
    }
    if (res.status === 401) {
      clearTimeout(expiry);
      verified = false;
      token = null;
      render();
      const reason = data?.error === 'key' ? 'OpenAI rejected this API key.' : 'OpenAI session expired.';
      onChange(reason + ' Reconnect in AI settings.');
      if (dialog.open) {
        clear();
        showError(reason + ' Enter your key to reconnect.');
        void prepareImport();
      }
      throw new Error(reason);
    }
    if (res.status === 409) throw new Error(data?.error === 'limit' ? 'OpenAI request limit reached. Use a local preview.'
      : 'A preview is already running. Wait for it to finish.');
    if (res.status === 422) throw new Error(mode === true ? missionHelp : unsupported);
    if (res.status === 403) throw new Error('Check API key permissions and GPT-6 Luna access in your OpenAI project.');
    if (res.status === 429) throw new Error(data?.error === 'quota'
      ? 'Check your OpenAI API credits and spending limit.' : retry('OpenAI is busy.', 'Wait and try again.'));
    if (res.status === 504) throw new Error(timeoutMessage());
    throw new Error(retry('OpenAI is unavailable.', 'Try again later or preview locally.'));
  }
  return {
    get active() { return !!token || linked; },
    get linked() { return linked; },
    get quickChat() { return linked && quickPreviewsLeft() > 0; },
    get limited() { return !!token && limited(); },
    usage, plan, timeoutMessage,
  };
}
