import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultProfile, sanitizeProfile } from '../src/core/SaveStore.js';
import { PAINTS, pick } from '../src/game/Shop.js';
import { STREETS, countStreet, streetOf } from '../src/game/Streets.js';
import { LAHORE_NODES } from '../src/world/LahoreMap.js';
import { fetchModel } from '../src/world/loadModel.js';

test('every street special is on real roads, one each, and has a paint that cannot be bought', () => {
  const roads = Object.values(STREETS).flatMap((s) => s.roads);
  assert.equal(new Set(roads).size, roads.length);
  for (const r of roads) assert.ok(LAHORE_NODES[r], r);
  for (const id of Object.keys(STREETS)) {
    const p = Object.assign(defaultProfile(), { coins: 1e6 });
    assert.equal(pick(p, 'paints', id), false);
    assert.equal(p.coins, 1e6);
    assert.ok(PAINTS[id].body);
  }
  assert.equal(streetOf('mall')[0], 'challan');
  assert.equal(streetOf('minar'), null);
});

test('the fifth challan wins its paint once, and the count is kept in the save', () => {
  const p = defaultProfile(), won = Array.from({ length: 7 }, () => countStreet(p, 'challan'));
  assert.deepEqual(won, [false, false, false, false, true, false, false]);
  assert.ok(pick(p, 'paints', 'challan'));
  const back = sanitizeProfile(JSON.parse(JSON.stringify(p)));
  assert.equal(back.streets.challan, 7);
  assert.equal(back.paints.selected, 'challan');
  assert.equal(sanitizeProfile({ streets: { challan: 'x', food: -4 } }).streets.food, 0);
});

test('a model that fails to download is asked for again, and only a missing one is given up', async (t) => {
  const answers = [() => { throw new TypeError('offline'); }, () => new Response('', { status: 503 }), () => new Response(new Uint8Array([1, 2, 3]))];
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => answers[n++]());
  assert.equal((await fetchModel('a.glb', { wait: 1 })).byteLength, 3);
  assert.equal(n, 3);
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  assert.equal(await fetchModel('b.glb', { wait: 1 }), null);
});
