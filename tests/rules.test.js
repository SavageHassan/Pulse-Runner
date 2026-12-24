import test from 'node:test';
import assert from 'node:assert/strict';
import { DIVE, FALL_TIME, STANCES, beatPace, divesNow, findBlock, BLOCK, meetOfficer, officerFall } from '../src/game/RoadBlock.js';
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
  const profile = { goals: { dailyKey: null, weeklyKey: null, daily: [], weekly: [] }, stats: { missions: 0 } };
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

test('each stance is beaten by its own move, and by a lane change', () => {
  const at = (o) => meetOfficer({ stance: 'tall', inLane: true, sliding: false, y: 0, ...o });
  assert.equal(at({ sliding: true }), 'slide');
  assert.equal(at({ y: 1.4 }), 'caught');
  assert.equal(at({ stance: 'low', y: 1.4 }), 'jump');
  assert.equal(at({ stance: 'low', sliding: true }), 'caught');
  for (const stance of STANCES) {
    assert.equal(at({ stance }), 'caught');
    assert.equal(at({ stance, safe: true }), 'dodge');
    assert.equal(at({ stance, inLane: false }), 'dodge');
    assert.equal(at({ stance, smashing: true }), 'smash');
    assert.equal(at({ stance, flying: true }), null);
  }
});

test('a beaten officer starts on his feet and never sinks into the road', () => {
  for (const kind of ['slide', 'jump', 'late', 'smash']) {
    const first = officerFall(kind, 0);
    assert.ok(Math.abs(first.up - 0.8) < 0.01 && Math.abs(first.pitch) < 0.01, kind);
    for (let t = 0; t <= FALL_TIME; t += 0.05) assert.ok(officerFall(kind, t).up > 0.14 && beatPace(t) > 0.3 && beatPace(t) <= 1, `${kind} ${t}`);
  }
});

test('a diving officer lands flat as the runner goes by, just short of their lane', () => {
  assert.ok(divesNow(8, 8, 20) && divesNow(12, 6, 20));
  assert.ok(!divesNow(undefined, 5, 20) && !divesNow(20, 5, 20), 'they moved away in good time');
  assert.ok(!divesNow(12, 12, 20) && !divesNow(1, 1, 20), 'too soon, or no time left to get clear');
  for (let t = 0; t <= FALL_TIME; t += 1 / 60) { const f = officerFall('late', t); assert.ok(f.side + 0.95 * Math.sin(f.pitch) * Math.sin(f.turn) < 2, `${t}`); }
  const down = officerFall('late', DIVE);
  assert.ok(down.up < 0.25 && down.pitch > 1.4 && down.side > 0.85);
});
