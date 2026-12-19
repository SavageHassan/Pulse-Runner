import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveArrestLayout, collectArrestObstacles } from '../src/game/ArrestLayout.js';
import { LANE_X } from '../src/core/Config.js';

function overlapsVehicle(lx, lz, cx, cz, halfW = 1.20, halfLen = 2.15) {
  return Math.abs(lx - cx) < halfW && Math.abs(lz - cz) < halfLen;
}

test('arrest layout pushes runner, warden, and dog completely clear of a crashed car', () => {
  const car = { kind: 'tram', lane: 1, z: 52.0, obj: { userData: { halfLength: 2.12, vehicleType: 'honda2017' } } };
  const layout = solveArrestLayout({
    runnerX: LANE_X[1],
    runnerZ: 50.2,
    crashKind: 'tram',
    crossings: [car],
    activeTrams: [car],
    crashCell: car
  });

  assert.equal(layout.allClear, true);
  assert.equal(overlapsVehicle(layout.runnerLx, layout.runnerLz, LANE_X[1], 52.0), false);
  assert.equal(overlapsVehicle(layout.wardenLx, layout.wardenLz, LANE_X[1], 52.0), false);
  assert.equal(overlapsVehicle(layout.dogLx, layout.dogLz, LANE_X[1], 52.0), false);
  assert.ok(Math.hypot(layout.wardenLx - layout.runnerLx, layout.wardenLz - layout.runnerLz) >= 0.9);
  assert.ok(Math.hypot(layout.dogLx - layout.runnerLx, layout.dogLz - layout.runnerLz) >= 0.95);
  assert.ok(Math.hypot(layout.dogLx - layout.wardenLx, layout.dogLz - layout.wardenLz) >= 0.9);
});

test('arrest layout never puts warden or dog inside adjacent cars when lane is surrounded', () => {
  const centerCar = { kind: 'blocker', lane: 1, z: 100.0, obj: { userData: { halfLength: 2.45, vehicleType: 'truck' } } };
  const leftCar = { kind: 'tram', lane: 0, z: 97.2, obj: { userData: { halfLength: 2.12 } } };
  const rightBarrier = { kind: 'low', lane: 2, z: 97.5 };
  const all = [centerCar, leftCar, rightBarrier];

  const layout = solveArrestLayout({
    runnerX: 0,
    runnerZ: 97.8,
    crashKind: 'blocker',
    crossings: all,
    activeTrams: [leftCar],
    crashCell: centerCar
  });

  const boxes = collectArrestObstacles({ crossings: all, activeTrams: [leftCar], crashCell: centerCar, zCenter: 97.8 });
  for (const [name, x, z] of [
    ['runner', layout.runnerLx, layout.runnerLz],
    ['warden', layout.wardenLx, layout.wardenLz],
    ['dog', layout.dogLx, layout.dogLz]
  ]) {
    assert.ok(x >= -2.70 && x <= 2.70, `${name} must remain on road asphalt (${x})`);
    for (const b of boxes) {
      const hit = Math.abs(x - b.cx) < b.halfW + 0.35 && z > b.cz - b.halfBack - 0.35 && z < b.cz + b.halfFwd + 0.35;
      assert.equal(hit, false, `${name} (${x.toFixed(2)}, ${z.toFixed(2)}) clipped into ${b.kind} at (${b.cx}, ${b.cz})`);
    }
  }
});

test('arrest layout keeps dog clear of front cones of a low barrier', () => {
  const barrier = { kind: 'low', lane: 2, z: 30.0 };
  const layout = solveArrestLayout({
    runnerX: LANE_X[2],
    runnerZ: 29.8,
    crashKind: 'barrier',
    crossings: [barrier],
    crashCell: barrier
  });

  for (const [name, x, z] of [
    ['runner', layout.runnerLx, layout.runnerLz],
    ['warden', layout.wardenLx, layout.wardenLz],
    ['dog', layout.dogLx, layout.dogLz]
  ]) {
    const inBarrier = Math.abs(x - LANE_X[2]) < 1.22 + 0.35 && z > 30.0 - 0.62 - 0.35 && z < 30.0 + 0.42 + 0.35;
    assert.equal(inBarrier, false, `${name} clipped into barrier cones`);
  }
});

test('arrest layout handles live moving tram whose Z differs from crossings snapshot', () => {
  const liveTram = { lane: 1, z: 40.5, driveSpeed: 10, obj: { userData: { halfLength: 2.15 } } };
  const layout = solveArrestLayout({
    runnerX: 0,
    runnerZ: 40.2,
    crashKind: 'tram',
    crossings: [],
    activeTrams: [liveTram],
    crashCell: null
  });

  assert.equal(overlapsVehicle(layout.runnerLx, layout.runnerLz, 0, 40.5, 1.20, 2.25), false);
  assert.equal(overlapsVehicle(layout.wardenLx, layout.wardenLz, 0, 40.5, 1.20, 2.25), false);
  assert.equal(overlapsVehicle(layout.dogLx, layout.dogLz, 0, 40.5, 1.20, 2.25), false);
});

test('arrest layout shifts to clear open road when all three lanes ahead and behind are crowded', () => {
  const cars = [];
  for (let l = 0; l < 3; l++) {
    cars.push({ kind: 'blocker', lane: l, z: 60.0, obj: { userData: { halfLength: 2.45, vehicleType: 'truck' } } });
    cars.push({ kind: 'blocker', lane: l, z: 54.0, obj: { userData: { halfLength: 2.15 } } });
  }
  const layout = solveArrestLayout({
    runnerX: 0,
    runnerZ: 57.5,
    crashKind: 'blocker',
    crossings: cars,
    crashCell: cars[2]
  });

  for (const [name, x, z] of [
    ['runner', layout.runnerLx, layout.runnerLz],
    ['warden', layout.wardenLx, layout.wardenLz],
    ['dog', layout.dogLx, layout.dogLz]
  ]) {
    for (const c of cars) {
      const hl = c.obj.userData.halfLength;
      const inside = Math.abs(x - LANE_X[c.lane]) < 1.2 + 0.3 && Math.abs(z - c.z) < hl + 0.3;
      assert.equal(inside, false, `${name} clipped inside crowded car at lane ${c.lane}, z ${c.z}`);
    }
  }
});
