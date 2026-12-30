const $ = id => document.getElementById(id);

// A textarea can keep its old internal scroll position when it shrinks.
// Measure the caret in a temporary wrapping copy without changing selection.
function revealCaret(field) {
  if (field.scrollHeight <= field.clientHeight || field.selectionStart !== field.selectionEnd) return;
  const at = field.selectionStart;
  if (at === field.value.length) {
    field.scrollTop = field.scrollHeight;
    return;
  }
  const style = getComputedStyle(field);
  const copy = document.createElement('div');
  Object.assign(copy.style, {
    position: 'fixed', visibility: 'hidden', top: '0', left: '0',
    width: field.clientWidth + 'px', boxSizing: 'border-box', padding: style.padding,
    font: style.font, letterSpacing: style.letterSpacing, lineHeight: style.lineHeight,
    whiteSpace: 'pre-wrap', overflowWrap: 'break-word', tabSize: style.tabSize,
  });
  const cursor = document.createElement('span');
  cursor.textContent = field.value.slice(at);
  copy.append(field.value.slice(0, at), cursor);
  document.body.append(copy);
  const line = parseFloat(style.lineHeight);
  const y = cursor.offsetTop + (cursor.getClientRects()[0]?.height ?? line) / 2;
  copy.remove();
  if (y - line / 2 < field.scrollTop || y + line / 2 > field.scrollTop + field.clientHeight)
    field.scrollTop = Math.round(y - field.clientHeight / 2);
}

export function initMobileEditor(showPanel) {
  const mobile = matchMedia('(max-width: 980px)');
  const shell = document.querySelector('.shell');
  const sheet = $('projectSheet');
  const welcome = $('welcomeGuide');
  const more = $('projectMore');

  // Move the real actions at the breakpoint. Keep their listeners, dynamic
  // disabled states and file pickers, and never replace either prompt field.
  const moves = [];
  function move(node, destination) {
    const home = document.createComment('desktop position');
    node.before(home);
    moves.push({ node, home, destination });
  }
  for (const node of [document.querySelector('.project-title'), $('exportBtn'), $('newSceneBtn'),
    $('openExampleBtn'), $('draftsBtn'), $('helpBtn')]) move(node, $('projectLinks'));
  const introActions = document.querySelector('.intro-actions');
  move(introActions, welcome);
  move($('welcomeShelf'), introActions);
  move($('aiWelcome'), welcome);

  function layout() {
    sheet.close();
    shell.style.removeProperty('--keyboard-space');
    shell.style.removeProperty('--prompt-height');
    shell.classList.toggle('mobile-editor', mobile.matches);
    for (const { node, home, destination } of moves) {
      if (mobile.matches) destination.append(node);
      else home.after(node);
    }
    if (mobile.matches && $('inspector').hidden && !$('emptyState').hidden)
      showPanel('promptPanel', false);
  }
  layout();
  mobile.addEventListener('change', layout);
  more.onclick = () => {
    more.focus({ preventScroll: true });
    sheet.showModal();
  };
  // Close before the existing handlers open a file picker or another dialog.
  sheet.addEventListener('click', event => {
    if (event.target === sheet || event.target.closest('button')) sheet.close();
  }, true);
  $('showEditingTools').onclick = () => showPanel('objectPanel');

  // iOS can reduce the visual viewport while retaining the full layout
  // height. Keep the text AND the send row above the software keyboard.
  const view = window.visualViewport;
  // Safari can shrink innerHeight as it pans while the layout stays tall.
  const layoutHeight = () => Math.max(innerHeight, document.documentElement.clientHeight);
  let frame, lastOffset;
  function revealComposer() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!mobile.matches) return;
      const field = document.activeElement;
      const height = view?.height ?? innerHeight;
      const gap = layoutHeight() - height;
      const keyboard = gap >= 80 && view?.scale === 1;
      if (!keyboard) {
        shell.style.removeProperty('--keyboard-space');
        shell.style.removeProperty('--prompt-height');
      }
      const reply=field===$('islandAnswer');
      lastOffset = view?.offsetTop;
      if (!reply && field !== $('firstIdea') && field !== $('gamePrompt')) return;
      const composer = reply ? $('islandReply') : field.closest('.chat-composer');
      if (keyboard) shell.style.setProperty('--keyboard-space', gap + 'px');
      if (keyboard || height < 240 && view?.scale === 1) {
        // The editor has a mode label and the buttons may wrap to two rows.
        const tools = composer.offsetHeight - field.offsetHeight;
        shell.style.setProperty('--prompt-height', Math.max(26, height - tools - 18) + 'px');
      }
      if (!reply) revealCaret(field);
      const rect = composer.getBoundingClientRect();
      const margin = Math.max(0, Math.min(8, (height - rect.height) / 2));
      // On iOS the keyboard can leave offsetTop equal to pageTop even
      // after the page has scrolled. The rect already includes that scroll.
      const offset = view?.offsetTop ?? 0;
      const repeated = view && Math.abs(view.pageTop - offset) < 1 && window.scrollY > 0;
      const top = (repeated ? Math.max(0, offset - window.scrollY) : offset) + margin;
      const bottom = top + height - 2 * margin;
      // Reveal complete start rows only when they fit with the full composer.
      // On shorter screens leave the rest within normal scrolling distance.
      let end = rect.bottom;
      if (keyboard && field === $('firstIdea')) {
        for (const row of [introActions, $('aiWelcome')]) {
          const edge = row.getBoundingClientRect().bottom;
          if (edge > end && edge - rect.top <= bottom - top) end = edge;
        }
      }
      if (end > bottom) window.scrollBy(0, end - bottom);
      else if (rect.top < top) window.scrollBy(0, rect.top - top);
    });
  }
  for (const field of [$('firstIdea'), $('gamePrompt'), $('islandAnswer')]) {
    field.addEventListener('focus', revealComposer);
    field.addEventListener('input', revealComposer);
  }
  // Safari may finish opening the keyboard with a pan and no resize.
  // After the first adjustment let the user scroll the page normally.
  view?.addEventListener('scroll', () => {
    if (view.scale !== 1 || layoutHeight() - view.height < 80) return;
    const reply = document.activeElement === $('islandAnswer');
    if (reply ? view.offsetTop !== lastOffset : !shell.style.getPropertyValue('--keyboard-space'))
      revealComposer();
  });
  view?.addEventListener('resize', revealComposer);
  window.addEventListener('resize', revealComposer);
}
