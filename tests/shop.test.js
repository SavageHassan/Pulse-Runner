import test from 'node:test';
import assert from 'node:assert/strict';
import { SaveStore, defaultProfile, sanitizeProfile } from '../src/core/SaveStore.js';
import { BOOSTS, BOXES, KITES, GIFTS, boostPrice, buyBoost, buySkip, dealOf, genieGift, openBox, openChest, pick } from '../src/game/Shop.js';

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

test('a caught chest opens once, always holds something, and waits in the save', () => {
  const p = sanitizeProfile(JSON.parse(JSON.stringify({ ...rich(0), chests: 500 })));
  assert.equal(p.chests, 99);
  for (let i = 0; i < 99; i++) {
    const worth = () => p.coins + p.revives + Object.values(p.bag).reduce((a, b) => a + b), before = worth();
    assert.ok(openChest(p, () => (i * 0.6180339) % 1).text);
    assert.ok(worth() > before);
  }
  const empty = JSON.stringify(p);
  assert.equal(openChest(p), null);
  assert.equal(JSON.stringify(p), empty);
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

test('the genie can bring every gift, but never a power-up that is no use now', () => {
  const got = (adds) => new Set(Array.from({ length: 500 }, (_, i) => genieGift(adds, () => i / 500)));
  assert.equal(got(() => true).size, GIFTS.length);
  assert.ok([...got(() => false)].every((g) => !g.power));
});

test('a new player owns no boosts, and an old save keeps only what was more than the gift', () => {
  assert.ok(Object.values(defaultProfile().bag).every((n) => n === 0));
  const kept = new Map([['runback.profile', JSON.stringify({ version: 3, coins: 70, bag: { ride: 2, score: 1, head: 4, shield: 0, trap: 2 } })]]);
  const store = new SaveStore();
  store.backend = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const p = store.load();
  assert.deepEqual([p.bag, p.coins], [{ ride: 0, score: 0, head: 4, shield: 0, trap: 2 }, 70]);
});
