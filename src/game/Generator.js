import { CONFIG, SEGMENT_LENGTH, beatForDistance, bandForDistance } from '../core/Config.js';
import { Rng } from '../core/Rng.js';
import { TEMPLATES, RISK_TEMPLATES, FALLBACK_TEMPLATE } from './segments.js';
import { pieceRows } from './SetPieces.js';
import { clearCarWalls } from './carWalls.js';
import { isJunction } from './turns.js';
import { validateTemplate, validateSeam } from './validator.js';

/**
 * Seeded segment director.
 *
 * Chooses authored templates by district beat + difficulty band, schedules
 * forks, honours the player's fork choice, and validates both the template and
 * the seam with the previous segment at the speed the player will actually be
 * travelling. Anything that fails validation is dropped and the next candidate
 * is tried; if nothing passes, the known-safe fallback is used. The player can
 * therefore never meet an impossible pattern, even if authored data is wrong.
 */
export class Generator {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.reset(seed);
  }

  reset(seed = this.seed) {
    this.seed = seed >>> 0;
    this.rng = new Rng(this.seed);
    this.index = 0;
    this.prevRows = null;
    this.prevId = null;
    this.riskRemaining = 0;
    this.pendingForkChoice = null;
    this.recentIds = [];
    this.taught = new Set();
    this.stats = { generated: 0, rejectedTemplate: 0, rejectedSeam: 0, fallbacks: 0, forks: 0, risk: 0, safe: 0 };
  }

  /** Called by the game when the runner crosses a fork decision line. */
  chooseRoute(kind) {
    this.pendingForkChoice = kind === 'risk' ? 'risk' : 'safe';
    if (kind === 'risk') { this.riskRemaining = CONFIG.track.riskRouteSegments; this.stats.risk++; }
    else { this.riskRemaining = 0; this.stats.safe++; }
  }

  /** True when the segment about to be produced is a fork decision segment. */
  isForkIndex(i) {
    const every = Math.max(2, CONFIG.track.forkEverySegments);
    return i > 1 && i % every === 0;
  }

  /**
   * Produce the next segment description.
   * @param {{distance:number, speed:number}} ctx
   */
  next(ctx) {
    const distance = Math.max(0, ctx.distance || 0);
    const speed = Math.min(CONFIG.run.maxSpeed, Math.max(CONFIG.run.startSpeed, ctx.speed || CONFIG.run.startSpeed));
    const beat = beatForDistance(distance);
    const band = bandForDistance(distance, beat);
    const isFork = this.isForkIndex(this.index);
    const risk = this.riskRemaining > 0;

    let chosen = null;
    let reason = null;

    if (isFork) this.stats.forks++;
    // A set piece brings its own street
    const pool = pieceRows(distance)?.map((t) => ({ ...t })) || this.candidates(beat, band, risk);
    // Try up to 10 weighted draws with seeded 3-lane permutation and occasional
    // traffic thinning so cars arrive in random solo/staggered waves as well as convoys.
    for (let attempt = 0; attempt < 10 && !chosen; attempt++) {
      if (pool.length === 0) break;
      const pick = this.rng.weighted(pool);
      const perm = [0, 1, 2];
      for (let i = perm.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng.next() * (i + 1));
        const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
      }
      let rows = pick.rows.map((row) => row[perm[0]] + row[perm[1]] + row[perm[2]]);

      // On standard routes, randomly thin multi-car walls ~52% of the time so
      // players encounter solo cars, staggered pairs, and full convoys unpredictably.
      if (!risk && this.rng.chance(0.52)) {
        const tramCells = [];
        for (let r = 0; r < rows.length; r++) {
          for (let l = 0; l < 3; l++) if (rows[r][l] === 'T') tramCells.push([r, l]);
        }
        if (tramCells.length >= 2) {
          const dropCount = Math.min(tramCells.length - 1, 1 + (this.rng.chance(0.35) ? 1 : 0));
          for (let k = 0; k < dropCount; k++) {
            const idx = Math.floor(this.rng.next() * tramCells.length);
            const [r, l] = tramCells.splice(idx, 1)[0];
            const chars = rows[r].split('');
            chars[l] = this.rng.chance(0.45) ? '*' : '.';
            rows[r] = chars.join('');
          }
        }
      }

      if (!risk && !pieceRows(distance)) {
        // The same pattern met back to front, or with its jumps and slides traded, is a new street
        if (this.rng.chance(0.5)) rows.reverse();
        if (!pick.teaches?.length && this.rng.chance(0.4)) rows = rows.map((r) => r.replace(/[_=]/g, (c) => (c === '_' ? '=' : '_')));
      }
      rows = clearCarWalls(rows, this.prevRows, this.rng);

      const cand = { ...pick, rows };
      const vt = validateTemplate(cand, [speed, Math.min(CONFIG.run.maxSpeed, speed + 3)]);
      if (!vt.ok) { this.stats.rejectedTemplate++; reason = vt.reason; remove(pool, pick); continue; }
      if (this.prevRows) {
        const vs = validateSeam(this.prevRows, cand.rows, speed);
        if (!vs.ok) { this.stats.rejectedSeam++; reason = vs.reason; remove(pool, pick); continue; }
      }
      chosen = cand;
    }
    if (!chosen) { chosen = FALLBACK_TEMPLATE; this.stats.fallbacks++; }
    // A swipe at a corner means "turn", so nobody may need one to dodge there
    const bare = isJunction(distance) ? 0 : isJunction(distance + SEGMENT_LENGTH) ? chosen.rows.length - 2 : Infinity;
    chosen = { ...chosen, rows: chosen.rows.map((row, i) => (i >= bare ? '...' : row)) };

    // A teaching template is only "spent" once; afterwards its ideas may recur
    // in combination templates.
    for (const t of chosen.teaches || []) this.taught.add(t);

    this.recentIds.push(chosen.id);
    if (this.recentIds.length > 6) this.recentIds.shift();
    this.prevRows = chosen.rows;
    this.prevId = chosen.id;
    this.index++;
    this.stats.generated++;
    if (risk && !isFork) this.riskRemaining--;

    return {
      index: this.index - 1,
      template: chosen,
      rows: chosen.rows,
      beat,
      band,
      risk,
      isFork,
      reward: (chosen.reward || 1) * (risk ? CONFIG.run.riskRouteBonus : 1),
      usedFallback: chosen.id === FALLBACK_TEMPLATE.id && !isFork,
      rejectReason: reason
    };
  }

  candidates(beat, band, risk) {
    const source = risk ? RISK_TEMPLATES : TEMPLATES;
    let pool = source.filter((t) => t.beats.includes(beat.id) && t.bands.includes(band));
    // Relax beat first, then band, rather than ever returning nothing.
    if (pool.length === 0) pool = source.filter((t) => t.bands.includes(band));
    if (pool.length === 0) pool = source.filter((t) => t.beats.includes(beat.id));
    if (pool.length === 0) pool = [...source];

    // Teaching order: while an idea is untaught, prefer the template that
    // teaches it and hold back templates that combine untaught ideas.
    const untaught = pool.filter((t) => (t.teaches || []).some((k) => !this.taught.has(k)));
    if (band <= 1 && untaught.length) pool = untaught;

    // Avoid immediate repeats so variety reads as authored, not random.
    const fresh = pool.filter((t) => !this.recentIds.includes(t.id));
    if (fresh.length >= 2) pool = fresh;
    return pool.map((t) => ({ ...t, weight: t.weight ?? 1 }));
  }
}

function remove(arr, item) {
  const i = arr.findIndex((x) => x.id === item.id);
  if (i >= 0) arr.splice(i, 1);
}
