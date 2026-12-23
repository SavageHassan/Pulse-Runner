/**
 * Mission sets: three at a time. Finish all three and the score multiplier goes
 * up by one for good, and a harder set follows.
 */
export const MAX_MULTIPLIER = 30;

// One mission is drawn from each row. `total` adds up over runs; the rest must be done in one run.
const POOL = [
  [
    { text: 'Run {v} m in one run', field: 'distance', from: 500, to: 5000 },
    { text: 'Score {v} in one run', field: 'score', from: 1500, to: 500000 },
    { text: 'Run {v} m without a stumble', field: 'cleanDistance', from: 300, to: 2500 },
    { text: 'Run {v} m in total', field: 'distance', from: 2000, to: 60000, total: true }
  ],
  [
    { text: 'Collect {v} coins in one run', field: 'capsules', from: 60, to: 600 },
    { text: 'Open {v} truck-art boxes', field: 'mysteryBoxes', from: 2, to: 25, total: true },
    { text: 'Snatch {v} snacks from stalls', field: 'snatches', from: 4, to: 60, total: true },
    { text: 'Find {v} word letters', field: 'letters', from: 5, to: 80, total: true },
    { text: 'Collect {v} coins in total', field: 'capsules', from: 300, to: 12000, total: true }
  ],
  [
    { text: 'Get past {v} police road blocks', field: 'blocks', from: 3, to: 60, total: true },
    { text: 'Jump over {v} obstacles', field: 'jumps', from: 15, to: 300, total: true },
    { text: 'Get {v} near misses in one run', field: 'nearMisses', from: 5, to: 60 },
    { text: 'Send {v} officers up with a Kite Trap', field: 'traps', from: 1, to: 20, total: true },
    { text: 'Roll under {v} barriers', field: 'rolls', from: 12, to: 250, total: true },
    { text: 'Pick up {v} power-ups in one run', field: 'powerups', from: 3, to: 16 },
    { text: 'Spell {v} words', field: 'words', from: 1, to: 12, total: true }
  ]
];

const nice = (v) => { const p = v < 20 ? 1 : v < 200 ? 5 : 10 ** (Math.floor(Math.log10(v)) - 1); return Math.round(v / p) * p; };

/** The three missions of set `n` (0 is the first). */
export function missionSet(n) {
  const k = Math.min(1, n / (MAX_MULTIPLIER - 2));
  return POOL.map((row) => {
    const d = row[n % row.length], target = nice(d.from * (d.to / d.from) ** k);
    return { field: d.field, total: !!d.total, target, text: target === 1 ? d.text.replace('{v}', 'an').replace('officers', 'officer').replace('an words', 'a word') : d.text.replace('{v}', target.toLocaleString('en-US')) };
  });
}

export const multiplierOf = (profile) => Math.min(MAX_MULTIPLIER, 1 + profile.stats.sets);

/** The current set with progress, counting the run in hand. Empty once every set is finished. */
export function missionView(profile, run = {}) {
  if (multiplierOf(profile) >= MAX_MULTIPLIER) return [];
  return missionSet(profile.stats.sets).map((m, i) => {
    const saved = profile.missions[i], now = Number(run[m.field]) || 0;
    const have = Math.min(m.target, m.total ? saved + now : Math.max(saved, now));
    return { ...m, have, done: have >= m.target };
  });
}

/** Bank a finished run. Returns true when it completed the set. */
export function bankMissions(profile, run) {
  const view = missionView(profile, run);
  if (!view.length) return false;
  const all = view.every((m) => m.done);
  profile.missions = all ? [0, 0, 0] : view.map((m) => m.have);
  if (all) profile.stats.sets++;
  return all;
}
