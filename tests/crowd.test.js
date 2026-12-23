import test from 'node:test';
import assert from 'node:assert/strict';
import { crowdMood } from '../src/world/LahoreCrowd.js';

test('bystanders ignore a distant runner, jump clear of a close one and gasp at a fall', () => {
  const at = (o) => crowdMood({ dz: 10, gap: 6, temper: 0.9, shock: false, ...o });
  assert.equal(at({ dz: 40 }), 'calm');
  assert.equal(at({ dz: -20 }), 'calm');
  assert.equal(at({}), 'watch');
  assert.equal(at({ dz: 5, gap: 2.5 }), 'startle');
  assert.equal(at({ temper: 0.1 }), 'cheer');
  assert.equal(at({ dz: 3, temper: 0.5 }), 'point');
  assert.equal(at({ dz: 5, gap: 2.5, shock: true }), 'gasp');
});
