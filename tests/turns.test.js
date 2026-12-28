import test from 'node:test';
import assert from 'node:assert/strict';
import { SEGMENT_LENGTH as S } from '../src/core/Config.js';
import { pieceAt } from '../src/game/SetPieces.js';
import { Generator } from '../src/game/Generator.js';
import { bend, isJunction, swing, turnRadius, CENTRE, RADIUS } from '../src/game/turns.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);

test('a turn is one smooth curve from the old road onto the new one, in every lane, both ways', () => {
  for (const dir of [1, -1]) for (const x of [-2.3, 0, 2.3]) for (const r of [RADIUS, 3.5]) {
    const turn = { z: 100, r, dir };
    // Where the runner was on the old road, before the city swung round
    const was = { x, z: -r };
    swing(was, 0, 0, dir);
    const on = bend(100 - r, x, turn), off = bend(100 + r, x, turn);
    near(on.x, was.x); near(on.z, was.z); near(on.yaw, -dir * Math.PI / 2);
    near(off.x, x); near(off.z, r); near(off.yaw, 0);
    for (let z = 100 - r - 5; z < 100 + r + 5; z += 0.05) {
      const a = bend(z, x, turn), b = bend(z + 0.05, x, turn);
      assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 0.09, 'no jumps');
    }
  }
});

test('a swipe counts close to the corner only, and never past it', () => {
  assert.equal(turnRadius(0, 48, 20), 0);
  assert.equal(turnRadius(48, 48, 20), RADIUS);
  assert.equal(turnRadius(48 + CENTRE - 5, 48, 20), 5);
  assert.equal(turnRadius(48 + CENTRE - 2, 48, 20), 0);
  assert.equal(turnRadius(48 + CENTRE + 10, 48, 20), 0);
});

test('junctions keep clear of the set pieces, and nothing stands where the swipe is made', () => {
  const gen = new Generator(5);
  let count = 0;
  for (let i = 0; i < 90; i++) {
    const rows = gen.next({ distance: i * S, speed: 24 }).rows;
    if (isJunction((i + 1) * S)) assert.deepEqual(rows.slice(-2), ['...', '...']);
    if (!isJunction(i * S)) continue;
    count++;
    assert.ok(rows.every((r) => r === '...'));
    for (const d of [-1, 0, 1, 2]) assert.equal(pieceAt((i + d) * S), null);
  }
  assert.ok(count >= 8);
});
