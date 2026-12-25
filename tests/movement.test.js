import test from 'node:test';
import assert from 'node:assert/strict';
import { Runner, laneStep } from '../src/game/Runner.js';
import { ACTIONS } from '../src/input/InputManager.js';
import { CONFIG, LANE_X } from '../src/core/Config.js';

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

/** Run at a car in the middle lane, swiping left when it is `gap` metres off. */
function swerve(gap, fps, from = 1) {
  const car = { kind: 'blocker', lane: 1, z: 40, obj: { userData: { halfLength: 2, clearHeight: 1.4 } } }, queue = [], seen = [];
  const street = { ...track, crossings: (a, b) => (b >= car.z - 2 && a <= car.z + 2 ? [car] : []) };
  const input = { heldJump: false, push() {}, take: (f) => (queue.length && f(queue[0]) ? queue.shift() : null) };
  const r = new Runner({ emit: (n, e) => { if (n === 'nearMiss' || n === 'stumble' || n === 'crash') seen.push(n); } });
  if (from !== 1) { r.lane = r.targetLane = from; r.x = LANE_X[from]; }
  let inside = 0, sent = false;
  while (r.z < 50 && r.alive) {
    if (!sent && car.z - 2 - r.z <= gap) { queue.push(from === 1 ? ACTIONS.LEFT : ACTIONS.RIGHT); sent = true; }
    r.update(1 / fps, input, street);
    if (Math.abs(r.z - car.z) < 1.5 && Math.abs(r.x) < 0.9) inside++;
  }
  return { seen, inside, x: r.x };
}

test('swerving out at the last moment is one near miss at any frame rate; early or after a hit is none', () => {
  for (const fps of [30, 60, 120]) {
    for (const gap of [1.5, 3, 4.5]) assert.deepEqual(swerve(gap, fps).seen, ['nearMiss'], `${fps} fps, ${gap} m`);
    assert.deepEqual(swerve(20, fps).seen, [], 'well clear of it');
  }
});

test('a late swerve never pulls the runner back through the car, and its side is solid', () => {
  for (const fps of [30, 60, 120]) {
    const late = swerve(0.6, fps);
    assert.ok(late.x > 2, `${fps} fps ends in the clear lane, not at ${late.x}`);
    const into = swerve(-1, fps, 2);
    assert.deepEqual(into.seen, ['stumble']);
    assert.equal(into.inside, 0, `${fps} fps: went through the door`);
    assert.ok(into.x > 2, 'back in the lane it came from');
  }
});

test('the flying carpet lifts off instead of jumping up, and settles at its height', () => {
  for (const fps of [30, 60, 120]) {
    const r = new Runner(bus), input = { take: () => null, push() {} };
    r.power = { jetpack: true };
    r.update(1 / fps, input, track);
    assert.ok(r.y < 0.7, `${fps} fps first frame ${r.y}`);
    for (let i = 0; i < fps * 2; i++) { r.update(1 / fps, input, track); assert.ok(r.y < 13, `${fps} fps overshoots to ${r.y}`); }
    assert.ok(Math.abs(r.y - 12.6) < 0.05, `${fps} fps settles at ${r.y}`);
  }
});
