import { initBriefEntry, helpRequest, explainIdea } from './brief-entry.js';
import { islandChange, surfaceRequest, parseBrief, parseRevision, overBriefLimit, overShortLimit } from './game-brief.js';
import { privateSite, webPlan } from './web-planner.js';
import { acceptsBrief, joinRoute, knownAdditions, needsCrossing, partialEdit } from './assisted-edit.js';
import { requestedFinish, lightForBrief } from './brief-world.js';
import { createStarterGame as scanRoute } from './starter-game.js';
import { scanSpinRequest, previewScanSpin, scanCommand, scanAction, scanObjectName, scanCollectibles } from './scan-actions.js';
import { visionReady } from './scan-views.js';
import { customName, resolveScenery } from './scenery-reference.js';
import { propCommand, previewPropAction, syncPropActions } from './prop-actions.js';
import { chatIntent, checkChatObjects, newObjectRole, placeRequested, resolveAnchor } from './prompt-objects.js';
import { assetById, LIBRARY } from './asset-catalog.mjs';
import { ONLINE } from './online-catalog.mjs';
import { resolveOnline } from './online-library.js';
import { queryLibrary } from './library-query.js';
import { libraryPreview, modelLoader } from './library-preview.js';
import { prepareAssets, onlineDownloadsNeeded } from './asset-loader.js';
import { initLibrary } from './library-ui.js';
import { objectFollowup, changeObject, withLaunch, conversationPreview } from './conversation.js';
import { islandRequest } from './island-request.js';
import { LARGE_ISLAND_SIZE } from './walk-build.js';
import { matchBuild } from './build-combination.js';
import { combinedChatPlan, combinedScanPlan, lightingCommand } from './chat-combination.js';
import { coastalPreview,styleEdit } from './coastal-request.js';
import { verifiedJumpPickup } from './jump-verification.js';
import { initPromptChat } from './prompt-chat.js';
import { gameSummary } from './game-summary.js';
import { initOpenAiSettings } from './openai-settings.js';
import { matchesBuildIntent, parseBuildRequest, requiresWalkBuild, unambiguousBuild } from './build-intent.mjs';
import { buildFromChat, containsKey, sceneryKinds, validPrompt } from './prompt-plan.mjs';
import { MAX_SCENERY } from './project.js';
import { placeScenery } from './scenery.js';
import { preflightScenery } from './scenery-preflight.js';
import { objectRequest } from './object-prompt.js';
import { createLaunchpad } from './launchpad.js';
import { verifySceneryIntent } from './scenery-intent.js';
import { sceneryControls } from './scenery-controls.js';
import { normalizeRequest } from './prompt-language.js';
import { interpret, verifyIntent } from './prompt-intent.js';
import { isRuleRequest, parseRule, pickupRule, canUseStarSwitch } from './pickup-rule.js';
import { checkPlan, commandPlan, localEditPlan, proposeGame } from './game-prompt.js';
import { GAME_LIMITS } from './gameplay.js';
import { challengeRequest, challengePreview } from './challenges.js';
import { landmarkRequest, landmarkPreview } from './landmark-edits.js';
import { missions, localMission, designMission } from './missions.js';

const $ = id => document.getElementById(id);
const endpoint = import.meta.env.BASE_URL + 'api/game-prompt';

// Route open questions directly to chat. Ordinary commands, including
// polite requests like “Could you add a guard?”, keep the local path.
function isQuestion(text) {
  return /^(?:what|why|how|which|where|when (?:can|will|do|is|should)|who|any ideas|was|warum|wieso|wie|welche[snrm]?|wo|wann|wer)\b/i.test(text.trim());
}

// Only explicit lighting requests bypass the game planner.
function lightingPreview(text, settings) {
  const command = lightingCommand(normalizeRequest(text));
  if (!command) return coastalPreview(text, settings);
  if (settings.coastTime) {
    settings = { ...settings };
    delete settings.coastTime;
  }
  if (command === 'Night') {
    return { presentation: { ...settings, lighting: 'moonlight', background: 'dark' }, summary: 'Preview moonlight and a deep blue sky.' };
  }
  if (command === 'Daylight') {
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
  if (import.meta.env.VITE_AGC_STATIC_KIT==='1') return false;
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

function describeScenery(groups, combined = false) {
  const labels = groups.map(({ count, kind, assetId, scale, parts }) => {
    if (kind === 'asset') {
      const entry = assetById(assetId);
      return count + (entry.name.toLowerCase() === entry.plural ? ' × ' : ' ') +
        (count === 1 ? entry.name.toLowerCase() : entry.plural) +
        (scale === 1 ? '' : ' (' + scale + '×)');
    }
    const name = kind === 'custom' ? customName(parts).toLowerCase() : kind;
    const word = ['river', 'bridge'].includes(name) ? 'decorative ' + name : name;
    const plural = kind === 'bench' || kind === 'bush' ? 'es' : 's';
    return count + ' ' + word + (count === 1 ? '' : plural) + (scale !== 1 ? ' (' + scale + '×)' : '');
  });
  return 'Add ' + labels.join(', ') + (combined ? '.' : '. Decorative only. Your game stays the same.');
}

export function initPromptEditor({ verifyItem, createGame, revision, captureDeck, captureBuildView, play, edit, save, scanner, enhance, openExample, read, write, planBuild, busy, display, reveal, openingProject, highlight, notify, showTool }) {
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
  const pick = $('pickLaunchpad');
  function needsSpot() {
    return !!proposal?.launch?.surface && !proposal.pad;
  }
  function picking() {
    return needsSpot() && !$('inspector').hidden && !$('createTools').hidden && !$('promptPanel').hidden && !openingProject();
  }
  function syncPicker() {
    const active = picking();
    $('scanShortcuts').hidden = !!pending || !!proposal || !scanner.hasScan() || openingProject();
    $('locateLaunchpad').hidden = !needsSpot() || !scanner.hasScan();
    pick.hidden = !proposal?.launch?.surface;
    pick.textContent = needsSpot() ? 'Choose spot on scan' : 'Change jump spot';
    $('launchTip').hidden = !active;
    $('sceneCanvas').classList.toggle('picking-launch', active);
    if (active) $('launchTip').textContent = proposal.launch.spinner ?
      'Click the Fidget Spinner on the scan.' : 'Click the launch spot on the scan.';
  }
  function describeLaunch() {
    const action = needsSpot() ?
      (proposal.launch.spinner ? 'Click the Fidget Spinner in your scan.' : 'Click the launch spot in your scan.') :
      'Step on the marked spot in Walk Test to launch upward.';
    message(proposal.summary + ' ' + action);
  }
  function placePad(point) {
    if (!picking() || busy() || !current(proposal)) return refresh();
    const state = read();
    try {
      const pad = createLaunchpad({ ...state, ...proposal, definitions: proposal.beforePad }, point ?? null, proposal.launch.spinner);
      proposal = { ...proposal, pad, definitions: proposal.beforePad.concat(pad) };
      describeLaunch();
      refresh();
      if (smallScreen()) apply.scrollIntoView({ block: 'center' });
    } catch (error) {
      message(error.message, true);
      $('launchTip').textContent = error.message;
    }
  }
  pick.onclick = () => {
    if (!proposal?.launch?.surface || busy() || !current(proposal)) return refresh();
    proposal = { ...proposal, pad: null, definitions: proposal.beforePad };
    describeLaunch();
    refresh();
    $('sceneCanvas').scrollIntoView({ block: 'center' });
  };
  function scanTool(command={}, fromChat=false, extras) {
    if (busy() || openingProject() || pending || !scanner.hasScan() || (proposal && !needsSpot())) return;
    if (command.enhance) return enhance();
    const source=snapshot(), previous=proposal;
    scanner.open({
      query: previous?.launch.name ? scanObjectName(previous.launch.name) : command.query || '',
      all: command.all, copy: command.copy,
      action: previous ? 'launchpad' : command.action,
      lockAction: !!previous, auto: fromChat || !!previous,
      async onPreview(pick,action,signal,progress) {
        if (busy() || openingProject() || pending || proposal!==previous || !current(source))
          throw Error('Scene changed. Reopen Scan items and choose the object again.');
        const state=read();
        if (previous) {
          const change=scanAction({...state,...previous,definitions:previous.beforePad},pick,'launchpad');
          proposal={...previous,pad:change.definitions.at(-1),definitions:change.definitions};
          message(previous.summary+' '+change.summary);
        } else {
          const change=Array.isArray(pick) ? scanCollectibles(state,pick) : scanAction(state,pick,action);
          clearChoices();
          const next=await combinedPreview(extras, state, signal, change, progress);
          signal.throwIfAborted();
          if (busy() || openingProject() || pending || proposal || !current(source))
            throw Error('Scene changed. Reopen Scan items and choose the object again.');
          proposal={...source,...next,viaScan:!fromChat};
          message(next.summary,next.partial);
        }
        refresh();
        requestAnimationFrame(()=>apply.parentElement.scrollIntoView({block:'nearest'}));
      },
    });
  }
  $('openScanItems').onclick = () => scanTool();
  $('locateLaunchpad').onclick = () => scanTool();
  $('quickEnhance').onclick = () => scanTool({enhance:true});
  const firstIdea = $('firstIdea'), webEdit = $('webEdit');
  const chat = initPromptChat({
    firstIdea, input, contextChanged: refresh,
    sendIdea: event=>entry.start(event),
    sendPrompt,
  });
  async function previewExample() {
      if (!firstIdea.value.trim() || containsKey(firstIdea.value)) return;
      if (await openExample()) {
        input.focus({ preventScroll: true });
        sendPrompt();
      }
  }
  function sendPrompt() {
    if (privateSite && webEdit.classList.contains('chat-send') && !webEdit.hidden && !webEdit.disabled) {
      message('Choose the AI button to confirm one request that may use credits.');
      return;
    }
    if (preview.hidden || preview.disabled) return;
    if (!$('connectForObjects').hidden) {
      $('connectForObjects').focus();
    } else if (preview.hasAttribute('data-cloud') && !preview.hasAttribute('data-local-launch')) {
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
    if (text && mode !== 'mission' && mode !== 'talk' && !containsKey(text)) {
      try { return objectRequest(text, mode === 'scenery') ? 'scenery' : 'edit'; }
      catch { /* Partial or invalid text keeps the current label. */ }
    }
    return mode;
  }
  function updateLabel(target = targetMode()) {
    label.textContent = target === 'talk' ? 'Chat with OpenAI' : target === 'mission' ? 'Design a mission' : target === 'scenery' ? 'Add objects' :
      mode === 'scenery' ? 'Edit game' : 'Describe your game';
  }
  const drafts = { edit: '', mission: '', scenery: '', talk: '' };
  const controls = sceneryControls({ read, highlight, notify, showTool,
    change(scenery) {
      if (busy() || proposal || pending || openingProject()) return false;
      try {
        record(syncPropActions(read(), { scenery }));
        message('Objects updated.');
        refresh();
        return true;
      } catch (error) {
        message(error.message, true);
        return false;
      }
    },
    previewAction(id, type) {
      if (busy() || proposal || pending || openingProject()) return;
      try {
        proposal = { ...snapshot(), ...previewPropAction(read(), id, type), direct: true };
        message(proposal.summary);
      } catch (error) {
        message(error.message, true);
      }
      refresh();
      if (proposal) apply.focus();
    },
  });
  for (const kind of sceneryKinds) {
    if (kind === 'custom' || kind === 'asset') continue;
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
    $('chatMode').textContent = mode === 'talk' ? 'Chat' : designing ? 'Mission' : 'Objects';
    input.placeholder = mode === 'talk' ? 'Ask a question or describe several changes at once…' : designing ? 'A moonlit treasure hunt where the first coin wakes a slow pursuer'
      : decorating ? 'Add two trees and a bench near the bridge' : defaultPlaceholder;
    firstIdea.placeholder = mode === 'edit' ? 'Describe your game…' : input.placeholder;
    updateHelp();
  }
  function updateHelp() {
    const designing = mode === 'mission', decorating = mode === 'scenery';
    const cloud = openAi.active && !openAi.limited;
    const notice = 'Only “Preview with OpenAI” can use API credits. Your scan stays here.';
    if (mode === 'talk') help.textContent = notice;
    else if (decorating) help.textContent = cloud ? 'Objects are decorative. ' + notice :
      'Choose a model with +. Set In game to make it a jump pad, checkpoint or goal.';
    else if (designing) help.textContent = cloud ? notice : 'Try a free mission or use AI setup to design your own.';
    else help.textContent = cloud ? notice :
      apple ? 'Use English or German. Only your text goes to the local model on this Mac.' : defaultHelp;
  }
  function chooseMode(value) {
    if (mode === value) return;
    const field = chat.field();
    const carry = field === input && !drafts[value] && (value === targetMode() || value === 'talk');
    chat.forgetSelection();
    drafts[mode] = carry ? '' : field.value;
    mode = value;
    if (!carry) field.value = drafts[mode];
    discard();
    updateMode();
    refresh();
    chat.resize(field);
  }
  for (const name of Object.keys(drafts)) $(name + 'Mode').onclick = () => chooseMode(name);
  $('tryChat').onclick = () => {
    if (pending || proposal) return;
    const text = input.value;
    chooseMode('talk');
    input.value = text;
    input.oninput();
    input.focus();
  };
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
    const { walk, scenery, definitions, route, presentation, timeLimit, spawnChange } = read();
    return { walk, sceneryRef: scenery, key: JSON.stringify([walk?.spawn, spawnChange?.spawnMode, definitions, route, presentation, timeLimit]) };
  };
  const current = saved => {
    const now = snapshot();
    return saved.walk === now.walk && saved.sceneryRef === now.sceneryRef && saved.key === now.key;
  };
  const choices = $('promptChoices');
  let choice = null;
  function clearChoices() {
    choices.hidden = true;
    choices.replaceChildren();
    choice = null;
  }
  function clarify(items, island = false, onSelect) {
    const source = snapshot();
    choices.classList.toggle('island-options', island);
    choices.setAttribute('aria-label', island ? 'Choose an island type' : 'Choose a matching object');
    choices.replaceChildren(...items.map(({ id, name, detail }) => {
      const button = document.createElement('button');
      button.className = island && id === 'world' ? 'primary-button' : 'quiet-button';
      button.textContent = name;
      if (detail) {
        const note = document.createElement('span');
        note.textContent = detail;
        button.append(note);
      }
      button.onclick = () => {
        if (!current(source) || choice !== source || pending || proposal || busy() || openingProject()) return refresh();
        clearChoices();
        if (onSelect) return onSelect(id);
        choice = { ...source, id };
        // Choosing a scene object is never consent to spend API credits.
        if (preview.hasAttribute('data-cloud')) {
          message('Use ' + name + '. Choose Preview with OpenAI to confirm.');
          preview.focus();
        } else runPreview(false);
      };
      return button;
    }));
    choices.hidden = false;
    choice = source;
  }
  function offerConnection(source = '') {
    message(source + 'The exact crossing is still open. Preview a simpler walkable route for free. Your draft stays here.');
    clarify([
      { id:'island', name:'Island with bridge' },
      { id:'platform', name:'Walkable platform' },
    ], true, kind => {
      const alternative = { kind, direction:'auto', portal:/\bportal\b/i.test(input.value) };
      runPreview(false, null, { alternative });
    });
    choices.setAttribute('aria-label', 'Preview a different crossing');
  }
  function chooseIsland({ large, direction }) {
    const size = large ? LARGE_ISLAND_SIZE : 5;
    const spot = ['left', 'right'].includes(direction) ? 'on the ' + direction : 'on open ground';
    message('Which island would you like to preview?');
    clarify([
      { id: 'world', name: 'Walkable second world', detail: size + ' × ' + size + ' m beside your map, with a bridge' },
      { id: 'decoration', name: 'Decoration', detail: 'A small library model ' + spot },
    ], true);
  }
  function message(text = '', error = false) {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle('warning', error);
    $('trySmallHouse').hidden = !error || !text.includes('Try “Add a small house”.');
  }
  function discard(text = '') {
    clearChoices();
    controls.stop();
    pending?.controller.abort();
    pending = null;
    proposal = null;
    message(text);
  }
  const libraryFirst = $('libraryFirst');
  const searchOnline = $('searchOnline');
  libraryFirst.onchange = searchOnline.onchange = () => {
    if (!libraryFirst.checked) searchOnline.checked = false;
    clearChoices();
    message();
    refresh();
    input.focus();
  };
  // Use exactly the same routing for the visible send button and dispatch.
  // A failed search must never turn a local click into a paid request.
  function findModels(text) {
    if (!text || mode === 'mission' || containsKey(text)) return;
    const selected = library.selection(text);
    if (selected) return selected;
    if ((mode === 'talk' && !libraryFirst.checked) || isQuestion(text)) return;
    if (mode === 'talk' && $('includeContext').checked) {
      const context = chat.designContext(text);
      if (!context?.decided || context.details.length) return;
      text = context.brief;
    }
    let result, indexed;
    try {
      result = queryLibrary(text, LIBRARY, mode === 'talk' ? { vocabulary: ONLINE } : {});
      if (!result && mode === 'talk') {
        // A short list or a model title also works without a leading verb.
        const bare = queryLibrary(text, LIBRARY, { bare: true, vocabulary: ONLINE });
        if (bare && !bare.groups.length)
          indexed = queryLibrary(text, LIBRARY, { bare: true, vocabulary: ONLINE, fallback: ONLINE });
        if (bare && (bare.groups.length || indexed?.groups.length || /^(?:an?|ein(?:e[nmrs]?)?|\d+) /i.test(text)))
          result = bare;
      }
    } catch (error) {
      if (mode === 'talk') throw error;
      return;
    }
    if (!result) return;
    // AI chat searches every addition. The command modes retain dedicated
    // built-in commands. Use the catalog for other lists, before generation.
    if (mode !== 'talk') {
      if (!result.groups.length) return;
      if (!result.missing.length) {
        let existing;
        try { existing = objectRequest(text); } catch { /* the full list is already parsed */ }
        if (existing?.plan && !existing.plan.groups.some(g => g.kind === 'custom')) return;
      }
    }
    if (mode === 'talk' && result.missing.length) {
      // A shipped title is a hint. Only an explicit preview can check availability.
      indexed ??= queryLibrary(text, LIBRARY, { bare: true, vocabulary: ONLINE, fallback: ONLINE });
      const hints = indexed?.groups.filter(g => assetById(g.assetId).online).map(g => assetById(g.assetId).name);
      return { ...result, lookupText: text, hints };
    }
    return result;
  }
  // A connected structure is one physical edit. Do not let a partial
  // library hit or a suggestion of scenery take the place of a crossing.
  function connection(text) {
    if (!text || containsKey(text) || isQuestion(text) || library.selection(text)) return;
    const confirmed = mode === 'talk' && chat.confirmedBrief(text);
    const brief = confirmed || text;
    if (isQuestion(brief)) return;
    const { sceneName, scenery } = read();
    const island = mode !== 'mission' && islandRequest(brief, sceneName);
    if (island) {
      // "Make it bigger" must still resize a selected house, tree, etc.
      // A named island is resolved at submission so multiple matches can be shown.
      const intent = { kind: 'island', direction: island.direction, large: island.large };
      if (island.implicit) {
        const target = controls.selectionId || scenery.at(-1)?.id;
        if (!target) return;
        try { intent.replaceId = resolveScenery('island', scenery, target).id; }
        catch { return; }
      }
      return { island, intent, brief };
    }
    const intent = parseBuildRequest(brief, sceneName);
    if (intent) return { intent, brief };
    const combined = matchBuild(brief, sceneName);
    if (combined) {
      const provider = !combined.intent.portal && mode === 'talk' && !confirmed && !libraryFirst.checked && openAi.active && !openAi.limited;
      return { brief, combined, intent: !provider && combined.intent, fallback: combined.intent };
    }
    if (!requiresWalkBuild(brief, sceneName)) return;
    const fallback = unambiguousBuild(brief, sceneName);
    const local = confirmed || !openAi.active || openAi.limited;
    return { intent: local && fallback, fallback, brief };
  }
  async function stageBuild(intent, request, combined, fromModel = false) {
    const state = read();
    const signal = request.controller.signal;
    const { commands = [], decoration, models } = combined || {};
    let matches = models;
    if (!fromModel && models?.missing.length && mode === 'talk' && libraryFirst.checked && searchOnline.checked) {
      message('Checking the online model libraries…');
      matches = await resolveOnline({ ...models, lookupText: decoration }, signal);
      if (pending !== request) return;
      if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
    }
    const { missing = [], allowOnline, onlineUnavailable } = matches || {};
    let groups = matches?.groups ?? [];
    checkCapacity({ groups }, state);
    const extra = commands.length > 0 && conversationPreview({ reply: 'Preview', commands, groups: [] },
      state, controls.selectionId, { lightingPreview, checkCapacity, describeScenery });
    const change = await planBuild(intent, groups, extra, { signal, progress:message });
    if (pending !== request) return;
    if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
    const failures = [];
    if (privateSite && fromModel && groups.length) {
      // Only load files after placement succeeds. Remove just the failed
      // additions, keeping the route and every earlier object in place.
      message('Loading 3D models…');
      const load = modelLoader(signal, false, failures);
      const loaded = await Promise.all(groups.map(load));
      if (pending !== request) return;
      if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
      if (failures.length) {
        groups = groups.filter((_, i) => loaded[i]);
        const kept = new Set(groups.map(g => g.assetId));
        const skipped = new Set(change.additions.filter(o => !kept.has(o.assetId)).map(o => o.id));
        change.additions = change.additions.filter(o => !skipped.has(o.id));
        change.scenery = change.scenery.filter(o => !skipped.has(o.id));
      }
    } else if (change.additions?.some(o => o.kind === 'asset') && !await loadModels(change.additions, request, allowOnline)) return;
    const notes = [change.summary];
    if (groups.length) notes.push(describeScenery(groups, true).slice(0, -1) + ' on the new ' + intent.kind + '.');
    if (extra) notes.push(extra.summary);
    if (missing.length) notes.push((onlineUnavailable ? 'Online library unavailable. ' : '') +
      (allowOnline ? 'Not found in the 3D libraries: ' : 'Not found locally: ') + missing.join(', ') + '.');
    notes.push(...failures);
    proposal = { ...snapshot(), ...extra, ...change, summary: notes.join(' '), partial: !!(missing.length || failures.length) };
    if (proposal.launch) describeLaunch();
    else message(proposal.summary, proposal.partial || !!change.construction.portal || !!change.spawnChange);
  }
  // Reuse the existing game tools in the default chat, including their
  // own validation, map picking and local preview. Never discard a clause
  // to fit an unrecognised request into a preset.
  function copyEdit(text) {
    if (mode === 'mission' || !text || !read().definitions.some(o=>o.scanCopy)) return;
    return scanSpinRequest(text);
  }
  function useGameTools(text) {
    const spin = copyEdit(text);
    if (spin) return { spin };
    if (mode !== 'mission' && text && scanner.hasScan()) {
      const combined = combinedScanPlan(text);
      if (combined?.scan || combined?.spin && read().definitions.some(o=>o.scanCopy)) return combined;
    }
    if (!['talk', 'edit'].includes(mode) || !text || isQuestion(text) || containsKey(text) ||
        mode === 'talk' && ($('includeContext').checked || !libraryFirst.checked && openAi.active && !openAi.limited)) return false;
    try {
      const combined = combinedChatPlan(text);
      if (combined) return combined;
      if (mode !== 'talk') return false;
      const state = read();
      if (lightingPreview(text, state.presentation) || challengeRequest(text) || landmarkRequest(text, state)) return true;
      if (isRuleRequest(text)) return !!parseRule(text);
      const objects = objectRequest(text);
      if (objects) return !!(objects.launch && objects.plan);
      const { plan, adds } = interpret(text);
      return plan?.action === 'add' || plan?.action === 'tune' || (plan?.action === 'create' && adds);
    } catch { return false; }
  }
  function currentChatIntent(text) {
    if (isQuestion(text)) return {};
    const context = mode === 'talk' && chat.designContext(text);
    const intent = chatIntent(text, context?.brief, context?.details);
    return { ...intent, decided: !!context?.decided };
  }
  // A complete, standalone scenery request can also be previewed locally in
  // chat. Never infer a design from a question or drop the actions of a mixed edit.
  function localChatDesign(text, intent) {
    if (mode !== 'talk' || !text || isQuestion(text) || containsKey(text)) return;
    if (!intent) {
      try { intent = currentChatIntent(text); }
      catch { return; }
    }
    if ($('includeContext').checked && !intent.continued) return;
    const objects = intent.request;
    if (objects?.plan && objects.expected.length && !intent.launch && !objects.localTower)
      return objects.plan.groups;
  }
  // Do not hand long designs to the short command grammar or truncate them
  // into a provider request. Resolve changes against this exact snapshot.
  function briefEdit(text) {
    if (!text || containsKey(text)) return;
    if (overBriefLimit(text)) return 'over';
    if (mode==='talk' && overShortLimit(text)) return 'long';
    if (helpRequest(text)) return !openAi.active || overShortLimit(text) ? 'help' : null;
    if (read().surface?.kind==='shrink' && islandChange(text,true)) return 'island';
    if (!isQuestion(text) && surfaceRequest(text)) return 'new';
    if (/^(?:(?:please |bitte )?(?:start|make|build|create|design|starte|erstelle?|baue?|mach[e]?) (?:me |mir )?(?:a |an |ein |eine )?)?(?:new (?:game|world|level)|neue[sn]? (?:spiel|welt|level))\b/i.test(text)) return 'new';
    if (!isQuestion(text) && styleEdit(text)) return 'deck';
    const edit=parseRevision(text);
    if (edit.replace || edit.seconds!==undefined && read().generated && /\b(?:limit|timer|countdown|time|set|change|make|zeitlimit|zeit|sekunden|setze|mach|andere)\b/i.test(text)) return 'deck';
    if (edit.rainEdit && !isQuestion(text)) return 'deck';
    if (edit.stoneGap || edit.width || requestedFinish(text) && /(?:make|change|switch|instead|mach|ändern|ändere|tausche)/i.test(text)) return 'deck';
    if (/\b(?:mission|quest|auftrag|aufgabe|game|spiel|schatzsuche|hunt)\b/i.test(text) &&
        /\b(?:scan\w*|room|raum\w*|map|karte|hier|here)\b/i.test(text) && !read().definitions.length) return 'scan';
    if (overShortLimit(text)) return 'long';
  }
  function briefPreview(text,type,hint='',source='') {
    const state=read();
    if(type==='help'||type==='over') return message(explainIdea(text),type==='over');
    let result;
    const changes={...(hint?parseRevision(hint):{}),...parseRevision(text)};
    // An explicit visual-only request must never inherit a planner's
    // proposal to resize a bridge, replace pickups or change a timer.
    const visual=styleEdit(text);
    if (visual) {
      result=revision({visual});
      proposal={...snapshot(),...result};
      message(source+result.summary,result.partial);
      refresh();
      apply.scrollIntoView({block:'nearest'});
      return;
    }
    if (!changes.rainEdit) changes.finish=requestedFinish(text)||requestedFinish(hint);
    if(type==='deck') result=revision(changes.stoneGap?.only ? {stoneGap:changes.stoneGap} : changes);
    else if(!state.definitions.length) {
      const plan=parseBrief(text,hint);
      if(plan.questions.length) return message(plan.questions.join(' '),true);
      const desired=plan.collectibles||1;
      let mission;
      for(let n=Math.min(5,desired);n>0 && !mission;n--) mission=scanRoute(state.walk,n,null,state.scenery);
      if(!mission) return message('No safe return route found. Move the start to an open area and try again.',true);
      let i=0;
      for(const o of mission.definitions) if(o.type==='collectible') {
        const shape=plan.shapes[i++] || 'gem';
        if(shape!=='gem') {o.shape=shape;o.name=shape+' '+i;}
      }
      const count=mission.definitions.length-1;
      const extra=plan.gate||plan.bridge||plan.lighthouse||plan.checkpoints||plan.obstacles||plan.enemies||plan.jumps;
      result={...mission,timeLimit:plan.seconds,presentation:lightForBrief(state.presentation,changes),
        summary:'Verified return mission · '+count+' × '+(new Set(plan.shapes).size>1?'pickups':plan.item)+'. Your scene stays in place. '+
          (count!==desired?'Reduced to fit the route. ':'')+(extra?'Only the pickup route, time and lighting will be applied. ':'')+plan.open.join(' ')};
    } else if(changes.mood||changes.weather) result={presentation:lightForBrief(state.presentation,changes),partial:true,
      summary:'Only the lighting and weather edits were recognised. Your other requests remain open.'};
    else return message('Your full draft is kept. Specify a lighting or bridge change, or split other edits into commands of up to 400 characters.',true);
    proposal={...snapshot(),...result};
    message(source+result.summary,result.partial);
    refresh();
    apply.scrollIntoView({block:'nearest'});
  }
  function refresh(playing = false) {
    if (playing) chat.close();
    if (choice && (playing || !current(choice))) {
      clearChoices();
      message('Scene changed. Preview your idea again.');
    }
    if (playing && (proposal || pending)) discard('Preview closed. Your game is unchanged.');
    if (!privateSite && !openAi.active && !availability && !$('promptPanel').hidden) {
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
    const fullText = input.value.trim();
    const design=overBriefLimit(input.value)?'over':briefEdit(fullText);
    const text = design ? '' : fullText;
    const blocked = openingProject();
    $('pendingPrompt').hidden = !blocked;
    const ready = !blocked && !!read().walk?.spawn && !$('promptPanel').hidden;
    preview.disabled = !text || !ready;
    preview.title = blocked ? $('pendingPrompt').textContent : ready ? '' : 'Find a player start before previewing changes.';
    const designing = mode === 'mission', talking = mode === 'talk' || mode === 'edit' && isQuestion(text);
    const pinned = !designing && text && library.selection(text);
    const role = !pinned && !designing && text && propCommand(text);
    const createRole = !pinned && !designing && text && newObjectRole(text);
    const followup = !pinned && !designing && text && objectFollowup(text);
    const share = $('includeGameInfo');
    let overContextLimit = mode === 'talk' && chat.reviewContext(text, share.checked && gameSummary(read()));
    const contextual = mode === 'talk' && $('includeContext').checked;
    const build = !preview.hidden && connection(text);
    const localTool = !build && !pinned && !preview.hidden && useGameTools(text);
    let cloud = false, custom = false, localLaunch = false, target = mode;
    let unknown = false;
    let suggestMissing = false;
    const mixedModels = localTool?.models || localTool?.extras?.models;
    let searching = false, missingModels = !!(build?.combined?.models.missing.length || mixedModels?.missing.length);
    if (ready && !build && !localTool && !role && !createRole && !followup && !preview.hidden) {
      try {
        const result = findModels(text);
        searching = !!result;
        missingModels = !!result?.lookupText;
        suggestMissing = missingModels && !result.groups.length && result.missing.length === 1 && !result.hints?.length;
      }
      catch { searching = mode === 'talk' && libraryFirst.checked; }
    }
    if (build || localTool) {
      if (build && !build.intent) {
        target = 'talk';
        cloud = openAi.active && !openAi.limited;
        custom = cloud && !build.fallback;
      }
    } else if (searching) {
      target = talking ? 'talk' : 'scenery';
    } else if (talking && !role && !createRole && (!followup || contextual && !followup.reference) && ready && !preview.hidden) {
      cloud = openAi.active && !openAi.limited;
      custom = !localChatDesign(text);
    } else if (ready && !role && !followup && text && !preview.hidden && !containsKey(text)) {
      try {
        const state = read();
        const objects = !designing && objectRequest(createRole?.design || text, mode === 'scenery');
        if (!designing) target = objects ? 'scenery' : 'edit';
        if (objects) {
          checkCapacity(objects.plan ?? { groups: objects.expected }, state);
          custom = !objects.plan;
          localLaunch = !!objects.launch && !custom;
          if (objects.launch && state.definitions.length >= GAME_LIMITS.objects) throw new Error('A game supports up to 100 objects.');
        }
        if (openAi.active && !openAi.limited) {
          cloud = designing ? !localMission(text) : objects ? !!objects.expected.length && !(objects.plan && (createRole || objects.localRiver || objects.localBridge || objects.plan.groups.some(g => g.kind === 'asset'))) :
            !isRuleRequest(text) && !lightingPreview(text, state.presentation) &&
            !landmarkRequest(text, state) && !challengeRequest(text) && !previewPlan(text, state).local;
        }
      } catch { unknown = true; }
    }
    updateLabel(preview.hidden ? targetMode() : target);
    const review = !!(proposal || pending);
    const offerModels = !review && ready && !designing && !pinned &&
      (talking ? suggestMissing : custom || unknown || searching);
    library.suggest(offerModels ? text : '');
    $('promptPanel').classList.toggle('editing-object', mode === 'scenery' && !text && !!read().scenery.length && !review);
    $('promptPanel').classList.toggle('reviewing', review);
    $('connectForObjects').hidden = !custom || cloud || review;
    $('tryChat').hidden = !choices.hidden || review || designing || talking || !ready || !text ||
      !(unknown || status.classList.contains('warning'));
    $('libraryOption').hidden = review || mode !== 'talk';
    $('onlineOption').hidden = $('libraryOption').hidden || !libraryFirst.checked || cloud || !!pinned ||
      (!!text && !missingModels && !searchOnline.checked);
    const online = missingModels && mode === 'talk' && libraryFirst.checked && searchOnline.checked;
    const downloads = pinned && onlineDownloadsNeeded(pinned.groups);
    $('libraryOption').title = 'Search ' + LIBRARY.length + ' local models from Grab3D, Kenney and tevy. Uncheck for custom designs.';
    const islandMode = build?.island?.mode;
    if (islandMode === 'choice') help.textContent = 'Choose a walkable world or a decorative model. Both previews are free.';
    else if (islandMode === 'decoration') help.textContent = 'Free local preview · Add a decorative model from the 3D library.';
    else if (build?.intent && online) help.textContent = 'Check missing models on GitHub and tevy.dev and test the route locally. Your scan stays here.';
    else if (build?.intent) help.textContent = 'Local preview · Checks the path in both directions before you apply. No API credits.';
    else if (build) help.textContent = cloud ? 'Preview with OpenAI can use API credits. AGC tests the route locally.' :
      'Describe a destination and how to reach it. You can include objects on the new landing.';
    else if (localTool) help.textContent = online ? 'Check missing models online and preview the edits locally. No API credits.' :
      'Free local edit · Preview the change before applying it.';
    else if (downloads) help.textContent = 'Online selection · Confirm the model download when you preview. No API credits.';
    else if (mode === 'talk' && searching) help.textContent = online ?
      'Free search · Check Kenney and tevy for missing models.' : 'Grab3D + Kenney + tevy · Free local search.';
    else updateHelp();
    $('gameInfoOption').hidden = mode !== 'talk' || !cloud || !ready || review || !text;
    if ($('gameInfoOption').hidden && share.checked) {
      share.checked = false;
      overContextLimit = chat.reviewContext(text);
    }
    $('historyOption').hidden = !chat.hasPrevious;
    $('contextOption').hidden = mode !== 'talk' || (!chat.hasPrevious && !share.checked) || review;
    $('connectForObjects').textContent = talking ? (openAi.limited ? 'Reconnect OpenAI to chat' : 'Set up OpenAI to chat') : openAi.limited ? 'Reconnect for a custom object' : 'Set up OpenAI for a custom object';
    controls.refresh(!$('inspector').hidden && mode === 'scenery' && !review && !blocked && !$('createTools').hidden && !$('promptPanel').hidden);
    $('starSwitch').hidden = !canUseStarSwitch(read().definitions);
    updatePlaces(read().walk?.landmarks);
    preview.toggleAttribute('data-cloud', cloud);
    preview.toggleAttribute('data-library', searching);
    preview.toggleAttribute('data-build', !!build?.intent && islandMode !== 'decoration');
    preview.toggleAttribute('data-local-launch', localLaunch);
    preview.textContent = islandMode === 'choice' ? 'Choose island type' : islandMode === 'decoration' ? 'Preview decoration' :
      build?.intent ? 'Preview walkable route' : searching ? 'Preview library models' : cloud ? 'Preview with OpenAI' : openAi.active ? 'Preview locally' : 'Preview changes';
    if (!preview.disabled) preview.title = islandMode === 'choice' ? 'Choose island type (Enter)' : downloads ? 'Preview selected models with a download (Enter)' : online ? 'Check installed and online models (Enter)' : searching ? 'Search 3D libraries locally (Enter)' : cloud ? 'Preview with OpenAI · uses API credits' : 'Preview changes (Enter)';
    if (cloud && overContextLimit) {
      preview.disabled = true;
      preview.title = $('contextNotice').textContent;
    }
    localPreview.hidden = !cloud || designing || custom;
    if (!proposal) previewNotice = '';
    meter.hidden = !openAi.active && !previewNotice;
    meter.textContent = openAi.active ? openAi.usage() : previewNotice;
    apply.hidden = !proposal;
    syncPicker();
    apply.disabled = blocked || needsSpot();
    undo.disabled = redo.disabled = blocked;
    apply.textContent = proposal?.construction && proposal.spawnChange ?
      (proposal.replaceId ? 'Move start and replace island' : proposal.construction.portal ? 'Move start and use portal' : 'Move start and build') :
      proposal?.replaceId ? (proposal.construction.portal ? 'Replace island with portal access' : 'Replace island') :
      proposal?.construction?.portal ? 'Use portal and bridge' :
      proposal?.partial ? 'Apply available changes' : proposal?.replace ? 'Replace gameplay' : 'Apply changes';
    cancel.hidden = !proposal && !pending;
    cancel.textContent = pending ? 'Cancel' : 'Discard';
    undo.hidden = !past.length || !!pending || !!proposal;
    redo.hidden = !future.length || !!pending || !!proposal;
    undo.title = 'Undo prompt (' + past.length + ')';
    redo.title = 'Redo prompt (' + future.length + ')';
    const command = !preview.hidden && (localTool?.scan || scanCommand(text));
    if (command) {
      preview.disabled = blocked || !scanner.hasScan() || $('promptPanel').hidden;
      preview.textContent = command.enhance ? 'Enhance scan' : 'Scan items';
      preview.title = preview.disabled ? 'Import a model first.' : preview.textContent + ' on this device (Enter)';
      for (const attr of ['data-cloud','data-library','data-local-launch']) preview.removeAttribute(attr);
      localPreview.hidden = $('connectForObjects').hidden = true;
    }
    if(design && !preview.hidden) {
      preview.disabled=!ready || design==='over';
      preview.textContent=design==='help'?'Help':design==='new'?'Create new game':'Preview changes';
      preview.title=preview.textContent;
      for (const attr of ['data-cloud','data-library','data-local-launch','data-build']) preview.removeAttribute(attr);
      $('connectForObjects').hidden=localPreview.hidden=true;
      help.textContent=design==='over'?explainIdea(fullText):'Built-in rules · No API credits.';
    }
    const webOption = privateSite && design!=='island' && !command && !pinned && !localTool?.scan && design !== 'help' && !isQuestion(fullText);
    const automatic = webOption && $('plannerMode').value === 'web';
    if (privateSite) {
      // Never turn a click on the free button into permission to spend credits.
      if (automatic !== webEdit.classList.contains('chat-send')) {
        if (automatic) preview.after(webEdit);
        else help.before(webEdit);
        webEdit.className = automatic ? 'chat-send' : 'quiet-button';
      }
      webEdit.hidden = !webOption || preview.hidden || design === 'over' || (!automatic && (!ready || !fullText));
      webEdit.disabled = !ready || !fullText || review || design === 'over';
      webEdit.textContent = automatic ? (design === 'new' ? 'AI · New game' : 'AI preview ↑') : 'Web AI preview · May use credits';
      webEdit.title = 'Web AI · One request may use credits';
      $('promptMode').hidden = automatic;
      $('promptMode').disabled = true;
      $('promptMode').textContent = 'Built-in rules';
      $('tryChat').hidden = $('connectForObjects').hidden = true;
      $('searchOnline').checked = false;
      preview.classList.toggle('free-preview', automatic);
      if (automatic) {
        label.textContent = 'Describe a change for Web AI';
        $('libraryOption').hidden = $('onlineOption').hidden = $('contextOption').hidden = true;
        preview.textContent = 'Local · Free';
        preview.title = 'Preview using built-in tools only · Up to ' + (design && design !== 'long' ? '8,000' : '400') + ' characters';
        help.textContent = 'Only your message goes to Web AI. AGC checks the preview locally and keeps working if AI is unavailable.';
      } else if (!review && webOption) help.textContent = 'Local preview is free. Web AI sends only this text and may use project credits.';
    }
    const extended=['deck','new','scan','help','island'].includes(design);
    const short=!extended && (overShortLimit(input.value) || design==='long');
    const tooLong=design==='over' || short;
    const planner=extended?'Built-in rules':(cloud || !fullText && openAi.active && !openAi.limited) ?
      'AGC Local · OpenAI':apple && !privateSite && mode==='edit'?'On-device AI':'Built-in rules';
    const limits=$('promptLimits');
    const detail=planner+' · '+(extended?'8,000':'400')+' characters'+(webOption?' · Web AI · 8,000':'');
    limits.textContent=tooLong ? (design==='over'?'Over 8,000 characters. Draft kept.':
      'Over 400 characters. Draft kept.'+(webOption?' Web AI accepts 8,000.':' Shorten this command.')):detail;
    if (automatic && design !== 'over') limits.textContent = 'Web AI · 8,000 characters · May use credits';
    limits.classList.toggle('exceeded',tooLong && (!automatic || design === 'over'));
    input.setAttribute('aria-invalid',String(tooLong && (!webOption || design==='over')));
    if(tooLong) {
      preview.disabled=true;
      localPreview.hidden=true;
      $('connectForObjects').hidden=true;
      if(design==='over') $('webEdit').hidden=true;
    }
    chat.sync();
    entry.sync();
  }
  // A copied Markdown quote can include the literal “> ”. Remove it from
  // the visible field, never only from the submitted request. Leave prose,
  // comparisons and mixed quoted/unquoted lines alone.
  function prepareInput(field) {
    const text = field.value;
    if (containsKey(text)) {
      field.value = '';
      return false;
    }
    if (!overShortLimit(text) && /^\s*>[ \t]+\p{L}/u.test(text) &&
        text.split('\n').every(line => !line.trim() || /^\s*>[ \t]+/.test(line)))
      field.value = text.replace(/^[ \t]*>[ \t]+/gm, '');
    return true;
  }
  firstIdea.oninput = () => {
    chat.close();
    const invalid = !prepareInput(firstIdea) || (!firstIdea.value && !$('ideaWarning').hidden);
    chat.sync();
    chat.resize(firstIdea);
    entry.sync();
    $('ideaWarning').hidden = !invalid;
    $('ideaWarning').textContent = invalid ? 'Enter API keys only in AI settings in AGC Local.' : '';
  };
  function reset(keepFirstIdea = false) {
    entry.reset();
    $('createdGame').hidden=true;
    scanner.reset();
    library.close(keepFirstIdea);
    clearHistory();
    chat.close();
    chat.clear();
    if (!keepFirstIdea || !firstIdea.value.trim()) mode = 'edit';
    drafts.edit = drafts.mission = drafts.scenery = drafts.talk = '';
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
  const keyWarning = 'That looks like an API key. Enter it only in AI settings in AGC Local.';
  input.oninput = () => {
    entry.clearReply();
    $('createdGame').hidden=true;
    chat.close();
    $('includeGameInfo').checked = false;
    // Multi-line pastes can fire additional input events after clearing.
    if (!input.value && status.textContent === keyWarning) return;
    discard();
    if (!prepareInput(input)) message(keyWarning, true);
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
  const library = initLibrary({
    open() { chat.close(); },
    field: chat.field,
    insert(text, preserveMode = false) {
      if (proposal || pending) return;
      if (mode === 'mission' && (!preserveMode || library.selection(text.trim()))) chooseMode('scenery');
      const field = chat.field();
      field.value = text;
      field.oninput();
      field.focus();
    },
  });
  const entry=initBriefEntry({create:createGame,ai:openAi,play,edit,save,playing:busy,example:previewExample,
    legacy:text=>!!library.selection(text) || mode!=='edit' ||
      /^(?:add|insert|place|move|remove|make it|turn this|füge|platziere)\b/i.test(text) &&
        !/\b(?:mission|game|collect|finish|checkpoint|islands|abenteuer|spiel|tor|gate)\b/i.test(text) ||
      /\breturn goal\b/i.test(text) && !/\b(?:bridge|island|gate|forest)\b/i.test(text)});
  webEdit.onclick = event => {
    if (!privateSite || !event.isTrusted || event.detail > 1 || webEdit.hidden || webEdit.disabled || openingProject()) return;
    return runPreview(false, event, { web: true });
  };
  $('trySmallHouse').onclick = () => {
    chat.forgetSelection();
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
    (needsSpot() ? pick : apply).focus({ preventScroll: true });
  };
  cancel.onclick = () => { discard(); refresh(); input.focus(); };
  // Only the explicitly labelled action can spend credits. Re-evaluate
  // eligibility at dispatch so stale UI cannot turn a local click into a paid one.
  preview.onclick = event => runPreview(preview.hasAttribute('data-cloud'), event);
  localPreview.onclick = () => runPreview(false);
  async function loadModels(items, request, allowOnline = false) {
    message('Loading 3D models…');
    await prepareAssets(items, { signal: request.controller.signal, allowOnline });
    if (pending !== request) return false;
    if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
    return true;
  }
  // Build one reversible draft. Gameplay takes priority over decoration, so
  // a missing file or a full scene cannot erase an independent game edit.
  async function combinedPreview(batch, state, signal, change = {}, progress = message) {
    if (!batch) return change;
    const scene = { ...state, ...change };
    if (change.spawnChange?.spawn)
      scene.walk = { ...state.walk, spawn:state.walk.spawn.clone().fromArray(change.spawnChange.spawn) };
    // Treat dependent gameplay actions as one unit. A rejected gameplay
    // change must not consume the lighting, copy or library parts of a draft.
    const { models } = batch;
    const commands = batch.commands.filter(c => c !== 'Night' && c !== 'Daylight');
    const light = batch.commands.find(c => c === 'Night' || c === 'Daylight');
    const lighting = light ? lightingPreview(light, scene.presentation) : {};
    let game = {}, props = {};
    if (commands.length) {
      try {
        const candidate = conversationPreview({ reply:'Local preview', commands, groups:[] }, scene, controls.selectionId,
          { lightingPreview, checkCapacity, describeScenery });
        const item = candidate.definitions && scene.definitions.find(o => o.type === 'collectible');
        if (item && (change.spawnChange || verifiedJumpPickup(scene.walk, scene.definitions, item))) {
          const next = candidate.definitions.find(o => o.id === item.id);
          if (!next || !verifiedJumpPickup(scene.walk, candidate.definitions, next))
            throw new Error('The jump and return could not be verified with these changes.');
        }
        game = candidate;
      } catch (error) {
        if (error.constructor !== Error || error.choices) throw error;
        game = { partial:true, summary:'Skipped ' + commands.join(', ') + '. ' + error.message };
      }
    }
    if (models) {
      const online = mode === 'talk' && libraryFirst.checked && searchOnline.checked && models.missing.length;
      progress(online ? 'Checking the online model libraries…' : 'Checking the 3D libraries…');
      const matches = online ? await resolveOnline(models, signal) : models;
      props = await libraryPreview(matches, { ...scene, ...game }, signal, describeScenery, { combined:true });
    }
    const summary = [change.summary, lighting.summary, game.summary, props.summary].filter(Boolean).join(' ');
    if (!change.definitions && !lighting.presentation && !game.definitions && !props.scenery)
      throw new Error(summary);
    return { ...change, ...lighting, ...game, ...props, summary, partial: !!(change.partial || game.partial || props.partial) };
  }
  async function assistedPreview(original, request, draft) {
    const { signal } = request.controller;
    const active = () => pending === request && !signal.aborted && current(request) && !busy() && input.value === original;
    let source = 'Web AI · ', hint = '';
    message('Web AI is interpreting your idea…');
    try {
      hint = await webPlan(original, '', signal, mode => {
        if (mode === 'simulation') source = 'Simulation · ';
      });
    } catch (error) {
      source = 'Web AI unavailable. ' + ({401:'Sign in again. ', 403:'Sign in again. ',
        429:'Request limit reached. ', 503:'Service is off. '}[error.status] || '') + 'Local preview · ';
    }
    if (!active()) return;
    const text = original.trim();
    if (!acceptsBrief(text, hint) || isQuestion(hint) || helpRequest(hint) || briefEdit(hint) === 'new') {
      if (hint) source += 'Using your original instructions · ';
      hint = '';
    }
    const state = read();
    if (hint) hint = joinRoute(hint, state.sceneName);
    const route = connection(text);
    const crossing = !!route || needsCrossing(text, state.sceneName);
    const type = briefEdit(text);
    const plannedType = hint && briefEdit(hint);
    // Explicit revisions use the original quantities and target IDs. A
    // generated brief alone must never start a new game or open a scan tool.
    const exact = !!(route?.intent && !route.combined?.models.missing.length ||
      !crossing && !overShortLimit(text) && (knownAdditions(text) || lightingPreview(text, state.presentation) ||
        objectFollowup(text) || propCommand(text)));
    let problem;
    if (type === 'deck' || (!exact && !crossing && plannedType === 'deck')) {
      try { return briefPreview(text, 'deck', hint, source); }
      catch (error) {
        if (error.constructor !== Error) throw error;
        // An absent bridge, for example, need not prevent a lighting edit.
        problem = error;
      }
    }
    if (!exact && !crossing && !state.definitions.length && (type === 'scan' || plannedType === 'scan' ||
        /\b(?:mission|collect|hunt|sammel\w*)\b/i.test(text + ' ' + hint)))
      return briefPreview(text, 'scan', hint, source);

    // Prefer a complete, recognised user connection to a lossy paraphrase.
    // Otherwise run the interpretation through the same validated tools as
    // an ordinary edit. No additional network requests to a planner on retry.
    const candidates = !exact && hint && hint !== text ? [hint, text] : [text];
    let bareRoute;
    for (const partial of [false, true]) {
      for (const candidate of candidates) {
        const edit = partial ? partialEdit(candidate, state.sceneName) : candidate;
        if (!edit || overShortLimit(edit) || isQuestion(edit) || briefEdit(edit) === 'deck') continue;
        const build = connection(edit);
        if (crossing && !build?.intent && !build?.fallback) continue;
        if (crossing && /\bportal\b/i.test(text) && !build?.intent?.portal) continue;
        if (route?.intent && build?.intent && (route.intent.kind !== build.intent.kind ||
            route.intent.direction !== 'auto' && route.intent.direction !== build.intent.direction)) continue;
        try {
          await draft(edit);
        } catch (error) {
          if (!active()) return;
          if (error.choices) throw error;
          if (error.constructor !== Error) throw error;
          problem ??= error;
          if (!bareRoute && build?.intent && build.combined?.models.groups.length) bareRoute = build;
          continue;
        }
        if (!active()) return;
        if (!proposal) continue;
        if (partial) proposal.partial = true;
        const note = partial ? 'Only the verified parts below are included. ' :
          hint && candidate === text && !exact ? 'Using your original instructions. ' : '';
        message(source + note + status.textContent, proposal.partial || status.classList.contains('warning'));
        return;
      }
    }
    // One bounded geometry retry if decorations do not fit.
    // Keep the same destination, travel constraints and game commands.
    if (bareRoute && active()) {
      try {
        await stageBuild(bareRoute.intent, request, { commands:bareRoute.combined.commands }, true);
        if (!active() || !proposal) return;
        proposal.partial = true;
        return message(source + proposal.summary + ' Decorations could not be placed safely.');
      } catch (error) {
        if (!active()) return;
        if (error.constructor !== Error) throw error;
        problem = error;
      }
    }
    const changes = { ...(hint && !exact && parseRevision(hint)), ...parseRevision(text) };
    if (changes.mood || changes.weather) {
      proposal = { ...snapshot(), presentation: lightForBrief(state.presentation, changes), partial: true };
      return message(source + 'Only lighting and atmosphere are included. Other changes remain open.');
    }
    if (crossing && !problem) return offerConnection(source);
    message(source + (problem && (crossing || type === 'deck') ? problem.message + ' ' :
      'No safe edit yet. Try naming the object and the change, or choose an idea with +. ') +
      'Your draft and scene are intact.');
  }
  async function runPreview(allowCloud, event, { web = false, alternative } = {}) {
    const original = input.value, text = original.trim();
    if (busy() || pending || proposal || !text || $('promptPanel').hidden) return;
    const design=briefEdit(text);
    if(overBriefLimit(original) || (!web && !alternative && design==='long')) return refresh();
    if(design==='new'||design==='island') {
      const saved=snapshot();
      return entry.start(event,{input,web:design==='new'&&web,report:text=>message(text,!!text),
        current:()=>!openingProject() && current(saved),island:design==='island'?read():null});
    }
    if(design && !web && !alternative) {
      try { return briefPreview(text,design); }
      catch(error) { return message(error.message,true); }
    }
    const command = !web && !alternative && scanCommand(text);
    if (command) return scanTool(command,true);
    if (!read().walk?.spawn) return;
    if (containsKey(text)) return input.oninput();
    // Capture the exact visible text before hiding the review controls.
    // A summary is opt-in per request, including on a retry.
    const reviewed = mode === 'talk' ? chat.request(text) : text;
    if ($('includeGameInfo').checked && ($('gameInfoOption').hidden || reviewed !== $('contextPreview').textContent))
      return message('Check the game summary again before sending.', true);
    const chosenId = choice && current(choice) ? choice.id : null;
    clearChoices();
    const request = pending = { ...snapshot(), controller: new AbortController() };
    // The confirmation window manages its own separate approval and response timeouts.
    const timer = openAi.linked ? null : setTimeout(() => request.controller.abort(), 105000);
    message('Checking your idea against the map…');
    refresh();
    async function draft(text) {
      const asking = openAi.linked ? 'Confirm this prompt in AGC Local…' : 'Asking OpenAI for a game edit…';
      const pinned = mode !== 'mission' && library.selection(text);
      const build = connection(text);
      const island = build?.island;
      if (!web && island?.mode === 'choice' && !chosenId) return chooseIsland(island);
      if (island?.mode === 'upgrade' && !build.intent.replaceId) {
        build.intent.replaceId = resolveScenery('island', read().scenery, chosenId).id;
      }
      const decorate = island?.mode === 'decoration' || (island?.mode === 'choice' && chosenId === 'decoration');
      if (build?.intent && !decorate) return await stageBuild(build.intent, request, build.combined, web);
      const localTool = !build && !pinned && (web ? combinedChatPlan(text) : useGameTools(text));
      if (localTool?.scan) {
        pending = null;
        refresh();
        message();
        return scanTool(localTool.scan,true,localTool.extras);
      }
      if (localTool?.spin || localTool?.commands) {
        const state = read();
        const spin = localTool.spin && previewScanSpin(localTool.spin, state, chosenId);
        const changes = await combinedPreview(spin ? localTool.extras : localTool, state, request.controller.signal, spin);
        if (pending !== request) return;
        if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
        proposal = { ...snapshot(), ...changes };
        if (proposal.launch) describeLaunch();
        else message((spin ? '' : 'Local preview · ') + changes.summary, changes.partial);
        return;
      }
      if (build?.fallback && !allowCloud) return await stageBuild(build.fallback, request, build.combined, web);
      if (build && !allowCloud && !decorate) return offerConnection();
      const role = !build && !pinned && mode !== 'mission' && propCommand(text);
      if (role) {
        const state = read();
        const id = role.name ? resolveScenery(role.name, state.scenery, chosenId).id :
          controls.selectionId || state.scenery.at(-1)?.id;
        proposal = { ...snapshot(), ...previewPropAction(state, id, role.type) };
        message(proposal.summary);
        return;
      }
      const createRole = !build && !pinned && mode !== 'mission' && newObjectRole(text);
      const edit = !build && !pinned && mode !== 'mission' && objectFollowup(text);
      if (edit && (web || edit.reference || !(mode === 'talk' && $('includeContext').checked))) {
        proposal = { ...snapshot(), ...changeObject(edit, read(), controls.selectionId, chosenId), followup: true };
        message(proposal.summary);
        return;
      }
      let models;
      if (decorate) {
        const side = ['left', 'right'].includes(island.direction) ? ' on the ' + island.direction : '';
        models = queryLibrary('Add an island' + side, LIBRARY);
        if (!models?.groups.length) throw new Error('No decorative island found in the local 3D library.');
      } else if (!build && !localTool && !createRole && !edit) {
        if (web) {
          const local = queryLibrary(text, LIBRARY);
          if (local?.groups.length) models = local;
        } else models = findModels(text);
      }
      if (models) {
        const state = read();
        const online = models.lookupText && searchOnline.checked;
        message(online ? 'Checking the online model libraries…' : 'Checking the 3D libraries…');
        const signal = request.controller.signal;
        let matches = online ? await resolveOnline(models, signal) : models;
        if (models.pinned && onlineDownloadsNeeded(models.groups)) {
          const ok = window.confirm('Download the selected online models from GitHub or tevy.dev for this preview? Only model file requests leave AGC. Your text and scan stay here.');
          if (!ok) {
            message('Download cancelled. Your scene is unchanged.');
            return;
          }
          matches = { ...models, allowOnline: true };
        }
        if (pending !== request) return;
        if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
        const changes = await libraryPreview(matches, state, signal, describeScenery);
        if (decorate && ['front', 'back'].includes(island.direction))
          changes.summary += ' Library models support left or right. This preview uses an open spot instead.';
        if (pending !== request) return;
        if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
        proposal = { ...snapshot(), ...changes };
        message(proposal.summary);
        return;
      }
      if (!web && (build || (!localTool && !createRole && (mode === 'talk' || mode === 'edit' && isQuestion(text))))) {
        const prompt = reviewed;
        if (allowCloud && !validPrompt(prompt, true))
          throw new Error('Review the message or uncheck the previous exchange. Nothing was sent.');
        const intent = build ? {} : currentChatIntent(text);
        const relative = resolveAnchor(intent.relative, read(), chosenId);
        const defaults = !build && localChatDesign(text, intent);
        let plan, localReason = '';
        if (allowCloud && openAi.active && !openAi.limited) {
          message(openAi.linked && !openAi.quickChat ? asking : 'Asking OpenAI…');
          ({ plan } = await openAi.plan(prompt, request.controller.signal, 'chat', event));
          if (pending !== request) return;
          if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
          const construction = buildFromChat(plan);
          if (construction) {
            const brief = build?.brief || chat.confirmedBrief(text) || text;
            const commands = plan.commands.filter(command => !command.startsWith('Build walkable '));
            if (build?.combined) {
              // A provider can choose a custom design. It cannot erase a
              // requested object, invent an action or change the destination.
              const { intent: wanted, commands: expected, models, decoration } = build.combined;
              // Library IDs and free designs have different schemas. A model may
              // use either, provided the requested identities and sizes survive.
              let designMatches = !decoration && !plan.groups.length;
              if (decoration && plan.groups.length && plan.groups.every(g => g.placement === 'auto')) {
                const accepted = request => {
                  try { return !!verifySceneryIntent(request, { groups: plan.groups }); }
                  catch { return false; }
                };
                designMatches = !models.missing.length && accepted({ expected: models.groups });
                if (!designMatches) {
                  try { designMatches = accepted(objectRequest('Add ' + decoration.replace(/^add /i, ''))); }
                  catch { /* Keep the verified library result. */ }
                }
              }
              const same = wanted.kind === construction.kind && wanted.direction === construction.direction &&
                !!wanted.existing === !!construction.existing && JSON.stringify(commands) === JSON.stringify(expected);
              if (!same || !designMatches) {
                await stageBuild(wanted, request, build.combined);
                if (proposal) message('Local alternative · ' + proposal.summary, true);
                return;
              }
              // Size and direction are part of the user's local build intent.
              return await stageBuild(wanted, request, { commands, models: { groups: plan.groups } }, true);
            }
            if (isQuestion(brief) || commands.length || plan.groups.length ||
                !matchesBuildIntent(brief, construction, read().sceneName))
              throw new Error('The proposed connection did not match the request. Nothing was added.');
            return await stageBuild(construction, request);
          }
          if (build?.combined && !build.combined.models.missing.length) {
            await stageBuild(build.combined.intent, request, build.combined);
            if (proposal) message('Local alternative · ' + proposal.summary, true);
            return;
          }
          if (build?.fallback && !build.combined && !plan.groups.length && !plan.commands.length && !/[?？]\s*$/.test(plan.reply)) {
            await stageBuild(build.fallback, request);
            message('Local alternative · ' + proposal.summary);
            return;
          }
          if (build && (plan.groups.length || plan.commands.length))
            throw new Error('The reply did not include the full walkable connection. Nothing was added. Try “Add an island connected by a bridge”.');
          // Discard the entire provider proposal on mismatch. Only a separate
          // deterministic draft of the complete, recognized brief is eligible.
          if (defaults && plan.commands.length) localReason = 'The reply added other actions. Local draft';
          else if (defaults && !plan.groups.length && (intent.decided ||
              /\b(?:no questions|keine (?:rück)?fragen)\b/i.test(text) ||
              (intent.request.localBridge && /\b(?:unsupported|unavailable|isn.t|can.t|cannot|not|nicht|keine)\b/i.test(plan.reply))))
            localReason = 'Using local defaults';
          else {
            try { checkChatObjects(intent, plan); }
            catch (error) {
              if (!defaults) throw error;
              localReason = 'The reply differed from your request. Local draft';
            }
          }
        } else if (defaults) localReason = 'Local preview';
        else throw new Error('Connect OpenAI first, then choose Preview with OpenAI.');
        if (localReason) plan = { reply: localReason, groups: defaults, commands: [] };
        const changes = conversationPreview(plan, read(), controls.selectionId, { lightingPreview, checkCapacity, describeScenery, relative, objects: intent.request });
        if (!changes) {
          chat.append(text, '', plan.reply);
          drafts[mode] = '';
          if (mode !== 'talk') {
            mode = 'talk';
            updateMode();
          }
          input.value = drafts.talk = '';
          chat.resize(input);
          message();
          input.focus({ preventScroll: true });
          return;
        }
        if (changes.additions?.some(o => o.kind === 'asset') && !await loadModels(changes.additions, request)) return;
        proposal = { ...snapshot(), ...changes, answer: localReason ? '' : plan.reply, summary: plan.reply + ' · ' + changes.summary };
        if (proposal.launch) describeLaunch();
        else message(proposal.summary);
        return;
      }
      if (!web && mode === 'mission') {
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
      const objects = objectRequest(createRole?.design || text, mode === 'scenery');
      if (createRole && !objects) throw new Error('Choose one scenery object for this action.');
      if (objects) {
        const state = read();
        checkCapacity(objects.plan ?? { groups: objects.expected }, state);
        const { launch } = objects;
        const relative = resolveAnchor(objects.relative, state, chosenId);
        if (createRole && (launch || objects.expected.length !== 1 || objects.expected[0].count !== 1))
          throw new Error('Choose one new object for this action, then add the others separately.');
        if (launch && state.definitions.length >= GAME_LIMITS.objects) throw new Error('A game supports up to 100 objects.');
        const useCloud = objects.expected.length && allowCloud && openAi.active && !openAi.limited;
        if (!objects.plan && !useCloud)
          throw new Error('Custom objects need OpenAI. Choose a free preset in Objects or open AI setup.');
        // Avoid paying for a known placement that cannot fit on this map.
        let plan = useCloud && objects.localTower ? null : objects.plan;
        if (!plan) preflightScenery(objects.expected, state, relative);
        let additions = [];
        if (objects.expected.length && plan) {
          const placed = placeRequested(plan.groups, state, relative, objects);
          additions = placed.additions;
          plan = { groups: placed.groups };
        }
        let source = 'Local objects';
        if (useCloud) {
          message(openAi.linked ? asking : 'Designing your objects with OpenAI…');
          const reply = await openAi.plan(objects.design, request.controller.signal, 'scenery');
          if (pending !== request) return;
          if (!current(request)) throw new Error('Scene changed. Preview your idea again.');
          const verified = verifySceneryIntent(objects, reply.plan);
          checkCapacity(verified, state);
          if (JSON.stringify(verified) !== JSON.stringify(plan)) additions = placeScenery(verified.groups, state, relative);
          plan = verified;
          source = reply.source;
        }
        if (additions.some(o => o.kind === 'asset') && !await loadModels(additions, request)) return;
        const scenery = state.scenery.concat(additions);
        const changes = additions.length ? { additions, scenery } : {};
        const description = (objects.localTower ? 'Add a lighthouse.' : describeScenery(plan.groups, !!launch || !!createRole)) +
          (relative ? ' Near ' + relative.label + '.' : '');
        if (createRole) {
          const behavior = previewPropAction({ ...state, scenery }, additions[0].id, createRole.type);
          proposal = { ...snapshot(), ...changes, ...behavior, summary: description + ' ' + behavior.summary };
          message(source + ' · ' + proposal.summary);
        } else if (launch) {
          changes.summary = additions.length ? source + ' · ' + description : '';
          proposal = { ...snapshot(), ...withLaunch(changes, state, launch) };
          describeLaunch();
        } else {
          proposal = { ...snapshot(), ...changes };
          message(source + ' · ' + description);
        }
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
      const useModel = !web && !localTool && !local && !openAi.active && await availability;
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
    }
    try {
      if (alternative) {
        await stageBuild(alternative, request);
        if (pending === request && proposal) {
          proposal.partial = true;
          message('Alternative route only. ' + proposal.summary);
        }
      } else if (web) await assistedPreview(original, request, draft);
      else await draft(text);
    } catch (error) {
      if (pending === request) {
        const timeout = openAi.active ? openAi.timeoutMessage() : 'Timed out. Try a shorter prompt.';
        message(request.controller.signal.aborted ? timeout : error.message, true);
        if (error.choices && !request.controller.signal.aborted) clarify(error.choices);
      }
    } finally {
      clearTimeout(timer);
      if (pending === request) {
        pending = null;
        refresh();
        if (proposal && !$('inspector').hidden && !$('createTools').hidden) {
          if (needsSpot() && proposal.launch.name && scanner.hasScan()) {
            const awaiting=proposal;
            visionReady().then(ready => {
              if (ready && awaiting===proposal && picking() && current(awaiting) && !document.querySelector('dialog[open]'))
                scanTool();
            });
          }
          // Keep keyboard submission in the text field. Holding Enter cannot apply an edit.
          if (document.activeElement !== input) (needsSpot() ? pick : apply).focus({ preventScroll: true });
          // Keep Apply and Discard visible together, even below a long brief.
          apply.parentElement.scrollIntoView({ block: 'nearest' });
        } else if (!$('inspector').hidden && !$('createTools').hidden) {
          (choices.hidden ? status : choices).scrollIntoView({ block: 'nearest' });
        }
      }
    }
  }
  function capture(change, after = false) {
    const { definitions, route, starter, presentation, timeLimit } = read();
    return {
      ...(change.resizeDeck && { resizeDeck:captureDeck(change.resizeDeck) }),
      ...(change.spawnChange && { spawnChange: structuredClone(read().spawnChange) }),
      ...(change.construction && { construction: { ...change.construction, present: after, waypoints: read().walk?.bridgePath, view:captureBuildView() } }),
      ...(change.scenery && { scenery: read().scenery, selectedProp: controls.selectionId }),
      ...(change.presentation && { presentation: { ...presentation } }),
      ...(change.definitions && { ...structuredClone({ definitions, route, timeLimit }), starter }),
    };
  }
  function commit(state) {
    // Loading gameplay triggers a synchronous refresh before its route is set.
    anchor = null;
    try { write(state); }
    finally { anchor = snapshot(); }
  }
  function record(next) {
    const before = capture(next);
    proposal = null;
    commit(next);
    if (next.selectedProp) controls.choose(next.selectedProp);
    past.push({ before, after: capture(next, true) });
    if (past.length > 20) past.shift();
    future.length = 0;
  }
  apply.onclick = () => {
    if (!proposal || needsSpot() || busy() || openingProject() || !current(proposal)) return refresh();
    const viaScan = proposal.viaScan;
    const direct = proposal.direct || viaScan;
    const behavior = proposal.propAction;
    const launched = !!proposal.pad;
    const answer = proposal.answer;
    const onlyObjects = proposal.scenery && !proposal.definitions && !proposal.presentation;
    const added = mode !== 'talk' && !proposal.construction && !!proposal.scenery && !launched && !answer && !proposal.followup;
    const question = direct ? '' : input.value.trim(), summary = status.textContent;
    const result = proposal.libraryResult;
    const quest = proposal.portalQuest;
    const built = proposal.construction && proposal.hint;
    const guided = !!proposal.construction?.waypoints;
    try { record(proposal); }
    catch (error) { message(error.message, true); refresh(); return; }
    if (question && !containsKey(question)) chat.append(question, result || summary, answer);
    message(quest ? 'Choose Game Test. Cross the bridge for the gem and return through the portal.' : built ? 'Connection built. ' + (guided ? 'Choose Walk Test → Follow path, or use ' + built + '.' : 'Start Walk Test and use ' + built + '.') : result ? '' : launched ? 'Changes applied. Step on the marker in Walk Test.' : behavior ? 'Object behavior updated.' : added ? 'Objects added.' : onlyObjects ? 'Objects updated.' : 'Changes applied. Try Game Test.');
    if (direct) {
      refresh();
      $(viaScan ? 'openScanItems' : 'propAction').focus({ preventScroll: true });
      return;
    }
    drafts[mode] = '';
    mode = answer || mode === 'talk' ? 'talk' : added ? 'scenery' : 'edit';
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
    try { commit(change); }
    catch (error) { message(error.message, true); refresh(); return; }
    chat.forgetContext();
    if (change.scenery) controls.choose(change.selectedProp || '');
    to.push(from.pop());
    message(direction === 'before' ? (step.before.construction ? 'Connection removed.' : step.before.scenery ? 'Object edit undone.' : 'Restored your previous game.') : 'Reapplied the change.');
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
    syncPicker();
    chat.close();
    if (toPrompts) requestAnimationFrame(() => chat.resize(chat.field()));
    controls.refresh(toPrompts && mode === 'scenery' && !proposal && !pending && !openingProject() && !$('promptPanel').hidden);
  }
  // An opt-in local demo. No URL text or secrets are read into the composer.
  function prepareOpenAiTest() {
    libraryFirst.checked = false; // The guided API test explicitly exercises the provider.
    chooseMode('talk');
    input.value = 'Add a lighthouse and a palm tree';
    input.oninput();
    $('aiSingle').checked = true;
    $('aiSettings').click();
    $('aiKeyHelp').open = true;
  }
  async function insertItem({label,glb}) {
    if (busy() || pending || proposal || openingProject()) throw Error('Finish your current edit first.');
    const source=snapshot(),state=read();
    const group={kind:'item',count:1,placement:'spawn',scale:1,label,glb,parts:[]};
    checkCapacity({groups:[group]},state);
    const [item]=placeScenery([group],state);
    const scenery=[...state.scenery,item];
    await verifyItem(scenery);
    if(!current(source)||busy()||pending||proposal||openingProject()) throw Error('The scene changed. Choose the item again.');
    record({scenery});
    refresh();
    selectObject(item.id);
    message('Item added near the start at original scale. Use Move to reposition it.');
  }
  return { insertItem, refresh, reset, selectObject, controls, navigate, placePad, prepareOpenAiTest, get picking() { return picking(); } };
}
