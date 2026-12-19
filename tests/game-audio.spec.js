import { expect, test } from '@playwright/test';
import { initGameAudio } from '../src/game-audio.js';

// Exercise the Web Audio graph in the test worker without speakers or a browser.
function setup(options = {}) {
  const voices = [], buffers = [], label = {};
  let opened = 0, closed = 0;
  const button = {
    querySelector: () => label,
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, fn) { this[name] = fn; },
  };
  function param() {
    return {
      setValueAtTime(value) { this.value = value; },
      linearRampToValueAtTime(value) { this.peak = value; },
      exponentialRampToValueAtTime(value) { this.end = value; },
    };
  }
  function source() {
    const voice = {
      playbackRate: param(), frequency: param(),
      connect(gain) { this.gain = gain; },
      start(time) { this.time = time; voices.push(this); },
      stop(time = 0) { this.stopped = time; },
      disconnect() { this.disconnected = true; },
    };
    return voice;
  }
  class Audio {
    constructor() {
      opened++;
      this.state = 'running';
      this.currentTime = 1;
      Object.assign(this, options);
    }
    createOscillator() { return source(); }
    createGain() { return { gain:param(), connect() {}, disconnect() {} }; }
    createBufferSource() { return source(); }
    createBuffer(channels, size, rate) {
      const data = Array.from({length:channels},() => new Float32Array(size));
      const buffer = { data, rate, getChannelData:i => data[i] };
      buffers.push(buffer);
      return buffer;
    }
    close() { closed++; }
  }
  const original = globalThis.AudioContext;
  let sound;
  try {
    globalThis.AudioContext = options.missing ? undefined : Audio;
    sound = initGameAudio(button);
  } finally {
    if (original === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = original;
  }
  return {
    voices, buffers, sound, button, label,
    click: () => button.click({ isTrusted:true }),
    contexts: () => [opened,closed],
  };
}

function level(samples) {
  return Math.sqrt(samples.reduce((sum,s) => sum+s*s,0)/samples.length);
}

test('only a trusted click enables sound, surf is shared outdoors and pause cuts even delayed tones', async () => {
  const { voices, buffers, sound, button, click, contexts } = setup();
  const outside = { surface:'stone' };
  await button.click({ isTrusted:false });
  sound.motion(.1,outside);
  sound.portal();
  expect(contexts()).toEqual([0,0]);
  await click();
  expect(button['aria-pressed']).toBe('true');
  for (const surface of ['stone','wood','sand']) sound.motion(.1,{ surface });
  const loops = () => voices.filter(v => v.loop);
  expect(loops()).toHaveLength(1);
  const [sea] = buffers;
  expect(sea.data).toHaveLength(2);
  for (const data of sea.data) {
    expect(Math.abs(data[0])).toBe(0);
    expect(Math.abs(data.at(-1))).toBe(0);
    expect(level(data)).toBeGreaterThan(.001);
    expect(level(data)).toBeLessThan(.012);
  }
  sound.motion(.1,{ surface:'room' });
  expect(loops()[0].stopped).toBe(0);
  sound.motion(.1,outside);
  expect(loops()[1].buffer).toBe(sea);
  sound.portal();
  expect(voices.slice(-3).map(v => v.time)).toEqual([1,1.07,1.18]);
  sound.pause();
  expect(voices.every(v => v.disconnected && v.stopped === 0)).toBe(true);
  const count = voices.length;
  sound.jump();
  sound.portal();
  expect(voices).toHaveLength(count);
  sound.motion(.1,outside);
  expect(loops()).toHaveLength(3);
  expect(contexts()).toEqual([1,0]);
  await click();
  expect(button['aria-pressed']).toBe('false');
  expect(loops()[2].disconnected).toBe(true);
  expect(contexts()).toEqual([1,1]);
});

test('four footfalls follow grounded strides, share samples, and stop for the victory cue', async () => {
  const { sound, voices, buffers, click, contexts } = setup();
  await click();
  function walk(surface, changes) {
    const start = voices.length;
    sound.motion(.1,{ surface });
    for (let i=0; i<60; i++)
      sound.motion(1/60,{ surface, moving:true, grounded:true, ...changes });
    return voices.slice(start).filter(v => v.buffer && !v.loop);
  }
  expect(walk('room',{moving:false})).toHaveLength(0);
  expect(walk('room',{grounded:false})).toHaveLength(0);
  for (let i=0; i<240; i++)
    sound.motion(1/240,{ surface:'room', grounded:true, moving:i%2 === 1 });
  expect(voices.filter(v => v.buffer)).toHaveLength(4);
  const steps = new Set();
  for (const ground of ['room','wood','stone','sand']) {
    const stride = walk(ground);
    expect(stride).toHaveLength(4);
    expect(stride.every(v => v.buffer === stride[0].buffer)).toBe(true);
    expect(stride[0].playbackRate.value).not.toBe(stride[1].playbackRate.value);
    steps.add(stride[0].buffer);
  }
  expect(steps.size).toBe(4);
  for (const { data:[samples] } of steps) {
    expect(level(samples)).toBeGreaterThan(.003);
    expect(samples.every(s => Math.abs(s) < .25)).toBe(true);
  }
  expect(walk('sand',{sprinting:true})).toHaveLength(5);
  expect(buffers).toHaveLength(5);
  const session = { collected:new Set(), won:true };
  const count = voices.length;
  sound.sync(session);
  sound.sync(session);
  expect(voices.filter(v => v.buffer).every(v => v.disconnected)).toBe(true);
  expect(voices).toHaveLength(count+4);
  sound.stop();
  expect(contexts()).toEqual([1,1]);
});

test('missing Web Audio disables the button, unavailable buffers keep the tone fallback', async () => {
  const silent = setup({ missing:true });
  expect(silent.button.disabled).toBe(true);
  silent.sound.portal();
  silent.sound.motion(.1,{ surface:'sand' });
  silent.sound.stop();
  expect(silent.label.textContent).toBe('Sound unavailable');
  const limited = setup({ createBuffer() { throw new Error('No sample memory'); } });
  await limited.click();
  const state = { surface:'wood', moving:true, grounded:true };
  limited.sound.motion(.1,state);
  limited.sound.motion(.1,state);
  expect(limited.voices).toHaveLength(2);
  expect(limited.button['aria-pressed']).toBe('true');
  limited.sound.stop();
});

test('leaving a playtest while audio unlocks cannot turn sound back on', async () => {
  let unlock;
  const player = setup({
    state:'suspended',
    resume() {
      return new Promise(resolve => {
        unlock = () => { this.state = 'running'; resolve(); };
      });
    },
  });
  const pending = player.click();
  player.sound.stop();
  unlock();
  await pending;
  player.sound.motion(.1,{ surface:'wood' });
  expect(player.voices).toHaveLength(0);
  expect(player.contexts()).toEqual([1,1]);
  expect(player.button['aria-pressed']).toBe('false');
});

test('inland sand and rock retain footsteps without triggering ocean surf',async()=>{
  const {voices,click,sound}=setup();
  await click();
  for(const surface of ['stone','sand'])
    for(let i=0;i<8;i++) sound.motion(.1,{surface,seaside:false,moving:true,grounded:true});
  expect(voices.some(v=>v.loop)).toBe(false);
  expect(voices.filter(v=>v.buffer).length).toBeGreaterThan(2);
});
