import test from 'node:test';
import assert from 'node:assert/strict';
import { hillY, offRoad, rollHills, seedHills } from '../src/world/Hills.js';

test('the road starts flat, then rolls up and down without a kink, a step or a blind crest', () => {
  for (const seed of [1, 4242, 0xfedcba98]) {
    seedHills(seed);
    let lowest = 0, highest = 0;
    for (let d = 0; d < 4000; d += 2) {
      rollHills(d);
      if (d < 60) assert.equal(hillY(d), 0);
      const here = hillY(d), far = hillY(d + 200);
      lowest = Math.min(lowest, here); highest = Math.max(highest, here);
      assert.ok(Math.abs(hillY(d + 1) - here) < 0.17, `too steep at ${d}`);
      rollHills(d + 2);
      assert.ok(Math.abs(hillY(d + 200) - far) < 1e-3, `the road ahead moved at ${d}`);
      // Can you see a knee-high crate 55 m away from behind the runner?
      const eye = hillY(d - 6) + 4, crate = hillY(d + 55) + 0.9;
      for (let k = 1; k < 20; k++) assert.ok(eye + (crate - eye) * k / 20 > hillY(d - 6 + 61 * k / 20) - 0.05, `blind crest at ${d}`);
    }
    assert.ok(lowest < -3 && highest > 3);
  }
});

test('hills follow the road when the scene is moved back to the origin', () => {
  seedHills(7);
  rollHills(500); const before = hillY(520);
  rollHills(500, 90); assert.ok(Math.abs(hillY(110) - before) < 1e-3);
  assert.equal(offRoad(() => hillY(110)), 0);
  assert.ok(Math.abs(hillY(110) - before) < 1e-3);
});
