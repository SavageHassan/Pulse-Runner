import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Generator } from '../src/game/Generator.js';
import { validateTemplate, validateSeam, SPEED_PROBES } from '../src/game/validator.js';
import { CONFIG } from '../src/core/Config.js';

function run(seed, segments = 200) {
  const g = new Generator(seed);
  let distance = 0;
  let speed = CONFIG.run.startSpeed;
  const out = [];
  let prev = null;
  for (let i = 0; i < segments; i++) {
    const seg = g.next({ distance, speed });
    // The seam the player actually experiences must be solvable.
    if (prev) {
      const v = validateSeam(prev.rows, seg.rows, speed);
      assert.equal(v.ok, true, `seed ${seed} seg ${i}: ${v.reason}`);
    }
    const vt = validateTemplate(seg.template, [speed]);
    assert.equal(vt.ok, true, `seed ${seed} seg ${i}: ${vt.reason}`);
    out.push(seg);
    prev = seg;
    distance += 48;
    speed = Math.min(CONFIG.run.maxSpeed, speed + 48 * CONFIG.run.speedPerDistance);
    // Simulate a player taking the risk side at every other fork.
    if (seg.isFork) g.chooseRoute(i % 4 === 0 ? 'risk' : 'safe');
  }
  return { g, out };
}

test('stress: 40 seeds x 200 segments produce only solvable, validated content', () => {
  for (let s = 1; s <= 40; s++) run(s * 7919, 200);
});

test('the same seed reproduces the same track', () => {
  const a = run(12345, 60).out.map((s) => s.template.id).join(',');
  const b = run(12345, 60).out.map((s) => s.template.id).join(',');
  assert.equal(a, b);
  const c = run(54321, 60).out.map((s) => s.template.id).join(',');
  assert.notEqual(a, c);
});

test('forks appear on schedule and risk routes follow the choice', () => {
  const { g, out } = run(777, 120);
  const forks = out.filter((s) => s.isFork);
  assert.ok(forks.length >= 15, `expected regular forks, got ${forks.length}`);
  assert.ok(g.stats.risk > 0 && g.stats.safe > 0);
  const riskSegs = out.filter((s) => s.risk);
  assert.ok(riskSegs.length > 0, 'risk route never engaged');
  for (const r of riskSegs) assert.ok(r.reward > 1, 'risk segment should pay more');
});

test('fallback is rare in normal operation but always available', () => {
  const { g, out } = run(42, 300);
  const nonForkFallbacks = out.filter((s) => s.usedFallback).length;
  assert.ok(nonForkFallbacks / out.length < 0.1, `fallback used too often: ${nonForkFallbacks}/${out.length}`);
});

test('generation survives a poisoned template pool by falling back', async () => {
  const segs = await import('../src/game/segments.js');
  const backup = segs.TEMPLATES.slice();
  // Replace every normal template with an impossible one.
  segs.TEMPLATES.length = 0;
  segs.TEMPLATES.push({ id: 'poison', beats: ['market'], bands: [0, 1, 2, 3, 4], rows: ['###', '###', '###', '###', '###', '###', '###', '###'], weight: 1 });
  try {
    const g = new Generator(99);
    let bad = 0;
    for (let i = 0; i < 30; i++) {
      const seg = g.next({ distance: i * 48, speed: 15 });
      const v = validateTemplate(seg.template, [15]);
      if (!v.ok) bad++;
    }
    assert.equal(bad, 0, 'a poisoned pool must never reach the player');
    assert.ok(g.stats.fallbacks > 0, 'fallback should have engaged');
  } finally {
    segs.TEMPLATES.length = 0;
    segs.TEMPLATES.push(...backup);
  }
});

test('beat progression walks the Harborline route in order', () => {
  const { out } = run(5, 60);
  const order = [];
  for (const s of out) if (order[order.length - 1] !== s.beat.id) order.push(s.beat.id);
  assert.equal(order[0], 'market');
  assert.ok(order.includes('flooded') && order.includes('viaduct') && order.includes('seawall') && order.includes('surge'));
});

test('probe speeds cover the shipped speed range', () => {
  assert.ok(SPEED_PROBES.includes(CONFIG.run.startSpeed));
  assert.ok(SPEED_PROBES.includes(CONFIG.run.maxSpeed));
});
