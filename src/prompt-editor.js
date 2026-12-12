import { initOpenAiSettings } from './openai-settings.js';
import { containsKey } from './prompt-plan.mjs';
import { commandPlan, localEditPlan, proposeGame } from './game-prompt.js';

const $ = id => document.getElementById(id);
const endpoint = import.meta.env.BASE_URL + 'api/game-prompt';

// Only explicit lighting requests bypass the game planner.
function lightingPreview(text, settings) {
  const command = text.toLowerCase().trim().replace(/[.!?]+$/, '');
  if (/^(?:moonlight|night(?: mode)?|(?:switch to |make it |set lighting to )(?:night|moonlight)|nacht(?:modus)?|mach(?:e)? (?:es )?nacht|verwandle die umgebung in eine nachtlandschaft)$/.test(command)) {
    return { presentation: { ...settings, lighting: 'moonlight', background: 'dark' }, summary: 'Preview moonlight and a deep blue sky.' };
  }
  if (/^(?:daylight|day(?: mode)?|(?:switch to |make it |set lighting to )(?:day|daylight)|tag(?:eslicht)?|mach(?:e)? (?:es )?tag)$/.test(command)) {
    return { presentation: { ...settings, lighting: 'studio', background: 'light' }, summary: 'Preview daylight and a light background.' };
  }
}

async function localModelAvailable() {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return false;
  try {
    const response = await fetch(endpoint, {
      mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    return response.ok && (await response.json()).available === true;
  } catch { return false; }
}

async function readPlan(prompt, useModel, signal) {
  if (useModel) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST', mode: 'same-origin', credentials: 'omit', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }),
      });
      if (response.ok) return { plan: await response.json(), source: 'On-device AI' };
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  return { plan: commandPlan(prompt), source: useModel ? 'AI unavailable · Command' : 'Command' };
}

export function initPromptEditor({ read, write, busy, display }) {
  const input = $('gamePrompt'), preview = $('previewPrompt'), apply = $('applyPrompt');
  const undo = $('undoPrompt'), cancel = $('cancelPrompt'), status = $('promptStatus');
  let pending = null, proposal = null, previous = null, availability = null, shown = null;
  const help = $('promptHelp'), defaultHelp = help.textContent;
  let apple = false;
  const openAi = initOpenAiSettings(reason => {
    discard();
    updateMode();
    refresh();
    if (reason) message(reason, true);
  });
  function updateMode() {
    $('promptMode').textContent = openAi.active ? 'OpenAI' : apple ? 'On-device AI' : 'Commands';
    help.textContent = openAi.active
      ? 'Supported follow-up edits run locally. Other previews send your text to OpenAI using your API credits. Your scan stays here.'
      : apple ? 'German or English. Only your text goes to the local model on this Mac.' : defaultHelp;
  }
  const snapshot = () => {
    const { walk, definitions, route, presentation } = read();
    return { walk, key: JSON.stringify([walk?.spawn, definitions, route, presentation]) };
  };
  const current = saved => {
    const now = snapshot();
    return saved.walk === now.walk && saved.key === now.key;
  };
  function message(text = '', error = false) {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle('warning', error);
  }
  function discard(text = '') {
    pending?.controller.abort();
    pending = null;
    proposal = null;
    message(text);
  }
  function refresh(playing = false) {
    if (playing && (proposal || pending)) discard('Preview closed. Your game is unchanged.');
    if (!openAi.active && !availability && !$('promptPanel').hidden) {
      availability = localModelAvailable();
      availability.then(enabled => {
        apple = enabled;
        updateMode();
      });
    }
    if (previous && !current(previous)) {
      previous = null;
      if (!pending && !proposal) message();
    }
    if (pending && !current(pending) || proposal && !current(proposal))
      discard('Scene changed. Preview your idea again.');
    if (shown !== proposal) {
      shown = proposal;
      display(shown);
      $('previewBadge').hidden = !shown;
    }
    preview.hidden = !!(pending || proposal);
    preview.disabled = !input.value.trim();
    apply.hidden = !proposal;
    apply.textContent = proposal?.replace ? 'Replace gameplay' : 'Apply changes';
    cancel.hidden = !proposal && !pending;
    cancel.textContent = pending ? 'Cancel' : 'Discard';
    undo.hidden = !previous || !!pending || !!proposal;
  }
  function reset() {
    previous = null;
    input.value = '';
    discard();
    refresh();
  }
  input.oninput = () => {
    discard();
    if (containsKey(input.value)) {
      input.value = '';
      message('That looks like an API key. Enter it only in AI settings in AGC Local.', true);
    }
    refresh();
  };
  for (const button of document.querySelectorAll('[data-prompt]')) button.onclick = () => {
    input.value = button.dataset.prompt;
    input.oninput();
    input.focus();
  };
  $('previewBadge').onclick = () => {
    status.scrollIntoView({ block: 'center' });
    apply.focus({ preventScroll: true });
  };
  cancel.onclick = () => { discard(); refresh(); input.focus(); };
  preview.onclick = async () => {
    const text = input.value.trim();
    if (busy() || pending || !text || text.length > 400) return;
    if (containsKey(text)) return input.oninput();
    const request = pending = { ...snapshot(), controller: new AbortController() };
    const timer = setTimeout(() => request.controller.abort(), 45000);
    message('Checking your idea against the map…');
    refresh();
    try {
      const lighting = lightingPreview(text, read().presentation);
      if (lighting) {
        proposal = { ...snapshot(), ...lighting };
        message('Local edit · ' + lighting.summary);
        return;
      }
      const local = localEditPlan(text, read());
      if (!local && openAi.active) message('Asking OpenAI for a game edit…');
      const useModel = !local && !openAi.active && await availability;
      if (pending !== request) return;
      const { plan, source } = local ? { plan: local, source: 'Local edit' }
        : openAi.active ? await openAi.plan(text, request.controller.signal)
          : await readPlan(text, useModel, request.controller.signal);
      if (pending !== request) return;
      if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
      proposal = { ...snapshot(), ...proposeGame(plan, read(), text) };
      message(source + ' · ' + proposal.summary, proposal.replace);
    } catch (error) {
      if (pending === request) message(request.controller.signal.aborted ? 'Timed out. Try a shorter prompt.' : error.message, true);
    } finally {
      clearTimeout(timer);
      if (pending === request) {
        pending = null;
        refresh();
        if (proposal) apply.focus({ preventScroll: true });
        status.scrollIntoView({ block: 'nearest' });
      }
    }
  };
  apply.onclick = () => {
    if (!proposal || busy() || !current(proposal)) return refresh();
    const { definitions, route, starter, presentation } = read();
    const next = proposal;
    const before = structuredClone(next.presentation ? { presentation } : { definitions, route });
    proposal = previous = null;
    write(next);
    previous = { ...snapshot(), before: { ...before, starter } };
    message('Changes applied. Try Game Test or fine-tune objects in Gameplay.');
    input.value = '';
    refresh();
  };
  undo.onclick = () => {
    if (!previous || busy() || !current(previous)) return refresh();
    const state = previous.before;
    previous = null;
    write(state);
    message('Restored your previous game.');
    refresh();
  };
  return { refresh, reset };
}
