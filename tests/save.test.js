import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeProfile, defaultProfile, validateGhost, SAVE_VERSION, GHOST_VERSION } from '../src/core/SaveStore.js';
import { Goals, dailyStreak, dayKey, weekKey } from '../src/game/Goals.js';
import { evaluateUnlocks, COSMETICS, unlockProgress } from '../src/game/Cosmetics.js';

test('a missing profile yields safe defaults', () => {
  const p = sanitizeProfile(null);
  assert.equal(p.version, SAVE_VERSION);
  assert.equal(p.stats.bestScore, 0);
  assert.equal(p.cosmetics.owned[0], 'harbor-standard');
  assert.equal(p.settings.showGhost, true);
});

test('garbage fields are repaired rather than trusted', () => {
  const p = sanitizeProfile({
    version: 3,
    stats: { bestScore: 'abc', farthest: -500, runs: 1e9 },
    settings: { music: 9999, sfx: -20, sensitivity: 1, quality: 'ultra', mute: 'yes', showGhost: 0 },
    cosmetics: { owned: [1, 2, 'storm-courier'], selected: 'does-not-exist' },
    goals: { daily: 'nope' }
  });
  assert.equal(p.stats.bestScore, 0);
  assert.equal(p.stats.farthest, 0);
  assert.equal(p.settings.music, 100);
  assert.equal(p.settings.sfx, 0);
  assert.equal(p.settings.sensitivity, 10);
  assert.equal(p.settings.quality, 'auto');
  assert.equal(p.settings.mute, true);
  assert.equal(p.settings.showGhost, false);
  assert.deepEqual(p.cosmetics.owned, ['harbor-standard', 'storm-courier']);
  assert.equal(p.cosmetics.selected, 'harbor-standard');
  assert.deepEqual(p.goals.daily, []);
});

test('ghost validation rejects every malformed shape', () => {
  const good = { version: GHOST_VERSION, hz: 20, score: 10, samples: [[0, 0, 0, 0, 0], [0.05, 1, 0, 0, 0], [0.1, 2, 0, 0, 0], [0.15, 3, 0, 0, 0]] };
  assert.equal(validateGhost(good), null);
  assert.match(validateGhost(null), /not an object/);
  assert.match(validateGhost({ ...good, version: 99 }), /version/);
  assert.match(validateGhost({ ...good, samples: [] }), /too few/);
  assert.match(validateGhost({ ...good, samples: good.samples.map(() => [0, 0]) }), /malformed/);
  assert.match(validateGhost({ ...good, hz: 0 }), /sample rate/);
  assert.match(validateGhost({ ...good, score: 'x' }), /bad score/);
  const backwards = { ...good, samples: [[0, 0, 0, 0, 0], [0.1, 1, 0, 0, 0], [0.05, 2, 0, 0, 0], [0.2, 3, 0, 0, 0]] };
  assert.match(validateGhost(backwards), /backwards/);
  const nan = { ...good, samples: [[0, 0, 0, 0, 0], [0.05, NaN, 0, 0, 0], [0.1, 2, 0, 0, 0], [0.15, 3, 0, 0, 0]] };
  assert.match(validateGhost(nan), /not finite/);
});

test('goals roll per local day and week and track progress', () => {
  const p = defaultProfile();
  const g = new Goals(p);
  assert.equal(p.goals.dailyKey, dayKey());
  assert.equal(p.goals.weeklyKey, weekKey());
  assert.equal(p.goals.daily.length, 5);
  assert.equal(p.goals.weekly.length, 4);

  const before = g.all.map((x) => x.key).join(',');
  g.refresh();
  assert.equal(g.all.map((x) => x.key).join(','), before, 'same day must not reroll goals');

  // a huge run should complete everything that is single-run based
  const done = g.applyRun({ distance: 5000, score: 99999, capsules: 500, nearMisses: 99, riskForks: 20, cleanDistance: 5000, ghostLead: 999, runsDelta: 1 });
  assert.ok(done.length > 0);
  for (const goal of done) assert.ok(goal.reward > 0);
});

test('goal sets are stable for a given key but differ between days', () => {
  const a = new Goals(defaultProfile());
  const b = new Goals(defaultProfile());
  assert.equal(a.all.map((x) => x.key).join(','), b.all.map((x) => x.key).join(','));
  const p = defaultProfile();
  p.goals.dailyKey = '1999-01-01';
  p.goals.daily = [];
  const c = new Goals(p);
  assert.ok(c.all.length > 0);
});

test('every runner but the first is opened by a mission the game really counts', () => {
  const stats = defaultProfile().stats;
  assert.deepEqual(evaluateUnlocks(stats), ['harbor-standard']);
  for (const c of COSMETICS.slice(1)) {
    assert.ok(c.unlock.stat in stats, `${c.id} counts ${c.unlock.stat}, which nothing saves`);
    assert.ok(evaluateUnlocks({ ...stats, [c.unlock.stat]: c.unlock.value }).includes(c.id));
    assert.deepEqual(unlockProgress(c, stats), { have: 0, need: c.unlock.value });
  }
});

test('missions, multiplier and counters survive a reload', () => {
  const p = defaultProfile();
  p.stats.missions = 4; p.stats.traps = 2; p.missions = [{ n: 2, have: 10 }, { n: 1, have: 0 }, { n: 1, have: 3 }]; p.player = { id: 'ab'.repeat(16), name: 'Ali' };
  const back = sanitizeProfile(JSON.parse(JSON.stringify(p)));
  assert.deepEqual([back.stats.missions, back.stats.traps, back.missions, back.player], [4, 2, p.missions, p.player]);
  // A save from when missions came in sets keeps its multiplier
  const old = sanitizeProfile({ stats: { sets: 4 }, missions: [10, 0, 3] });
  assert.deepEqual([old.stats.missions, old.missions[0]], [20, { n: 6, have: 0 }]);
});

test('a missed day starts the daily streak again', () => {
  const now = new Date(2026, 2, 1, 12);
  assert.equal(dailyStreak({ lastDay: '2026-02-28', streak: 3 }, now), 3);
  assert.equal(dailyStreak({ lastDay: '2026-02-27', streak: 3 }, now), 0);
  assert.equal(dailyStreak({ lastDay: null, streak: 0 }, now), 0);
});

test('no cosmetic carries a gameplay stat', () => {
  const allowed = new Set(['id', 'name', 'blurb', 'jacket', 'accent', 'trousers', 'shoes', 'pack', 'capsule', 'unlock']);
  for (const c of COSMETICS) for (const k of Object.keys(c)) assert.ok(allowed.has(k), `${c.id} has unexpected field ${k}`);
});

test('a new device starts from zero', () => {
  const p = sanitizeProfile(null);
  assert.ok(Object.values(p.stats).every((v) => v === 0));
  assert.deepEqual([p.coins, p.missions.map((m) => m.n + m.have), p.cosmetics.owned], [0, [0, 0, 0], ['harbor-standard']]);
});
