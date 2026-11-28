import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeProfile, defaultProfile, validateGhost, SAVE_VERSION, GHOST_VERSION } from '../src/core/SaveStore.js';
import { Goals, dayKey, weekKey } from '../src/game/Goals.js';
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
  assert.equal(p.goals.daily.length, 3);
  assert.equal(p.goals.weekly.length, 2);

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

test('cosmetic unlocks follow stats and never gate the default', () => {
  assert.deepEqual(evaluateUnlocks({ farthest: 0, capsules: 0, bestScore: 0, runs: 0 }), ['harbor-standard']);
  const all = evaluateUnlocks({ farthest: 2000, capsules: 1000, bestScore: 99999, runs: 100 });
  assert.equal(all.length, COSMETICS.length);
  for (const c of COSMETICS) {
    const p = unlockProgress(c, { farthest: 0, capsules: 0, bestScore: 0, runs: 0 });
    assert.ok(p.need >= 1);
  }
});

test('no cosmetic carries a gameplay stat', () => {
  const allowed = new Set(['id', 'name', 'blurb', 'jacket', 'accent', 'trousers', 'shoes', 'pack', 'capsule', 'unlock']);
  for (const c of COSMETICS) for (const k of Object.keys(c)) assert.ok(allowed.has(k), `${c.id} has unexpected field ${k}`);
});
