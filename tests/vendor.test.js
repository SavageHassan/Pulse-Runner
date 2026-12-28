import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { stayPut } from '../src/world/LahoreCrowd.js';
import { vendorMood } from '../src/world/Vendor.js';
import { passBy } from '../src/game/Trail.js';
import { FAR, Mob, SEATS, comeUp, onTheWay, standRound } from '../src/game/Mob.js';
import { collectArrestObstacles, insideBox, solveArrestLayout } from '../src/game/ArrestLayout.js';
import { KITE_FALL, LOOT, cutKiteFall, lootHand } from '../src/game/Scenes.js';

test('a stall owner works, and warns a runner who comes close', () => {
  const at = (o) => vendorMood({ dz: 6, gap: 1.9, ...o });
  assert.equal(at({ dz: 30 }), 'work');
  assert.equal(at({}), 'guard');
  assert.equal(at({ gap: 6.5 }), 'glance');
  assert.equal(at({ dz: -10 }), 'work');
});

test('a robbed owner is left behind, then runs up from behind and stays in his place', () => {
  for (const speed of [14, 24, 37]) {
    let was = 1.46, turned = false;
    for (let t = 1 / 60; t < 6; t += 1 / 60) {
      const { back } = comeUp(t, 1.46, 3.8, speed), own = speed - (back - was) * 60;
      assert.ok(own > -0.5 && own < speed + 9, `${speed} m/s at ${t}: ${own}`);
      if (back < was - 1e-9) turned = true;
      else assert.ok(!turned || Math.abs(back - 3.8) < 1e-6, 'never back and forth');
      was = back;
    }
    assert.ok(Math.abs(was - 3.8) < 1e-6);
  }
});

const stall = (side) => {
  const part = () => ({ visible: true, rotation: { set() {}, order: 'XYZ' }, position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } }, userData: {} });
  return { userData: { vendor: part(), side, tools: { R: part() } }, add() {} };
};
test('everyone robbed keeps running, no two in one place, and all go home at the end', () => {
  const released = [], mob = new Mob({ add() {} }), r = { x: 0, z: 0, lineX: 0, roadAt: (z, x) => ({ x, z: r.worldZ + z - r.z, yaw: 0 }), worldX: 0, worldZ: 0, speed: 20, effSpeed: 20 }, trail = [], stalls = [];
  for (let i = 0; i < 60 * 60; i++) {
    r.z += 20 / 60; r.worldZ = r.z;
    if (i % 24 === 0) trail.push({ x: 0, z: r.z, yaw: 0, y: 0, dist: r.z });
    if (i % 600 === 0) { const sn = { obj: stall(stalls.length % 2 ? 1 : -1), z: r.z, retired: true, pool: { release: (o) => released.push(o) } }; stalls.push(sn); mob.join(sn, r); }
    mob.update(1 / 60, i / 60, r, trail, false, i < 1800 ? 0 : 7.8);
  }
  assert.equal(mob.list.length, 6);
  mob.list.forEach((m) => assert.ok(m.back > 9.2, 'all out of sight while nothing is wrong'));
  mob.update(1 / 60, 60, r, trail, false, 0);
  assert.equal(mob.list.filter((m) => m.back < 9.2).length, 2, 'only the front two come up');
  mob.clear();
  assert.equal(released.length, stalls.length);
});

test('no two chasers share a place, the police included', () => {
  const all = [...SEATS, { beside: 0, back: 3.6 }, { beside: -0.82, back: 3.12 }];
  for (const [i, a] of all.entries()) {
    assert.ok(a.back < FAR);
    for (const b of all.slice(i + 1)) assert.ok(Math.hypot(a.beside - b.beside, a.back - b.back) > 0.85, JSON.stringify([a, b]));
  }
  // Each side fills from the front, so the next one never passes anybody
  for (const side of [1, -1]) { const backs = SEATS.filter((q) => q.side === side).map((q) => q.back); assert.deepEqual(backs, [...backs].sort((x, y) => x - y)); }
});

test('stolen goods go up in the air and end over the shoulder', () => {
  assert.ok(lootHand(LOOT.up, 1).at[1] > 1.9);
  const end = lootHand(LOOT.end, -1);
  assert.ok(end.at[2] < 0 && end.k === 0);
});

test('a running clip moves the limbs, not the body', () => {
  const clip = stayPut(new THREE.AnimationClip('run', 1, [new THREE.VectorKeyframeTrack('Hips.position', [0, 0.5, 1], [0, 0.9, 0, 0.1, 0.8, 1.7, 0, 0.9, 3.4])]));
  const at = [...clip.tracks[0].values];
  [0, 0.9, 0, 0.1, 0.8, 0, 0, 0.9, 0].forEach((want, i) => assert.ok(Math.abs(at[i] - want) < 1e-6));
});

test('a cut kite only ever comes down and nearer, and ends within reach', () => {
  let was = cutKiteFall(0);
  assert.ok(was.up > 8 && was.ahead > 14);
  for (let t = 0.05; t <= KITE_FALL; t += 0.05) { const at = cutKiteFall(t); assert.ok(at.up <= was.up && at.ahead <= was.ahead); was = at; }
  const end = cutKiteFall(KITE_FALL);
  assert.ok(end.ahead < 0.8 && end.up < 2 && Math.abs(end.side) < 0.5);
});

test('at the arrest nobody robbed stands in a truck, or walks through one', () => {
  let stood = 0, asked = 0;
  for (const lane of [0, 1, 2]) for (const other of [null, 0, 1, 2]) for (const near of [-6, -2, 0, 4]) {
    const truck = (l, z) => ({ kind: 'tram', lane: l, z, obj: { userData: { halfLength: 2.15, vehicleType: 'monsterTruck' } } });
    const crash = truck(lane, 52.2), crossings = other == null || other === lane ? [crash] : [crash, truck(other, 52.2 + near)];
    const x = [-2.3, 0, 2.3][lane], spot = solveArrestLayout({ runnerX: x, runnerZ: 50, crashKind: 'tram', crossings, crashCell: crash });
    const boxes = collectArrestObstacles({ crossings, crashCell: crash, zCenter: 50 });
    const blocked = (b, a, pad) => Math.abs(spot.runnerLx + b) > 4 || insideBox(boxes, spot.runnerLx + b, spot.runnerLz + a, pad);
    const men = SEATS.slice(0, 4).map((q) => ({ side: q.side, beside: x + q.beside - spot.runnerLx, ahead: 50 - q.back - spot.runnerLz })), to = standRound(men, blocked);
    to.forEach((p, i) => {
      asked++;
      if (!p) return;
      stood++;
      for (let k = 0.2; k <= 1; k += 0.02) { const q = onTheWay(men[i], p, k); assert.ok(!insideBox(boxes, spot.runnerLx + q.beside, spot.runnerLz + q.ahead, 0.2), JSON.stringify({ lane, other, near, i, k })); }
      for (const o of to.slice(i + 1)) if (o) assert.ok(Math.hypot(o.beside - p.beside, o.ahead - p.ahead) >= 0.7);
    });
  }
  assert.ok(stood / asked > 0.75, `${stood} of ${asked} found room`);
});

test('a chaser tucks in beside a car, goes over one, and ducks under a sign, as the runner did', () => {
  const box = (o) => ({ kind: 'tram', cx: 0, cz: 50, halfW: 1.2, halfBack: 2, halfFwd: 2, roof: 1.4, ...o }), at = (b, x, z, want) => passBy([b], () => x, z, want);
  assert.ok(at(box(), 2.3, 50, 1.35).x >= 1.4 && at(box(), -2.3, 50, -1.35).x <= -1.4);
  assert.equal(at(box(), 2.3, 50, 3.2).x, 3.2);
  assert.equal(at(box(), 2.3, 40, 1.0).x, 1.0);
  assert.ok(at(box(), 0, 50, 0).up >= 1.4 && at(box({ roof: 3 }), 0, 50, 0).up === 0);
  assert.equal(at(box({ kind: 'over', roof: 0 }), 0, 50, 0.95).duck, 1);
  let was = 1.0;   // no jumps on the way
  for (let z = 44; z < 56; z += 0.1) { const { x } = at(box(), 2.3, z, 1.0); assert.ok(Math.abs(x - was) < 0.05); was = x; }
});
