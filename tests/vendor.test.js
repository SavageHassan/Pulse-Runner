import test from 'node:test';
import assert from 'node:assert/strict';
import { CHASE, chasePace, vendorMood } from '../src/world/Vendor.js';

test('a stall owner works, warns a runner who comes close, and gives chase only after a theft', () => {
  const at = (o) => vendorMood({ dz: 6, gap: 1.9, since: -1, ...o });
  assert.equal(at({ dz: 30 }), 'work');
  assert.equal(at({}), 'guard');
  assert.equal(at({ gap: 6.5 }), 'glance');
  assert.equal(at({ dz: -10 }), 'work');
  assert.equal(at({ since: 0 }), 'lunge');
  assert.equal(at({ since: 1, dz: -14 }), 'chase');
  assert.equal(at({ since: CHASE.end }), 'beaten');
});

test('the owner never catches the runner', () => {
  let gap = 0;
  for (let t = 0; t < CHASE.end; t += 1 / 60) gap += (1 - chasePace(t)) / 60;
  assert.ok(gap > 0.4 && chasePace(CHASE.end) < 0.3);
});
