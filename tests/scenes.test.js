import test from 'node:test';
import assert from 'node:assert/strict';
import { HEIST, STALL, TRIP_TIME, arrestAt, arrestBeats, heistCamera, heistCop, heistRunner, tripPose } from '../src/game/Scenes.js';

const flat = (o) => (typeof o === 'number' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(flat) : []);
const DT = 1 / 60;

test('the thief walks and runs through the opening without ever jumping place, and ends on the running line', () => {
  let was = heistRunner(0);
  for (let t = DT; t <= HEIST.end; t += DT) {
    const now = heistRunner(t);
    assert.ok(Math.hypot(now.x - was.x, now.z - was.z) < 0.09, `moved ${Math.hypot(now.x - was.x, now.z - was.z)} m in a frame at ${t}`);
    assert.ok([...flat(now), ...flat(heistCop(t)), ...flat(heistCamera(t))].every(Number.isFinite), `bad number at ${t}`);
    was = now;
  }
  assert.ok(Math.hypot(was.x, was.z) < 1e-6 && was.inHand === 0);
});

test('his hand is on the kite when it comes away, and he only has it from then on', () => {
  const { pose } = heistRunner(HEIST.grab - 0.001);
  assert.ok(pose.L.world && pose.L.k > 0.99);
  assert.ok(Math.hypot(...pose.L.at.map((v, i) => v - STALL.kite[i])) < 0.2);
  assert.equal(heistRunner(HEIST.grab - 0.01).held, false);
  assert.equal(heistRunner(HEIST.grab).held, true);
});

test('a trip starts and finishes in the plain running pose', () => {
  for (const kind of ['barrier', 'sidebump']) for (const t of [0, TRIP_TIME]) {
    const p = tripPose(t, kind, 1);
    assert.ok(Math.abs(p.lean) + Math.abs(p.roll) + p.crouch + p.L.k < 0.05, `${kind} at ${t}`);
  }
});

test('Chacha starts an arrest where he was and never outruns a man, near or far', () => {
  for (const fell of [true, false]) for (const gap of [1.8, 5, 9.2]) {
    const b = arrestBeats(gap, fell);
    assert.equal(arrestAt(0, b).warden.travel, 0);
    assert.ok(Math.abs(arrestAt(b.grab, b).warden.travel - 1) < 1e-9);
    assert.ok(b.grab < b.cuff && b.cuff < b.end && b.end < 4.5);
    let was = 0;
    for (let t = DT; t < b.end; t += DT) {
      const act = arrestAt(t, b);
      assert.ok((act.warden.travel - was) * gap / DT < 14, `${gap} m, ${(act.warden.travel - was) * gap / DT} m/s`);
      assert.ok(flat(act).every(Number.isFinite));
      was = act.warden.travel;
    }
  }
});
