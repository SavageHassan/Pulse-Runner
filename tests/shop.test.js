import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultProfile, sanitizeProfile } from '../src/core/SaveStore.js';
import { BOOSTS, BOXES, KITES, boostPrice, buyBoost, buySkip, dealOf, openBox, pick } from '../src/game/Shop.js';

const rich = (coins = 1e5) => Object.assign(defaultProfile(), { coins });

test('buying a boost takes the coins once, and never without enough of them', () => {
  const p = rich(), had = p.bag.shield, day = new Date(2026, 0, 1);
  p.dealDay = '2026-01-01';
  assert.ok(buyBoost(p, 'shield', 5, day));
  assert.equal(p.bag.shield, had + 5);
  assert.equal(p.coins, 1e5 - 4 * BOOSTS.shield.price);
  p.coins = 10;
  const before = JSON.stringify(p);
  assert.equal(buyBoost(p, 'shield', 1, day), false);
  assert.equal(pick(p, 'kites', 'sona'), false);
  assert.equal(openBox(p, 'truck'), null);
  assert.equal(buySkip(p), null);
  assert.equal(buyBoost(p, 'shield', -3, day), false);
  assert.equal(JSON.stringify(p), before);
});

test('the daily deal works once a day', () => {
  const p = rich(), day = new Date(2026, 4, 4), id = dealOf(p, day);
  assert.ok(boostPrice(p, id, 1, day) < BOOSTS[id].price);
  buyBoost(p, id, 1, day);
  assert.equal(dealOf(p, day), null);
  assert.equal(boostPrice(p, id, 1, day), BOOSTS[id].price);
  assert.ok(dealOf(p, new Date(2026, 4, 5)));
});

test('a kite is paid for once and can be changed freely after', () => {
  const p = rich(KITES.rani.price);
  assert.ok(pick(p, 'kites', 'rani') && pick(p, 'kites', 'shahi') && pick(p, 'kites', 'rani'));
  assert.equal(p.coins, 0);
  assert.equal(p.kites.selected, 'rani');
});

test('box odds add up, and coins from boxes cost more than they give', () => {
  for (const [kind, box] of Object.entries(BOXES)) {
    assert.equal(box.prizes.reduce((s, x) => s + x.odds, 0), 100);
    const p = rich(1e7);
    p.kites.owned = Object.keys(KITES);
    for (let i = 0; i < 4000; i++) assert.ok(openBox(p, kind, () => ((i * 0.6180339) % 1)).text);
    assert.ok(p.coins < 1e7, kind);
  }
});

test('a skip finishes a mission, and the fifth raises the multiplier', () => {
  const p = rich();
  assert.deepEqual([1, 2, 3, 4, 5].map(() => buySkip(p).raised), [false, false, false, false, true]);
  assert.equal(p.stats.missions, 5);
});

test('shop items survive saving, and a damaged save is repaired', () => {
  const p = rich();
  pick(p, 'kites', 'raat'); buyBoost(p, 'ride', 5); pick(p, 'paints', 'gulabi'); pick(p, 'horns', 'truck');
  p.daily = { day: 20800, best: 512 };
  const back = sanitizeProfile(JSON.parse(JSON.stringify(p)));
  assert.deepEqual([back.bag, back.kites, back.rides, back.dealDay], [p.bag, p.kites, p.rides, p.dealDay]);
  assert.deepEqual([back.paints, back.horns, back.daily], [p.paints, p.horns, p.daily]);
  const bad = sanitizeProfile({ ...p, bag: { ride: -4, head: 'x' }, kites: { owned: ['nope', 'rani'], selected: 'sona' }, rides: null });
  assert.equal(bad.bag.ride, 0);
  assert.deepEqual(bad.kites, { owned: ['shahi', 'rani'], selected: 'shahi' });
  assert.deepEqual(bad.rides, { owned: ['cycle'], selected: 'cycle' });
});
