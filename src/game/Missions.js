/**
 * Missions: three are always open, one from each row below. The moment one is
 * done the next takes its place, and every fifth raises the score multiplier
 * for good. The list is MISSIONS long; past that the hardest ones keep coming.
 */
export const MISSIONS = 200;
export const PER_LEVEL = 5;
export const MAX_MULTIPLIER = 1 + MISSIONS / PER_LEVEL;

// `total` adds up over runs; the rest must be done in one run. No field is in two rows,
// so the three open missions never ask for the same thing.
const ROWS = [
  [
    { text: 'Run {v} m in one run', field: 'distance', from: 900, to: 9000 },
    { text: 'Score {v} in one run', field: 'score', from: 5000, to: 1500000 },
    { text: 'Run {v} m without a stumble', field: 'cleanDistance', from: 700, to: 4500 },
    { text: 'Get {v} near misses in one run', field: 'nearMisses', from: 14, to: 80 },
    { text: 'Run {v} m in total', field: 'distance', from: 6000, to: 200000, total: true },
    { text: 'Score {v} in total', field: 'score', from: 40000, to: 9000000, total: true },
    { text: 'Get {v} near misses in total', field: 'nearMisses', from: 60, to: 900, total: true }
  ],
  [
    { text: 'Collect {v} coins in one run', field: 'capsules', from: 130, to: 1000 },
    { text: 'Open {v} truck-art boxes', field: 'mysteryBoxes', from: 5, to: 50, total: true },
    { text: 'Snatch {v} snacks from stalls', field: 'snatches', from: 10, to: 150, total: true },
    { text: 'Find {v} word letters', field: 'letters', from: 12, to: 200, total: true },
    { text: 'Pick up {v} power-ups in one run', field: 'powerups', from: 6, to: 20 },
    { text: 'Collect {v} coins in total', field: 'capsules', from: 1000, to: 40000, total: true },
    { text: 'Spell {v} words', field: 'words', from: 2, to: 30, total: true },
    { text: 'Pick up {v} power-ups in total', field: 'powerups', from: 25, to: 300, total: true }
  ],
  [
    { text: 'Get past {v} police road blocks', field: 'blocks', from: 6, to: 150, total: true },
    { text: 'Jump over {v} obstacles', field: 'jumps', from: 50, to: 900, total: true },
    { text: 'Steal {v} police caps', field: 'caps', from: 2, to: 60, total: true },
    { text: 'Roll under {v} barriers', field: 'rolls', from: 40, to: 700, total: true },
    { text: 'Send {v} officers up with a Kite Trap', field: 'traps', from: 3, to: 50, total: true },
    { text: 'Slide through the legs of {v} officers', field: 'legs', from: 2, to: 60, total: true },
    { text: 'Jump over {v} obstacles in one run', field: 'jumps', from: 20, to: 150 },
    { text: 'Make {v} officers dive and miss', field: 'misses', from: 2, to: 40, total: true },
    { text: 'Roll under {v} barriers in one run', field: 'rolls', from: 15, to: 120 }
  ]
];
const STEPS = MISSIONS / ROWS.length;

const nice = (v) => { const p = v < 20 ? 1 : v < 200 ? 5 : 10 ** (Math.floor(Math.log10(v)) - 1); return Math.round(v / p) * p; };

/** The `n`th mission of a row (both from 0). */
export function missionAt(row, n) {
  const list = ROWS[row], d = list[n % list.length], target = nice(d.from * (d.to / d.from) ** Math.min(1, n / STEPS));
  return { field: d.field, total: !!d.total, target, text: d.text.replace('{v}', target.toLocaleString('en-US')) };
}

export const multiplierOf = (profile) => Math.min(MAX_MULTIPLIER, 1 + Math.floor(profile.stats.missions / PER_LEVEL));

/** What the run has added since `at`, the run's figures when the mission was handed out (nothing: at the start). */
function sofar(field, run, at) {
  if (at && field === 'cleanDistance') return Math.max(0, run.distance - Math.max(run.cleanStart, at.distance));
  return (Number(run[field]) || 0) - (Number(at?.[field]) || 0);
}

/** The three open missions with progress, counting the run in hand. */
export function missionView(profile, run = {}, from = []) {
  return profile.missions.map(({ n, have: saved }, i) => {
    const m = missionAt(i, n), now = sofar(m.field, run, from[i]);
    const have = Math.min(m.target, m.total ? saved + now : Math.max(saved, now));
    return { ...m, have, done: have >= m.target };
  });
}

/** Mark mission `i` done and put the next in its place. */
export function finishMission(profile, i) {
  const before = multiplierOf(profile), { text } = missionAt(i, profile.missions[i].n);
  profile.missions[i] = { n: profile.missions[i].n + 1, have: 0 };
  profile.stats.missions++;
  return { text, next: missionAt(i, profile.missions[i].n).text, raised: multiplierOf(profile) > before };
}

/** Finish whatever the run in hand has met. A replacement counts from now, so it cannot be done on arrival. */
export function takeDone(profile, run, from) {
  const done = [];
  missionView(profile, run, from).forEach((m, i) => {
    if (!m.done) return;
    done.push(finishMission(profile, i));
    from[i] = run;
  });
  return done;
}

/** Keep what a finished run did towards the open missions. */
export function bankMissions(profile, run, from = []) {
  const done = takeDone(profile, run, from);
  missionView(profile, run, from).forEach((m, i) => { profile.missions[i].have = m.have; });
  return done;
}
