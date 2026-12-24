import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkEntry, createScores, weekOf } from '../server/scores.js';

const id = (c) => c.repeat(32);
const DAY = 86400000;

test('the table ranks players, guards names and ids, and starts each week clean', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'scores-')), 's.json');
  let clock = Date.UTC(2026, 11, 23);
  const server = createServer(createScores(file, () => clock));
  await new Promise((r) => server.listen(0, r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const post = async (b, method = 'POST') => { const r = await fetch(url, { method, body: JSON.stringify(b) }); return [r.status, await r.json()]; };
  const get = async (q, me) => (await fetch(url + q, { headers: me ? { 'x-player': me } : {} })).json();
  try {
    assert.deepEqual(await post({ id: id('a'), name: 'Ali', score: 500, distance: 400 }), [200, { week: 1, all: 1 }]);
    assert.deepEqual(await post({ id: id('b'), name: 'Zara', score: 900, distance: 600, career: true }), [200, { week: null, all: 1 }]);
    assert.equal((await post({ id: id('c'), name: 'zARA', score: 1, distance: 1 }))[0], 409);
    assert.equal((await post({ id: id('a'), name: 'Ali', score: 100, distance: 90 }))[1].all, 2, 'a worse run changes nothing');
    const all = await get('?period=all', id('a'));
    assert.deepEqual(all.rows.map((r) => [r.rank, r.name, r.score, r.me]), [[1, 'Zara', 900, false], [2, 'Ali', 500, true]]);
    assert.ok(!JSON.stringify(all).includes(id('a').slice(0, 8)), 'ids stay secret');
    assert.equal((await get('?period=day')).players, 0, 'only daily runs count for the day');
    assert.equal((await post({ id: id('b'), name: 'Zara', score: 300, distance: 200, daily: true }))[1].day, 1);
    clock += DAY;
    assert.equal((await get('?period=day')).players, 0);
    clock += 6 * DAY;
    assert.equal((await get('?period=week')).players, 0);
    assert.equal((await get('?period=all')).players, 2);
    await post({ id: id('a') }, 'DELETE');
    assert.equal((await get('?period=all')).players, 1);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).length, 1, 'kept on disk');
  } finally { server.close(); }
});

test('entries that cannot be real are refused', () => {
  const ok = { id: id('a'), name: ' Ustad  Ji ', score: 100, distance: 50 };
  assert.equal(checkEntry(ok).name, 'Ustad Ji');
  assert.equal(checkEntry({ ...ok, name: 'علی' }).name, 'علی');
  for (const bad of [{ name: 'x' }, { name: '<b>hi</b>' }, { score: 1e9 }, { score: 1.5 }, { score: NaN }, { distance: -1 }, { id: 'a' }]) assert.equal(typeof checkEntry({ ...ok, ...bad }), 'string', JSON.stringify(bad));
  assert.equal(weekOf(Date.UTC(2026, 11, 21)), weekOf(Date.UTC(2026, 11, 27, 23)));
  assert.notEqual(weekOf(Date.UTC(2026, 11, 20)), weekOf(Date.UTC(2026, 11, 21)));
});
