import test from 'node:test';
import assert from 'node:assert/strict';
import { findBlock, BLOCK } from '../src/game/RoadBlock.js';
import { Goals } from '../src/game/Goals.js';
import { Runner } from '../src/game/Runner.js';
import { Rng } from '../src/core/Rng.js';

test('a road block always leaves a clear lane beside it', () => {
  const rng = new Rng(7);
  let found = 0;
  for (let n = 0; n < 400; n++) {
    const cells = Array.from({ length: 14 }, () => ({ lane: Math.floor(rng.next() * 3), z: 20 + rng.next() * 60 }));
    const crossings = (a, b) => cells.filter((c) => c.z >= a && c.z <= b);
    const lane = n % 3, b = findBlock(crossings, 0, lane);
    if (!b) continue;
    found++;
    const near = new Set(crossings(b.z - BLOCK.clear, b.z + BLOCK.clear).map((c) => c.lane));
    assert.ok(!near.has(b.lane) && !near.has(b.out) && Math.abs(b.out - b.lane) === 1);
    assert.ok(b.z >= BLOCK.near, 'seen in time');
  }
  assert.ok(found > 50);
});

test('goals from an old build that cannot be finished are replaced, and no two count the same thing', () => {
  const profile = { goals: { dailyKey: null, weeklyKey: null, daily: [], weekly: [] }, stats: { sets: 0 } };
  const g = new Goals(profile);
  for (const set of [profile.goals.daily, profile.goals.weekly]) assert.equal(new Set(set.map((x) => x.field)).size, set.length);
  profile.goals.daily[0] = { ...profile.goals.daily[0], defId: 'risk', field: 'riskForks' };
  g.refresh();
  assert.ok(profile.goals.daily.every((x) => x.field !== 'riskForks'));
});

test('jumping over and sliding under count as dodges, once each', () => {
  const r = Object.create(Runner.prototype);
  Object.assign(r, { alive: true, time: 1, stats: { dodges: 0, over: 0, under: 0 }, bus: { emit() {} } });
  const low = {}, sign = {}, hit = { _hit: true };
  r._dodge(low, 'over'); r._dodge(low, 'over'); r._dodge(sign, 'under'); r._dodge(hit, 'over'); r._dodge({});
  assert.deepEqual(r.stats, { dodges: 3, over: 1, under: 1 });
});
