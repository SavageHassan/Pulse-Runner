import test from 'node:test';
import assert from 'node:assert/strict';
import { muscle, sculpt } from '../src/world/Sculpt.js';

test('a sculpted body is one closed skin, facing out and fully weighted', () => {
  const g = sculpt({
    muscles: [muscle('Hips', [0, 0, 0], 0.4, [0, 1, 0], 0.3, { k: 0.2 }), muscle('Head', [0, 1, 0], 0.3, [0, 1.6, 0.4], 0.2, { k: 0.2 }), muscle('Head', [0.3, 1.6, 0.4], 0.1, undefined, undefined, { cut: true })],
    cell: 0.06, falloff: 0.2, bones: ['Hips', 'Head'], paint: () => [1, 1, 1, 0]
  });
  const P = g.attributes.position, N = g.attributes.normal, W = g.attributes.skinWeight, edges = new Map();
  for (let i = 0; i < g.index.count; i += 3) for (let j = 0; j < 3; j++) {
    const a = g.index.getX(i + j), b = g.index.getX(i + ((j + 1) % 3)), k = `${a}_${b}`;
    assert.ok(!edges.has(k), 'consistent winding');
    edges.set(k, `${b}_${a}`);
  }
  for (const back of edges.values()) assert.ok(edges.has(back), 'no holes');
  let out = 0;
  for (let i = 0; i < P.count; i++) {
    assert.ok(Math.abs(W.getX(i) + W.getY(i) + W.getZ(i) + W.getW(i) - 1) < 1e-5);
    if (P.getY(i) < -0.2) out += N.getY(i) < 0 ? 1 : -1;
  }
  assert.ok(out > 10, 'normals point outwards');
});
