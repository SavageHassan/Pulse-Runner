import { LANE_X, ROW_SPACING, CONFIG } from '../core/Config.js';
import { ACTIONS } from '../input/InputManager.js';
import { cellRequirement } from '../game/segments.js';

/**
 * QA soak-test driver. Enabled with ?autopilot (optionally &minutes=10).
 *
 * It plays the game through the real input queue — no private hooks into the
 * runner — so a soak run exercises input buffering, collision, generation,
 * pooling, the ghost and the results flow exactly as a player would. It reports
 * distance, crash causes, frame pacing, heap growth and pool sizes, which is
 * what the performance and long-run rows of the test matrix need.
 */
export class Autopilot {
  constructor(game, { minutes = 5 } = {}) {
    this.game = game;
    this.untilMs = performance.now() + minutes * 60000;
    this.report = {
      runs: 0, crashes: {}, bestDistance: 0, totalDistance: 0, stumbles: 0,
      capsules: 0, frames: 0, worstFrameMs: 0, slowFrames: 0,
      startHeap: heap(), peakPools: 0, errors: 0,
      powerups: 0, dashesFired: 0, closestSurge: Infinity, caughtBySurge: 0,
      // Keep the actual messages: an error count with no text has shown up in
      // three soaks running and the console buffer had already rolled over by
      // the time it was read.
      errorMessages: []
    };
    // Samples live here, not on the report: `finish()` used to delete them off
    // the report while the hooked tick was still pushing to them, which threw
    // every frame afterwards.
    this.samples = [];
    this.lastAction = 0;
    this._hook();
  }

  _hook() {
    const game = this.game;
    const origTick = game.tick.bind(game);
    game.tick = () => {
      if (this.done) { origTick(); return; }
      const t0 = performance.now();
      try {
        origTick();
      } catch (err) {
        this._noteError('tick', err);
        throw err;
      }
      const ms = performance.now() - t0;
      this.report.frames++;
      if (ms > this.report.worstFrameMs) this.report.worstFrameMs = ms;
      if (ms > 1000 / 30) this.report.slowFrames++;
      // Keep the raw samples so the report can quote percentiles rather than
      // only a worst case, which a single GC pause can dominate.
      if (this.samples.length < 40000) this.samples.push(ms);
      try { this.step(); } catch (err) { this._noteError('step', err); console.warn('[autopilot]', err); }
    };
  }

  _noteError(where, err) {
    this.report.errors++;
    if (this.report.errorMessages.length < 10) {
      this.report.errorMessages.push(`${where}: ${err?.message || err} @ ${(err?.stack || '').split('\n')[1]?.trim() || '?'}`);
    }
  }

  step() {
    const g = this.game;
    if (performance.now() > this.untilMs) { this.finish(); return; }

    // The game pauses itself whenever the window loses focus. An unattended
    // soak in a background tab would otherwise stop at the first blur, so the
    // driver resumes — this is also what makes an automated screenshot of a
    // live run possible at all.
    if (g.state === 'pause') { g.resume(); return; }

    if (g.state === 'home' || g.state === 'results' || g.state === 'tutorial' || g.state === 'story') {
      if (g.state === 'results') this._collect();
      g.profile.tutorialDone = true;
      g.startRun();
      return;
    }
    if (g.state !== 'run' || !g.runner.alive) return;

    const r = g.runner;

    // Spend a banked Dash the way the design intends: when the Reclaimer is
    // genuinely close. Without this the soak would never exercise the boost
    // path, the smash-through collision branch, or the Dash HUD.
    // Fire when genuinely threatened, or when banked to the cap so a pickup
    // is not wasted. The second condition also guarantees a soak exercises the
    // boost and smash-through paths even when the bot is never cornered.
    const threat = g.chaser?.state.threat ?? 0;
    if (g.power?.dashReady && (threat > 0.35 || g.power.dash >= 2)) {
      g.input.push(ACTIONS.DASH, 'autopilot');
    }
    const now = performance.now();
    // Look one reaction-window ahead and pick the safest lane.
    const horizon = Math.max(ROW_SPACING, r.speed * 0.55);
    const nextZ = r.z + horizon;
    const need = [0, 1, 2].map((l) => g.track.requirementAt(nextZ, l));
    const nextRowZ = Math.ceil(nextZ / ROW_SPACING) * ROW_SPACING;

    let lane = r.targetLane;

    // Detour for a power-up when the lane it sits in is safe at the horizon.
    // Without this the bot only ever walks the solver's capsule line, so
    // pickups, the Dash and the smash-through collision branch were never
    // reached in a soak.
    const pu = g.track.activePowerups.find((p) => !p.taken && p.z > r.z + 2 && p.z < r.z + horizon * 3);
    if (pu && need[pu.lane] !== 'blocked' && g.track.requirementAt(pu.z, pu.lane) === 'free') {
      lane = pu.lane;
    }

    if (need[lane] === 'blocked') {
      const alt = [lane - 1, lane + 1, lane - 2, lane + 2]
        .filter((l) => l >= 0 && l <= 2)
        .find((l) => need[l] !== 'blocked');
      if (alt != null) lane = alt;
    } else if (need[lane] !== 'free') {
      // prefer a free lane when one is adjacent, otherwise handle the action
      const free = [lane - 1, lane + 1].filter((l) => l >= 0 && l <= 2).find((l) => need[l] === 'free');
      if (free != null && Math.random() < 0.5) lane = free;
    }
    const block = g.flankState?.block;
    if (block && block.lane === lane && block.z > r.z && block.z - r.z < r.speed * 0.9) lane = block.out;
    if (lane !== r.targetLane && now - this.lastAction > 60) {
      g.input.push(lane < r.targetLane ? ACTIONS.RIGHT : ACTIONS.LEFT, 'autopilot');
      this.lastAction = now;
      return;
    }

    const req = g.track.requirementAt(nextZ, r.targetLane);
    const dist = nextRowZ - r.z;
    if (req === 'air' && r.grounded && dist < r.speed * 0.42) g.input.push(ACTIONS.JUMP, 'autopilot');
    else if (req === 'slide' && !r.sliding && dist < r.speed * 0.30) g.input.push(ACTIONS.SLIDE, 'autopilot');
  }

  _collect() {
    const r = this.game.runner;
    this.report.runs++;
    this.report.totalDistance += r.z;
    this.report.bestDistance = Math.max(this.report.bestDistance, r.z);
    this.report.stumbles += r.stats.stumbles;
    this.report.capsules += r.stats.capsules;
    const k = r.crashKind || 'ended';
    this.report.crashes[k] = (this.report.crashes[k] || 0) + 1;
    if (k === 'surge') this.report.caughtBySurge++;
    this.report.powerups += this.game.power?.collected || 0;
    this.report.dashesFired += this.game.power?.dashesFired || 0;
    this.report.closestSurge = Math.min(this.report.closestSurge, this.game.chaser?.closest ?? Infinity);
    const pools = this.game.track.poolStats;
    const total = Object.values(pools).reduce((a, p) => a + p.created, 0);
    this.report.peakPools = Math.max(this.report.peakPools, total);
  }

  finish() {
    if (this.done) return;
    this.done = true;
    const rep = this.report;
    rep.endHeap = heap();
    rep.heapGrowthMB = rep.startHeap && rep.endHeap ? +((rep.endHeap - rep.startHeap) / 1048576).toFixed(1) : null;
    rep.avgDistance = rep.runs ? Math.round(rep.totalDistance / rep.runs) : 0;
    const sorted = this.samples.slice().sort((a, b) => a - b);
    const pct = (p) => (sorted.length ? +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(2) : 0);
    rep.frameMsMedian = pct(0.5);
    rep.frameMsP95 = pct(0.95);
    rep.frameMsP99 = pct(0.99);
    rep.slowFramePct = rep.frames ? +(100 * rep.slowFrames / rep.frames).toFixed(2) : 0;
    if (!Number.isFinite(rep.closestSurge)) rep.closestSurge = null;
    rep.generator = { ...this.game.generator.stats };
    rep.pools = Object.fromEntries(Object.entries(this.game.track.poolStats).map(([k, v]) => [k, v.created]));
    rep.quality = this.game.qualityName();
    globalThis.__autopilotReport = rep;
    console.log('[autopilot] soak complete', JSON.stringify(rep, null, 2));
  }
}

function heap() { return performance.memory?.usedJSHeapSize || 0; }
