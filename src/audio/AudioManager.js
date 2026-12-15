import { log } from '../core/Log.js';

/**
 * Procedural audio. No audio files are shipped, so nothing can fail to load:
 * every sound is synthesised with WebAudio at runtime. These are deliberate
 * placeholders with a clear replacement path — swap `playSfx` for buffer
 * playback and keep the same call sites.
 *
 * Everything degrades to silence: if AudioContext is missing, blocked until a
 * gesture, or the device has no output, the game continues unchanged.
 */
export class AudioManager {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ready = false;
    this.failed = false;
    this.musicOn = false;
    this.lastAt = new Map();
  }

  /** Must be called from a user gesture on mobile browsers. */
  async unlock() {
    if (this.ready || this.failed) return this.ready;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) { this.failed = true; log.warn('WebAudio unavailable — running silent'); return false; }
    try {
      this.ctx = new AC();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.master = this.ctx.createGain();
      this.master.gain.value = 1;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus.connect(this.master);
      this._buildMusic();
      this.ready = true;
      this.applySettings();
      log.info('audio ready');
      return true;
    } catch (err) {
      this.failed = true;
      log.warn('audio init failed — running silent', err?.name);
      return false;
    }
  }

  applySettings(s = this.settings) {
    this.settings = s;
    if (!this.ready) return;
    const mute = !!s.mute;
    // Default volumes are conservative; music sits well below effects.
    this.sfxBus.gain.value = mute ? 0 : (s.sfx / 100) * 0.5;
    this.musicBus.gain.value = mute ? 0 : (s.music / 100) * 0.22;
  }

  _buildMusic() {
    const ctx = this.ctx;
    // Three stacked layers: a low harbour drone, a mid pulse that follows speed,
    // and a sparse high shimmer that only opens up at pace.
    this.layers = [];
    const mk = (type, freq, gain, detune = 0) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 900;
      o.type = type; o.frequency.value = freq; o.detune.value = detune;
      g.gain.value = 0;
      o.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start();
      return { o, g, f, base: gain };
    };
    this.layers.push(mk('sine', 55, 0.5));
    this.layers.push(mk('triangle', 110, 0.3, 6));
    this.layers.push(mk('sawtooth', 220, 0.12, -4));

    // slow pulse LFO on the mid layer so the loop breathes
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.5;
    lfoGain.gain.value = 0.06;
    lfo.connect(lfoGain);
    lfoGain.connect(this.layers[1].g.gain);
    lfo.start();
    this.lfo = lfo;
  }

  startMusic() {
    if (!this.ready) return;
    this.musicOn = true;
    this.setIntensity(0);
  }
  stopMusic(fade = 0.5) {
    if (!this.ready) return;
    this.musicOn = false;
    const t = this.ctx.currentTime;
    for (const l of this.layers) l.g.gain.cancelScheduledValues(t), l.g.gain.linearRampToValueAtTime(0, t + fade);
  }
  /** 0..1 — driven by run speed so the loop builds as the run goes on. */
  setIntensity(k) {
    if (!this.ready || !this.musicOn) return;
    const t = this.ctx.currentTime;
    const curve = [1, Math.min(1, k * 1.3), Math.max(0, k - 0.35) / 0.65];
    this.layers.forEach((l, i) => {
      l.g.gain.cancelScheduledValues(t);
      l.g.gain.linearRampToValueAtTime(l.base * curve[i], t + 0.35);
      l.f.frequency.linearRampToValueAtTime(600 + k * 2600, t + 0.35);
    });
    if (this.lfo) this.lfo.frequency.linearRampToValueAtTime(0.5 + k * 1.6, t + 0.35);
  }

  /** One-shot synthesised effects. Safe to call every frame; rate-limited. */
  playSfx(name) {
    if (!this.ready || this.settings?.mute) return;
    const now = this.ctx.currentTime;
    const last = this.lastAt.get(name) || -1;
    if (now - last < 0.04) return;
    this.lastAt.set(name, now);
    const spec = SFX[name];
    if (!spec) return;
    try { spec(this.ctx, this.sfxBus, now); } catch (err) { log.once('sfx', 3, 'sfx failed', err?.name); }
  }

  suspend() { if (this.ready && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ready && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); }
  dispose() { try { this.ctx?.close(); } catch { /* ignore */ } this.ready = false; }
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
  nearMiss: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 1500, f1: 900, dur: 0.1, gain: 0.1 }); },
  warning: (c, b, t) => { tone(c, b, t, { type: 'square', f0: 440, f1: 440, dur: 0.1, gain: 0.12, filter: { freq: 900 } }); tone(c, b, t + 0.16, { type: 'square', f0: 440, f1: 440, dur: 0.1, gain: 0.12, filter: { freq: 900 } }); },
  stumble: (c, b, t) => { noise(c, b, t, { dur: 0.22, gain: 0.22, freq: 700, type: 'lowpass' }); tone(c, b, t, { type: 'sawtooth', f0: 180, f1: 90, dur: 0.2, gain: 0.14 }); },
  crash: (c, b, t) => { noise(c, b, t, { dur: 0.6, gain: 0.3, freq: 900, sweepTo: 120, type: 'lowpass' }); tone(c, b, t, { type: 'sawtooth', f0: 160, f1: 50, dur: 0.5, gain: 0.2 }); },
  ui: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 660, f1: 880, dur: 0.07, gain: 0.14 }); },
  uiBack: (c, b, t) => { tone(c, b, t, { type: 'sine', f0: 560, f1: 400, dur: 0.08, gain: 0.12 }); },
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
  rickshawHorn: (c, b, t) => {
    tone(c, b, t, { type: 'triangle', f0: 660, f1: 740, dur: 0.08, gain: 0.11, filter: { freq: 2100 } });
    tone(c, b, t + 0.11, { type: 'triangle', f0: 680, f1: 780, dur: 0.11, gain: 0.11, filter: { freq: 2100 } });
  },
  whistle: (c, b, t) => {
    tone(c, b, t, { type: 'sine', f0: 2720, f1: 2920, dur: 0.18, gain: 0.13 });
    tone(c, b, t + 0.04, { type: 'triangle', f0: 2540, f1: 2780, dur: 0.14, gain: 0.07 });
    tone(c, b, t + 0.22, { type: 'sine', f0: 2820, f1: 2620, dur: 0.22, gain: 0.12 });
  }
};

export const SFX_NAMES = Object.keys(SFX);
