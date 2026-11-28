import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { addOutline } from './Outline.js';

/**
 * The thing chasing you: a big cat, modelled in code.
 *
 * Built to read from behind at phone scale, where it is seen over the
 * courier's shoulder and usually in shadow: a heavy chest, a low head, bright
 * eyes and a long tail are the four shapes that say "predator" at a glance,
 * so those are exaggerated and the rest is kept simple.
 *
 * Gait is a bound, not a trot — front pair then rear pair, with the spine
 * flexing between them. A trot reads as a housecat; a bound reads as something
 * running you down.
 *
 * Same `update(dt, state)` contract as the couriers, so the game can place and
 * drive it without caring what it is.
 */

const rbox = (w, h, d, r = Math.min(w, h, d) * 0.3) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) * 0.49));
const sphere = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
const capsule = (r, len) => new THREE.CapsuleGeometry(r, Math.max(0.01, len), 4, 9);

function at(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, scale = null) {
  const g = geo.clone();
  if (scale) g.scale(scale[0], scale[1], scale[2]);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function normalise(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  return g;
}

function meshOf(parts, material, { cast = true } = {}) {
  const prepared = parts.map(normalise);
  let geo = prepared.length === 1 ? prepared[0] : BufferGeometryUtils.mergeGeometries(prepared, false);
  if (!geo) geo = prepared[0];
  const m = new THREE.Mesh(geo, material);
  m.castShadow = cast;
  m.receiveShadow = false;
  return m;
}

export class Animal3D {
  constructor(materials) {
    this.M = materials;
    this.isRig = true;
    this.root = new THREE.Group();
    this.phase = 0;
    this.state = 'run';
    this.stateT = 0;
    this.lean = 0;

    this.mats = {
      fur: new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.82 }),
      furDark: new THREE.MeshStandardMaterial({ color: 0x241913, roughness: 0.85 }),
      belly: new THREE.MeshStandardMaterial({ color: 0x6b5340, roughness: 0.8 }),
      // Eyes and maw are the only bright things on it, so they carry the read
      // when it is a silhouette behind you.
      eye: new THREE.MeshStandardMaterial({
        color: 0xffc23a, emissive: 0xff9c12, emissiveIntensity: 2.6, roughness: 0.3
      }),
      maw: new THREE.MeshStandardMaterial({ color: 0x4a1418, roughness: 0.6 }),
      tooth: new THREE.MeshStandardMaterial({ color: 0xf2ece0, roughness: 0.4 })
    };

    this._build();
    addOutline(this.root, { ratio: 0.032 });

    // a hot eye glow so it stays legible against a dark street
    this.glow = new THREE.PointLight(0xff8a2a, 5, 8, 2);
    this.glow.position.set(0, 1.15, 0.9);
    this.root.add(this.glow);
  }

  _build() {
    const M = this.mats;

    // ---- spine: shoulders and haunches flex against each other ------------
    this.body = new THREE.Group();
    this.body.position.y = 0.92;
    this.root.add(this.body);

    this.chest = new THREE.Group();
    this.chest.position.z = 0.42;
    this.body.add(this.chest);

    this.rear = new THREE.Group();
    this.rear.position.z = -0.42;
    this.body.add(this.rear);

    // chest mass: deep and wide, the heaviest shape on the animal
    this.chest.add(meshOf([
      at(sphere(0.37), 0, 0.02, 0.05, 0, 0, 0, [1.05, 0.95, 1.25]),
      at(rbox(0.56, 0.44, 0.5, 0.16), 0, 0, -0.2)
    ], M.fur));
    this.chest.add(meshOf([at(sphere(0.22), 0, -0.2, 0.1, 0, 0, 0, [1.1, 0.6, 1.3])], M.belly, { cast: false }));

    // haunches: narrower, with the hip mass sitting high
    this.rear.add(meshOf([
      at(sphere(0.33), 0, 0.04, -0.08, 0, 0, 0, [1.0, 1.0, 1.15]),
      at(rbox(0.5, 0.42, 0.46, 0.15), 0, 0, 0.22)
    ], M.fur));

    // ---- head --------------------------------------------------------------
    this.head = new THREE.Group();
    this.head.position.set(0, 0.1, 0.42);
    this.chest.add(this.head);

    this.head.add(meshOf([
      at(sphere(0.21), 0, 0, 0, 0, 0, 0, [1.0, 0.92, 1.0]),            // skull
      at(rbox(0.22, 0.17, 0.25, 0.07), 0, -0.05, 0.2),                  // muzzle
      at(sphere(0.055), -0.14, 0.17, -0.02, 0, 0, 0, [0.7, 1.3, 0.5]),  // ear L
      at(sphere(0.055), 0.14, 0.17, -0.02, 0, 0, 0, [0.7, 1.3, 0.5]),   // ear R
      at(rbox(0.3, 0.12, 0.16, 0.05), 0, 0.02, -0.14)                   // ruff
    ], M.fur));
    this.head.add(meshOf([
      at(sphere(0.045), 0, -0.04, 0.33, 0, 0, 0, [1.2, 0.8, 0.8])       // nose
    ], M.furDark));

    // open maw with a hint of teeth
    this.head.add(meshOf([at(rbox(0.17, 0.07, 0.16, 0.03), 0, -0.11, 0.24)], M.maw, { cast: false }));
    this.head.add(meshOf([
      at(rbox(0.025, 0.05, 0.025, 0.008), -0.05, -0.085, 0.3),
      at(rbox(0.025, 0.05, 0.025, 0.008), 0.05, -0.085, 0.3)
    ], M.tooth, { cast: false }));

    this.eyes = meshOf([
      at(sphere(0.042), -0.095, 0.05, 0.16, 0, 0, 0, [1, 0.75, 1]),
      at(sphere(0.042), 0.095, 0.05, 0.16, 0, 0, 0, [1, 0.75, 1])
    ], M.eye, { cast: false });
    this.head.add(this.eyes);

    // ---- legs --------------------------------------------------------------
    const leg = (parent, x, z, front) => {
      const hip = new THREE.Group();
      hip.position.set(x, -0.1, z);
      parent.add(hip);
      hip.add(meshOf([at(capsule(front ? 0.085 : 0.095, 0.22), 0, -0.16)], M.fur));

      const knee = new THREE.Group();
      knee.position.y = -0.34;
      hip.add(knee);
      knee.add(meshOf([at(capsule(0.065, 0.2), 0, -0.14)], M.fur));

      const paw = new THREE.Group();
      paw.position.y = -0.3;
      knee.add(paw);
      paw.add(meshOf([
        at(rbox(0.15, 0.1, 0.2, 0.04), 0, -0.05, 0.03),
        at(rbox(0.04, 0.04, 0.06, 0.015), -0.045, -0.07, 0.13),
        at(rbox(0.04, 0.04, 0.06, 0.015), 0.045, -0.07, 0.13)
      ], M.furDark));
      return { hip, knee, paw };
    };
    this.legFL = leg(this.chest, -0.21, 0.12, true);
    this.legFR = leg(this.chest, 0.21, 0.12, true);
    this.legBL = leg(this.rear, -0.23, -0.08, false);
    this.legBR = leg(this.rear, 0.23, -0.08, false);

    // ---- tail: three segments, driven as a travelling wave ------------------
    this.tail = [];
    let parent = this.rear;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0.08 : 0, i === 0 ? -0.3 : -0.3);
      parent.add(seg);
      seg.add(meshOf([at(capsule(0.055 - i * 0.012, 0.22), 0, 0, -0.15, Math.PI / 2)], i === 2 ? M.furDark : M.fur));
      this.tail.push(seg);
      parent = seg;
    }

    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 20),
      new THREE.MeshBasicMaterial({ color: 0x0d0906, transparent: true, opacity: 0.34, depthWrite: false })
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.y = 0.02;
    this.root.add(this.blob);
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.stateT = 0;
  }

  setCosmetic() { /* the animal has no outfits */ }

  update(dt, s = {}) {
    this.stateT += dt;
    const speed = Math.max(0, s.speed || 0);

    // Bound: one cycle per leap, a long stride so it covers ground
    const stride = 2.6 + Math.min(1.4, speed * 0.04);
    this.phase += dt * (speed / stride) * Math.PI * 2;
    const p = this.phase;

    const front = Math.sin(p);
    const back = Math.sin(p - 0.9);          // rear pair lags the front pair

    // spine flex: the body compresses as the rear comes under it
    this.chest.rotation.x = -0.12 + front * 0.16;
    this.rear.rotation.x = 0.1 - back * 0.2;
    this.body.position.y = 0.92 + Math.max(0, Math.sin(p)) * 0.16;
    this.body.rotation.x = front * 0.07;

    const swing = (leg, phase, reach, kneeBend) => {
      leg.hip.rotation.x = Math.sin(phase) * reach;
      leg.knee.rotation.x = -Math.max(0, Math.sin(phase - 1.0)) * kneeBend;
      leg.paw.rotation.x = Math.max(0, Math.sin(phase - 1.6)) * 0.5;
    };
    // the pairs move almost together, offset just enough to avoid a toy look
    swing(this.legFL, p, 1.05, 1.2);
    swing(this.legFR, p + 0.22, 1.05, 1.2);
    swing(this.legBL, p - 0.9, 1.25, 1.5);
    swing(this.legBR, p - 0.68, 1.25, 1.5);

    // tail trails the body as a travelling wave
    for (let i = 0; i < this.tail.length; i++) {
      const t = this.tail[i];
      t.rotation.x = 0.25 + Math.sin(p * 0.5 - i * 0.7) * 0.18;
      t.rotation.y = Math.sin(p * 0.35 - i * 0.9) * 0.22;
    }

    // head drives forward and stays low, eyes fixed on the courier
    this.head.rotation.x = 0.1 - front * 0.1;
    this.head.rotation.y = (s.lean || 0) * -0.3;

    this.lean += ((s.lean || 0) - this.lean) * Math.min(1, dt * 8);
    this.root.rotation.z = -this.lean * 0.12;

    if (this.glow) this.glow.intensity = 3.5 + Math.abs(Math.sin(this.stateT * 9)) * 2.5;
    if (this.blob) this.blob.material.opacity = 0.2 + Math.max(0, -Math.sin(p)) * 0.16;
  }

  dispose() {
    this.root.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
    for (const m of Object.values(this.mats)) m.dispose?.();
    this.blob?.material.dispose();
  }
}
