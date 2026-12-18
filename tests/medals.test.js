import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MEDAL_TIERS,
  computeRunXp,
  computeTotalXp,
  getMedalProgress,
  getBadgeStatuses
} from '../src/game/Medals.js';

test('medal tiers are ordered ascending by minXp', () => {
  for (let i = 1; i < MEDAL_TIERS.length; i++) {
    assert.ok(MEDAL_TIERS[i].minXp > MEDAL_TIERS[i - 1].minXp);
  }
});

test('computeRunXp scales with distance, score, coins, and missions', () => {
  const base = computeRunXp({ score: 0, distance: 0, capsules: 0, goalsCompleted: 0 });
  const big = computeRunXp({ score: 1600, distance: 500, capsules: 40, goalsCompleted: 1 });
  assert.equal(base, 35);
  assert.ok(big > base + 200);
});

test('getMedalProgress resolves Bronze through Max Legend accurately', () => {
  const bronze = getMedalProgress(100);
  assert.equal(bronze.tier.id, 'bronze');
  assert.equal(bronze.next.id, 'silver');
  assert.ok(bronze.pct > 0 && bronze.pct < 100);

  const gold = getMedalProgress(1800);
  assert.equal(gold.tier.id, 'gold');
  assert.equal(gold.pct, 0);

  const max = getMedalProgress(25000);
  assert.equal(max.tier.id, 'legend');
  assert.equal(max.isMax, true);
  assert.equal(max.pct, 100);
});

test('getBadgeStatuses assigns Bronze, Silver, Gold, Diamond levels properly', () => {
  const stats = {
    bestDistance: 1000,   // >= 900 -> Silver (2)
    totalCapsules: 1500,  // >= 1500 -> Diamond (4)
    bestScore: 500,       // < 1000 -> Locked (0)
    runs: 3,              // >= 3 -> Bronze (1)
    goalsDone: 20         // >= 20 -> Gold (3)
  };
  const totalXp = computeTotalXp(stats);
  assert.ok(totalXp > 0);
  const byId = Object.fromEntries(getBadgeStatuses(stats).map((b) => [b.id, b]));
  assert.equal(byId.distance.level, 2);
  assert.equal(byId.coins.level, 4);
  assert.equal(byId.score.level, 0);
  assert.equal(byId.runs.level, 1);
  assert.equal(byId.missions.level, 3);
});
