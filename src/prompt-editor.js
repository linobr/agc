import { initPromptChat } from './prompt-chat.js';
import { initOpenAiSettings } from './openai-settings.js';
import { containsKey, sceneryKinds } from './prompt-plan.mjs';
import { MAX_SCENERY } from './project.js';
import { placeScenery } from './scenery.js';
import { preflightScenery } from './scenery-preflight.js';
import { sceneryRequest, verifySceneryIntent } from './scenery-intent.js';
import { sceneryControls } from './scenery-controls.js';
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

function checkCapacity(plan, state) {
  const count = plan.groups.reduce((n, group) => n + group.count, 0);
  if (plan.groups.some(o => o.placement === 'bridge') && !state.walk.landmarks?.some(o => o.kind === 'bridge'))
    throw new Error('No bridge found on this map. Try placing objects near the start.');
  if (plan.groups.some(o => o.placement === 'goal') && !state.definitions.some(o => o.type === 'goal' && o.enabled))
    throw new Error('Add a goal before placing objects near it.');
  if (state.scenery.length + count > MAX_SCENERY)
    throw new Error('A scene holds up to ' + MAX_SCENERY + ' decorations. Remove an object first.');
}

function describeScenery(groups) {
  const labels = groups.map(({ count, kind }) => {
    const word = kind === 'custom' ? 'custom object' : kind;
    const plural = kind === 'bench' || kind === 'bush' ? 'es' : 's';
    return count + ' ' + word + (count === 1 ? '' : plural);
  });
  return 'Add ' + labels.join(', ') + '. Decorative only. Your game stays the same.';
}

export function initPromptEditor({ openExample, read, write, busy, display, reveal, openingProject, highlight, notify, showTool }) {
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
  const firstIdea = $('firstIdea');
  const chat = initPromptChat({
    firstIdea, input,
    async sendIdea() {
      if (!firstIdea.value.trim() || containsKey(firstIdea.value)) return;
      if (await openExample()) {
        input.focus({ preventScroll: true });
        sendPrompt();
      }
    },
    sendPrompt,
  });
  function sendPrompt() {
    if (preview.hidden || preview.disabled) return;
    if (!$('connectForObjects').hidden) {
      $('connectForObjects').focus();
    } else if (preview.hasAttribute('data-cloud')) {
      message('Choose “Preview with OpenAI” to confirm this request. API credits may be used.');
    } else {
      runPreview(false);
    }
  }
  const help = $('promptHelp'), defaultHelp = help.textContent;
  const defaultPlaceholder = input.placeholder;
  let mode = 'edit', places;
  const label = $('promptLabel');
  const smallScreen = () => matchMedia('(max-width: 980px)').matches;
  // Let an ordinary follow-up cross the two editing tabs without overwriting
  // a draft or changing the destination of an in-flight request.
  function targetMode() {
    const text = input.value.trim();
    if (text && mode !== 'mission' && !containsKey(text)) {
      try { return sceneryRequest(text, mode === 'scenery') ? 'scenery' : 'edit'; }
      catch { /* Partial or invalid text keeps the current label. */ }
    }
    return mode;
  }
  function updateLabel(target = targetMode()) {
    label.textContent = target === 'mission' ? 'Design a mission' : target === 'scenery' ? 'Add objects' :
      mode === 'scenery' ? 'Edit game' : 'Describe your game';
  }
  const drafts = { edit: '', mission: '', scenery: '' };
  const controls = sceneryControls({ read, highlight, notify, showTool, change: scenery => {
    if (busy() || proposal || pending || openingProject()) return;
    record({ scenery });
    message('Objects updated.');
    refresh();
  } });
  for (const kind of sceneryKinds) {
    if (kind === 'custom') continue;
    const button = document.createElement('button');
    button.textContent = kind[0].toUpperCase() + kind.slice(1);
    button.dataset.prompt = 'Add a ' + kind;
    $('sceneryChoices').append(button);
  }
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
    const designing = mode === 'mission', decorating = mode === 'scenery';
    $('promptMode').textContent = openAi.linked ? 'AGC Local' : openAi.active ? 'OpenAI' : apple && mode === 'edit' ? 'On-device AI' : 'Commands';
    updateLabel();
    for (const name of Object.keys(drafts)) {
      $(name + 'Mode').setAttribute('aria-pressed', String(mode === name));
      $(name + 'Examples').hidden = mode !== name;
    }
    $('sceneryLibrary').hidden = !decorating;
    $('chatMode').hidden = mode === 'edit';
    $('chatMode').textContent = designing ? 'Mission' : 'Objects';
    input.placeholder = designing ? 'A moonlit treasure hunt where the first coin wakes a slow pursuer'
      : decorating ? 'Add two trees and a bench near the bridge' : defaultPlaceholder;
    firstIdea.placeholder = mode === 'edit' ? 'Describe your game…' : input.placeholder;
    const cloud = openAi.active && !openAi.limited;
    const notice = 'Only “Preview with OpenAI” can use API credits. Your scan stays here.';
    if (decorating) help.textContent = cloud ? 'Objects are decorative. ' + notice :
      'Free presets for decorations you can walk through. Use OpenAI for custom shapes.';
    else if (designing) help.textContent = cloud ? notice : 'Try a free mission or use AI setup to design your own.';
    else help.textContent = cloud ? notice :
      apple ? 'Use English or German. Only your text goes to the local model on this Mac.' : defaultHelp;
  }
  function chooseMode(value) {
    if (mode === value) return;
    const field = chat.field();
    const carry = field === input && !drafts[value] && value === targetMode();
    drafts[mode] = carry ? '' : field.value;
    mode = value;
    if (!carry) field.value = drafts[mode];
    discard();
    updateMode();
    refresh();
    chat.resize(field);
  }
  for (const name of Object.keys(drafts)) $(name + 'Mode').onclick = () => chooseMode(name);
  $('connectForObjects').onclick = () => $('aiSettings').click();
  function updatePlaces(landmarks) {
    $('landmarkTools').hidden = mode !== 'edit' || !landmarks?.length;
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
    const { walk, scenery, definitions, route, presentation, timeLimit } = read();
    return { walk, sceneryRef: scenery, key: JSON.stringify([walk?.spawn, definitions, route, presentation, timeLimit]) };
  };
  const current = saved => {
    const now = snapshot();
    return saved.walk === now.walk && saved.sceneryRef === now.sceneryRef && saved.key === now.key;
  };
  function message(text = '', error = false) {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle('warning', error);
    $('trySmallHouse').hidden = !error || !text.includes('Try “Add a small house”.');
  }
  function discard(text = '') {
    controls.stop();
    pending?.controller.abort();
    pending = null;
    proposal = null;
    message(text);
  }
  function refresh(playing = false) {
    if (playing) chat.close();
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
      $('previewBadge').hidden = $('viewPromptScene').hidden = !shown;
    }
    preview.hidden = !!(pending || proposal);
    const text = input.value.trim();
    const blocked = openingProject();
    $('pendingPrompt').hidden = !blocked;
    const ready = !blocked && !!read().walk?.spawn && !$('promptPanel').hidden;
    preview.disabled = !text || !ready;
    preview.title = blocked ? $('pendingPrompt').textContent : ready ? '' : 'Find a player start before previewing changes.';
    const designing = mode === 'mission';
    let cloud = false, custom = false, target = mode;
    if (ready && text && !preview.hidden && !containsKey(text)) {
      try {
        const state = read();
        const objects = !designing && sceneryRequest(text, mode === 'scenery');
        if (!designing) target = objects ? 'scenery' : 'edit';
        if (objects) {
          checkCapacity(objects.plan ?? { groups: objects.expected }, state);
          custom = !objects.plan;
        }
        if (openAi.active && !openAi.limited) {
          cloud = designing ? !localMission(text) : !!objects ||
            !isRuleRequest(text) && !lightingPreview(text, state.presentation) &&
            !landmarkRequest(text, state) && !challengeRequest(text) && !previewPlan(text, state).local;
        }
      } catch { /* Invalid edits stay local. Show the precise issue on preview. */ }
    }
    updateLabel(preview.hidden ? targetMode() : target);
    const review = !!(proposal || pending);
    $('promptPanel').classList.toggle('editing-object', mode === 'scenery' && !text && !!read().scenery.length && !review);
    $('promptPanel').classList.toggle('reviewing', review);
    $('connectForObjects').hidden = !custom || cloud || review;
    $('connectForObjects').textContent = openAi.limited ? 'Reconnect for a custom object' : 'Set up OpenAI for a custom object';
    controls.refresh(!$('inspector').hidden && mode === 'scenery' && !review && !blocked && !$('createTools').hidden && !$('promptPanel').hidden);
    $('starSwitch').hidden = !canUseStarSwitch(read().definitions);
    updatePlaces(read().walk?.landmarks);
    preview.toggleAttribute('data-cloud', cloud);
    preview.textContent = cloud ? 'Preview with OpenAI' : openAi.active ? 'Preview locally' : 'Preview changes';
    if (!preview.disabled) preview.title = cloud ? 'Preview with OpenAI · uses API credits' : 'Preview changes (Enter)';
    localPreview.hidden = !cloud || designing || custom;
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
    chat.sync();
  }
  firstIdea.oninput = () => {
    chat.close();
    const invalid = containsKey(firstIdea.value);
    if (invalid) firstIdea.value = '';
    chat.sync();
    chat.resize(firstIdea);
    $('ideaWarning').hidden = !invalid;
    $('ideaWarning').textContent = invalid ? 'Enter API keys only in AI settings in AGC Local.' : '';
  };
  function reset(keepFirstIdea = false) {
    clearHistory();
    chat.close();
    chat.clear();
    if (!keepFirstIdea || !firstIdea.value.trim()) mode = 'edit';
    drafts.edit = drafts.mission = drafts.scenery = '';
    $('sceneryLibrary').open = $('landmarkTools').open = false;
    updateMode();
    input.value = keepFirstIdea && !containsKey(firstIdea.value) ? firstIdea.value : '';
    firstIdea.value = '';
    firstIdea.style.height = input.style.height = '';
    requestAnimationFrame(() => chat.resize(chat.field()));
    $('ideaWarning').hidden = true;
    discard();
    refresh();
  }
  input.oninput = () => {
    chat.close();
    discard();
    if (containsKey(input.value)) {
      input.value = '';
      message('That looks like an API key. Enter it only in AI settings in AGC Local.', true);
    }
    chat.resize(input);
    refresh();
  };
  for (const button of document.querySelectorAll('[data-prompt]')) button.onclick = () => {
    $('sceneryLibrary').open = false;
    const field = chat.field();
    field.value = button.dataset.prompt;
    field.oninput();
    field.focus();
  };
  $('trySmallHouse').onclick = () => {
    input.value = 'Add a small house';
    input.oninput();
    input.focus();
  };
  $('viewPromptScene').onclick = () => {
    $('previewBadge').focus({preventScroll:true});
    $('sceneCanvas').scrollIntoView({block:'center'});
  };
  $('previewBadge').onclick = () => {
    reveal();
    apply.parentElement.scrollIntoView({ block: smallScreen() ? 'center' : 'end' });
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
    // The confirmation window manages its own separate approval and response timeouts.
    const timer = openAi.linked ? null : setTimeout(() => request.controller.abort(), 105000);
    message('Checking your idea against the map…');
    refresh();
    try {
      const asking = openAi.linked ? 'Confirm this prompt in AGC Local…' : 'Asking OpenAI for a game edit…';
      if (mode === 'mission') {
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
      const objects = sceneryRequest(text, mode === 'scenery');
      if (objects) {
        const state = read();
        checkCapacity(objects.plan ?? { groups: objects.expected }, state);
        const useCloud = allowCloud && openAi.active && !openAi.limited;
        if (!objects.plan && !useCloud)
          throw new Error('Custom objects need OpenAI. Choose a free preset in Objects or open AI setup.');
        // Avoid paying for a known placement that cannot fit on this map.
        let plan = objects.plan;
        if (!plan) preflightScenery(objects.expected, state);
        let additions = plan && placeScenery(plan.groups, state);
        let source = 'Local objects';
        if (useCloud) {
          message(openAi.linked ? asking : 'Designing your objects with OpenAI…');
          const reply = await openAi.plan(text, request.controller.signal, 'scenery');
          if (pending !== request) return;
          if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
          const verified = verifySceneryIntent(objects, reply.plan);
          checkCapacity(verified, state);
          if (JSON.stringify(verified) !== JSON.stringify(plan)) additions = placeScenery(verified.groups, state);
          plan = verified;
          source = reply.source;
        }
        proposal = { ...snapshot(), additions, scenery: state.scenery.concat(additions) };
        message(source + ' · ' + describeScenery(plan.groups));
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
        if (proposal && !$('inspector').hidden && !$('createTools').hidden) {
          // Keep keyboard submission in the text field. Holding Enter cannot apply an edit.
          if (document.activeElement !== input) apply.focus({ preventScroll: true });
          // Keep Apply and Discard visible together, even below a long brief.
          apply.parentElement.scrollIntoView({ block: 'nearest' });
        } else if (!$('inspector').hidden && !$('createTools').hidden) status.scrollIntoView({ block: 'nearest' });
      }
    }
  }
  function capture(change) {
    const { definitions, route, starter, presentation, timeLimit } = read();
    return {
      ...(change.scenery && { scenery: read().scenery, selectedProp: controls.selectionId }),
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
  function record(next) {
    const before = capture(next);
    proposal = null;
    commit(next);
    past.push({ before, after: capture(next) });
    if (past.length > 20) past.shift();
    future.length = 0;
  }
  apply.onclick = () => {
    if (!proposal || busy() || openingProject() || !current(proposal)) return refresh();
    const added = !!proposal.scenery;
    const question = input.value.trim(), summary = status.textContent;
    record(proposal);
    if (question && !containsKey(question)) chat.append(question, summary);
    message(added ? 'Objects added.' : 'Changes applied. Try Game Test.');
    drafts[mode] = '';
    mode = added ? 'scenery' : 'edit';
    updateMode();
    input.value = drafts[mode];
    chat.resize(input);
    refresh();
    input.focus({ preventScroll: true });
    if (added) $('sceneryManager').scrollIntoView({block:'nearest'});
  };
  function travel(from, to, direction) {
    if (!from.length || !anchor || pending || proposal || busy() || !current(anchor)) return refresh();
    const step = from.at(-1);
    const change = step[direction];
    commit(change);
    if (change.scenery) controls.choose(change.selectedProp || '');
    to.push(from.pop());
    message(direction === 'before' ? (step.before.scenery ? 'Object edit undone.' : 'Restored your previous game.') : 'Reapplied the change.');
    refresh();
    const target = from.length ? (direction === 'before' ? undo : redo) : (direction === 'before' ? redo : undo);
    target.focus({ preventScroll: true });
  }
  undo.onclick = () => travel(past, future, 'before');
  redo.onclick = () => travel(future, past, 'after');
  function selectObject(id, reposition = false) {
    if (proposal || pending) return notify('Apply or discard the preview to edit objects.');
    if (busy() || openingProject()) return;
    reveal();
    chooseMode('scenery');
    controls.choose(id);
    if (reposition && controls.activeId && !controls.moving) {
      controls.tool('translate');
      return;
    }
    $('scenerySelect').focus({ preventScroll: true });
    $('sceneryManager').scrollIntoView({ block: 'nearest' });
  }
  function navigate(toPrompts) {
    chat.close();
    if (toPrompts) requestAnimationFrame(() => chat.resize(chat.field()));
    controls.refresh(toPrompts && mode === 'scenery' && !proposal && !pending && !openingProject() && !$('promptPanel').hidden);
  }
  return { refresh, reset, selectObject, controls, navigate };
}
