import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GhostRecorder, GhostPlayer, ghostModeName } from '../src/game/Ghost.js';
import { CONFIG } from '../src/core/Config.js';

function fakeRunner() {
  return {
    time: 0, z: 0, x: 0, y: 0, grounded: true, sliding: false, stumbleT: 0,
    sample() {
      const state = !this.grounded ? 1 : (this.sliding ? 2 : 0);
      return [Math.round(this.time * 1000) / 1000, Math.round(this.z * 100) / 100, this.x, this.y, state];
    }
  };
}

function record(dt, seconds, speed = 15) {
  const rec = new GhostRecorder();
  rec.reset(1);
  const r = fakeRunner();
  for (let t = 0; t < seconds; t += dt) {
    r.time += dt;
    r.z += speed * dt;
    rec.update(dt, r);
  }
  return rec;
}

test('recording is frame-rate independent', () => {
  const a = record(1 / 120, 10);
  const b = record(1 / 30, 10);
  // same wall-clock run at the same speed -> same sample count and end position
  assert.ok(Math.abs(a.samples.length - b.samples.length) <= 2, `${a.samples.length} vs ${b.samples.length}`);
  const za = a.samples.at(-1)[1], zb = b.samples.at(-1)[1];
  assert.ok(Math.abs(za - zb) < 2, `${za} vs ${zb}`);
  assert.equal(a.hz, CONFIG.ghost.sampleHz);
});

test('recording stops growing at the cap instead of eating memory', () => {
  const rec = new GhostRecorder();
  rec.reset(1);
  const r = fakeRunner();
  for (let i = 0; i < CONFIG.ghost.maxSamples + 500; i++) { r.time += 1 / 20; r.z += 1; rec.update(1 / 20, r); }
  assert.ok(rec.full);
  assert.ok(rec.samples.length <= CONFIG.ghost.maxSamples);
});

test('playback interpolates and ends cleanly', () => {
  const rec = record(1 / 60, 5, 20);
  const data = rec.build({ score: 1234, distance: 100, capsules: 3 });
  const p = new GhostPlayer(data);
  assert.equal(p.valid, true);
  const mid = p.at(2.5);
  assert.ok(mid && mid.z > 30 && mid.z < 70, `unexpected mid z ${mid?.z}`);
  const early = p.at(0);
  assert.ok(early && early.z >= 0);
  assert.equal(p.at(999), null, 'past the end the ghost should disappear, not freeze');
});

test('a corrupt or old ghost degrades to no ghost', () => {
  for (const bad of [null, {}, { version: 1, samples: [] }, { version: 2, hz: 20, score: 0, samples: [[0, 0, 0, 0, 0]] }]) {
    const p = new GhostPlayer(bad);
    assert.equal(p.valid, false);
    assert.equal(p.at(1), null);
    assert.ok(p.reason, 'a rejection should carry a reason for the log');
  }
});

test('seeking backwards and forwards stays consistent', () => {
  const p = new GhostPlayer(record(1 / 60, 6, 18).build({ score: 1, distance: 1, capsules: 0 }));
  const a = p.at(4).z;
  p.at(1);
  const b = p.at(4).z;
  assert.ok(Math.abs(a - b) < 0.01);
});

test('mode names map to the animator states', () => {
  assert.equal(ghostModeName(0), 'run');
  assert.equal(ghostModeName(1), 'air');
  assert.equal(ghostModeName(2), 'slide');
  assert.equal(ghostModeName(3), 'stumble');
});
