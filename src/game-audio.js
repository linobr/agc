// All sound is optional, synthesized locally and scoped to one playtest.
export function initGameAudio(button, canvas) {
  const label = button.querySelector('#soundLabel');
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  let context = null, pickups = null, count = 0, caught = false, won = false;
  const voices = new Set();

  function quiet() {
    for (const voice of voices) voice.disconnect();
    voices.clear();
  }
  function mute() {
    quiet();
    const previous = context;
    context = null;
    if (previous && previous.state !== 'closed') previous.close().catch(() => {});
    button.setAttribute('aria-pressed', 'false');
    label.textContent = 'Sound off';
  }
  function unavailable() {
    mute();
    button.disabled = true;
    label.textContent = 'Sound unavailable';
  }
  function note(hz, duration, delay = 0, endHz = hz) {
    if (context?.state !== 'running') return;
    try {
      const start = context.currentTime + delay;
      const voice = context.createOscillator(), volume = context.createGain();
      voice.frequency.setValueAtTime(hz, start);
      if (endHz !== hz) voice.frequency.exponentialRampToValueAtTime(endHz, start + duration * .75);
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(.055, start + .008);
      volume.gain.exponentialRampToValueAtTime(.0001, start + duration);
      voice.connect(volume);
      volume.connect(context.destination);
      voices.add(voice);
      voice.onended = () => {
        voices.delete(voice);
        voice.disconnect();
        volume.disconnect();
      };
      voice.start(start);
      voice.stop(start + duration);
    } catch { unavailable(); }
  }

  if (!Audio) unavailable();
  button.addEventListener('click', async event => {
    if (!event.isTrusted || button.disabled) return;
    if (event.detail) canvas?.focus({ preventScroll: true });
    if (context) return mute();
    let next;
    try {
      next = context = new Audio();
      if (next.state !== 'running') await next.resume();
      if (next !== context) return;
      if (next.state !== 'running') return mute();
      button.setAttribute('aria-pressed', 'true');
      label.textContent = 'Sound on';
      note(660, .14);
    } catch {
      if (!next || next === context) unavailable();
    }
  });

  function sync(session) {
    // Restart replaces the pickup set even when it reuses the GameSession.
    if (pickups !== session.collected) {
      quiet();
      pickups = session.collected;
      count = 0;
      caught = won = false;
    }
    if (session.won && !won) {
      [523, 659, 784, 1047].forEach((hz, i) => note(hz, .34, i * .085));
    } else if (session.grace > 0 && !caught) {
      note(392, .28, 0, 131);
    } else if (pickups.size > count) {
      note(784, .15);
      note(1175, .22, .055);
    }
    count = pickups.size;
    caught = session.grace > 0;
    won = session.won;
  }
  return {
    sync,
    jump() { note(330, .14, 0, 740); },
    stop() { mute(); pickups = null; },
  };
}
