import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultProfile } from '../src/core/SaveStore.js';
import { MAX_MULTIPLIER, bankMissions, missionSet, missionView, multiplierOf } from '../src/game/Missions.js';
import { lettersLeft, newHunt, takeLetter } from '../src/game/WordHunt.js';
import { TRAP, trapPace, trapPath } from '../src/world/KiteTrap.js';

test('three finished missions raise the multiplier by one, up to the cap', () => {
  const p = defaultProfile();
  let first = null;
  for (let n = 0; n < MAX_MULTIPLIER - 1; n++) {
    const set = missionSet(n);
    assert.equal(new Set(set.map((m) => `${m.field}${m.total}`)).size, 3);
    for (const m of set) assert.ok(m.target >= 1 && Number.isInteger(m.target) && !m.text.includes('{'), m.text);
    first ??= set;
    assert.equal(multiplierOf(p), n + 1);
    assert.equal(bankMissions(p, Object.fromEntries(set.map((m) => [m.field, m.target]))), true);
    assert.deepEqual(p.missions, [0, 0, 0]);
  }
  assert.equal(multiplierOf(p), MAX_MULTIPLIER);
  assert.deepEqual(missionView(p), []);
  assert.equal(bankMissions(p, { distance: 1e9 }), false);
});

test('totals add up over runs, single-run missions keep the best try', () => {
  const p = defaultProfile(), [far, coins, blocks] = missionSet(0);
  assert.deepEqual([far.total, coins.total, blocks.total], [false, false, true]);
  bankMissions(p, { [far.field]: far.target - 100, [blocks.field]: 1 });
  bankMissions(p, { [far.field]: 50, [blocks.field]: 1 });
  assert.deepEqual(missionView(p).map((m) => m.have), [far.target - 100, 0, 2]);
});

test('every word can be spelled, doubled letters included, and the next one differs', () => {
  let last = '';
  for (let i = 0; i < 300; i++) {
    const h = newHunt(last);
    assert.notEqual(h.word, last);
    assert.equal(takeLetter(h, '?'), false);
    for (const c of [...h.word].reverse()) assert.equal(takeLetter(h, c), true, `${h.word} ${c}`);
    assert.equal(lettersLeft(h).length, 0);
    last = h.word;
  }
});

test('the caught officer starts where he stood, clears the runner and leaves upwards', () => {
  const from = { ahead: 40, side: 2.3, out: 1 }, start = trapPath(0, from);
  assert.ok(Math.abs(start.ahead - 40) < 0.01 && Math.abs(start.side - 2.3) < 0.01 && start.up === 0);
  for (let t = 0; t <= TRAP.end; t += 0.05) assert.ok(trapPath(t, from).ahead > 7 && trapPace(t) > 0.4 && trapPace(t) <= 1);
  assert.ok(trapPath(TRAP.end, from).up > 25);
});
