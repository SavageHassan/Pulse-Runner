import { log } from '../core/Log.js';

/** Finished songs, made by tools/make-music.mjs. Each file holds `loop` seconds plus a quarter second of overlap at both ends. */
const SONGS = {
  menu: { url: './audio/menu.m4a', loop: 256 * 60 / 92 / 4 },
  run: { url: './audio/run.m4a', loop: 512 * 60 / 126 / 4 }
};
const load = (url) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))));
const PAD = 0.25, BEAT = 126 / 60;

/**
 * Music from files, sound effects synthesised on the spot.
 *
 * Everything degrades gracefully to silence if WebAudio is unavailable or blocked.
 */
export class AudioManager {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ready = false;
    this.failed = false;
    this.musicOn = false;
    this.track = 'run';
    this.lastAt = new Map();
    this._playing = [];
    // Fetch behind the loading screen; decoding has to wait for the first tap
    this._files = typeof document === 'undefined' ? {} : Object.fromEntries(Object.entries(SONGS).map(([name, { url }]) => [name,
      load(url).catch(() => load(url)).catch((err) => { log.warn(`music ${name} missing`, err?.message); return null; })]));
    this._songs = {};
  }

  /** Must be called from a user gesture on mobile browsers. */
  async unlock() {
    if (this.ready || this.failed) return this.ready;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) { this.failed = true; log.warn('WebAudio unavailable — running silent'); return false; }
    try {
      // Without this an iPhone plays nothing at all while its silent switch is on
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* not allowed here */ }
      this.ctx ??= new AC();
      if (this.ctx.state !== 'running') await this.ctx.resume();
      if (this.ready) return true;   // a second tap got here while the first was waiting

      const comp = this.ctx.createDynamicsCompressor();   // music and effects together never clip
      comp.threshold.value = -10;
      comp.ratio.value = 4;
      comp.connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.connect(comp);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.connect(this.master);

      this.ready = true;
      this.applySettings();
      for (const name of Object.keys(SONGS)) this._song(name);
      log.info('audio ready');
      return true;
    } catch (err) {
      log.warn('audio not started, trying again on the next tap', err?.name);   // refusing once must not mean silence for good
      return false;
    }
  }

  applySettings(s = this.settings) {
    this.settings = s;
    if (!this.ready) return;
    const pct = (v, d) => (s.mute ? 0 : Math.max(0, Math.min(100, v ?? d)) / 100);
    this.sfxBus.gain.value = pct(s.sfx, 80) * 0.52;
    this.musicBus.gain.value = pct(s.music, 55) * 0.62;
  }

  /** Decoded once, then kept. */
  _song(name) {
    return this._songs[name] ??= Promise.resolve(this._files[name]).then((data) => data && this.ctx.decodeAudioData(data)).catch((err) => { log.warn(`music ${name} unreadable`, err?.message); return null; });
  }

  /** @param {'run'|'menu'} track */
  async startMusic(track = 'run') {
    if (!this.ready) return;
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    if (this.musicOn && this.track === track) return;
    this.stopMusic(0.25);
    this.musicOn = true;
    this.track = track;
    const turn = this._turn = {}, song = await this._song(track);
    if (this._turn !== turn || !song) return;   // something else was asked for meanwhile
    // One speed and one tone from start to finish, whatever happens in the run
    const at = this._startAt = this.ctx.currentTime + 0.05, src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    src.buffer = song;
    src.loop = true;
    src.loopStart = PAD;
    src.loopEnd = PAD + SONGS[track].loop;
    src.connect(gain).connect(this.musicBus);
    src.start(at, PAD);
    this._playing = [{ src, gain }];
  }

  stopMusic(fade = 0.5) {
    if (!this.ready) return;
    this.musicOn = false;
    this._turn = null;
    const t = this.ctx.currentTime;
    for (const { src, gain } of this._playing) {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, fade / 4);
      src.stop(t + fade + 0.1);
    }
    this._playing = [];
  }

  /** Where the running song is, in beats, and how many go by in a second. Null when it is not playing. */
  beat() {
    if (!this.ready || this.track !== 'run' || !this._playing.length) return null;
    return { at: Math.max(0, this.ctx.currentTime - this._startAt) * BEAT, perSecond: BEAT };
  }

  /** One-shot synthesised effects. Safe to call every frame; rate-limited. */
  playSfx(name, after = 0) {
    if (!this.ready || this.settings?.mute) return;
    const now = this.ctx.currentTime;
    const last = this.lastAt.get(name) || -1;
    if (now - last < 0.04) return;
    this.lastAt.set(name, now);
    const spec = SFX[name];
    if (!spec) return;
    try { spec(this.ctx, this.sfxBus, now + after); } catch (err) { log.once('sfx', 3, 'sfx failed', err?.name); }
  }

  /** Steady rain, 0 to 1. */
  setRain(level) {
    if (!this.ready || (!this._rain && !level)) return;
    if (!this._rain) {
      const len = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter();
      src.buffer = buf; src.loop = true;
      f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.4;
      this._rain = this.ctx.createGain();
      this._rain.gain.value = 0;
      src.connect(f).connect(this._rain).connect(this.sfxBus);
      src.start();
    }
    this._rain.gain.setTargetAtTime(level * 0.12, this.ctx.currentTime, 0.4);
  }

  suspend() {
    if (this.ready && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }
  resume() {
    // An iPhone says 'interrupted', not 'suspended', after a call or a spell in another app
    if (this.ready && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }
  dispose() {
    try { this.ctx?.close(); } catch { /* ignore */ }
    this.ready = false;
  }
}

function tone(ctx, bus, t, { type = 'sine', f0, f1, dur, gain = 0.3, attack = 0.005, filter }) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (filter) {
    const f = ctx.createBiquadFilter();
    f.type = filter.type || 'lowpass';
    f.frequency.value = filter.freq || 1200;
    node.connect(f); node = f;
  }
  node.connect(g); g.connect(bus);
  o.start(t); o.stop(t + dur + 0.05);
}

/** What a bump sounds like, from what was hit: nothing on the road means it was a person. */
export function bumpSound(cell) {
  if (!cell) return 'hitBody';
  if (cell.isFork) return 'hitWall';
  return { low: 'hitBarrier', over: 'hitSign', gap: 'land' }[cell.kind] || 'hitCar';
}

/** A knock with weight below and a snap on top, so a phone's small speaker still carries it. */
function knock(c, b, t, { low = 150, snap = 2400, gain = 0.5 }) {
  tone(c, b, t, { type: 'triangle', f0: low * 2.2, f1: low * 0.6, dur: 0.2, gain, attack: 0.002 });
  noise(c, b, t, { dur: 0.09, gain: gain * 1.1, freq: snap });
  noise(c, b, t, { dur: 0.2, gain: gain * 0.9, freq: 650 });
}
/** Struck metal: overtones that do not line up. */
function clang(c, b, t, f, gain, dur) {
  [1, 1.48, 2.37, 3.61].forEach((k, i) => tone(c, b, t, { type: i ? 'sine' : 'triangle', f0: f * k, f1: f * k * 0.985, dur: dur / (1 + i * 0.35), gain: gain / (1 + i * 0.4), attack: 0.002 }));
}

let tapNote = 0;
/** A short sitar-like string. */
function pluck(c, b, t, f, gain) {
  tone(c, b, t, { type: 'triangle', f0: f * 1.02, f1: f, dur: 0.2, gain, attack: 0.002 });
  tone(c, b, t, { type: 'sine', f0: f * 3, dur: 0.07, gain: gain * 0.35, attack: 0.002 });
}

function noise(ctx, bus, t, { dur = 0.25, gain = 0.25, freq = 1200, type = 'bandpass', sweepTo }) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq, t);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(bus);
  src.start(t); src.stop(t + dur + 0.02);
}

const SFX = {
  jump: (c, b, t) => { tone(c, b, t, { type: 'triangle', f0: 320, f1: 620, dur: 0.16, gain: 0.26 }); noise(c, b, t, { dur: 0.1, gain: 0.08, freq: 2200 }); },
  land: (c, b, t) => { noise(c, b, t, { dur: 0.12, gain: 0.14, freq: 420, type: 'lowpass' }); },
  slide: (c, b, t) => { noise(c, b, t, { dur: 0.42, gain: 0.2, freq: 2600, sweepTo: 500 }); },
  lane: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 520, f1: 420, dur: 0.09, gain: 0.16 }); },
  capsule: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 880, f1: 1320, dur: 0.12, gain: 0.22 }); tone(c, b, t + 0.05, { type: 'sine', f0: 1320, f1: 1760, dur: 0.1, gain: 0.14 }); },
  powerup: (c, b, t) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(c, b, t + i * 0.05, { type: 'triangle', f0: f, f1: f * 1.04, dur: 0.18, gain: 0.18 })
    );
  },
  nearMiss: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 1500, f1: 900, dur: 0.1, gain: 0.1 }); },
  warning: (c, b, t) => { tone(c, b, t, { type: 'square', f0: 440, f1: 440, dur: 0.1, gain: 0.12, filter: { freq: 900 } }); tone(c, b, t + 0.16, { type: 'square', f0: 440, f1: 440, dur: 0.1, gain: 0.12, filter: { freq: 900 } }); },
  hitCar: (c, b, t) => { knock(c, b, t, { low: 150, gain: 0.55 }); clang(c, b, t, 310, 0.2, 0.34); noise(c, b, t + 0.07, { dur: 0.3, gain: 0.16, freq: 5200, type: 'highpass' }); },
  hitBarrier: (c, b, t) => { knock(c, b, t, { low: 210, snap: 1700, gain: 0.5 }); for (const [at, f, g] of [[0.1, 520, 0.24], [0.19, 430, 0.18], [0.3, 560, 0.1]]) { tone(c, b, t + at, { type: 'square', f0: f, f1: f * 0.7, dur: 0.06, gain: g * 0.6, attack: 0.002 }); noise(c, b, t + at, { dur: 0.06, gain: g, freq: 1500 }); } },
  hitSign: (c, b, t) => { knock(c, b, t, { low: 170, gain: 0.5 }); clang(c, b, t, 440, 0.26, 0.75); },
  hitWall: (c, b, t) => { knock(c, b, t, { low: 110, snap: 1200, gain: 0.65 }); noise(c, b, t + 0.08, { dur: 0.5, gain: 0.2, freq: 2600, sweepTo: 700 }); },
  hitBody: (c, b, t) => { knock(c, b, t, { low: 130, snap: 950, gain: 0.5 }); tone(c, b, t + 0.03, { type: 'sawtooth', f0: 230, f1: 120, dur: 0.17, gain: 0.2, attack: 0.02, filter: { freq: 900 } }); },
  stumble: (c, b, t) => { noise(c, b, t, { dur: 0.22, gain: 0.22, freq: 700, type: 'lowpass' }); tone(c, b, t, { type: 'sawtooth', f0: 180, f1: 90, dur: 0.2, gain: 0.14 }); },
  crash: (c, b, t) => { noise(c, b, t, { dur: 0.6, gain: 0.3, freq: 900, sweepTo: 120, type: 'lowpass' }); tone(c, b, t, { type: 'sawtooth', f0: 160, f1: 50, dur: 0.5, gain: 0.2 }); },
  // Wooden tap plus a plucked note; the note changes so a row of taps plays a little tune
  ui: (c, b, t) => { const f = [523, 587, 659, 784, 880][tapNote++ % 5]; noise(c, b, t, { dur: 0.025, gain: 0.16, freq: 2100 }); pluck(c, b, t, f, 0.16); },
  uiTab: (c, b, t) => { noise(c, b, t, { dur: 0.02, gain: 0.12, freq: 3200 }); pluck(c, b, t, 784, 0.1); pluck(c, b, t + 0.05, 988, 0.1); },
  uiBack: (c, b, t) => { noise(c, b, t, { dur: 0.03, gain: 0.14, freq: 900 }); pluck(c, b, t, 587, 0.13); pluck(c, b, t + 0.07, 392, 0.13); },
  uiGo: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 190, f1: 70, dur: 0.16, gain: 0.3 }); [523, 659, 784, 1047].forEach((f, i) => pluck(c, b, t + i * 0.055, f, 0.15)); },
  pb: (c, b, t) => { [660, 880, 1100].forEach((f, i) => tone(c, b, t + i * 0.1, { type: 'triangle', f0: f, f1: f * 1.2, dur: 0.18, gain: 0.2 })); },
  fork: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 400, f1: 700, dur: 0.14, gain: 0.16 }); },
  ghost: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 1200, f1: 700, dur: 0.3, gain: 0.08 }); },
  surge: (c, b, t) => { noise(c, b, t, { dur: 1.6, gain: 0.3, freq: 300, sweepTo: 1600, type: 'lowpass' }); },
  horn: (c, b, t) => {
    for (const dt of [0, 0.16]) {
      tone(c, b, t + dt, { type: 'sawtooth', f0: 415, f1: 410, dur: 0.11, gain: 0.09, filter: { freq: 1450 } });
      tone(c, b, t + dt, { type: 'triangle', f0: 523, f1: 518, dur: 0.11, gain: 0.09, filter: { freq: 1600 } });
    }
  },
  horn_truck: (c, b, t) => { [392, 523, 659, 523, 659, 784].forEach((f, i) => { tone(c, b, t + i * 0.12, { type: 'sawtooth', f0: f, dur: i === 5 ? 0.34 : 0.12, gain: 0.08, filter: { freq: 1900 } }); tone(c, b, t + i * 0.12, { type: 'square', f0: f * 1.5, dur: 0.1, gain: 0.03, filter: { freq: 1700 } }); }); },
  horn_baraat: (c, b, t) => { [587, 622, 740, 784, 740, 622, 587].forEach((f, i) => tone(c, b, t + i * 0.1, { type: 'sawtooth', f0: f * 0.985, f1: f, dur: 0.13, gain: 0.08, filter: { freq: 2400 } })); for (const d of [0, 0.2, 0.3, 0.5, 0.6]) tone(c, b, t + d, { type: 'sine', f0: 150, f1: 70, dur: 0.12, gain: 0.25 }); },
  horn_bulbul: (c, b, t) => { for (let i = 0; i < 7; i++) tone(c, b, t + i * 0.075, { type: 'sine', f0: 2100 + (i % 3) * 420, f1: 2900 - (i % 2) * 500, dur: 0.065, gain: 0.1 }); },
  rickshawHorn: (c, b, t) => {
    tone(c, b, t, { type: 'triangle', f0: 660, f1: 740, dur: 0.08, gain: 0.11, filter: { freq: 2100 } });
    tone(c, b, t + 0.11, { type: 'triangle', f0: 680, f1: 780, dur: 0.11, gain: 0.11, filter: { freq: 2100 } });
  },
  rustle: (c, b, t) => { noise(c, b, t, { dur: 0.16, gain: 0.16, freq: 3800, type: 'highpass' }); noise(c, b, t + 0.09, { dur: 0.10, gain: 0.12, freq: 5200, type: 'highpass' }); },
  bark: (c, b, t) => { tone(c, b, t, { type: 'sawtooth', f0: 420, f1: 170, dur: 0.13, gain: 0.16, filter: { freq: 1100 } }); noise(c, b, t, { dur: 0.10, gain: 0.12, freq: 900, type: 'lowpass' }); },
  cuffs: (c, b, t) => { for (const dt of [0, 0.09]) { tone(c, b, t + dt, { type: 'square', f0: 3100, f1: 2300, dur: 0.035, gain: 0.07 }); noise(c, b, t + dt, { dur: 0.04, gain: 0.12, freq: 4200, type: 'highpass' }); } },
  whistle: (c, b, t) => {
    tone(c, b, t, { type: 'sine', f0: 2720, f1: 2920, dur: 0.18, gain: 0.13 });
    tone(c, b, t + 0.04, { type: 'triangle', f0: 2540, f1: 2780, dur: 0.14, gain: 0.07 });
    tone(c, b, t + 0.22, { type: 'sine', f0: 2820, f1: 2620, dur: 0.22, gain: 0.12 });
  },
  xpTick: (c, b, t) => {
    tone(c, b, t, { type: 'sine', f0: 980, f1: 1180, dur: 0.06, gain: 0.09 });
  },
  medalUnlock: (c, b, t) => {
    [587.33, 880, 1174.66].forEach((f, i) =>
      tone(c, b, t + i * 0.075, { type: 'triangle', f0: f, f1: f * 1.01, dur: 0.28, gain: 0.18 })
    );
  },
  achievementUnlock: (c, b, t) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(c, b, t + i * 0.06, { type: 'sine', f0: f, f1: f, dur: 0.22, gain: 0.15 })
    );
  },
  rankUp: (c, b, t) => {
    const chord = [440, 554.37, 659.25, 880, 1108.73];
    chord.forEach((f, i) =>
      tone(c, b, t + i * 0.085, { type: 'triangle', f0: f, f1: f * 1.015, dur: 0.48, gain: 0.2 })
    );
    tone(c, b, t + 0.42, { type: 'sine', f0: 1318.5, f1: 1318.5, dur: 0.55, gain: 0.14 });
    noise(c, b, t + 0.35, { dur: 0.35, gain: 0.08, freq: 3400, sweepTo: 1800, type: 'bandpass' });
  },
  bonk: (c, b, t) => { tone(c, b, t, { type: 'triangle', f0: 260, f1: 620, dur: 0.12, gain: 0.3 }); tone(c, b, t + 0.1, { type: 'sine', f0: 720, f1: 180, dur: 0.3, gain: 0.2 }); noise(c, b, t, { dur: 0.09, gain: 0.2, freq: 700, type: 'lowpass' }); },
  purchase: (c, b, t) => { tone(c, b, t, { type: 'square', f0: 988, dur: 0.08, gain: 0.07 }); tone(c, b, t + 0.07, { type: 'square', f0: 1319, dur: 0.24, gain: 0.07 }); },
  rewardUnlock: (c, b, t) => {
    tone(c, b, t, { type: 'triangle', f0: 740, f1: 1108.73, dur: 0.2, gain: 0.17 });
    tone(c, b, t + 0.11, { type: 'sine', f0: 1108.73, f1: 1479.98, dur: 0.26, gain: 0.16 });
  }
};

export const SFX_NAMES = Object.keys(SFX);
