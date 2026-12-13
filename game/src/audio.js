// Emberfall Tactics — WebAudio synth: every sound is generated, no assets.
// A low volcanic pad loops underneath; effects are short oscillator/noise shapes.

let ctx = null;
let master = null;
let musicGain = null;
let muted = false;
let musicStarted = false;

function ensureContext() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  musicGain = ctx.createGain();
  musicGain.gain.value = 0.16;
  musicGain.connect(master);
  return ctx;
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.55;
  return muted;
}
export function isMuted() { return muted; }

// Call from a user gesture: unlocks audio and starts the ambient loop.
export function unlockAudio() {
  if (!ensureContext()) return;
  if (!musicStarted) {
    musicStarted = true;
    startAmbience();
  }
}

function tone({ freq = 440, freqEnd = null, type = 'sine', dur = 0.18, vol = 0.25, delay = 0 }) {
  if (!ensureContext() || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise({ dur = 0.25, vol = 0.25, delay = 0, low = 400, high = 2400 }) {
  if (!ensureContext() || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(high, t0);
  filter.frequency.exponentialRampToValueAtTime(low, t0 + dur);
  filter.Q.value = 0.7;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

// Ambient pad: two detuned saws through a slow-breathing lowpass, a sub
// sine on the root, and occasional distant ember chimes on a minor scale.
function startAmbience() {
  if (!ctx) return;
  const root = 110; // A2 — the mountain hums in A minor
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  filter.Q.value = 2.2;
  filter.connect(musicGain);
  for (const [mult, detune, vol] of [[1, -6, 0.5], [1, 7, 0.5], [1.5, 3, 0.22], [2, -4, 0.16]]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = root * mult;
    osc.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = vol;
    osc.connect(g).connect(filter);
    osc.start();
  }
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.value = root / 2;
  const subGain = ctx.createGain();
  subGain.gain.value = 0.55;
  sub.connect(subGain).connect(musicGain);
  sub.start();
  // Slow filter breathing, like wind over a caldera.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 190;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start();
  // Sparse chime melody (A minor pentatonic-ish), scheduled ahead.
  const scale = [440, 523.25, 587.33, 659.25, 783.99, 880];
  let step = 0;
  const chime = () => {
    if (!ctx) return;
    if (!muted && Math.random() < 0.72) {
      const freq = scale[(step * 2 + Math.floor(Math.random() * 3)) % scale.length];
      tone({ freq, type: 'triangle', dur: 1.6, vol: 0.055 });
      tone({ freq: freq * 2, type: 'sine', dur: 1.1, vol: 0.02, delay: 0.02 });
    }
    step++;
    setTimeout(chime, 2600 + Math.random() * 2200);
  };
  setTimeout(chime, 1400);
}

const RECIPES = {
  select() { tone({ freq: 660, freqEnd: 880, type: 'triangle', dur: 0.09, vol: 0.12 }); },
  move() { noise({ dur: 0.16, vol: 0.1, low: 300, high: 900 }); },
  swing() { noise({ dur: 0.14, vol: 0.16, low: 500, high: 3200 }); },
  shoot() { tone({ freq: 1200, freqEnd: 500, type: 'square', dur: 0.1, vol: 0.07 }); noise({ dur: 0.1, vol: 0.08, low: 800, high: 3600 }); },
  hit() { noise({ dur: 0.18, vol: 0.3, low: 220, high: 1500 }); tone({ freq: 160, freqEnd: 70, type: 'triangle', dur: 0.16, vol: 0.28 }); },
  crit() {
    noise({ dur: 0.3, vol: 0.38, low: 160, high: 2600 });
    tone({ freq: 880, freqEnd: 220, type: 'sawtooth', dur: 0.24, vol: 0.16 });
    tone({ freq: 1320, type: 'triangle', dur: 0.3, vol: 0.12, delay: 0.03 });
  },
  miss() { noise({ dur: 0.16, vol: 0.1, low: 900, high: 3800 }); },
  fire() { noise({ dur: 0.55, vol: 0.32, low: 140, high: 1100 }); tone({ freq: 90, freqEnd: 45, type: 'sine', dur: 0.5, vol: 0.3 }); },
  freeze() { tone({ freq: 1560, freqEnd: 2100, type: 'triangle', dur: 0.28, vol: 0.14 }); noise({ dur: 0.3, vol: 0.1, low: 2400, high: 5200 }); },
  heal() { [523.25, 659.25, 783.99].forEach((f, i) => tone({ freq: f, type: 'sine', dur: 0.4, vol: 0.13, delay: i * 0.09 })); },
  shield() { tone({ freq: 392, freqEnd: 587, type: 'triangle', dur: 0.3, vol: 0.14 }); },
  poison() { tone({ freq: 300, freqEnd: 140, type: 'sawtooth', dur: 0.3, vol: 0.1 }); },
  teleport() { tone({ freq: 240, freqEnd: 1180, type: 'sine', dur: 0.24, vol: 0.16 }); },
  death() { tone({ freq: 220, freqEnd: 55, type: 'triangle', dur: 0.6, vol: 0.26 }); noise({ dur: 0.5, vol: 0.16, low: 120, high: 700 }); },
  shatter() { noise({ dur: 0.4, vol: 0.3, low: 900, high: 5200 }); tone({ freq: 190, freqEnd: 80, type: 'square', dur: 0.2, vol: 0.12 }); },
  slam() { tone({ freq: 70, freqEnd: 34, type: 'sine', dur: 0.8, vol: 0.5 }); noise({ dur: 0.7, vol: 0.4, low: 90, high: 900 }); },
  telegraph() { tone({ freq: 196, type: 'square', dur: 0.16, vol: 0.1 }); tone({ freq: 196, type: 'square', dur: 0.16, vol: 0.1, delay: 0.22 }); },
  turn() { tone({ freq: 523.25, type: 'triangle', dur: 0.14, vol: 0.1 }); },
  victory() { [440, 523.25, 659.25, 880, 1046.5].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.7, vol: 0.17, delay: i * 0.14 })); },
  defeat() { [392, 329.63, 261.63, 196].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.8, vol: 0.16, delay: i * 0.2 })); },
  click() { tone({ freq: 740, type: 'triangle', dur: 0.06, vol: 0.09 }); },
  error() { tone({ freq: 180, freqEnd: 140, type: 'square', dur: 0.14, vol: 0.09 }); },
};

export function playSound(name) {
  const recipe = RECIPES[name];
  if (recipe) recipe();
}
