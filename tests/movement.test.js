import test from 'node:test';
import assert from 'node:assert/strict';
import { Runner, laneStep } from '../src/game/Runner.js';
import { ACTIONS } from '../src/input/InputManager.js';
import { CONFIG } from '../src/core/Config.js';

const bus = { emit() {} };
const track = { segments: [], crossings: () => [], activeCapsules: [], activePowerups: [] };

function jump(fps) {
  const r = new Runner(bus);
  const queue = [ACTIONS.JUMP];
  const input = { heldJump: true, push() {}, take: (f) => (queue.length && f(queue[0]) ? queue.shift() : null) };
  let apex = 0;
  let t = 0;
  do { r.update(1 / fps, input, track); t += 1 / fps; apex = Math.max(apex, r.y); } while (!r.grounded && t < 2);
  return { apex, t };
}

test('a jump reaches the same height and lasts as long at 30, 60 and 120 fps', () => {
  const { jumpVelocity: v, gravity: g } = CONFIG.move;
  for (const fps of [30, 60, 120]) {
    const { apex, t } = jump(fps);
    assert.ok(Math.abs(apex - (v * v) / (2 * -g)) < 0.05, `${fps} fps apex ${apex}`);
    assert.ok(Math.abs(t - (2 * v) / -g) <= 1 / fps + 1e-6, `${fps} fps airtime ${t}`);
  }
});

test('a lane change leaves the old lane no later than the validator assumes and always settles', () => {
  const width = 2.3;
  for (const fps of [30, 60, 120]) {
    let left = width;
    let t = 0;
    let half = null;
    while (left > 0 && t < 1) {
      left = Math.max(0, left - laneStep(left, 1 / fps));
      t += 1 / fps;
      if (half === null && left <= width / 2) half = t;
    }
    assert.ok(half <= CONFIG.move.laneChangeTime / 2 + 1 / fps, `${fps} fps half way at ${half}`);
    assert.ok(t <= 0.16, `${fps} fps settled at ${t}`);
  }
});

test('speed eases back after a stumble and into a boost instead of snapping', () => {
  const power = { boost: false };
  const r = new Runner(bus, power);
  const input = { heldJump: false, push() {}, take: () => null };
  const steady = r.update(1 / 60, input, track);
  r.stumbleT = 0.8;
  let last = r.update(1 / 60, input, track);
  assert.ok(last < steady * 0.6, 'a stumble still costs speed');
  for (let i = 0; i < 150; i++) {
    if (i === 90) power.boost = true;
    const v = r.update(1 / 60, input, track);
    assert.ok(Math.abs(v - last) < 2, `jumped ${v - last} m/s in one frame`);
    last = v;
  }
  assert.ok(last > steady + CONFIG.powerups.boostSpeedBonus * 0.95, 'and the boost arrives in full');
});
