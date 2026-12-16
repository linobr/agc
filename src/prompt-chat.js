import { normalizeRequest } from './prompt-language.js';

const $ = id => document.getElementById(id);

// A clarification can be answered with a decision, a choice or a few
// details. Never treat a new instruction like “Yes, add a guard” as assent.
function replyType(text, question) {
  if (question === null || !text) return '';
  const reply = normalizeRequest(text).replace(/,?\s+/g, ' ');
  // An explicit reference can also follow an explanation or suggestion.
  if (/^(?:do that|let['’]?s do that|that sounds good|what do you mean(?: by that)?|how does that work|tell me more(?: about (?:it|that))?)$/.test(reply) ||
      /^(?:was meinst du damit|wie meinst du das|wie geht das|das klingt gut|klingt gut|erzähl mir mehr(?: darüber)?|mach das so)$/.test(reply)) return 'reference';
  if (/^(?:ja |ok(?:ay)? |bitte )?(?:f(?:ü|ue)hr(?:e)? (?:es |das )?aus|mach(?:e)? (?:es |das )?so|setz(?:e)? (?:es |das )?um)$/.test(reply) ||
      /^(?:yes |ok(?:ay)? )?(?:go ahead and (?:build|do) it|please proceed|make it happen|proceed)$/.test(reply))
    return 'yes';
  if (!question) return '';
  if (/^(?:(?:no questions )?just (?:add|build|do) it|mach einfach|entscheide? einfach)$/.test(reply) ||
      /^(?:(?:you|u) (?:can )?(?:decide|choose|pick)|(?:decide|choose|pick) for me|(?:it['’]?s )?up to (?:you|u)|your (?:call|choice))$/.test(reply) ||
      /^(?:use your (?:best )?judg(?:e)?ment|surprise me|whatever (?:works|you think)|any (?:one|style)|either|doesn['’]?t matter)$/.test(reply) ||
      /^(?:(?:ist )?(?:mir )?egal|du (?:entscheidest|wählst|waehlst|kannst entscheiden)|entscheide? (?:du|selbst)|wie du (?:willst|magst)|überrasch(?:e)? mich|such (?:du )?(?:es |dir (?:was|etwas) )?aus)$/.test(reply))
    return 'delegate';
  if (/^please do[.!]?$/i.test(text) || /^(?:yes|yeah|yep|sure|ok(?:ay)?|absolutely|go ahead|do it|sounds good)(?: do it| go ahead)?$/.test(reply) ||
      /^(?:ja|gerne?|genau|klar|mach das|mach es)(?: gerne?| mach das)?$/.test(reply))
    return 'yes';
  if (/^(?:no|no thanks|no thank you|nein|nein danke|lieber nicht|both|beide|(?:the )?(?:first|second|third)(?: one| option)?|(?:die |das )?(?:erste|zweite|dritte)(?: option)?)$/.test(reply))
    return 'choice';

  // Style, count, location and material questions often get free-form
  // fragments. Limit automatic inclusion to short answers to those questions.
  if (text.length > 120 || /[?？\n]/.test(text)) return '';
  if (/^(?:make (?:it|them)|with|instead of|mach(?:e)? (?:es|sie|ihn)|mit) /.test(reply)) return 'detail';
  if (/^(?:undo|redo|rückgängig|wiederholen)$|^(?:no|nein|yes|ja) |\b(?:add|place|create|build|spawn|make|set|remove|delete|reset|replace|move|turn|change|füge?|fuege?|baue?|erstelle?|platziere?|mach(?:e)?|lösche?|entferne?|ändere?)\b/.test(reply)) return '';
  if (/^(?:what|which|where|how (?:many|large|big|small|tall)|welche\w*|was für|wie (?:viele?|groß|gross|klein|hoch)|wo)(?:\s|[?？])|\b(?:or|oder)\b/i.test(question))
    return 'detail';
  return '';
}

export function initPromptChat({ firstIdea, input, sendIdea, sendPrompt, contextChanged }) {
  const menu = $('promptMenu'), feed = $('chatFeed'), history = $('chatHistory');
  const triggers = [$('ideaPlus'), $('promptPlus'), $('chatMode')];
  let opener, original = '', lastAnswer = '', question = null, exchanges = [], manual;
  const include = $('includeContext'), context = $('contextPreview');
  const note = document.createElement('span');
  note.id = 'contextNotice';
  note.setAttribute('role', 'status');
  context.before(note);
  context.tabIndex = 0;
  include.setAttribute('aria-describedby', 'contextNotice contextPreview');

  function compose(text) {
    if (!original || !include.checked) return { body: text, omitted: false };
    // Keep the initial request and the latest question intact. Include as
    // many whole clarification pairs as fit, most recent first.
    const first = 'Previous request: ' + original;
    let tail = (lastAnswer ? '\nAssistant: ' + lastAnswer : '') + '\nCurrent request: ' + text;
    for (let i = exchanges.length - 1; i >= 0; --i) {
      if (first.length + exchanges[i].line.length + tail.length > 400)
        return { body: first + tail, omitted: true };
      tail = exchanges[i].line + tail;
    }
    return { body: first + tail, omitted: false };
  }
  function reviewContext(text) {
    const type = replyType(text, question);
    // Keep an explicit opt-out on retries. Don't let a manually selected
    // follow-up remain attached when the field is replaced by a fresh edit.
    if (manual?.include && text !== manual.text) {
      const typing = !question && text.startsWith(manual.text);
      if (!type && !typing) manual = null;
      else manual.text = text;
    }
    include.checked = manual?.include ?? !!type;
    const { body, omitted } = include.checked ? compose(text) : { body: '' };
    const over = body.length > 400;
    const notice = over ? 'Over 400 characters. Shorten your reply or uncheck the box to send only your message.' :
      omitted ? 'Earlier replies omitted to fit 400 characters. Review the text below.' :
      body && !manual ? 'Replying to OpenAI. Uncheck to start fresh.' : '';
    if (notice !== note.textContent) note.textContent = notice;
    note.hidden = !notice;
    note.classList.toggle('warning', over || !!omitted);
    if (body !== context.textContent) context.textContent = body;
    context.hidden = !body;
    return over;
  }
  function forgetSelection() {
    manual = null;
    reviewContext('');
  }
  function remember(text, answer = '', applied = false) {
    // Only continue a clarification thread the user actually included.
    // Never attach generated summaries, which may contain scene labels.
    if (!applied && include.checked && replyType(text, question)) {
      exchanges.push({ line: '\nAssistant: ' + lastAnswer + '\nReply: ' + text,
        detail: replyType(text, question) === 'detail' ? text : null });
      if (exchanges.length > 19) exchanges.shift();
    } else {
      original = text;
      exchanges = [];
    }
    lastAnswer = answer;
    // null means no active AI exchange. An empty string means a statement.
    question = applied || !answer ? null : /[?？]\s*$/.test(answer) ?
      answer.trim().split(/[.!?]\s+/).at(-1) : '';
    forgetSelection();
  }
  function designContext(text) {
    if (!include.checked || compose(text).omitted) return;
    const type = replyType(text, question);
    // An alternative may deliberately omit one of the original objects.
    // Keep it in context, but don't force the old list into the new preview.
    if (/\b(?:only|just|without|fewer|omit|skip|nur|ohne|weglassen)\b/i.test(question)) return;
    const alternative = /\b(?:instead|rather than|stattdessen|statt|anstatt)\b/i.test(question);
    const water = /\b(?:river|stream|brook|fluss|bach)\b/i.test(original) &&
      /\b(?:water|wasser)\b/i.test(question);
    if (alternative && !water) return;
    const multiple = /\b(?:or|oder)\b|^(?:what|which|where|how|was|welche\w*|wo|wie)\b/i.test(question);
    const decided = type === 'delegate' || type === 'yes' && !multiple;
    if (!decided && type !== 'detail') return;
    const details = exchanges.map(item => item.detail).filter(Boolean);
    if (type === 'detail') details.push(text);
    return { brief: original, details, decided };
  }
  include.onchange = () => {
    manual = { include: include.checked, text: input.value.trim() };
    contextChanged();
  };
  const field = () => $('welcomeGuide').hidden ? input : firstIdea;

  // Anchor the presets above the composer when possible. A mobile keyboard
  // or a short window can leave more room below it instead.
  function position() {
    if (!opener) return;
    const rect = opener.closest('.chat-composer').getBoundingClientRect();
    const view = window.visualViewport;
    const top = view?.offsetTop ?? 0, bottom = top + (view?.height ?? innerHeight);
    const above = rect.top - top, below = bottom - rect.bottom;
    const up = above >= 280 || above >= below;
    const space = Math.min(bottom - top - 20, Math.max(180, (up ? above : below) - 18));
    const width = Math.min(innerWidth - 20, Math.max(290, Math.min(350, rect.width)));
    menu.style.width = width + 'px';
    menu.style.left = Math.max(10, Math.min(rect.left, innerWidth - width - 10)) + 'px';
    menu.style.maxHeight = space + 'px';
    const edge = up ? Math.min(bottom - 10, Math.max(top + space + 10, rect.top - 8))
      : Math.max(top + 10, Math.min(bottom - space - 10, rect.bottom + 8));
    menu.style.top = edge + 'px';
    menu.classList.toggle('opens-up', up);
  }
  function close(restore = false) {
    if (!opener) return;
    const trigger = opener;
    opener = null;
    trigger.setAttribute('aria-expanded', 'false');
    menu.hidden = true;
    if (restore) (trigger.hidden ? $('promptPlus') : trigger).focus({ preventScroll: true });
  }
  for (const button of triggers) button.onclick = () => {
    const toggle = opener === button;
    close();
    if (toggle) return;
    opener = button;
    opener.setAttribute('aria-expanded', 'true');
    menu.hidden = false;
    menu.scrollTop = 0;
    position();
    menu.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
  };
  function outside(event) {
    if (!opener || menu.contains(event.target) || triggers.some(button => button.contains(event.target))) return;
    // WebKit can focus the surrounding tabindex=-1 panel on a button's
    // mousedown. Let the click finish. Real outside presses close on pointerdown.
    if (event.type === 'focusin' && event.target.contains(opener)) return;
    close();
  }
  for (const event of ['pointerdown', 'focusin']) document.addEventListener(event, outside, true);
  window.addEventListener('resize', position);
  window.visualViewport?.addEventListener('resize', position);
  window.visualViewport?.addEventListener('scroll', position);
  document.addEventListener('scroll', position, true);
  document.addEventListener('keydown', event => {
    if (!opener || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  }, true);
  $('closePresets').onclick = () => close(true);
  $('customPrompt').onclick = () => {
    close();
    field().focus();
  };

  function resize(target) {
    if (!target.getClientRects().length) return;
    target.style.height = 'auto';
    target.style.height = Math.min(124, target.scrollHeight) + 'px';
  }
  for (const target of [firstIdea, input]) {
    target.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey ||
          event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (event.repeat || !target.value.trim()) return;
      if (target === firstIdea) sendIdea();
      else sendPrompt();
    });
  }
  $('sendIdea').onclick = sendIdea;
  // A preview can finish while the send key is still down.
  $('applyPrompt').addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
  });
  function sync() {
    const empty = !history.childElementCount;
    const reviewing = $('promptPanel').classList.contains('reviewing');
    $('chatIntro').hidden = !empty || reviewing;
    // Changing categories would abandon the pending request or preview.
    $('promptPlus').disabled = $('chatMode').disabled = reviewing;
    if (reviewing) close();
    $('clearChat').hidden = empty;
    $('chatTools').hidden = empty && $('undoPrompt').hidden && $('redoPrompt').hidden;
    $('sendIdea').disabled = !firstIdea.value.trim();
  }
  function forgetContext() {
    remember('');
  }
  function clear() {
    history.replaceChildren();
    forgetContext();
    $('contextOption').hidden = true;
    sync();
  }
  $('clearChat').onclick = () => {
    clear();
    contextChanged();
    input.focus({ preventScroll: true });
  };
  // This log is only for the current scene. It is separate from both undo
  // snapshots and the single prompt that can be sent to a provider.
  function append(text, summary, answer = '') {
    remember(text, answer, !!summary);
    const turn = document.createElement('div');
    const question = document.createElement('p'), reply = document.createElement('p');
    const label = document.createElement('strong');
    question.textContent = text;
    label.textContent = answer && !summary ? 'OpenAI' : 'AGC · Applied';
    reply.append(label, summary || answer);
    turn.append(question, reply);
    history.append(turn);
    if (history.childElementCount > 20) history.firstChild.remove();
    requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
  }
  sync();
  return { close, clear, append, field, sync, resize,
    get hasPrevious() { return !!original; },
    // A confirmation can refer only to a previous user request. Never
    // execute commands taken from a provider's prose or an applied turn.
    confirmedBrief(text) {
      if (!include.checked || exchanges.some(item => item.detail)) return;
      const type = replyType(text, question);
      if (type === 'yes' || type === 'delegate') return original;
    },
    request: text => compose(text).body, reviewContext, forgetSelection, forgetContext, designContext,
  };
}
