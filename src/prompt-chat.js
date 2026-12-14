const $ = id => document.getElementById(id);

export function initPromptChat({ firstIdea, input, sendIdea, sendPrompt }) {
  const menu = $('promptMenu'), feed = $('chatFeed'), history = $('chatHistory');
  const triggers = [$('ideaPlus'), $('promptPlus'), $('chatMode')];
  let opener, previous = '';
  const include = $('includeContext');
  function remember(value) {
    previous = value;
    include.checked = false;
    $('contextPreview').textContent = '';
    $('contextPreview').hidden = true;
  }
  include.onchange = () => {
    $('contextPreview').textContent = include.checked ? previous : '';
    $('contextPreview').hidden = !include.checked;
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
    input.focus({ preventScroll: true });
  };
  // This log is only for the current scene. It is separate from both undo
  // snapshots and the single prompt that can be sent to a provider.
  function append(text, summary, answer = '') {
    // Never include automatic summaries. They can contain private scene labels.
    remember('Previous request: ' + text + (answer ? '\nAssistant: ' + answer : ''));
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
    request(text) { return previous && include.checked ? previous + '\nCurrent request: ' + text : text; },
    forgetSelection() { remember(previous); },
  };
}
