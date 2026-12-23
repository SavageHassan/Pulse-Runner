import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trailAt } from '../src/game/Trail.js';

test('a follower on the trail moves evenly, and turns the short way round', () => {
  const trail = Array.from({ length: 30 }, (_, i) => ({ x: 0, z: i * 0.4, yaw: 0, dist: i * 0.4 }));
  for (let d = 0.05; d < 11; d += 0.13) assert.ok(Math.abs(trailAt(trail, d).z - d) < 1e-9);
  assert.equal(trailAt(trail, -1), null);
  assert.equal(trailAt([], 1), null);
  assert.equal(trailAt(trail, 99).z, 29 * 0.4);
  const mid = trailAt([{ x: 0, z: 0, yaw: 3.1, dist: 0 }, { x: 0, z: 1, yaw: -3.1, dist: 1 }], 0.5).yaw;
  assert.ok(Math.abs(Math.cos(mid) + 1) < 1e-3);
});
