import { initOpenAiSettings } from './openai-settings.js';
import { containsKey } from './prompt-plan.mjs';
import { normalizeRequest } from './prompt-language.js';
import { interpret, verifyIntent } from './prompt-intent.js';
import { isRuleRequest, pickupRule, canUseStarSwitch } from './pickup-rule.js';
import { checkPlan, commandPlan, localEditPlan, proposeGame } from './game-prompt.js';

const $ = id => document.getElementById(id);
const endpoint = import.meta.env.BASE_URL + 'api/game-prompt';

// Only explicit lighting requests bypass the game planner.
function lightingPreview(text, settings) {
  const command = normalizeRequest(text)
    .replace(/^(?:(?:set|switch|change) (?:the )?(?:lighting|time of day|scene|map) to|(?:switch|change|go)(?: back)? to|make it|turn on|use) /, '');
  if (/^(?:moonlight|night(?:time| time| mode)?|nacht(?:modus)?|mach(?:e)? (?:es )?nacht|verwandle die umgebung in eine nachtlandschaft)$/.test(command)) {
    return { presentation: { ...settings, lighting: 'moonlight', background: 'dark' }, summary: 'Preview moonlight and a deep blue sky.' };
  }
  if (/^(?:daylight|day(?:time| time| mode)?|tag(?:eslicht)?|mach(?:e)? (?:es )?tag)$/.test(command)) {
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
      if (response.ok) {
        const plan = await response.json();
        const intent = interpret(prompt);
        // A clear command can still be previewed when the Mac model guesses
        // the wrong count, role or speed. Never substitute for an open brief.
        if (!intent.brief) {
          try { verifyIntent(checkPlan(plan), intent); }
          catch {
            return { plan: intent.plan, source: 'On-device AI differed. Showing the local command' };
          }
        }
        return { plan, source: 'On-device AI' };
      }
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  return { plan: commandPlan(prompt), source: useModel ? 'AI unavailable · Command' : 'Command' };
}

export function initPromptEditor({ read, write, busy, display }) {
  const input = $('gamePrompt'), preview = $('previewPrompt'), apply = $('applyPrompt');
  const undo = $('undoPrompt'), cancel = $('cancelPrompt'), status = $('promptStatus');
  const redo = $('redoPrompt'), localPreview = $('localPreview'), meter = $('promptUsage');
  let pending = null, proposal = null, availability = null, shown = null;
  // Retain authored settings only, never scan bytes, provider data or prompts.
  const past = [], future = [];
  let anchor = null;
  function clearHistory() {
    past.length = future.length = 0;
    anchor = null;
  }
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
      ? 'Only “Preview with OpenAI” sends your text and can use API credits. Your scan stays here.'
      : apple ? 'Use English or German. Only your text goes to the local model on this Mac.' : defaultHelp;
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
    if (anchor && !current(anchor)) {
      clearHistory();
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
    const text = input.value.trim();
    preview.disabled = !text;
    let cloud = false;
    if (openAi.active && !openAi.limited && text && !preview.hidden) {
      try {
        const state = read();
        cloud = !isRuleRequest(text) && !lightingPreview(text, state.presentation) && !localEditPlan(text, state);
      } catch { /* Local command errors are shown on preview, with no provider call. */ }
    }
    $('starSwitch').hidden = !canUseStarSwitch(read().definitions);
    preview.toggleAttribute('data-cloud', cloud);
    preview.textContent = cloud ? 'Preview with OpenAI' : openAi.active ? 'Preview locally' : 'Preview changes';
    localPreview.hidden = !cloud;
    meter.hidden = !openAi.active;
    meter.textContent = openAi.active ? openAi.usage() : '';
    apply.hidden = !proposal;
    apply.textContent = proposal?.replace ? 'Replace gameplay' : 'Apply changes';
    cancel.hidden = !proposal && !pending;
    cancel.textContent = pending ? 'Cancel' : 'Discard';
    undo.hidden = !past.length || !!pending || !!proposal;
    redo.hidden = !future.length || !!pending || !!proposal;
    undo.title = 'Undo prompt (' + past.length + ')';
    redo.title = 'Redo prompt (' + future.length + ')';
  }
  function reset() {
    clearHistory();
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
  // Only the explicitly labelled action can spend credits. Re-evaluate
  // eligibility at dispatch so stale UI cannot turn a local click into a paid one.
  preview.onclick = () => runPreview(preview.hasAttribute('data-cloud'));
  localPreview.onclick = () => runPreview(false);
  async function runPreview(allowCloud) {
    const text = input.value.trim();
    if (busy() || pending || proposal || !text || text.length > 400) return;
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
      if (isRuleRequest(text)) {
        proposal = { ...snapshot(), ...pickupRule(text, read()) };
        message('Local rule · ' + proposal.summary);
        return;
      }
      const local = localEditPlan(text, read());
      const useCloud = !local && allowCloud && openAi.active && !openAi.limited;
      if (useCloud) message('Asking OpenAI for a game edit…');
      const useModel = !local && !openAi.active && await availability;
      if (pending !== request) return;
      const { plan, source } = local ? { plan: local, source: 'Local edit' }
        : useCloud ? await openAi.plan(text, request.controller.signal)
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
  }
  function capture(lighting) {
    const { definitions, route, starter, presentation } = read();
    return lighting ? { presentation: { ...presentation } } : { ...structuredClone({ definitions, route }), starter };
  }
  function commit(state) {
    // Loading gameplay triggers a synchronous refresh before its route is set.
    anchor = null;
    write(state);
    anchor = snapshot();
  }
  apply.onclick = () => {
    if (!proposal || busy() || !current(proposal)) return refresh();
    const next = proposal;
    const before = capture(next.presentation);
    proposal = null;
    commit(next);
    past.push({ before, after: capture(next.presentation) });
    if (past.length > 20) past.shift();
    future.length = 0;
    message('Changes applied. Try Game Test or fine-tune objects in Gameplay.');
    input.value = '';
    refresh();
  };
  function travel(from, to, direction) {
    if (!from.length || !anchor || pending || proposal || busy() || !current(anchor)) return refresh();
    const step = from.at(-1);
    commit(step[direction]);
    to.push(from.pop());
    message(direction === 'before' ? 'Restored your previous game.' : 'Reapplied the change.');
    refresh();
    const target = from.length ? (direction === 'before' ? undo : redo) : (direction === 'before' ? redo : undo);
    target.focus({ preventScroll: true });
  }
  undo.onclick = () => travel(past, future, 'before');
  redo.onclick = () => travel(future, past, 'after');
  return { refresh, reset };
}
