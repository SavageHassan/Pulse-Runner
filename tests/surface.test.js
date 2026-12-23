import test from 'node:test';
import assert from 'node:assert/strict';
import { tileNoise } from '../src/world/SurfaceDetail.js';

test('surface noise wraps without a seam and stays in range', () => {
  for (const period of [4, 9, 64]) {
    for (let i = 0; i < 40; i++) {
      const v = i / 40;
      assert.ok(Math.abs(tileNoise(0, v, period, 3) - tileNoise(1, v, period, 3)) < 1e-9);
      assert.ok(Math.abs(tileNoise(v, 0, period, 3) - tileNoise(v, 1, period, 3)) < 1e-9);
      const n = tileNoise(v, v * 0.7, period, 3);
      assert.ok(n >= 0 && n <= 1);
    }
  }
});
