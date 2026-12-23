import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultProfile } from '../src/core/SaveStore.js';
import { MAX_MULTIPLIER, MISSIONS, bankMissions, finishMission, missionView, multiplierOf, takeDone } from '../src/game/Missions.js';
import { WORDS, lettersLeft, newHunt, takeLetter } from '../src/game/WordHunt.js';
import { TRAP, trapPace, trapPath } from '../src/world/KiteTrap.js';

test('200 different missions, and the next one is there as soon as one is done', () => {
  const p = defaultProfile(), seen = new Set(), from = [];
  let last = 1;
  for (let d = 0; d < MISSIONS; d++) {
    const row = d % 3, view = missionView(p, {}, from);
    assert.equal(new Set(view.map((m) => m.field)).size, 3);
    const m = view[row];
    assert.ok(m.target >= 2 && Number.isInteger(m.target) && !m.text.includes('{') && !seen.has(m.text), m.text);
    seen.add(m.text);
    const { next, raised } = finishMission(p, row);
    assert.equal(missionView(p, {}, from)[row].text, next);
    assert.equal(raised, multiplierOf(p) > last);
    last = multiplierOf(p);
  }
  assert.equal(last, MAX_MULTIPLIER);
  finishMission(p, 0);
  assert.equal(multiplierOf(p), MAX_MULTIPLIER);
  assert.equal(missionView(p).length, 3);
});

test('a mission handed out mid-run counts from then, and a clean run cannot reach back', () => {
  const p = defaultProfile(), from = [];
  const run = (o) => ({ distance: 0, score: 0, cleanDistance: 0, cleanStart: 0, ...o });
  assert.equal(takeDone(p, run({ distance: 950, score: 8000, cleanDistance: 950 }), from).length, 1);
  assert.equal(takeDone(p, run({ distance: 960, score: 8100, cleanDistance: 960 }), from).length, 0);
  assert.equal(missionView(p, run({ distance: 960, score: 8100 }), from)[0].have, 100);
  p.missions[0] = { n: 2, have: 0 };
  assert.equal(missionView(p, run({ distance: 1200, cleanDistance: 1200 }), from)[0].have, 250);
  assert.equal(missionView(p, run({ distance: 1200, cleanStart: 1150, cleanDistance: 1150 }), from)[0].have, 50);
});

test('totals add up over runs, single-run missions keep the best try', () => {
  const p = defaultProfile(), far = missionView(p)[0];
  bankMissions(p, { distance: far.target - 100, blocks: 1 });
  bankMissions(p, { distance: 50, blocks: 1 });
  assert.deepEqual(missionView(p).map((m) => m.have), [far.target - 100, 0, 2]);
});

test('every word can be spelled, doubled letters included, and the next one differs', () => {
  let last = '';
  assert.ok(new Set(WORDS).size === WORDS.length && WORDS.every((w) => /^[A-Z]{3,8}$/.test(w)));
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
