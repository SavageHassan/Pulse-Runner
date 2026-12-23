import { log } from '../core/Log.js';

/**
 * Procedural audio engine with zero external dependencies.
 *
 * Includes an original, speed-adaptive Lahore street-runner soundtrack
 * ("Bazaari Bounce" — 128→142 BPM swung D-minor/Dorian groove blending punchy
 * kick/808 bounce, synthesized dhol dagga & tilli chaal patterns, crisp claps,
 * offbeat hats, plucked tumbi-style lead hook, and upbeat chord stabs).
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
    this.intensity = 0;
    this.lastAt = new Map();

    // Lookahead step sequencer state
    this._seqTimer = null;
    this._nextNoteTime = 0;
    this._step = 0;
    this._inIntro = true;
    this._introStep = 0;
    this._noiseBuf = null;
    this._musicDuckGain = null;
    this._reverbSend = null;
    this._panTumbi = null;
    this._panArp = null;
    this._panHat = null;
    this._panGhungroo = null;
    this._panChordL = null;
    this._panChordR = null;
  }

  /** Must be called from a user gesture on mobile browsers. */
  async unlock() {
    if (this.ready || this.failed) return this.ready;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) { this.failed = true; log.warn('WebAudio unavailable — running silent'); return false; }
    try {
      this.ctx = new AC();
      if (this.ctx.state === 'suspended') await this.ctx.resume();

      // Gentle master limiter so layered kicks, dhol, bass, and SFX never clip
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.006;
      comp.release.value = 0.14;

      this.master = this.ctx.createGain();
      this.master.gain.value = 1;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);

      // Dedicated music bus with separate fade/duck gain, 3-band studio EQ, and gentle brightness filter
      this.musicBus = this.ctx.createGain();
      this._musicDuckGain = this.ctx.createGain();
      this._musicDuckGain.gain.value = 0;

      // 3-band mastering polish: warm tight lows, zero boxiness, crisp air sparkle
      const eqLow = this.ctx.createBiquadFilter();
      eqLow.type = 'lowshelf';
      eqLow.frequency.value = 88;
      eqLow.gain.value = 2.2;

      const eqMid = this.ctx.createBiquadFilter();
      eqMid.type = 'peaking';
      eqMid.frequency.value = 285;
      eqMid.Q.value = 1.1;
      eqMid.gain.value = -2.0;

      const eqAir = this.ctx.createBiquadFilter();
      eqAir.type = 'highshelf';
      eqAir.frequency.value = 6400;
      eqAir.gain.value = 2.4;

      this._musicFilter = this.ctx.createBiquadFilter();
      this._musicFilter.type = 'lowpass';
      this._musicFilter.frequency.value = 10800;
      this._musicFilter.Q.value = 0.55;

      this._musicDuckGain.connect(eqLow);
      eqLow.connect(eqMid);
      eqMid.connect(eqAir);
      eqAir.connect(this._musicFilter);
      this._musicFilter.connect(this.musicBus);
      this.musicBus.connect(this.master);

      // Stereo field buses for wide, studio-produced headphone & speaker separation
      const mkPan = (panVal) => {
        if (typeof this.ctx.createStereoPanner !== 'function') return this._musicDuckGain;
        const p = this.ctx.createStereoPanner();
        p.pan.value = panVal;
        p.connect(this._musicDuckGain);
        return p;
      };
      this._panTumbi = mkPan(0.28);
      this._panArp = mkPan(-0.30);
      this._panHat = mkPan(-0.22);
      this._panGhungroo = mkPan(0.26);
      this._panChordL = mkPan(-0.24);
      this._panChordR = mkPan(0.24);

      // Reusable 0.9s white noise buffer (zero GC per drum hit / crash / riser)
      const len = Math.floor(this.ctx.sampleRate * 0.9);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuf = buf;

      // Subtle slapback echo tap for the plucked tumbi & singing lead hook
      this._delay = this.ctx.createDelay(0.5);
      this._delay.delayTime.value = 0.175;
      this._delayFb = this.ctx.createGain();
      this._delayFb.gain.value = 0.23;
      this._delayFilter = this.ctx.createBiquadFilter();
      this._delayFilter.type = 'lowpass';
      this._delayFilter.frequency.value = 2850;
      this._delayWet = this.ctx.createGain();
      this._delayWet.gain.value = 0.20;
      this._delay.connect(this._delayFilter);
      this._delayFilter.connect(this._delayFb);
      this._delayFb.connect(this._delay);
      this._delayFilter.connect(this._delayWet);
      this._delayWet.connect(this._musicDuckGain);

      // Warm synthesized stereo plate reverb impulse (computed once, tiny CPU cost)
      if (typeof this.ctx.createConvolver === 'function') {
        try {
          const revSec = 0.95;
          const revLen = Math.floor(this.ctx.sampleRate * revSec);
          const ir = this.ctx.createBuffer(2, revLen, this.ctx.sampleRate);
          for (let ch = 0; ch < 2; ch++) {
            const d = ir.getChannelData(ch);
            for (let i = 0; i < revLen; i++) {
              const env = Math.pow(1 - i / revLen, 2.6);
              d[i] = (Math.random() * 2 - 1) * env * 0.6;
            }
          }
          const conv = this.ctx.createConvolver();
          conv.buffer = ir;
          const revTone = this.ctx.createBiquadFilter();
          revTone.type = 'lowpass';
          revTone.frequency.value = 4200;
          const revWet = this.ctx.createGain();
          revWet.gain.value = 0.16;
          this._reverbSend = this.ctx.createGain();
          this._reverbSend.gain.value = 1.0;
          this._reverbSend.connect(conv);
          conv.connect(revTone);
          revTone.connect(revWet);
          revWet.connect(this._musicDuckGain);
        } catch {
          this._reverbSend = null;
        }
      }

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
    const sfxPct = Math.max(0, Math.min(100, s.sfx ?? 80)) / 100;
    const musicPct = Math.max(0, Math.min(100, s.music ?? 55)) / 100;
    this.sfxBus.gain.value = mute ? 0 : sfxPct * 0.52;
    this.musicBus.gain.value = mute ? 0 : musicPct * 0.38;
  }

  startMusic() {
    if (!this.ready) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    if (!this.musicOn) {
      this._step = 0;
      this._inIntro = true;
      this._introStep = 0;
      this._nextNoteTime = t + 0.04;
    }
    this.musicOn = true;
    this._musicDuckGain.gain.cancelScheduledValues(t);
    this._musicDuckGain.gain.setTargetAtTime(1.0, t, 0.07);
    this._musicFilter.frequency.setTargetAtTime(6800 + this.intensity * 8800, t, 0.22);
    this._startSequencer();
  }

  stopMusic(fade = 0.5) {
    if (!this.ready) return;
    this.musicOn = false;
    const t = this.ctx.currentTime;
    this._musicDuckGain.gain.cancelScheduledValues(t);
    this._musicDuckGain.gain.linearRampToValueAtTime(0, t + Math.max(0.05, fade));
    this._stopSequencer();
  }

  /** 0..1 — smoothly scales tempo (128→142 BPM), brightness, hats, lead & chord energy. */
  setIntensity(k) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(k) ? k : 0));
    this.intensity = clamped;
    if (!this.ready || !this.musicOn) return;
    const t = this.ctx.currentTime;
    this._musicFilter.frequency.setTargetAtTime(6400 + clamped * 9000, t, 0.35);
    // Slightly widen stereo-feel echo as pace builds
    this._delayWet.gain.setTargetAtTime(0.20 + clamped * 0.14, t, 0.35);
  }

  _startSequencer() {
    if (this._seqTimer != null) return;
    const lookaheadSec = 0.13;
    const tick = () => {
      if (!this.ready || !this.musicOn) return;
      if (this.ctx.state !== 'running') return;
      // Recover gracefully after tab backgrounding without firing a burst
      if (this._nextNoteTime < this.ctx.currentTime - 0.18) {
        this._nextNoteTime = this.ctx.currentTime + 0.03;
      }
      while (this._nextNoteTime < this.ctx.currentTime + lookaheadSec) {
        if (this._inIntro) {
          this._scheduleIntroStep(this._introStep, this._nextNoteTime);
          const bpm = 128 + this.intensity * 10;
          const sixteenth = 60 / bpm / 4;
          const swing = (this._introStep % 2 === 0) ? 1.14 : 0.86;
          this._nextNoteTime += sixteenth * swing;
          this._introStep++;
          if (this._introStep >= 32) {
            this._inIntro = false;
            this._step = 0;
          }
        } else {
          this._scheduleStep(this._step, this._nextNoteTime);
          const bpm = 128 + this.intensity * 14;
          const sixteenth = 60 / bpm / 4;
          // Subtle infectious swing (push odd 16ths slightly late for authentic bounce!)
          const swing = (this._step % 2 === 0) ? 1.14 : 0.86;
          this._nextNoteTime += sixteenth * swing;
          this._step = (this._step + 1) & 127; // 8-bar looping A/B groove (128 16th notes)
        }
      }
    };
    tick();
    this._seqTimer = setInterval(tick, 28);
  }

  _stopSequencer() {
    if (this._seqTimer != null) {
      clearInterval(this._seqTimer);
      this._seqTimer = null;
    }
  }

  /**
   * Modern 2-bar (32-step ≈ 3.75s) piano-driven launch intro:
   * Bar 0: Clean, glassy grand piano chord voicings + sparkling top-line melody with warm reverb & finger-snap pickup
   * Bar 1: Lush Bbmaj7 -> A7 ascending piano build + sub bass & rising roll -> stop-time piano hit -> BOOM DROP!
   */
  _scheduleIntroStep(iStep, t) {
    const k = this.intensity;
    const bus = this._musicDuckGain;
    const bpm = 128 + k * 10;
    const sixteenth = 60 / bpm / 4;

    if (iStep === 0) {
      // Soft atmospheric air shimmer to open the piano space cleanly
      this._playCrash(t, bus, 0.055, 0.72);
    }

    // Play the modern piano intro chords & top melody notes
    const ev = INTRO_PIANO[iStep];
    if (ev) {
      const dur = sixteenth * (ev.dur || 2.8);
      if (ev.chord) {
        const cGain = ev.accent ? 0.24 : 0.19;
        for (let i = 0; i < ev.chord.length; i++) {
          // Slight natural human strum (10ms spread from bass to treble keys!)
          this._playPiano(t + i * 0.011, bus, ev.chord[i], dur * 1.15, cGain * (0.90 + i * 0.03), false);
        }
      }
      if (ev.note) {
        this._playPiano(t, bus, ev.note, dur, ev.accent ? 0.29 : 0.23, true);
      }
    }

    // Bar 0 (0..15): Minimal modern finger-snap clap + soft ghungroo keeping time cleanly behind the piano
    if (iStep < 16) {
      if (iStep === 4 || iStep === 12) {
        this._playClap(t, bus, 0.17);
      }
      if (iStep === 6 || iStep === 14) {
        this._playGhungroo(t, this._panGhungroo || bus, 0.06);
      }
      if (iStep === 12) {
        this._playBass(t, bus, midiToHz(38), sixteenth * 3.8, 0.24);
      }
      return;
    }

    // Bar 1 (16..31): Bass, dhol & rising build roll join the piano -> stop-time break -> BOOM DROP!
    const b = iStep - 16;
    if (b === 0) {
      this._playRiser(t, bus, sixteenth * 12.0, 0.10);
    }
    if (b < 12) {
      if (b === 0 || b === 4 || b === 8) this._playKick(t, bus, 0.42);
      if (b === 0 || b === 6 || b === 10) this._playDagga(t, bus, 0.21, b === 10);
      if (b === 0 || b === 4 || b === 8) {
        const bassMidi = b === 0 ? 46 : (b === 4 ? 43 : 45);
        this._playBass(t, bus, midiToHz(bassMidi), sixteenth * 3.0, 0.26);
      }
      // Accelerating modern snare/tilli build roll
      if ((b < 6 && b % 2 === 0) || b >= 6) {
        const ramp = 0.075 + (b / 11) * 0.12;
        this._playTilli(t, bus, ramp);
        if (b >= 8) this._playClap(t, bus, ramp * 0.92);
      }
    } else if (b === 12) {
      // STOP-TIME ACCENT HIT! Clean piano + clap + kick punch followed by a dramatic breath pause
      this._playKick(t, bus, 0.48);
      this._playClap(t, bus, 0.28);
      this._playStab(t, bus, [57, 61, 64, 67], sixteenth * 1.35, 0.17);
    } else if (b === 14) {
      // Quick pickup straight into the main drop!
      this._playTilli(t, bus, 0.17);
    } else if (b === 15) {
      this._playClap(t, bus, 0.21);
      this._playDagga(t, bus, 0.25, true);
    }
  }

  /** Original 128-step (8-bar A/B) "Bazaari Bounce" pattern in D minor / Dorian. */
  _scheduleStep(step, t) {
    const k = this.intensity;
    const bar = step >> 4;     // 0..7 (0..3 Verse Groove, 4..7 Chorus Lift)
    const bStep = step & 15;   // 0..15 within bar
    const isChorus = bar >= 4;
    const barInHalf = bar & 3;
    const bus = this._musicDuckGain;
    const bpm = 128 + k * 14;
    const sixteenth = 60 / bpm / 4;

    // Dramatic drop crash + warm sub boom entering Main Loop (Bar 0) or Chorus Lift (Bar 4)
    if (step === 0) {
      this._playCrash(t, bus, 0.15, 0.85);
      this._playDropBoom(t, bus, 0.26);
    } else if (step === 64) {
      this._playCrash(t, bus, 0.125, 0.72);
    }

    // 1. Punchy Four-on-the-Floor + Syncopated Bounce Kick (kept crisp so melody breathes)
    const kickHit =
      bStep === 0 || bStep === 4 || bStep === 8 || bStep === 12 ||
      (barInHalf === 1 && bStep === 14) ||
      (barInHalf === 3 && (bStep === 10 || bStep === 14));
    if (kickHit) this._playKick(t, bus, bStep % 4 === 0 ? 0.46 : 0.35);

    // 2. Lahore Dhol — Dagga (low booming head) classic bouncy chaal syncopation
    const daggaVol = DAGGA_PATTERN[bStep];
    if (daggaVol > 0) this._playDagga(t, bus, daggaVol * (0.22 + k * 0.10), bStep === 14);

    // 3. Lahore Dhol — Tilli (crisp high stick rim) swinging answer hits
    const tilliVol = TILLI_PATTERN[bStep];
    if (tilliVol > 0) this._playTilli(t, bus, tilliVol * (0.14 + k * 0.08));

    // 4. Crisp Street Clap / Snare on beats 2 & 4 (+ bar 3/7 turnaround fill)
    if (bStep === 4 || bStep === 12 || (barInHalf === 3 && bStep === 15)) {
      this._playClap(t, bus, bStep === 15 ? 0.16 : 0.24);
    }

    // 5. Crisp Closed/Open Hi-Hats + Musical Ghungroo Ankle-Bell Shaker (stereo spread!)
    if (bStep === 2 || bStep === 6 || bStep === 10 || bStep === 14) {
      this._playHat(t, this._panHat || bus, 0.10 + k * 0.06, bStep === 14 || (isChorus && bStep === 6));
    } else if ((isChorus || k > 0.22) && (bStep % 2 === 1)) {
      this._playHat(t, this._panHat || bus, 0.036 + k * 0.035, false);
    }
    const ghungrooVol = GHUNGROO_PATTERN[bStep];
    if (ghungrooVol > 0) {
      this._playGhungroo(t, this._panGhungroo || bus, ghungrooVol * (isChorus ? 0.095 : 0.065) * (0.9 + k * 0.35));
    }

    // 6. Bouncy Syncopated Sub + Melodic Pluck Funk Bassline
    const bassMidi = BASS_PATTERN[step];
    if (bassMidi > 0) {
      const bassDur = sixteenth * (BASS_LEN[step] || 1.7);
      this._playBass(t, bus, midiToHz(bassMidi), bassDur, 0.28 + k * 0.05);
    }

    // 7. Warm Syncopated Harmonium / Organ Chord Pulse (subtle L/R stereo width!)
    const chord = CHORD_PROG[bar];
    if (chord) {
      if (bStep === 0 || bStep === 6 || bStep === 12) {
        const dur = bStep === 0 ? sixteenth * 5.2 : sixteenth * 3.4;
        const cBus = (bStep === 6) ? (this._panChordR || bus) : (this._panChordL || bus);
        this._playChordPad(t, cBus, chord, dur, (isChorus ? 0.135 : 0.105) + k * 0.035);
      }
      // Subtle modern piano chord accents weaving the intro seamlessly into the main drop
      if (bStep === 0 || (isChorus && bStep === 6)) {
        const pGain = bStep === 0 ? (isChorus ? 0.125 : 0.10) : 0.095;
        for (let i = 0; i < Math.min(3, chord.length); i++) {
          this._playPiano(t + i * 0.008, bus, chord[i] + 12, sixteenth * 4.2, pGain, false);
        }
      }
      // Crisp upbeat skank/brass chord stabs locking to the offbeat bounce
      if (bStep === 2 || bStep === 6 || bStep === 10 || (barInHalf === 3 && bStep === 14)) {
        const sBus = (bStep === 2 || bStep === 10) ? (this._panChordL || bus) : (this._panChordR || bus);
        this._playStab(t, sBus, chord, sixteenth * 1.55, (isChorus ? 0.155 : 0.125) + k * 0.045);
      }
    }

    // 8. Interlocking Rhythmic Tumbi / Sitar Ostinato (panned slightly right for wide groove!)
    const tumbiMidi = TUMBI_RIFF[step];
    if (tumbiMidi > 0) {
      const accent = (bStep === 0 || bStep === 3 || bStep === 6 || bStep === 10 || bStep === 14) ? 1.18 : 0.85;
      this._playTumbi(t, this._panTumbi || bus, midiToHz(tumbiMidi), sixteenth * 1.35, (0.145 + k * 0.055) * accent);
    }

    // 9. Dancing 16th-Note Melodic Arpeggio (panned slightly left to counter the tumbi!)
    const arpMidi = ARP_PATTERN[step];
    if (arpMidi > 0 && (isChorus || k > 0.18 || (bStep % 2 === 0))) {
      this._playArp(t, this._panArp || bus, midiToHz(arpMidi), sixteenth * 1.15, (isChorus ? 0.095 : 0.07) + k * 0.03);
    }

    // 10. Singing Catchy Main Melody Hook (loud, warm, centered with stereo reverb & harmony!)
    const leadMidi = LEAD_PATTERN[step];
    if (leadMidi > 0) {
      const lenSteps = LEAD_LEN[step] || 2.1;
      const leadGain = (isChorus ? 0.25 : 0.215) + k * 0.065;
      this._playLead(t, bus, midiToHz(leadMidi), sixteenth * lenSteps, leadGain, isChorus);
      // Harmony third/fifth shimmer on chorus accents or high speed
      const harmOff = LEAD_HARM[step];
      if (harmOff && (isChorus || k > 0.45)) {
        this._playLead(t, bus, midiToHz(leadMidi + harmOff), sixteenth * lenSteps * 0.9, leadGain * 0.42, false);
      }
    }
  }

  _playKick(t, bus, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.075);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.20);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.23);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + 0.25);

    // Tight beater click transient for crisp cut on phone/laptop speakers
    const click = ctx.createOscillator();
    const cg = ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(980, t);
    click.frequency.exponentialRampToValueAtTime(190, t + 0.018);
    cg.gain.setValueAtTime(gain * 0.28, t);
    cg.gain.exponentialRampToValueAtTime(0.0008, t + 0.022);
    click.connect(cg); cg.connect(bus);
    click.start(t); click.stop(t + 0.03);
  }

  _playDagga(t, bus, gain, accent) {
    // Low booming Punjabi dhol bass head with signature upward skin pitch-bend
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 320;
    o.type = 'triangle';
    const base = accent ? 118 : 98;
    o.frequency.setValueAtTime(base * 1.45, t);
    o.frequency.exponentialRampToValueAtTime(base, t + 0.032);
    o.frequency.exponentialRampToValueAtTime(base * 0.72, t + 0.16);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.19);
    o.connect(f); f.connect(g); g.connect(bus);
    o.start(t); o.stop(t + 0.21);
  }

  _playTilli(t, bus, gain) {
    // Crisp wooden dhol stick strike (sharp pitched body + tight bandpass slap)
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(640, t);
    o.frequency.exponentialRampToValueAtTime(360, t + 0.045);
    g.gain.setValueAtTime(gain * 0.75, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + 0.065);

    if (this._noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1850;
      f.Q.value = 2.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(gain * 0.65, t);
      ng.gain.exponentialRampToValueAtTime(0.0008, t + 0.048);
      src.connect(f); f.connect(ng); ng.connect(bus);
      src.start(t); src.stop(t + 0.055);
    }
  }

  _playClap(t, bus, gain) {
    const ctx = this.ctx;
    if (this._noiseBuf) {
      for (const off of [0, 0.011]) {
        const src = ctx.createBufferSource();
        src.buffer = this._noiseBuf;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = off === 0 ? 1550 : 2100;
        f.Q.value = 1.2;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(gain * (off === 0 ? 0.9 : 0.6), t + off);
        ng.gain.exponentialRampToValueAtTime(0.0008, t + off + 0.14);
        src.connect(f); f.connect(ng); ng.connect(bus);
        src.start(t + off); src.stop(t + off + 0.16);
      }
    }
    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(220, t);
    body.frequency.exponentialRampToValueAtTime(120, t + 0.07);
    bg.gain.setValueAtTime(gain * 0.45, t);
    bg.gain.exponentialRampToValueAtTime(0.0008, t + 0.08);
    body.connect(bg); bg.connect(bus);
    body.start(t); body.stop(t + 0.09);
  }

  _playHat(t, bus, gain, open) {
    if (!this._noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = open ? 6200 : 7800;
    const g = ctx.createGain();
    const dur = open ? 0.13 : 0.036;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(hp); hp.connect(g); g.connect(bus);
    src.start(t); src.stop(t + dur + 0.015);
  }

  _playBass(t, bus, freq, dur, gain) {
    const ctx = this.ctx;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, t);

    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(freq, t);

    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 3.2;
    f.frequency.setValueAtTime(freq * 6.5, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(110, freq * 1.9), t + Math.min(dur, 0.16));

    const sawG = ctx.createGain();
    sawG.gain.value = 0.42;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.setValueAtTime(gain * 0.78, t + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    sub.connect(g);
    saw.connect(sawG); sawG.connect(f); f.connect(g);
    g.connect(bus);

    sub.start(t); saw.start(t);
    sub.stop(t + dur + 0.03); saw.stop(t + dur + 0.03);
  }

  _playGhungroo(t, bus, gain) {
    // Musical ankle-bell shimmer accent locking the dhol rhythm to the melody
    if (!this._noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 9200;
    bp.Q.value = 3.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
    src.connect(bp); bp.connect(g); g.connect(bus);
    src.start(t); src.stop(t + 0.065);
  }

  _playPiano(t, bus, midi, dur, gain, echo = false) {
    // Sleek modern studio grand piano voice: layered harmonics, soft felt-hammer attack, key stereo spread & warm reverb
    const ctx = this.ctx;
    const freq = midiToHz(midi);

    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 0.7;
    f.frequency.setValueAtTime(Math.min(9600, freq * 7.8), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(850, freq * 1.85), t + Math.max(0.18, dur * 0.85));

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0008, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.006);
    env.gain.exponentialRampToValueAtTime(Math.max(0.001, gain * 0.42), t + Math.min(0.28, dur * 0.45));
    env.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.18);

    // Real keyboard stereo stage: bass left, sparkling treble right
    let outNode = env;
    if (typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.48, Math.min(0.48, (midi - 66) / 36));
      env.connect(pan);
      outNode = pan;
    }
    f.connect(env);
    outNode.connect(bus);
    if (this._reverbSend) outNode.connect(this._reverbSend);
    if (echo && this._delay) outNode.connect(this._delay);

    // Fundamental body
    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.setValueAtTime(freq, t);
    o1.connect(f);

    // Warm 2nd harmonic
    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2, t);
    g2.gain.setValueAtTime(0.26, t);
    g2.gain.exponentialRampToValueAtTime(0.02, t + Math.max(0.16, dur * 0.65));
    o2.connect(g2); g2.connect(f);

    // Glassy subtle 3rd harmonic sparkle
    const o3 = ctx.createOscillator();
    const g3 = ctx.createGain();
    o3.type = 'sine';
    o3.frequency.setValueAtTime(freq * 3.003, t);
    g3.gain.setValueAtTime(0.09, t);
    g3.gain.exponentialRampToValueAtTime(0.002, t + Math.min(0.22, dur * 0.42));
    o3.connect(g3); g3.connect(f);

    // Tactile felt-hammer strike ping (16ms crisp transient)
    const h = ctx.createOscillator();
    const hg = ctx.createGain();
    h.type = 'sine';
    h.frequency.setValueAtTime(Math.min(7200, freq * 4.2), t);
    hg.gain.setValueAtTime(gain * 0.22, t);
    hg.gain.exponentialRampToValueAtTime(0.0008, t + 0.018);
    h.connect(hg); hg.connect(env);

    const stopAt = t + dur + 0.24;
    o1.start(t); o2.start(t); o3.start(t); h.start(t);
    o1.stop(stopAt); o2.stop(stopAt); o3.stop(stopAt); h.stop(t + 0.028);
  }

  _playChordPad(t, bus, midis, dur, gain) {
    // Warm rhythmic harmonium / electric-organ chord bed grounding every bar
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 0.85;
    f.frequency.setValueAtTime(1450 + this.intensity * 1300, t);
    f.frequency.exponentialRampToValueAtTime(920 + this.intensity * 550, t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0008, t);
    g.gain.linearRampToValueAtTime(gain / midis.length, t + 0.018);
    g.gain.setValueAtTime((gain / midis.length) * 0.78, t + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    f.connect(g); g.connect(bus);
    if (this._reverbSend) g.connect(this._reverbSend);
    midis.forEach((m, idx) => {
      const o = ctx.createOscillator();
      o.type = idx % 2 === 0 ? 'triangle' : 'sawtooth';
      o.detune.value = (idx - 1.5) * 5;
      o.frequency.setValueAtTime(midiToHz(m), t);
      o.connect(f);
      o.start(t); o.stop(t + dur + 0.03);
    });
  }

  _playTumbi(t, bus, freq, dur, gain) {
    // Bright metallic-twang Punjabi tumbi ostinato sitting right in the groove pocket
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o.type = 'sawtooth';
    o2.type = 'square';
    o.frequency.setValueAtTime(freq * 1.032, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.028);
    o2.frequency.setValueAtTime(freq * 2.005, t);

    const o2g = ctx.createGain();
    o2g.gain.value = 0.14;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq * 3.1, t);
    bp.frequency.exponentialRampToValueAtTime(freq * 1.6, t + dur);
    bp.Q.value = 1.8;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    o.connect(bp);
    o2.connect(o2g); o2g.connect(bp);
    bp.connect(g);
    g.connect(bus);
    if (this._delay) g.connect(this._delay);
    if (this._reverbSend) g.connect(this._reverbSend);

    o.start(t); o2.start(t);
    o.stop(t + dur + 0.03); o2.stop(t + dur + 0.03);
  }

  _playArp(t, bus, freq, dur, gain) {
    // Crisp shimmering rhythmic arpeggio sparkle linking chords to the 16th-note swing
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq, t);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3400 + this.intensity * 2600, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(f); f.connect(g); g.connect(bus);
    if (this._delay) g.connect(this._delay);
    if (this._reverbSend) g.connect(this._reverbSend);
    o.start(t); o.stop(t + dur + 0.03);
  }

  _playLead(t, bus, freq, dur, gain, bright = false) {
    // Singing warm melodic synth lead with subtle pitch scoop, detuned unison shimmer, reverb & echo send
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o.type = 'sawtooth';
    o2.type = 'triangle';
    o.frequency.setValueAtTime(freq * 1.011, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.022);
    o2.frequency.setValueAtTime(bright ? freq * 2 : freq * 1.004, t);
    o.detune.value = -3.5;
    o2.detune.value = 3.5;

    const o2g = ctx.createGain();
    o2g.gain.value = bright ? 0.28 : 0.44;

    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 1.8;
    f.frequency.setValueAtTime(freq * (bright ? 7.0 : 5.6), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(1150, freq * 2.3), t + dur * 0.9);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.009);
    g.gain.setValueAtTime(gain * 0.80, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    o.connect(f);
    o2.connect(o2g); o2g.connect(f);
    f.connect(g);
    g.connect(bus);
    if (this._delay) g.connect(this._delay);
    if (this._reverbSend) g.connect(this._reverbSend);

    o.start(t); o2.start(t);
    o.stop(t + dur + 0.04); o2.stop(t + dur + 0.04);
  }

  _playCrash(t, bus, gain, dur = 0.8) {
    if (!this._noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(4200, t);
    hp.frequency.exponentialRampToValueAtTime(2400, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(hp); hp.connect(g); g.connect(bus);
    if (this._reverbSend) g.connect(this._reverbSend);
    src.start(t); src.stop(t + dur + 0.04);
  }

  _playDropBoom(t, bus, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.42);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.48);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + 0.52);
  }

  _playRiser(t, bus, dur, gain) {
    // Smooth filtered noise sweep + pitch-up synth shimmer building hype before the drop
    if (this._noiseBuf) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuf;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.9;
      bp.frequency.setValueAtTime(480, t);
      bp.frequency.exponentialRampToValueAtTime(5800, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.92);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      src.connect(bp); bp.connect(g); g.connect(bus);
      if (this._reverbSend) g.connect(this._reverbSend);
      src.start(t); src.stop(t + dur + 0.04);
    }
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(880, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.001, t);
    og.gain.exponentialRampToValueAtTime(gain * 0.52, t + dur * 0.92);
    og.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(og); og.connect(bus);
    if (this._reverbSend) og.connect(this._reverbSend);
    o.start(t); o.stop(t + dur + 0.04);
  }

  _playStab(t, bus, midis, dur, gain) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 1.5;
    f.frequency.setValueAtTime(2200 + this.intensity * 1800, t);
    f.frequency.exponentialRampToValueAtTime(620, t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain / midis.length, t + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    f.connect(g); g.connect(bus);
    if (this._reverbSend) g.connect(this._reverbSend);
    for (const m of midis) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(midiToHz(m), t);
      o.connect(f);
      o.start(t); o.stop(t + dur + 0.03);
    }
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

  suspend() {
    this._stopSequencer();
    if (this.ready && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }
  resume() {
    if (this.ready && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (this.ready && this.musicOn) {
      this._nextNoteTime = this.ctx.currentTime + 0.04;
      this._startSequencer();
    }
  }
  dispose() {
    this._stopSequencer();
    try { this.ctx?.close(); } catch { /* ignore */ }
    this.ready = false;
  }
}

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// ---------------------------------------------------------------------------
// Modern 2-bar grand piano "Start Rhythm" intro (32 steps @ 16th-note resolution)
// Bar 0: Gleaming Dm9 -> Fmaj7 chords & melody | Bar 1: Bbmaj7 -> A7 build -> stop-time hit -> DROP!
// ---------------------------------------------------------------------------
const INTRO_PIANO = {
  // Bar 0: Clean modern solo piano hook
  0:  { chord: [50, 57, 60], note: 77, dur: 3.4, accent: true },
  2:  { note: 81, dur: 2.2 },
  4:  { note: 79, dur: 2.4 },
  6:  { chord: [62, 65], note: 77, dur: 2.2 },
  8:  { chord: [53, 57, 60], note: 76, dur: 3.2, accent: true },
  10: { note: 77, dur: 2.2 },
  12: { note: 79, dur: 2.4 },
  14: { chord: [60, 65], note: 81, dur: 2.4 },
  // Bar 1: Ascending emotional lift + build -> stop-time accent -> cheeky 2-note pickup!
  16: { chord: [46, 53, 58, 62], note: 86, dur: 3.6, accent: true },
  18: { note: 84, dur: 2.0 },
  20: { chord: [55, 58, 62], note: 82, dur: 2.6 },
  22: { note: 81, dur: 2.0 },
  24: { chord: [45, 52, 57, 61], note: 79, dur: 3.2, accent: true },
  26: { note: 81, dur: 2.0 },
  28: { chord: [61, 64, 67, 73, 76], note: 85, dur: 1.5, accent: true },
  30: { note: 73, dur: 1.2 },
  31: { note: 76, dur: 1.1, accent: true }
};

// ---------------------------------------------------------------------------
// Original "Bazaari Bounce" 8-bar A/B groove (128 steps @ 16th-note resolution)
// Key: D minor / Dorian with A7 turnaround — catchy, melodic, Lahore energy
// ---------------------------------------------------------------------------
const DAGGA_PATTERN = [
  1.0, 0, 0, 0.72,  0, 0, 0.88, 0,  0.95, 0, 0, 0.65,  0, 0, 0.92, 0
];
const TILLI_PATTERN = [
  0, 0, 0.75, 0,  1.0, 0, 0, 0.82,  0, 0.65, 0, 0,  1.0, 0, 0.72, 0.55
];
const GHUNGROO_PATTERN = [
  0, 0.4, 0.9, 0.35,  0, 0.45, 0.85, 0.4,  0, 0.4, 0.95, 0.35,  0, 0.5, 0.9, 0.6
];

// 8-bar Chord Progression (Verse: Dm7 -> Fmaj7 -> Bbmaj7 -> A7 | Chorus: Dm9 -> Gm7 -> Bbmaj7 -> A7)
const CHORD_PROG = [
  [50, 53, 57, 60], // Bar 0: Dm7
  [53, 57, 60, 64], // Bar 1: Fmaj7
  [58, 62, 65, 69], // Bar 2: Bbmaj7
  [57, 61, 64, 67], // Bar 3: A7
  [50, 53, 57, 64], // Bar 4: Dm9
  [55, 58, 62, 65], // Bar 5: Gm7
  [58, 62, 65, 69], // Bar 6: Bbmaj7
  [57, 61, 64, 67]  // Bar 7: A7
];

// Syncopated melodic bassline matching the 8-bar harmony (128 steps)
const BASS_PATTERN = [
  // Bar 0: Dm7
  38, 0, 0, 38,  0, 0, 50, 0,  38, 0, 41, 0,  43, 0, 45, 0,
  // Bar 1: Fmaj7
  41, 0, 0, 41,  0, 0, 53, 0,  41, 0, 43, 0,  45, 0, 43, 0,
  // Bar 2: Bbmaj7
  46, 0, 0, 46,  0, 0, 58, 0,  46, 0, 48, 0,  43, 0, 45, 0,
  // Bar 3: A7 turnaround
  45, 0, 0, 45,  0, 0, 57, 0,  49, 0, 45, 0,  43, 0, 41, 40,
  // Bar 4: Dm9 drive
  38, 0, 50, 0,  38, 0, 45, 0,  38, 0, 50, 0,  41, 0, 43, 0,
  // Bar 5: Gm7 bounce
  43, 0, 55, 0,  43, 0, 50, 0,  43, 0, 46, 0,  48, 0, 50, 0,
  // Bar 6: Bbmaj7 lift
  46, 0, 58, 0,  46, 0, 53, 0,  46, 0, 48, 0,  50, 0, 53, 0,
  // Bar 7: A7 push back to top
  45, 0, 57, 0,  45, 0, 52, 0,  49, 0, 45, 0,  43, 41, 40, 38
];
const BASS_LEN = [
  2.2, 0, 0, 1.4,  0, 0, 1.2, 0,  1.8, 0, 1.4, 0,  1.4, 0, 1.4, 0,
  2.2, 0, 0, 1.4,  0, 0, 1.2, 0,  1.8, 0, 1.4, 0,  1.4, 0, 1.4, 0,
  2.2, 0, 0, 1.4,  0, 0, 1.2, 0,  1.8, 0, 1.4, 0,  1.4, 0, 1.4, 0,
  2.2, 0, 0, 1.4,  0, 0, 1.2, 0,  1.6, 0, 1.4, 0,  1.4, 0, 1.0, 1.0,
  1.8, 0, 1.2, 0,  1.8, 0, 1.2, 0,  1.8, 0, 1.2, 0,  1.4, 0, 1.4, 0,
  1.8, 0, 1.2, 0,  1.8, 0, 1.2, 0,  1.8, 0, 1.4, 0,  1.4, 0, 1.4, 0,
  1.8, 0, 1.2, 0,  1.8, 0, 1.2, 0,  1.8, 0, 1.4, 0,  1.4, 0, 1.4, 0,
  1.8, 0, 1.2, 0,  1.8, 0, 1.2, 0,  1.6, 0, 1.2, 0,  1.0, 1.0, 1.0, 1.0
];

// Interlocking Punjabi tumbi rhythmic ostinato (128 steps — fills spaces between drum hits!)
const TUMBI_RIFF = [
  // Bar 0: Dm7 bouncy rhythmic figure
  62, 0, 62, 65,  0, 62, 69, 0,  62, 65, 0, 62,  69, 0, 65, 0,
  // Bar 1: Fmaj7 dance
  65, 0, 65, 69,  0, 65, 72, 0,  65, 69, 0, 65,  69, 0, 64, 0,
  // Bar 2: Bbmaj7 swing
  58, 0, 62, 65,  0, 62, 69, 0,  65, 62, 0, 65,  69, 0, 65, 0,
  // Bar 3: A7 spicy rhythmic call back to D
  61, 0, 64, 67,  0, 64, 69, 0,  64, 61, 0, 64,  67, 64, 61, 0,
  // Bar 4: Dm9 higher energy chorus riff
  62, 69, 0, 65,  62, 0, 69, 72,  0, 69, 65, 0,  69, 0, 64, 0,
  // Bar 5: Gm7 bounce
  67, 0, 62, 65,  67, 0, 70, 67,  0, 65, 62, 0,  65, 0, 67, 0,
  // Bar 6: Bbmaj7 soar
  65, 70, 0, 69,  65, 0, 70, 74,  0, 70, 69, 0,  70, 0, 69, 0,
  // Bar 7: A7 electrifying turnaround riff
  64, 69, 0, 67,  64, 0, 69, 73,  0, 69, 67, 64,  69, 67, 64, 61
];

// Shimmering 16th-note melodic arpeggio following the exact chords (128 steps)
const ARP_PATTERN = [
  62, 65, 69, 72,  69, 65, 62, 69,  65, 69, 72, 69,  65, 62, 69, 65,
  65, 69, 72, 76,  72, 69, 65, 72,  69, 72, 76, 72,  69, 65, 72, 69,
  70, 74, 77, 81,  77, 74, 70, 77,  74, 77, 81, 77,  74, 70, 77, 74,
  69, 73, 76, 79,  76, 73, 69, 76,  73, 76, 79, 76,  73, 69, 76, 73,
  62, 65, 69, 76,  74, 69, 65, 62,  65, 69, 74, 76,  74, 69, 65, 62,
  67, 70, 74, 77,  74, 70, 67, 74,  70, 74, 77, 74,  70, 67, 74, 70,
  70, 74, 77, 81,  77, 74, 70, 77,  74, 77, 81, 77,  74, 70, 81, 77,
  69, 73, 76, 79,  76, 73, 69, 73,  76, 79, 81, 79,  76, 73, 76, 73
];

// Catchy original singing lead melody (Section A: bouncy hook | Section B: soaring chorus!)
const LEAD_PATTERN = [
  // Bar 0 (A): catchy Dm leaping call
  74, 0, 77, 0,  79, 0, 77, 74,  0, 72, 74, 0,  79, 0, 77, 0,
  // Bar 1 (A): playful Fmaj answer
  81, 0, 79, 0,  77, 0, 74, 0,   72, 0, 74, 77, 79, 0, 0, 0,
  // Bar 2 (A): Bbmaj high lift
  82, 0, 81, 0,  79, 0, 77, 79,  0, 81, 82, 0,  84, 0, 81, 0,
  // Bar 3 (A): cheeky A7 turnaround back to D
  81, 0, 79, 0,  76, 0, 73, 0,   74, 0, 76, 77, 79, 77, 74, 0,
  // Bar 4 (B - Chorus): soaring rhythmic phrase!
  86, 0, 84, 0,  81, 0, 79, 81,  0, 77, 79, 81, 86, 0, 84, 0,
  // Bar 5 (B - Chorus): joyous Gm groove answer
  82, 0, 81, 0,  79, 0, 77, 0,   74, 0, 77, 79, 82, 0, 79, 0,
  // Bar 6 (B - Chorus): peak anthem climb!
  84, 0, 82, 0,  81, 0, 79, 81,  0, 82, 84, 0,  86, 0, 84, 0,
  // Bar 7 (B - Chorus): triumphant turnaround cascade to D
  85, 0, 81, 0,  79, 0, 76, 0,   73, 0, 76, 79, 81, 79, 76, 0
];
const LEAD_LEN = [
  2.0, 0, 2.0, 0,  2.2, 0, 1.4, 1.4,  0, 1.4, 2.0, 0,  2.2, 0, 2.0, 0,
  2.2, 0, 2.0, 0,  2.2, 0, 2.0, 0,    2.0, 0, 1.4, 1.4, 3.0, 0, 0, 0,
  2.2, 0, 2.0, 0,  2.2, 0, 1.4, 1.4,  0, 1.4, 2.0, 0,  2.2, 0, 2.0, 0,
  2.2, 0, 2.0, 0,  2.2, 0, 2.2, 0,    2.0, 0, 1.4, 1.4, 1.4, 1.4, 2.0, 0,
  2.2, 0, 2.0, 0,  2.2, 0, 1.4, 1.4,  0, 1.4, 1.4, 1.4, 2.4, 0, 2.0, 0,
  2.2, 0, 2.0, 0,  2.2, 0, 2.0, 0,    2.0, 0, 1.4, 1.4, 2.2, 0, 2.0, 0,
  2.2, 0, 2.0, 0,  2.2, 0, 1.4, 1.4,  0, 1.4, 2.0, 0,  2.4, 0, 2.0, 0,
  2.2, 0, 2.0, 0,  2.2, 0, 2.2, 0,    2.0, 0, 1.4, 1.4, 1.4, 1.4, 2.0, 0
];
// Diatonic harmony interval (in semitones) on key chorus/high-speed accents
const LEAD_HARM = [
  -9, 0, 0, 0,   -5, 0, 0, 0,    0, 0, 0, 0,    -5, 0, 0, 0,
  -9, 0, 0, 0,   -5, 0, 0, 0,    0, 0, 0, 0,    -5, 0, 0, 0,
  -8, 0, 0, 0,   -5, 0, 0, 0,    0, 0, 0, 0,    -5, 0, 0, 0,
  -8, 0, 0, 0,   -3, 0, 0, 0,    0, 0, 0, 0,    -5, 0, 0, 0,
  -9, 0, -7, 0,  -5, 0, 0, 0,    0, 0, 0, 0,    -9, 0, -7, 0,
  -8, 0, -5, 0,  -5, 0, 0, 0,    0, 0, 0, 0,    -8, 0, -5, 0,
  -7, 0, -5, 0,  -5, 0, 0, 0,    0, 0, 0, 0,    -9, 0, -7, 0,
  -9, 0, -5, 0,  -5, 0, -3, 0,   0, 0, 0, 0,    -5, 0, 0, 0
];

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
  powerup: (c, b, t) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(c, b, t + i * 0.05, { type: 'triangle', f0: f, f1: f * 1.04, dur: 0.18, gain: 0.18 })
    );
  },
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
  rewardUnlock: (c, b, t) => {
    tone(c, b, t, { type: 'triangle', f0: 740, f1: 1108.73, dur: 0.2, gain: 0.17 });
    tone(c, b, t + 0.11, { type: 'sine', f0: 1108.73, f1: 1479.98, dur: 0.26, gain: 0.16 });
  }
};

export const SFX_NAMES = Object.keys(SFX);
