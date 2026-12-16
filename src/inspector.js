// A scene always opens in Create. Jumping to an advanced control (for example,
// from a validation message) must reveal its owner before moving focus.
const $ = id => document.getElementById(id);

export function initInspector({ endTest, openExample, onNavigate }) {
  const advanced = $('advancedTools'), tabs = [...document.querySelectorAll('[data-panel]')];
  const scroller = document.querySelector('.inspector-scroll');
  $('promptShortcut').onclick = () => showPanel('promptPanel');
  const sidebar = $('inspector'), opener = $('openChat');
  $('collapseChat').onclick = () => {
    onNavigate(null);
    sidebar.hidden = true;
    opener.hidden = false;
    opener.focus({ preventScroll: true });
  };
  opener.onclick = () => showPanel('promptPanel');
  let lastAdvanced = 'objectPanel';

  function showPanel(id, focus = true) {
    sidebar.hidden = false;
    opener.hidden = true;
    onNavigate(id);
    const creating = id === 'promptPanel';
    if (!creating) lastAdvanced = id;
    advanced.hidden = creating;
    $('advancedTab').setAttribute('aria-expanded', String(!creating));
    for (const button of tabs) {
      const selected = button.dataset.panel === id;
      button.setAttribute('aria-pressed', String(selected));
      $(button.getAttribute('aria-controls')).hidden = !selected;
    }
    scroller.scrollTop = 0;
    if (!focus) return;
    const target = !creating ? $(id) : !$('promptPaused').hidden ? $('promptReturn')
      : !$('welcomeGuide').hidden ? $('firstIdea')
      : !$('applyPrompt').hidden ? $('cancelPrompt')
      : $('createTools').classList.contains('needs-start') ? $('nextStep') : $('gamePrompt');
    target.focus({ preventScroll: true });
    if (matchMedia('(max-width: 980px)').matches) {
      if (creating) target.scrollIntoView({ block: 'nearest' });
      else document.querySelector('.workspace-modes').scrollIntoView({ block: 'start' });
    }
  }

  for (const button of tabs) button.onclick = () => showPanel(button.dataset.panel);
  $('advancedTab').onclick = () => {
    if (lastAdvanced === 'scanPanel' && document.querySelector('[data-panel="scanPanel"]').disabled)
      lastAdvanced = 'objectPanel';
    showPanel(advanced.hidden ? lastAdvanced : 'promptPanel', false);
  };
  $('promptExample').onclick = openExample;
  $('promptReturn').onclick = () => {
    endTest();
    showPanel('promptPanel');
  };
  $('moreExamples').onclick = () => {
    const extra = $('extraExamples');
    extra.hidden = !extra.hidden;
    $('moreExamples').setAttribute('aria-expanded', String(!extra.hidden));
    $('moreExamples').textContent = extra.hidden ? 'More' : 'Less';
  };
  return showPanel;
}
