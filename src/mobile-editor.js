const $ = id => document.getElementById(id);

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
  move(document.querySelector('.intro-actions'), welcome);
  move($('aiWelcome'), welcome);

  function layout() {
    sheet.close();
    shell.style.removeProperty('--keyboard-space');
    shell.style.removeProperty('--visible-height');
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
  let frame;
  function revealComposer() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!mobile.matches) return;
      const field = document.activeElement;
      const height = view?.height ?? innerHeight;
      const gap = Math.max(0, innerHeight - height);
      if (gap < 80 || view?.scale !== 1) {
        shell.style.removeProperty('--keyboard-space');
        shell.style.removeProperty('--visible-height');
      }
      if (field !== $('firstIdea') && field !== $('gamePrompt')) return;
      if (gap >= 80 && view?.scale === 1) {
        shell.style.setProperty('--keyboard-space', gap + 'px');
        shell.style.setProperty('--visible-height', height + 'px');
      }
      const rect = field.closest('.chat-composer').getBoundingClientRect();
      const top = (view?.offsetTop ?? 0) + 8;
      const bottom = top + (view?.height ?? innerHeight) - 16;
      if (rect.bottom > bottom) window.scrollBy(0, rect.bottom - bottom);
      else if (rect.top < top) window.scrollBy(0, rect.top - top);
    });
  }
  for (const field of [$('firstIdea'), $('gamePrompt')]) {
    field.addEventListener('focus', revealComposer);
    field.addEventListener('input', revealComposer);
  }
  view?.addEventListener('resize', revealComposer);
}
