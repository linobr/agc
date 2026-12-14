const $ = id => document.getElementById(id);

// Match complete short replies only. “No enemies” and “Yes, add a guard”
// are independent requests, even if the assistant just asked a question.
function replyType(text) {
  const reply = text.toLowerCase().replace(/[.!]+$/, '').replace(/,?\s+/g, ' ');
  if (/^(?:yes|yeah|yep|sure|ok(?:ay)?|absolutely|go ahead|do it|please do|sounds good)(?: please| do it| go ahead)?$/.test(reply) ||
      /^(?:ja|gerne?|genau|klar|mach das|mach es|bitte mach das)(?: bitte| gerne?| mach das)?$/.test(reply))
    return 'yes';
  if (/^(?:no|no thanks|no thank you|nein|nein danke|lieber nicht|both|beide|(?:the )?(?:first|second|third)(?: one| option)?|(?:die |das )?(?:erste|zweite|dritte)(?: option)?)$/.test(reply))
    return 'other';
}

export function initPromptChat({ firstIdea, input, sendIdea, sendPrompt, contextChanged }) {
  const menu = $('promptMenu'), feed = $('chatFeed'), history = $('chatHistory');
  const triggers = [$('ideaPlus'), $('promptPlus'), $('chatMode')];
  let opener, previous = '', followQuestion = false, offered = '';
  const include = $('includeContext'), context = $('contextPreview');
  const note = document.createElement('span');
  note.id = 'contextNotice';
  note.setAttribute('role', 'status');
  context.before(note);
  include.setAttribute('aria-describedby', 'contextNotice contextPreview');

  function request(text) {
    return previous && include.checked ? previous + '\nCurrent request: ' + text : text;
  }
  function reviewContext(text) {
    if (followQuestion) include.checked = !!replyType(text);
    const body = include.checked ? request(text) : '';
    const over = body.length > 400;
    const notice = over ? 'Over 400 characters. Shorten your reply or uncheck the box to send only your message.' :
      body && followQuestion ? 'Replying to the last question. Uncheck to send only your message.' : '';
    if (notice !== note.textContent) note.textContent = notice;
    note.hidden = !notice;
    note.classList.toggle('warning', over);
    if (body !== context.textContent) context.textContent = body;
    context.hidden = !body;
    return over;
  }
  function forgetSelection() {
    include.checked = false;
    reviewContext('');
  }
  function remember(text, answer = '', applied = false) {
    // Summaries can contain private scene labels, so never attach them.
    previous = text ? 'Previous request: ' + text + (answer ? '\nAssistant: ' + answer : '') : '';
    followQuestion = !applied && answer.trimEnd().endsWith('?');
    offered = followQuestion && !/\b(?:or|oder)\b/i.test(answer) ? text : '';
    forgetSelection();
  }
  function affirmedRequest(text) {
    return include.checked && replyType(text) === 'yes' ? offered : '';
  }
  include.onchange = () => {
    // A manual decision wins until the next exchange, including on retries.
    followQuestion = false;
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
  function clear() {
    history.replaceChildren();
    remember('');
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
    get hasPrevious() { return !!previous; },
    request, reviewContext, forgetSelection, affirmedRequest,
  };
}
