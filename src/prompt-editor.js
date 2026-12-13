import { initOpenAiSettings } from './openai-settings.js';
import { containsKey } from './prompt-plan.mjs';
import { normalizeRequest } from './prompt-language.js';
import { interpret, verifyIntent } from './prompt-intent.js';
import { isRuleRequest, pickupRule, canUseStarSwitch } from './pickup-rule.js';
import { checkPlan, commandPlan, localEditPlan, proposeGame } from './game-prompt.js';
import { GAME_LIMITS } from './gameplay.js';
import { challengeRequest, challengePreview } from './challenges.js';
import { landmarkRequest, landmarkPreview } from './landmark-edits.js';
import { missions, localMission, designMission } from './missions.js';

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

// Keep typing cheap. Reject impossible additions before showing a paid action,
// but don't count the existing objects against a replacement game.
function previewPlan(text, state) {
  const local = localEditPlan(text, state);
  if (local) return { local };
  const intent = interpret(text);
  if (!state.walk?.spawn) throw new Error('Recalculate the floor and check the start position first.');
  if (intent.plan?.action === 'add') {
    const { definitions } = state;
    const enemies = definitions.filter(o => o.type === 'enemy').length;
    if (enemies + intent.plan.enemies > GAME_LIMITS.enemies)
      throw new Error(`A game supports up to ${GAME_LIMITS.enemies} enemies. Remove an enemy first.`);
    if (definitions.length + intent.plan.enemies > GAME_LIMITS.objects)
      throw new Error(`A game supports up to ${GAME_LIMITS.objects} objects. Remove an object first.`);
  }
  return { intent };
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

export function initPromptEditor({ read, write, busy, display, reveal, openingProject }) {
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
  const defaultPlaceholder = input.placeholder;
  let designing = false, otherText = '', places;
  for (const mission of missions) {
    const button = document.createElement('button');
    button.textContent = mission.name;
    button.dataset.prompt = mission.text;
    $('missionExamples').append(button);
  }
  let apple = false, previewNotice = '';
  const openAi = initOpenAiSettings(reason => {
    // A finished preview is local. Only a pending request needs cancellation.
    if (!proposal) discard();
    previewNotice = reason || '';
    updateMode();
    refresh();
    if (reason && !proposal) message(reason, true);
  });
  function updateMode() {
    $('promptMode').textContent = openAi.linked ? 'AGC Local' : openAi.active ? 'OpenAI' : apple && !designing ? 'On-device AI' : 'Commands';
    $('editMode').setAttribute('aria-pressed', String(!designing));
    $('missionMode').setAttribute('aria-pressed', String(designing));
    $('editExamples').hidden = designing;
    $('missionExamples').hidden = !designing;
    input.placeholder = designing ? 'A moonlit treasure hunt where the first coin wakes a slow pursuer' : defaultPlaceholder;
    help.textContent = designing ? (openAi.active && !openAi.limited
      ? 'Choose a free example or describe a new collection mission. Only “Preview with OpenAI” can spend credits. Your scan stays here.'
      : 'Choose a mission above and adjust the seconds. Open AI settings to design your own with OpenAI.')
      : openAi.active
      ? 'Only “Preview with OpenAI” sends your text and can use API credits. Your scan stays here.'
      : apple ? 'Use English or German. Only your text goes to the local model on this Mac.' : defaultHelp;
  }
  function chooseMode(value) {
    if (designing === value) return;
    designing = value;
    [input.value, otherText] = [otherText, input.value];
    discard();
    updateMode();
    refresh();
    input.focus();
  }
  $('editMode').onclick = () => chooseMode(false);
  $('missionMode').onclick = () => chooseMode(true);
  function updatePlaces(landmarks) {
    $('landmarkTools').hidden = designing || !landmarks?.length;
    if (places === landmarks) return;
    places = landmarks;
    $('landmarkPlace').replaceChildren(...(places || []).map(({ name }, i) => new Option((i + 1) + ' · ' + name, String(i + 1))));
  }
  $('useLandmark').onclick = () => {
    input.value = 'Add a ' + $('landmarkObject').value + ' at landmark ' + $('landmarkPlace').value;
    input.oninput();
    input.focus();
  };
  const snapshot = () => {
    const { walk, definitions, route, presentation, timeLimit } = read();
    return { walk, key: JSON.stringify([walk?.spawn, definitions, route, presentation, timeLimit]) };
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
    const blocked = openingProject();
    $('pendingPrompt').hidden = !blocked;
    const ready = !blocked && !!read().walk?.spawn && !$('promptPanel').hidden;
    preview.disabled = !text || !ready;
    preview.title = blocked ? $('pendingPrompt').textContent : ready ? '' : 'Find a player start before previewing changes.';
    let cloud = false;
    if (ready && openAi.active && !openAi.limited && text && !preview.hidden) {
      try {
        const state = read();
        cloud = designing ? !!state.walk?.spawn && !localMission(text) :
          !isRuleRequest(text) && !lightingPreview(text, state.presentation) &&
          !landmarkRequest(text, state) && !challengeRequest(text) && !previewPlan(text, state).local;
      } catch { /* Local command errors are shown on preview, with no provider call. */ }
    }
    $('starSwitch').hidden = !canUseStarSwitch(read().definitions);
    updatePlaces(read().walk?.landmarks);
    preview.toggleAttribute('data-cloud', cloud);
    preview.textContent = cloud ? 'Preview with OpenAI' : openAi.active ? 'Preview locally' : 'Preview changes';
    localPreview.hidden = !cloud || designing;
    if (!proposal) previewNotice = '';
    meter.hidden = !openAi.active && !previewNotice;
    meter.textContent = openAi.active ? openAi.usage() : previewNotice;
    apply.hidden = !proposal;
    apply.disabled = undo.disabled = redo.disabled = blocked;
    apply.textContent = proposal?.replace ? 'Replace gameplay' : 'Apply changes';
    cancel.hidden = !proposal && !pending;
    cancel.textContent = pending ? 'Cancel' : 'Discard';
    undo.hidden = !past.length || !!pending || !!proposal;
    redo.hidden = !future.length || !!pending || !!proposal;
    undo.title = 'Undo prompt (' + past.length + ')';
    redo.title = 'Redo prompt (' + future.length + ')';
  }
  const firstIdea = $('firstIdea');
  firstIdea.oninput = () => {
    const invalid = containsKey(firstIdea.value);
    if (invalid) firstIdea.value = '';
    $('ideaWarning').hidden = !invalid;
    $('ideaWarning').textContent = invalid ? 'Enter API keys only in AI settings in AGC Local.' : '';
  };
  function reset(keepFirstIdea = false) {
    clearHistory();
    designing = false;
    otherText = '';
    updateMode();
    input.value = keepFirstIdea && !containsKey(firstIdea.value) ? firstIdea.value : '';
    firstIdea.value = '';
    $('ideaWarning').hidden = true;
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
    reveal();
    apply.parentElement.scrollIntoView({ block: 'end' });
    apply.focus({ preventScroll: true });
  };
  cancel.onclick = () => { discard(); refresh(); input.focus(); };
  // Only the explicitly labelled action can spend credits. Re-evaluate
  // eligibility at dispatch so stale UI cannot turn a local click into a paid one.
  preview.onclick = () => runPreview(preview.hasAttribute('data-cloud'));
  localPreview.onclick = () => runPreview(false);
  async function runPreview(allowCloud) {
    const text = input.value.trim();
    if (busy() || pending || proposal || !text || text.length > 400 || !read().walk?.spawn || $('promptPanel').hidden) return;
    if (containsKey(text)) return input.oninput();
    const request = pending = { ...snapshot(), controller: new AbortController() };
    const timer = setTimeout(() => request.controller.abort(), openAi.linked ? 180000 : 45000);
    message('Checking your idea against the map…');
    refresh();
    try {
      const asking = openAi.linked ? 'Confirm this prompt in AGC Local…' : 'Asking OpenAI for a game edit…';
      if (designing) {
        const preset = localMission(text);
        if (!preset && !(allowCloud && openAi.active && !openAi.limited))
          throw new Error('Choose a local mission or connect OpenAI in AI settings to design your own.');
        if (!preset) message(asking);
        const { plan, source } = preset ? { plan: preset, source: 'Local mission' } :
          await openAi.plan(text, request.controller.signal, true);
        if (pending !== request) return;
        if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
        proposal = { ...snapshot(), ...designMission(plan, read()) };
        message(source + ' · ' + proposal.summary, proposal.replace);
        return;
      }
      const lighting = lightingPreview(text, read().presentation);
      if (lighting) {
        proposal = { ...snapshot(), ...lighting };
        message('Local edit · ' + lighting.summary);
        return;
      }
      const place = landmarkRequest(text, read());
      if (place) {
        proposal = { ...snapshot(), ...landmarkPreview(place, read()) };
        message('Local placement · ' + proposal.summary);
        return;
      }
      const challenge = challengeRequest(text);
      if (challenge) {
        proposal = { ...snapshot(), ...challengePreview(challenge, read()) };
        message('Local edit · ' + proposal.summary);
        return;
      }
      if (isRuleRequest(text)) {
        proposal = { ...snapshot(), ...pickupRule(text, read()) };
        message('Local rule · ' + proposal.summary);
        return;
      }
      const { local, intent } = previewPlan(text, read());
      const useCloud = !local && allowCloud && openAi.active && !openAi.limited;
      const useModel = !local && !openAi.active && await availability;
      if (pending !== request) return;
      // A concrete command has one valid interpretation. Simulate placement
      // once before dispatch, then reuse it only for a matching model reply.
      const checked = (useCloud || useModel) && !intent.brief ? proposeGame(intent.plan, read(), text) : null;
      if (useCloud) message(asking);
      const { plan, source } = local ? { plan: local, source: 'Local edit' }
        : useCloud ? await openAi.plan(text, request.controller.signal)
          : await readPlan(text, useModel, request.controller.signal);
      if (pending !== request) return;
      if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
      if (checked) verifyIntent(checkPlan(plan), intent);
      proposal = { ...snapshot(), ...(checked || proposeGame(plan, read(), text)) };
      message(source + ' · ' + proposal.summary, proposal.replace);
    } catch (error) {
      if (pending === request) {
        const timeout = openAi.active ? openAi.timeoutMessage() : 'Timed out. Try a shorter prompt.';
        message(request.controller.signal.aborted ? timeout : error.message, true);
      }
    } finally {
      clearTimeout(timer);
      if (pending === request) {
        pending = null;
        refresh();
        if (proposal && !$('createTools').hidden) {
          apply.focus({ preventScroll: true });
          // Keep Apply and Discard visible together, even below a long brief.
          apply.parentElement.scrollIntoView({ block: 'nearest' });
        } else if (!$('createTools').hidden) status.scrollIntoView({ block: 'nearest' });
      }
    }
  }
  function capture(change) {
    const { definitions, route, starter, presentation, timeLimit } = read();
    return {
      ...(change.presentation && { presentation: { ...presentation } }),
      ...(change.definitions && { ...structuredClone({ definitions, route, timeLimit }), starter }),
    };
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
    const before = capture(next);
    proposal = null;
    commit(next);
    past.push({ before, after: capture(next) });
    if (past.length > 20) past.shift();
    future.length = 0;
    message('Changes applied. Try Game Test or fine-tune objects in Gameplay.');
    designing = false;
    otherText = '';
    updateMode();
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
