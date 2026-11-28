import { CONFIG } from '../core/Config.js';
import { GHOST_VERSION, validateGhost } from '../core/SaveStore.js';
import { log } from '../core/Log.js';

/**
 * "The City Remembers": records a run and replays the personal best as a
 * translucent, non-colliding courier.
 *
 * The recording is normalised (time, Z, X, Y, action state) and sampled at a
 * fixed rate, so playback is deterministic enough to race a personal best
 * regardless of the device frame rate. The ghost is purely presentational: it
 * is never consulted for collision, score or generation, so corrupt, truncated
 * or old-version ghost data can only ever mean "no ghost this run".
 */
export class GhostRecorder {
  constructor() { this.reset(); }
  reset(seed = 0) {
    this.samples = [];
    this.acc = 0;
    this.hz = CONFIG.ghost.sampleHz;
    this.seed = seed;
    this.full = false;
  }
  update(dt, runner) {
    if (this.full) return;
    this.acc += dt;
    const step = 1 / this.hz;
    // Sample on a fixed clock so a 120 Hz and a 30 Hz device record the same data.
    while (this.acc >= step) {
      this.acc -= step;
      this.samples.push(runner.sample());
      if (this.samples.length >= CONFIG.ghost.maxSamples) {
        this.full = true;
        log.info('ghost recording reached its cap; continuing run without further samples');
        break;
      }
    }
  }
  build({ score, distance, capsules }) {
    return {
      version: GHOST_VERSION,
      hz: this.hz,
      seed: this.seed,
      recordedAt: Date.now(),
      score: Math.round(score),
      distance: Math.round(distance),
      capsules: capsules | 0,
      samples: this.samples
    };
  }
}

export class GhostPlayer {
  constructor(data) {
    this.data = null;
    this.valid = false;
    this.reason = null;
    this.load(data);
  }
  load(data) {
    if (!data) { this.valid = false; this.reason = 'none'; return false; }
    const err = validateGhost(data);
    if (err) { this.valid = false; this.reason = err; this.data = null; log.warn('ghost rejected at load:', err); return false; }
    this.data = data;
    this.valid = true;
    this.reason = null;
    this.duration = data.samples[data.samples.length - 1][0];
    return true;
  }
  /** Interpolated state at run time `t`, or null when the ghost has finished. */
  at(t) {
    if (!this.valid) return null;
    const s = this.data.samples;
    if (t <= s[0][0]) return frame(s[0], s[0], 0);
    if (t >= this.duration) return null;
    // Samples are time-ordered; walk from a cached index for O(1) amortised cost.
    let i = this._i || 0;
    if (s[i][0] > t) i = 0;
    while (i < s.length - 2 && s[i + 1][0] < t) i++;
    this._i = i;
    const a = s[i], b = s[i + 1];
    const span = b[0] - a[0];
    const k = span > 0 ? (t - a[0]) / span : 0;
    return frame(a, b, k);
  }
  reset() { this._i = 0; }
}

function frame(a, b, k) {
  const lerp = (x, y) => x + (y - x) * k;
  return {
    z: lerp(a[1], b[1]),
    x: lerp(a[2], b[2]),
    y: lerp(a[3], b[3]),
    state: k < 0.5 ? a[4] : b[4]
  };
}

export const GHOST_MODES = { RUN: 0, AIR: 1, SLIDE: 2, STUMBLE: 3 };
export function ghostModeName(s) {
  return s === 1 ? 'air' : s === 2 ? 'slide' : s === 3 ? 'stumble' : 'run';
}
