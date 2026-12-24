import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Generator } from '../src/game/Generator.js';
import { FIRST, EVERY, KINDS, ROOF, deckAt, pieceAt, rivalKites, throwLanes, weatherAt } from '../src/game/SetPieces.js';

test('set pieces come round in turn, and only their own patterns stand in them', () => {
  for (let i = 0; i < 6; i++) assert.equal(pieceAt(FIRST + i * EVERY).kind, KINDS[i % 3]);
  assert.equal(pieceAt(FIRST - 1), null);
  for (const seed of [3, 77, 4242]) for (const speed of [15.5, 25, 34]) {
    const g = new Generator(seed);
    for (let z = 0; z < 6000; z += 48) {
      const seg = g.next({ distance: z, speed }), p = pieceAt(z);
      if (!p) continue;
      assert.equal(seg.usedFallback, false, `${p.kind} at ${z} fell back: ${seg.rejectReason}`);
      assert.match(seg.template.id, { basant: /^basant/, chase: /^chase/, roofs: /^roof/ }[p.kind]);
    }
  }
});

test('the way up and down the roofs has no steps', () => {
  let top = 0;
  for (let z = 0; z < 6000; z += 0.5) {
    assert.ok(Math.abs(deckAt(z + 0.5) - deckAt(z)) < 0.12, `step at ${z}`);
    top = Math.max(top, deckAt(z));
  }
  assert.equal(top, ROOF);
});

test('there is always a lane free of chappals, and kites are one move apart', () => {
  for (let i = 0; i < 300; i++) { const l = throwLanes(i % 12, i % 3); assert.ok(l.length < 3 && l[0] === i % 3 && new Set(l).size === l.length); }
  const kites = rivalKites(pieceAt(FIRST));
  assert.ok(kites.length > 18);
  kites.reduce((a, b) => (assert.ok(Math.abs(a.lane - b.lane) <= 1), b));
});

test('it rains and it hazes over, but never on the first stretch or on Basant', () => {
  const seen = { rain: 0, smog: 0 };
  for (let seed = 1; seed < 40; seed++) for (let z = 0; z < 6000; z += 100) {
    const w = weatherAt(z, seed);
    if (z < 640 || pieceAt(z)?.kind === 'basant') assert.deepEqual(w, { rain: 0, smog: 0 });
    seen.rain += w.rain; seen.smog += w.smog;
  }
  assert.ok(seen.rain > 200 && seen.smog > 150);
});
