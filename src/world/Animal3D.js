import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { getRealismMaps } from './CharacterRealism.js';

/**
 * Sheru — Lahore Police K-9 German Shepherd Guard Dog.
 *
 * Proportions & anatomical landmarks of a working German Shepherd:
 *  - Broad, deep brisket sloping smoothly down into a strong croup & tucked waist
 *  - Wedge skull, sharp stop, black facial mask, cream brow pips, erect forward-pitched
 *    triangular shepherd ears, and an articulated barking lower jaw
 *  - Signature angulated GSD hindquarters (thigh -> stifle -> hock -> upright paw)
 *  - Police K-9 ballistic tactical chest harness with brass D-ring & red leather collar
 */

const sphere = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const capsule = (r, len) => new THREE.CapsuleGeometry(r, Math.max(0.01, len), 5, 10);

function latheProfile(pts, segs = 14) {
  const vecs = pts.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y));
  return new THREE.LatheGeometry(vecs, segs);
}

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
  if (!g.hasAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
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

    const furBump = getRealismMaps().furBump;
    // Rich German Shepherd bi-color / saddle coat + K-9 tactical gear materials
    this.mats = {
      tan: new THREE.MeshPhysicalMaterial({ color: 0xc9823d, roughness: 0.78, sheen: 0.55, sheenRoughness: 0.75, sheenColor: new THREE.Color(0xe6aa68), bumpMap: furBump, bumpScale: 0.014 }),
      saddle: new THREE.MeshPhysicalMaterial({ color: 0x1c1816, roughness: 0.80, sheen: 0.45, sheenRoughness: 0.72, sheenColor: new THREE.Color(0x4a3b32), bumpMap: furBump, bumpScale: 0.014 }),
      cream: new THREE.MeshPhysicalMaterial({ color: 0xe7c796, roughness: 0.76, sheen: 0.55, sheenRoughness: 0.75, bumpMap: furBump, bumpScale: 0.012 }),
      earInner: new THREE.MeshPhysicalMaterial({ color: 0xc47e78, roughness: 0.68, sheen: 0.35 }),
      nose: new THREE.MeshPhysicalMaterial({ color: 0x100f0f, roughness: 0.14, metalness: 0.05, clearcoat: 0.9, clearcoatRoughness: 0.08 }),
      eyeIris: new THREE.MeshPhysicalMaterial({ color: 0x5c310e, roughness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.03 }),
      pupil: new THREE.MeshPhysicalMaterial({ color: 0x090807, roughness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.02 }),
      catchlight: new THREE.MeshBasicMaterial({ color: 0xf8fafc }),
      maw: new THREE.MeshStandardMaterial({ color: 0x7f1d28, roughness: 0.56 }),
      tongue: new THREE.MeshStandardMaterial({ color: 0xe16b7a, roughness: 0.50 }),
      tooth: new THREE.MeshStandardMaterial({ color: 0xf8f5ee, roughness: 0.30 }),
      collar: new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.44 }),
      vest: new THREE.MeshStandardMaterial({ color: 0x17253d, roughness: 0.56, metalness: 0.12 }),
      hiVis: new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.24, roughness: 0.35 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.22, metalness: 0.84 })
    };

    this._build();
  }

  _build() {
    const M = this.mats;

    // ---- Athletic GSD Spine (chest higher than croup for iconic GSD topline) ----
    this.body = new THREE.Group();
    this.body.position.y = 0.78;
    this.root.add(this.body);

    this.chest = new THREE.Group();
    this.chest.position.set(0, 0.02, 0.38);
    this.body.add(this.chest);

    this.rear = new THREE.Group();
    this.rear.position.set(0, -0.05, -0.40);
    this.body.add(this.rear);

    // Deep keeled ribcage + muscular withers + angled strong neck
    const ribGeo = latheProfile([
      [0.01, -0.38], [0.16, -0.30], [0.26, -0.10], [0.28, 0.12], [0.22, 0.30], [0.01, 0.36]
    ], 16);
    this.chest.add(meshOf([
      at(ribGeo, 0, -0.03, 0.02, Math.PI / 2, 0, 0, [0.84, 1.0, 1.12]),
      // Muscular golden-tan shoulders & forechest keel
      at(sphere(0.155, 12, 10), -0.155, -0.04, 0.09, 0, 0, 0, [0.82, 1.15, 1.18]),
      at(sphere(0.155, 12, 10), 0.155, -0.04, 0.09, 0, 0, 0, [0.82, 1.15, 1.18]),
      at(sphere(0.15, 12, 10), 0, -0.12, 0.22, 0.35, 0, 0, [0.84, 1.05, 1.10]),
      // Proud forward-set muscular shepherd neck
      at(capsule(0.138, 0.28), 0, 0.20, 0.27, 0.50, 0, 0, [0.92, 1.0, 1.02])
    ], M.tan));

    // Black GSD saddle mantle sweeping across withers, spine, and neck scruff
    this.chest.add(meshOf([
      at(sphere(0.225, 14, 10), 0, 0.095, -0.05, 0, 0, 0, [0.92, 0.68, 1.48]),
      at(capsule(0.112, 0.24), 0, 0.24, 0.24, 0.50, 0, 0, [0.88, 1.0, 0.85])
    ], M.saddle));

    // Cream chest ruff & tucked underbelly line
    this.chest.add(meshOf([
      at(sphere(0.145, 10, 8), 0, -0.17, 0.19, 0.32, 0, 0, [0.78, 0.88, 1.04]),
      at(sphere(0.135, 10, 8), 0, -0.22, -0.04, 0, 0, 0, [0.82, 0.54, 1.25])
    ], M.cream, { cast: false }));

    // ---- Police K-9 Tactical Harness + Red Stitched Collar + Brass D-Ring ----
    this.chest.add(meshOf([
      // Ballistic saddle pad across shoulders
      at(new RoundedBoxGeometry(0.42, 0.16, 0.40, 2, 0.05), 0, 0.07, -0.02, -0.05),
      // Front chest strap & girth cinch
      at(new THREE.TorusGeometry(0.245, 0.026, 8, 22), 0, -0.03, -0.04, Math.PI / 2 - 0.12, 0, 0, [0.94, 1.0, 1.05]),
      at(new RoundedBoxGeometry(0.10, 0.08, 0.34, 2, 0.02), 0, -0.06, 0.16, -0.45)
    ], M.vest));
    this.chest.add(meshOf([
      // Hi-vis gold reflective K-9 side patches
      at(new RoundedBoxGeometry(0.022, 0.055, 0.22, 1, 0.008), -0.214, 0.075, -0.02, -0.05),
      at(new RoundedBoxGeometry(0.022, 0.055, 0.22, 1, 0.008), 0.214, 0.075, -0.02, -0.05),
      at(new RoundedBoxGeometry(0.16, 0.035, 0.025, 1, 0.008), 0, 0.148, 0.12)
    ], M.hiVis, { cast: false }));
    this.chest.add(meshOf([
      at(new THREE.TorusGeometry(0.155, 0.026, 8, 18), 0, 0.19, 0.29, Math.PI / 2 + 0.50, 0, 0)
    ], M.collar));
    const studs = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      studs.push(at(sphere(0.015, 6, 6), Math.cos(a) * 0.168, 0.19 + Math.sin(a) * 0.08, 0.29 + Math.sin(a) * 0.14));
    }
    // Brass Police K-9 chest tag + dorsal D-ring leash loop
    studs.push(at(new THREE.CylinderGeometry(0.040, 0.040, 0.014, 10), 0, 0.04, 0.43, Math.PI / 2 - 0.25));
    studs.push(at(new THREE.TorusGeometry(0.036, 0.009, 6, 12), 0, 0.165, -0.02, 0, Math.PI / 2, 0));
    this.chest.add(meshOf(studs, M.brass, { cast: false }));

    // ---- Sloped Croup & Muscular Hindquarters ----
    const hipGeo = latheProfile([
      [0.01, -0.34], [0.14, -0.24], [0.22, -0.04], [0.21, 0.16], [0.16, 0.32], [0.01, 0.36]
    ], 14);
    this.rear.add(meshOf([
      at(hipGeo, 0, -0.01, 0.06, Math.PI / 2 - 0.10, 0, 0, [0.88, 1.0, 0.98]),
      at(sphere(0.16, 12, 10), -0.14, -0.05, -0.05, 0, 0, 0, [0.82, 1.18, 1.15]),
      at(sphere(0.16, 12, 10), 0.14, -0.05, -0.05, 0, 0, 0, [0.82, 1.18, 1.15])
    ], M.tan));
    this.rear.add(meshOf([
      at(sphere(0.195, 12, 10), 0, 0.075, 0.09, -0.12, 0, 0, [0.88, 0.65, 1.42])
    ], M.saddle));

    // ---- Sculpted Wedge German Shepherd Head ----
    this.head = new THREE.Group();
    this.head.position.set(0, 0.34, 0.42);
    this.chest.add(this.head);

    const earGeo = new THREE.ConeGeometry(0.076, 0.23, 5);
    const muzzleGeo = latheProfile([
      [0.008, 0.0], [0.052, 0.05], [0.074, 0.18], [0.098, 0.30]
    ], 12);

    this.head.add(meshOf([
      // Chiseled wedge cranium & cheek bones
      at(sphere(0.155, 14, 12), 0, 0.02, -0.01, 0, 0, 0, [0.90, 0.90, 1.16]),
      at(sphere(0.088, 10, 8), -0.082, -0.032, 0.04, 0, 0, 0, [0.86, 0.84, 1.05]),
      at(sphere(0.088, 10, 8), 0.082, -0.032, 0.04, 0, 0, 0, [0.86, 0.84, 1.05]),
      // Longer aristocratic GSD snout
      at(muzzleGeo, 0, -0.032, 0.35, -Math.PI / 2, 0, 0, [0.88, 1.0, 0.78]),
      // Tall, broad-based alert German Shepherd ears pitched slightly forward
      at(earGeo, -0.098, 0.215, -0.035, 0.18, 0.10, 0.14, [0.82, 1.0, 0.52]),
      at(earGeo, 0.098, 0.215, -0.035, 0.18, -0.10, -0.14, [0.82, 1.0, 0.52])
    ], M.tan));

    // Classic German Shepherd dark facial mask across brow, muzzle bridge, and ear backs
    this.head.add(meshOf([
      at(sphere(0.128, 12, 10), 0, 0.058, 0.015, 0, 0, 0, [0.84, 0.70, 1.10]),
      at(new THREE.CapsuleGeometry(0.046, 0.19, 4, 8), 0, -0.010, 0.23, Math.PI / 2 + 0.06, 0, 0, [0.95, 1.0, 0.66]),
      // Dark outer ear edge shadow
      at(earGeo, -0.102, 0.215, -0.048, 0.18, 0.10, 0.14, [0.78, 0.98, 0.38]),
      at(earGeo, 0.102, 0.215, -0.048, 0.18, -0.10, -0.14, [0.78, 0.98, 0.38])
    ], M.saddle));

    // Cream shepherd eyebrow pips + cheek tufts
    this.head.add(meshOf([
      at(sphere(0.022, 8, 6), -0.058, 0.082, 0.138, 0, 0, 0.24, [1.25, 0.72, 0.7]),
      at(sphere(0.022, 8, 6), 0.058, 0.082, 0.138, 0, 0, -0.24, [1.25, 0.72, 0.7])
    ], M.cream, { cast: false }));

    // Inner pink ear pockets facing forward
    const innerEar = new THREE.ConeGeometry(0.046, 0.165, 4);
    this.head.add(meshOf([
      at(innerEar, -0.095, 0.198, -0.008, 0.20, 0.10, 0.14, [0.82, 1.0, 0.42]),
      at(innerEar, 0.095, 0.198, -0.008, 0.20, -0.10, -0.14, [0.82, 1.0, 0.42])
    ], M.earInner, { cast: false }));

    // Sculpted wet black nose & upper canine fangs
    this.head.add(meshOf([
      at(new RoundedBoxGeometry(0.064, 0.046, 0.054, 2, 0.02), 0, -0.030, 0.352)
    ], M.nose));
    this.head.add(meshOf([
      at(new THREE.ConeGeometry(0.011, 0.036, 6), -0.034, -0.058, 0.285, Math.PI),
      at(new THREE.ConeGeometry(0.011, 0.036, 6), 0.034, -0.058, 0.285, Math.PI)
    ], M.tooth, { cast: false }));

    // Articulated Lower Jaw pivot (for fierce barks & panting!)
    this.jaw = new THREE.Group();
    this.jaw.position.set(0, -0.072, 0.06);
    this.head.add(this.jaw);
    this.jaw.add(meshOf([
      at(new RoundedBoxGeometry(0.105, 0.042, 0.21, 2, 0.018), 0, -0.026, 0.13, 0.08)
    ], M.tan));
    this.jaw.add(meshOf([
      at(new RoundedBoxGeometry(0.092, 0.024, 0.16, 2, 0.010), 0, -0.004, 0.13)
    ], M.maw, { cast: false }));
    this.jaw.add(meshOf([
      at(new RoundedBoxGeometry(0.062, 0.016, 0.14, 2, 0.007), 0, -0.014, 0.18, 0.30)
    ], M.tongue, { cast: false }));
    this.jaw.add(meshOf([
      at(new THREE.ConeGeometry(0.009, 0.028, 6), -0.028, 0.006, 0.21),
      at(new THREE.ConeGeometry(0.009, 0.028, 6), 0.028, 0.006, 0.21)
    ], M.tooth, { cast: false }));

    // Warm dark-amber alert Shepherd eyes with sharp pupil & catchlight
    this.head.add(meshOf([
      at(sphere(0.025, 10, 8), -0.068, 0.046, 0.144),
      at(sphere(0.025, 10, 8), 0.068, 0.046, 0.144)
    ], M.eyeIris, { cast: false }));
    this.head.add(meshOf([
      at(sphere(0.016, 8, 6), -0.070, 0.046, 0.161),
      at(sphere(0.016, 8, 6), 0.070, 0.046, 0.161)
    ], M.pupil, { cast: false }));
    this.head.add(meshOf([
      at(sphere(0.007, 6, 6), -0.064, 0.054, 0.171),
      at(sphere(0.007, 6, 6), 0.074, 0.054, 0.171)
    ], M.catchlight, { cast: false }));

    // ---- 4 Sculpted GSD Legs (true hind hock angulation + straight front pasterns) ----
    const upperFrontGeo = latheProfile([
      [0.046, -0.15], [0.060, -0.04], [0.084, 0.10], [0.072, 0.16], [0.01, 0.17]
    ], 12);
    const upperHindGeo = latheProfile([
      [0.052, -0.16], [0.072, -0.02], [0.104, 0.11], [0.086, 0.17], [0.01, 0.18]
    ], 12);
    const shinGeo = latheProfile([
      [0.034, -0.14], [0.040, 0.0], [0.050, 0.13], [0.01, 0.14]
    ], 10);

    const makeFrontLeg = (x, z) => {
      const hip = new THREE.Group();
      hip.position.set(x, -0.10, z);
      this.chest.add(hip);
      hip.add(meshOf([at(upperFrontGeo, 0, -0.15, 0, 0, 0, 0, [0.90, 1.0, 1.02])], M.tan));

      const knee = new THREE.Group();
      knee.position.y = -0.30;
      hip.add(knee);
      knee.add(meshOf([at(shinGeo, 0, -0.13)], M.tan));

      const paw = new THREE.Group();
      paw.position.y = -0.27;
      knee.add(paw);
      paw.add(meshOf([
        at(new RoundedBoxGeometry(0.105, 0.072, 0.145, 2, 0.03), 0, -0.044, 0.025),
        at(sphere(0.026, 8, 6), -0.032, -0.056, 0.088, 0, 0, 0, [0.9, 0.85, 1.2]),
        at(sphere(0.028, 8, 6), 0, -0.056, 0.096, 0, 0, 0, [0.9, 0.85, 1.25]),
        at(sphere(0.026, 8, 6), 0.032, -0.056, 0.088, 0, 0, 0, [0.9, 0.85, 1.2])
      ], M.cream));
      return { hip, knee, paw };
    };

    const makeHindLeg = (x, z) => {
      // Classic GSD backward-angled thigh -> stifle -> hock -> upright metatarsal!
      const hip = new THREE.Group();
      hip.position.set(x, -0.06, z);
      this.rear.add(hip);
      hip.add(meshOf([
        at(upperHindGeo, 0, -0.14, -0.04, 0.34, 0, 0, [0.96, 1.0, 1.15])
      ], M.tan));

      const knee = new THREE.Group();
      knee.position.set(0, -0.28, -0.10);
      hip.add(knee);
      knee.add(meshOf([
        at(shinGeo, 0, -0.13, 0.04, -0.34, 0, 0)
      ], M.tan));

      const paw = new THREE.Group();
      paw.position.set(0, -0.26, 0.08);
      knee.add(paw);
      paw.add(meshOf([
        at(new RoundedBoxGeometry(0.105, 0.072, 0.145, 2, 0.03), 0, -0.044, 0.025),
        at(sphere(0.026, 8, 6), -0.032, -0.056, 0.088, 0, 0, 0, [0.9, 0.85, 1.2]),
        at(sphere(0.028, 8, 6), 0, -0.056, 0.096, 0, 0, 0, [0.9, 0.85, 1.25]),
        at(sphere(0.026, 8, 6), 0.032, -0.056, 0.088, 0, 0, 0, [0.9, 0.85, 1.2])
      ], M.cream));
      return { hip, knee, paw };
    };

    this.legFL = makeFrontLeg(-0.165, 0.09);
    this.legFR = makeFrontLeg(0.165, 0.09);
    this.legBL = makeHindLeg(-0.175, -0.05);
    this.legBR = makeHindLeg(0.175, -0.05);

    // ---- Bushy Curved German Shepherd Plume Saber Tail ----
    this.tail = [];
    let parent = this.rear;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0.05 : 0, i === 0 ? -0.29 : -0.22);
      parent.add(seg);
      const r = 0.068 - i * 0.015;
      seg.add(meshOf([
        at(capsule(r, 0.20), 0, 0, -0.11, Math.PI / 2)
      ], i === 0 ? M.tan : M.saddle));
      this.tail.push(seg);
      parent = seg;
    }

    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.58, 20),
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

  setCosmetic() { /* Police K-9 GSD coat & harness */ }

  update(dt, s = {}) {
    const mode = s.mode || this.state || 'run';
    this.setState(mode);
    this.stateT += dt;
    const speed = Math.max(0, s.speed || 0);

    if (mode === 'capture' || mode === 'alert') {
      // Aggressive K-9 Guard & Bark Stance beside captured runner!
      const barkPhase = this.stateT * 14.5;
      const barkSnap = Math.max(0, Math.sin(barkPhase));
      const lunge = Math.sin(this.stateT * 7.2) * 0.05;

      this.body.position.y = 0.72 + barkSnap * 0.04;
      this.body.rotation.x = -0.10 - barkSnap * 0.06;
      this.chest.rotation.x = -0.12 - barkSnap * 0.08;
      this.rear.rotation.x = 0.14;

      // Wide planted guard legs
      this.legFL.hip.rotation.x = -0.28 + lunge;
      this.legFR.hip.rotation.x = -0.20 - lunge;
      this.legFL.knee.rotation.x = 0.14;
      this.legFR.knee.rotation.x = 0.10;
      this.legFL.paw.rotation.x = 0.14;
      this.legFR.paw.rotation.x = 0.10;

      this.legBL.hip.rotation.x = 0.24;
      this.legBR.hip.rotation.x = 0.28;
      this.legBL.knee.rotation.x = -0.22;
      this.legBR.knee.rotation.x = -0.24;
      this.legBL.paw.rotation.x = 0;
      this.legBR.paw.rotation.x = 0;

      // Head pitched up toward hoisted runner, jaw snapping open for barks!
      this.head.rotation.x = -0.34 - barkSnap * 0.16;
      this.head.rotation.y = Math.sin(this.stateT * 3.8) * 0.14;
      if (this.jaw) this.jaw.rotation.x = 0.12 + barkSnap * 0.42;

      for (let i = 0; i < this.tail.length; i++) {
        const t = this.tail[i];
        t.rotation.x = (i === 0 ? 0.35 : 0.18);
        t.rotation.y = Math.sin(this.stateT * 15 - i * 0.7) * 0.34;
      }
      this.root.rotation.z = 0;
      if (this.blob) this.blob.material.opacity = 0.34;
      return;
    }

    if (mode === 'walk') {
      // Weighty 4-beat GSD patrol walk synced tightly to ground speed (zero sliding!)
      const stride = 0.92;
      this.phase += dt * (Math.max(0.9, speed) / stride) * Math.PI * 2;
      const p = this.phase;
      const walkSwing = (leg, phase, isHind) => {
        const s = Math.sin(phase);
        const lift = Math.max(0, Math.cos(phase));
        leg.hip.rotation.x = -s * (isHind ? 0.44 : 0.48);
        leg.knee.rotation.x = (isHind ? 0.38 : -0.52) * lift;
        leg.paw.rotation.x = lift * 0.28 - Math.max(0, s) * 0.14;
      };
      // Classic diagonal walk: FL+BR advance while FR+BL stay firmly planted
      walkSwing(this.legFL, p, false);
      walkSwing(this.legBR, p + 0.35, true);
      walkSwing(this.legFR, p + Math.PI, false);
      walkSwing(this.legBL, p + Math.PI + 0.35, true);
      this.body.position.y = 0.74 + Math.abs(Math.sin(p)) * 0.036;
      this.body.rotation.x = Math.sin(p * 2) * 0.022;
      this.chest.rotation.x = -0.04 + Math.sin(p) * 0.025;
      this.rear.rotation.x = 0.04 - Math.sin(p) * 0.025;
      this.head.rotation.x = -0.10 + Math.sin(p * 2) * 0.035;
      this.head.rotation.y = Math.sin(this.stateT * 1.9) * 0.10;
      if (this.jaw) this.jaw.rotation.x = 0.10 + Math.max(0, Math.sin(p)) * 0.07;
      for (let i = 0; i < this.tail.length; i++) {
        const t = this.tail[i];
        t.rotation.x = (i === 0 ? -0.32 : 0.20);
        t.rotation.y = Math.sin(this.stateT * 6.0 - i * 0.55) * 0.26;
      }
      this.root.rotation.z = Math.sin(p) * 0.026;
      if (this.blob) this.blob.material.opacity = 0.34;
      return;
    }

    if (mode === 'idle' || mode === 'pose' || speed < 0.2) {
      // Alert sitting/standing watch stance
      const breath = Math.sin(this.stateT * 2.6);
      this.body.position.y = 0.77 + breath * 0.012;
      this.body.rotation.x = -0.02;
      this.chest.rotation.x = -0.06;
      this.rear.rotation.x = 0.08;
      for (const leg of [this.legFL, this.legFR, this.legBL, this.legBR]) {
        leg.hip.rotation.x = 0;
        leg.knee.rotation.x = 0;
        leg.paw.rotation.x = 0;
      }
      this.head.rotation.x = -0.08 + breath * 0.03;
      this.head.rotation.y = Math.sin(this.stateT * 1.1) * 0.16;
      if (this.jaw) this.jaw.rotation.x = 0.16 + Math.max(0, Math.sin(this.stateT * 6.5)) * 0.12;
      for (let i = 0; i < this.tail.length; i++) {
        const t = this.tail[i];
        t.rotation.x = (i === 0 ? -0.45 : 0.28);
        t.rotation.y = Math.sin(this.stateT * 3.2 - i * 0.6) * 0.18;
      }
      this.root.rotation.z = 0;
      if (this.blob) this.blob.material.opacity = 0.32;
      return;
    }

    // Athletic German Shepherd Gallop
    const stride = 2.45 + Math.min(1.4, speed * 0.04);
    this.phase += dt * (speed / stride) * Math.PI * 2;
    const p = this.phase;

    const front = Math.sin(p);
    const back = Math.sin(p - 0.9);

    this.chest.rotation.x = -0.05 + front * 0.12;
    this.rear.rotation.x = 0.06 - back * 0.14;
    this.body.position.y = 0.76 + Math.max(0, Math.sin(p)) * 0.085;
    this.body.rotation.x = front * 0.055;

    const swing = (leg, phase, reach, kneeBend) => {
      leg.hip.rotation.x = Math.sin(phase) * reach;
      leg.knee.rotation.x = -Math.max(0, Math.sin(phase - 0.8)) * kneeBend;
      leg.paw.rotation.x = Math.max(0, Math.sin(phase - 1.4)) * 0.35;
    };
    swing(this.legFL, p, 0.56, 0.82);
    swing(this.legFR, p + 1.05, 0.56, 0.82);
    swing(this.legBL, p - 0.85, 0.66, 0.95);
    swing(this.legBR, p + 0.35, 0.66, 0.95);

    for (let i = 0; i < this.tail.length; i++) {
      const t = this.tail[i];
      t.rotation.x = (i === 0 ? -0.32 : 0.24) + Math.sin(p * 0.5 - i * 0.7) * 0.14;
      t.rotation.y = Math.sin(p * 0.45 - i * 0.8) * 0.24;
    }

    this.head.rotation.x = 0.04 - front * 0.08;
    this.head.rotation.y = (s.lean || 0) * -0.28;
    if (this.jaw) this.jaw.rotation.x = 0.14 + Math.max(0, Math.sin(p)) * 0.10;

    this.lean += ((s.lean || 0) - this.lean) * Math.min(1, dt * 8);
    this.root.rotation.z = -this.lean * 0.12;

    if (this.blob) this.blob.material.opacity = 0.22 + Math.max(0, -Math.sin(p)) * 0.16;
  }

  dispose() {
    this.root.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
    for (const m of Object.values(this.mats)) m.dispose?.();
    this.blob?.material.dispose();
  }
}
