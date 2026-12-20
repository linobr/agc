// All sound is optional, synthesized locally and scoped to one playtest.
const rate = 16000;
const surfaces = {
  // Resonance, damping, heel, scuff. Loose sand absorbs most of the impact.
  room:  [124, 34, .052, .026],
  wood:  [172, 24, .074, .025],
  stone: [103, 39, .068, .058],
  sand:  [ 79, 48, .025, .074],
};

// Keep procedural noise independent of any random choices in the game.
function noise(seed) {
  return () => {
    seed = (Math.imul(seed,1664525) + 1013904223) | 0;
    return seed / 0x80000000;
  };
}

function footfall(context, surface) {
  const [hz, decay, heel, grit] = surfaces[surface];
  const sample = context.createBuffer(1, rate*.2, rate);
  const data = sample.getChannelData(0), next = noise(hz);
  let filtered = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i/rate;
    filtered += (next() - filtered) * (surface === 'sand' ? .28 : .65);
    const phase = 2*Math.PI*hz*t + .9*(1-Math.exp(-87*t));
    const body = Math.sin(phase) + .34*Math.sin(phase*2.56);
    const scuff = Math.exp(-decay*t) + .62*Math.exp(-48*Math.abs(t-.056));
    const edge = Math.min(1, t*520, (.2-t)*90);
    data[i] = edge*(heel*body*Math.exp(-decay*t) + grit*filtered*scuff);
  }
  return sample;
}

// Offset stereo swells. Low rolling water leads the brighter, shorter wash.
// One looping buffer needs no per-frame synthesis.
function breakers(context) {
  const sample = context.createBuffer(2, rate*8, rate), next = noise(920);
  for (let channel = 0; channel < 2; channel++) {
    const data = sample.getChannelData(channel);
    let low = 0, mid = 0, swell = 0, foam = 0;
    for (let i = 0; i < data.length; i++) {
      if (i % 64 === 0) {
        const t = 2*Math.PI*i/data.length;
        const phase = 2*t - .79*Math.sin(t) + channel*.32;
        swell = .039 + .026*Math.sin(phase);
        foam = .004 + .014*(.5+.5*Math.sin(phase-.58))**2;
      }
      const v = next();
      low += .058*(v-low);
      mid += .43*(v-mid);
      const edge = Math.min(1,i/256,(data.length-1-i)/256);
      data[i] = edge*(low*swell + (mid-low)*foam);
    }
  }
  return sample;
}

export function initGameAudio(button, canvas) {
  const label = button.querySelector('#soundLabel');
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  let context = null, pickups = null, count = 0, caught = false, won = false;
  let surf = null, phase = 0, idle = 0, left = false, paused = false, samplesEnabled = false;
  const voices = new Map(), samples = new Map();

  function release(voice) {
    const volume = voices.get(voice);
    if (!volume) return;
    voices.delete(voice);
    voice.onended = null;
    try { voice.stop(); } catch { /* Already ended. */ }
    try { voice.disconnect(); volume.disconnect(); } catch { /* Context closed. */ }
  }
  function quiet() {
    for (const voice of voices.keys()) release(voice);
    surf = null;
    phase = idle = 0;
  }
  function mute() {
    quiet();
    samples.clear();
    const previous = context;
    context = null;
    if (previous && previous.state !== 'closed') {
      try { Promise.resolve(previous.close?.()).catch(() => {}); } catch { /* Already closed. */ }
    }
    button.setAttribute('aria-pressed', 'false');
    label.textContent = button.disabled ? 'Sound unavailable' : 'Sound off';
  }
  function unavailable() {
    button.disabled = true;
    mute();
  }
  function play(voice, start, duration, peak) {
    const volume = context.createGain();
    voices.set(voice, volume);
    const gain = volume.gain;
    gain.setValueAtTime(0, start);
    gain.linearRampToValueAtTime(peak, start + (voice.loop ? .4 : .004));
    if (duration) gain.exponentialRampToValueAtTime(.0001, start + duration);
    voice.connect(volume);
    volume.connect(context.destination);
    voice.onended = () => release(voice);
    voice.start(start);
    if (duration) voice.stop(start + duration);
  }
  function note(hz, duration, delay = 0, endHz = hz, peak = .055) {
    if (paused || context?.state !== 'running') return;
    try {
      const start = context.currentTime + delay;
      const voice = context.createOscillator();
      voice.frequency.setValueAtTime(hz, start);
      if (endHz !== hz) voice.frequency.exponentialRampToValueAtTime(endHz, start + duration*.75);
      play(voice, start, duration, peak);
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
      samplesEnabled = !!(next.createBuffer && next.createBufferSource);
      button.setAttribute('aria-pressed', 'true');
      label.textContent = 'Sound on';
      note(660, .14);
    } catch {
      if (!next || next === context) unavailable();
    }
  });

  // Older Web Audio implementations may support tones but not PCM buffers.
  function sample(key, speed, peak) {
    if (!samplesEnabled) return null;
    const loop = key === 'surf';
    let voice;
    try {
      if (!samples.has(key)) samples.set(key, loop ? breakers(context) : footfall(context,key));
      voice = context.createBufferSource();
      voice.buffer = samples.get(key);
      voice.loop = loop;
      if (voice.playbackRate) voice.playbackRate.value = speed;
      play(voice, context.currentTime, 0, peak);
      return voice;
    } catch {
      release(voice);
      samplesEnabled = false;
      return null;
    }
  }

  function motion(dt, { moving, grounded, surface, sprinting, seaside = true }) {
    paused = false;
    if (context?.state !== 'running') return;
    const ground = Object.hasOwn(surfaces, surface) ? surface : 'room';
    if (!seaside || ground === 'room') {
      if (surf) { release(surf); surf = null; }
    } else if (!surf) surf = sample('surf',1,1);

    if (!grounded) { phase = idle = 0; return; }
    if (!Number.isFinite(dt) || dt <= 0) return;
    // At >120 Hz some rendered frames contain no physics step. Carry the
    // short gap forward without playing a footfall on a stationary frame.
    if (!moving) {
      idle += dt;
      if (idle >= .05) phase = 0;
      return;
    }
    // Match the avatar's foot contacts at each half stride, even after a stall.
    phase += Math.min(.1,dt + (idle < .05 ? idle : 0))*(sprinting ? 15 : 11);
    idle = 0;
    if (phase < Math.PI/2) return;
    phase -= Math.PI;
    left = !left;
    const speed = (left ? .96 : 1.04)*(sprinting ? 1.08 : 1);
    if (!sample(ground, speed, sprinting ? 1.18 : .91)) {
      const hz = surfaces[ground][0]*speed;
      note(hz,.09,0,hz*.7,.028);
    }
  }

  function sync(session) {
    // Restart replaces the pickup set even when it reuses the GameSession.
    if (pickups !== session.collected) {
      if (pickups) quiet();
      pickups = session.collected;
      count = 0;
      caught = won = false;
    }
    if (session.won && !won) {
      quiet();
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
    sync, motion,
    portal() {
      note(147,.6,0,294,.046);
      note(294,.51,.07,880,.033);
      note(587,.43,.18,588,.023);
    },
    jump() { note(330, .14, 0, 740); },
    pause() { paused = true; quiet(); },
    stop() { mute(); paused = false; pickups = null; },
  };
}
