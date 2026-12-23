import { Rng } from '../core/Rng.js';
import { multiplierOf } from './Missions.js';

/**
 * Local daily / weekly challenges. Entirely offline: the "day" is the device's
 * local date, the challenge set is derived from that date with a seeded RNG, so
 * no server is needed and the same device shows the same goals all day.
 */
const DEFS = [
  { id: 'distance', verb: 'Run {v} m in a single run', field: 'distance', tiers: [400, 700, 1100, 1600] },
  { id: 'capsules', verb: 'Collect {v} coins in a single run', field: 'capsules', tiers: [50, 100, 180, 300] },
  { id: 'score', verb: 'Score {v} in a single run', field: 'score', tiers: [800, 1800, 3500, 6000] },
  { id: 'block', verb: 'Get past {v} police road blocks', field: 'blocks', tiers: [2, 4, 7, 12], cumulative: true },
  { id: 'nearmiss', verb: 'Earn {v} near misses in a single run', field: 'nearMisses', tiers: [6, 12, 20, 30] },
  { id: 'roll', verb: 'Roll under barriers {v} times', field: 'rolls', tiers: [5, 12, 25, 45], cumulative: true },
  { id: 'jump', verb: 'Jump over obstacles {v} times', field: 'jumps', tiers: [8, 20, 40, 75], cumulative: true },
  { id: 'chest', verb: 'Open {v} Truck-Art Mystery Chests', field: 'mysteryBoxes', tiers: [1, 3, 5, 8], cumulative: true },
  { id: 'coins', verb: 'Collect {v} coins total', field: 'coins', tiers: [250, 600, 1500, 4000], cumulative: true },
  { id: 'noStumble', verb: 'Run {v} m without a single stumble', field: 'cleanDistance', tiers: [250, 450, 700, 1000] },
  { id: 'ghost', verb: 'Finish {v} m ahead of your ghost', field: 'ghostLead', tiers: [50, 120, 220, 350] },
  { id: 'runs', verb: 'Finish {v} runs', field: 'runsDelta', tiers: [3, 5, 8, 12], cumulative: true },
  { id: 'sprint', verb: 'Cover {v} m total across Lahore', field: 'distance', tiers: [1200, 2800, 5000, 9000], cumulative: true },
  { id: 'coinStreak', verb: 'Grab {v} coins in one run', field: 'capsules', tiers: [70, 130, 200, 350] },
  { id: 'vaults', verb: 'Leap over {v} barriers cleanly', field: 'jumps', tiers: [10, 25, 50, 90], cumulative: true },
  { id: 'slides', verb: 'Duck under {v} signs cleanly', field: 'rolls', tiers: [8, 18, 35, 65], cumulative: true },
  { id: 'treasure', verb: 'Claim {v} Mystery Chests for bonus loot', field: 'mysteryBoxes', tiers: [2, 4, 7, 12], cumulative: true }
];

export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Days in a row already claimed; a missed day starts the streak again. */
export function dailyStreak(dr, now = new Date()) {
  const y = new Date(now); y.setDate(y.getDate() - 1);
  return dr?.lastDay === dayKey(now) || dr?.lastDay === dayKey(y) ? dr.streak : 0;
}
export function weekKey(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function makeSet(key, count, tierBias, mult) {
  const rng = new Rng(hash(key));
  const pool = [...DEFS];
  const out = [];
  for (let i = 0; i < count && pool.length; i++) {
    const def = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
    // Two goals counting the same thing would be one goal paid twice
    for (let j = pool.length - 1; j >= 0; j--) if (pool[j].field === def.field) pool.splice(j, 1);
    const tier = Math.min(def.tiers.length - 1, Math.max(0, tierBias + (rng.chance(0.4) ? 1 : 0)));
    const target = def.tiers[tier] * (def.field === 'score' ? mult : 1);
    out.push({
      key: `${def.id}:${target}`,
      defId: def.id,
      field: def.field,
      cumulative: !!def.cumulative,
      text: (target === 1 ? def.verb.replace(/s\b(?=$| for)/, '') : def.verb).replace('{v}', target.toLocaleString()),
      target,
      progress: 0,
      done: false,
      reward: 100 * (tier + 1)
    });
  }
  return out;
}

export class Goals {
  constructor(profile) {
    this.profile = profile;
    this.refresh();
    // Older saves listed claimed goals by text, which blocked the same goal for good
    for (const g of this.all) if (g.done && profile.claimedGoals?.includes(g.key)) g.claimed = true;
    profile.claimedGoals = [];
  }

  /** Rolls new sets when the local day/week changes; preserves progress otherwise. */
  refresh(now = new Date()) {
    const g = this.profile.goals;
    const dk = dayKey(now), wk = weekKey(now);
    // Goals saved by an older build that nothing can complete any more
    const stale = (list) => list.some((x) => !DEFS.some((d) => d.id === x.defId));
    if (g.dailyKey !== dk || !Array.isArray(g.daily) || g.daily.length === 0 || stale(g.daily)) {
      g.dailyKey = dk;
      g.daily = makeSet(`d:${dk}`, 5, 1, multiplierOf(this.profile));
    }
    if (g.weeklyKey !== wk || !Array.isArray(g.weekly) || g.weekly.length === 0 || stale(g.weekly)) {
      g.weeklyKey = wk;
      g.weekly = makeSet(`w:${wk}`, 4, 2, multiplierOf(this.profile));
    }
    return this.all;
  }

  get all() { return [...this.profile.goals.daily, ...this.profile.goals.weekly]; }

  /**
   * Apply a finished run. `runStats` fields map to goal `field` names.
   * Returns the goals newly completed by this run.
   */
  applyRun(runStats) {
    const completed = [];
    for (const goal of this.all) {
      if (goal.done) continue;
      const v = Number(runStats[goal.field]) || 0;
      goal.progress = goal.cumulative ? (goal.progress || 0) + v : Math.max(goal.progress || 0, v);
      if (goal.progress >= goal.target) { goal.done = true; completed.push(goal); }
    }
    return completed;
  }
}
