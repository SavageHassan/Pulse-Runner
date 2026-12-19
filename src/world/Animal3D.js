import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { getRealismMaps } from './CharacterRealism.js';

/**
 * Sheru — Punjab Police K-9 German Shepherd Guard Dog.
 *
 * Upgraded anatomy with seamless painted GSD saddle-coat texture (eliminating
 * patchy overlapping black spheres & z-fighting!), contoured tactical K-9 vest
 * with real "K-9" emblem patches, smooth curved ears & feathered saber tail,
 * expressive wedge head, and grounded paw-synced walk/gallop/bark animations.
 */

const sphere = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const capsule = (r, len) => new THREE.CapsuleGeometry(r, Math.max(0.01, len), 6, 12);

function latheProfile(pts, segs = 18) {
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

let _cachedCoatTex = null;
let _cachedK9PatchTex = null;

function getGsdCoatTex() {
  if (_cachedCoatTex) return _cachedCoatTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Rich warm golden-tan base coat
  ctx.fillStyle = '#c9823c';
  ctx.fillRect(0, 0, 512, 512);

  // Smoothly blended black-and-mahogany saddle mantle along the dorsal ridge
  const saddle = ctx.createRadialGradient(256, 250, 26, 256, 250, 220);
  saddle.addColorStop(0.0, '#1a1513');
  saddle.addColorStop(0.55, '#221a16');
  saddle.addColorStop(0.76, 'rgba(72, 42, 22, 0.72)');
  saddle.addColorStop(1.0, 'rgba(201, 130, 60, 0)');
  ctx.fillStyle = saddle;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle cream underbelly band near top/bottom UV seam
  const belly = ctx.createLinearGradient(0, 0, 0, 512);
  belly.addColorStop(0, 'rgba(238, 208, 162, 0.80)');
  belly.addColorStop(0.14, 'rgba(238, 208, 162, 0)');
  belly.addColorStop(0.86, 'rgba(238, 208, 162, 0)');
  belly.addColorStop(1, 'rgba(238, 208, 162, 0.80)');
  ctx.fillStyle = belly;
  ctx.fillRect(0, 0, 512, 512);

  // Fine directional fur brush strokes for authentic coat grain
  for (let i = 0; i < 1800; i++) {
    const x = (i * 89) % 512;
    const y = (i * 157) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 224, 178, 0.09)' : 'rgba(20, 14, 10, 0.14)';
    ctx.fillRect(x, y, 2, 11);
  }

  _cachedCoatTex = new THREE.CanvasTexture(c);
  _cachedCoatTex.colorSpace = THREE.SRGBColorSpace;
  _cachedCoatTex.anisotropy = 4;
  return _cachedCoatTex;
}

function getK9PatchTex() {
  if (_cachedK9PatchTex) return _cachedK9PatchTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0f1c30';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 84);
  ctx.fillStyle = '#fde047';
  ctx.font = '900 50px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE K-9', 128, 50);
  _cachedK9PatchTex = new THREE.CanvasTexture(c);
  _cachedK9PatchTex.colorSpace = THREE.SRGBColorSpace;
  _cachedK9PatchTex.anisotropy = 4;
  return _cachedK9PatchTex;
}

/** Build a smooth sculpted triangular German Shepherd ear with concave inner face (zero z-fighting!). */
function makeEarGeometry(mirror = 1) {
  const s = new THREE.Shape();
  s.moveTo(-0.070, 0);
  s.quadraticCurveTo(-0.076, 0.11, -0.024, 0.22);
  s.quadraticCurveTo(0, 0.245, 0.022, 0.215);
  s.quadraticCurveTo(0.068, 0.10, 0.064, 0);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.026, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.010, bevelSegments: 3
  });
  geo.translate(0, 0, -0.013);
  if (mirror < 0) geo.scale(-1, 1, 1);
  return geo;
}

/** Build a smooth curved feathered German Shepherd saber tail along a CatmullRomCurve3. */
function makeTailGeometry() {
  const pts = [
    new THREE.Vector3(0, 0.0, 0.0),
    new THREE.Vector3(0, -0.04, -0.18),
    new THREE.Vector3(0, -0.12, -0.36),
    new THREE.Vector3(0, -0.16, -0.50),
    new THREE.Vector3(0, -0.08, -0.60)
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 16;
  const radSegs = 10;
  const geo = new THREE.TubeGeometry(curve, segs, 0.068, radSegs, false);
  const pos = geo.getAttribute('position');
  const tmp = new THREE.Vector3();
  const center = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, center);
    // Thick plume base tapering gracefully to a feathered brush tip
    const taper = Math.sin(t * Math.PI * 0.72 + 0.35) * (1 - t * 0.58) + 0.14;
    for (let j = 0; j <= radSegs; j++) {
      const idx = i * (radSegs + 1) + j;
      tmp.fromBufferAttribute(pos, idx).sub(center);
      tmp.x *= taper * 0.85;
      tmp.y *= taper * 1.18;
      tmp.z *= taper;
      tmp.add(center);
      pos.setXYZ(idx, tmp.x, tmp.y, tmp.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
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
    const coatTex = getGsdCoatTex();
    const k9Tex = getK9PatchTex();

    this.mats = {
      coat: new THREE.MeshPhysicalMaterial({
        color: 0xffffff, map: coatTex, roughness: 0.76, sheen: 0.55, sheenRoughness: 0.72,
        sheenColor: new THREE.Color(0xe6aa68), bumpMap: furBump, bumpScale: 0.012
      }),
      tan: new THREE.MeshPhysicalMaterial({
        color: 0xc8803a, roughness: 0.78, sheen: 0.52, sheenRoughness: 0.74,
        sheenColor: new THREE.Color(0xe8ac6e), bumpMap: furBump, bumpScale: 0.012
      }),
      saddle: new THREE.MeshPhysicalMaterial({
        color: 0x1c1614, roughness: 0.78, sheen: 0.45, sheenRoughness: 0.70,
        sheenColor: new THREE.Color(0x4b3b31), bumpMap: furBump, bumpScale: 0.012
      }),
      cream: new THREE.MeshPhysicalMaterial({
        color: 0xe9cb99, roughness: 0.76, sheen: 0.55, sheenRoughness: 0.75, bumpMap: furBump, bumpScale: 0.010
      }),
      earInner: new THREE.MeshPhysicalMaterial({ color: 0xc9837a, roughness: 0.65, sheen: 0.35 }),
      nose: new THREE.MeshPhysicalMaterial({ color: 0x0f0e0e, roughness: 0.14, metalness: 0.05, clearcoat: 0.92, clearcoatRoughness: 0.08 }),
      eyeIris: new THREE.MeshPhysicalMaterial({ color: 0x6b3a10, roughness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.03 }),
      pupil: new THREE.MeshPhysicalMaterial({ color: 0x090807, roughness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.02 }),
      catchlight: new THREE.MeshBasicMaterial({ color: 0xf8fafc }),
      maw: new THREE.MeshStandardMaterial({ color: 0x7f1d28, roughness: 0.56 }),
      tongue: new THREE.MeshStandardMaterial({ color: 0xe36b7a, roughness: 0.48 }),
      tooth: new THREE.MeshStandardMaterial({ color: 0xf8f5ee, roughness: 0.28 }),
      claw: new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.42 }),
      collar: new THREE.MeshStandardMaterial({ color: 0xa61c1c, roughness: 0.40 }),
      vest: new THREE.MeshStandardMaterial({ color: 0x13223b, roughness: 0.52, metalness: 0.14 }),
      k9Patch: new THREE.MeshStandardMaterial({
        map: k9Tex, color: 0xffffff, emissive: 0xf59e0b, emissiveIntensity: 0.14, roughness: 0.38
      }),
      brass: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.20, metalness: 0.88 })
    };

    this._build();
  }

  _build() {
    const M = this.mats;

    // ---- Athletic Seamless GSD Spine ----
    this.body = new THREE.Group();
    this.body.position.y = 0.78;
    this.root.add(this.body);

    this.chest = new THREE.Group();
    this.chest.position.set(0, 0.02, 0.34);
    this.body.add(this.chest);

    this.rear = new THREE.Group();
    this.rear.position.set(0, -0.05, -0.36);
    this.body.add(this.rear);

    // Sculpted seamless torso using painted coat texture (zero blotchy z-fighting spheres!)
    const torsoGeo = latheProfile([
      [0.01, -0.44], [0.16, -0.34], [0.22, -0.14], [0.25, 0.08], [0.275, 0.24], [0.21, 0.38], [0.01, 0.44]
    ], 20);
    torsoGeo.rotateX(Math.PI / 2);
    torsoGeo.scale(0.84, 1.0, 1.06);
    torsoGeo.translate(0, -0.02, 0.02);
    this.chest.add(meshOf([torsoGeo], M.coat));

    // Muscular golden-tan shoulders, deep chest keel, and proud angled shepherd neck
    this.chest.add(meshOf([
      at(sphere(0.145, 14, 10), -0.155, -0.05, 0.14, 0, 0, 0, [0.80, 1.15, 1.12]),
      at(sphere(0.145, 14, 10), 0.155, -0.05, 0.14, 0, 0, 0, [0.80, 1.15, 1.12]),
      at(sphere(0.148, 12, 10), 0, -0.12, 0.26, 0.30, 0, 0, [0.82, 1.02, 1.06]),
      at(capsule(0.132, 0.29), 0, 0.18, 0.30, 0.52, 0, 0, [0.92, 1.0, 1.04])
    ], M.tan));

    // Smooth dorsal neck ruff blending seamlessly into saddle coat
    this.chest.add(meshOf([
      at(capsule(0.105, 0.26), 0, 0.23, 0.25, 0.52, 0, 0, [0.92, 1.0, 0.85])
    ], M.saddle));

    // Cream chest bib & tucked underbelly fluff
    this.chest.add(meshOf([
      at(sphere(0.132, 12, 10), 0, -0.16, 0.25, 0.30, 0, 0, [0.76, 0.88, 1.02]),
      at(sphere(0.120, 10, 8), 0, -0.22, -0.02, 0, 0, 0, [0.76, 0.48, 1.18])
    ], M.cream, { cast: false }));

    // ---- Contoured Police K-9 Tactical Harness + Real "POLICE K-9" Side Patches ----
    const vestSaddle = new RoundedBoxGeometry(0.47, 0.145, 0.44, 4, 0.068);
    vestSaddle.translate(0, 0.168, -0.02);
    this.chest.add(meshOf([
      vestSaddle,
      // Wraparound girth strap & chest plate
      at(new THREE.TorusGeometry(0.246, 0.024, 10, 26), 0, -0.02, -0.03, Math.PI / 2 - 0.10, 0, 0, [0.96, 1.0, 1.04]),
      at(new RoundedBoxGeometry(0.125, 0.075, 0.34, 3, 0.028), 0, -0.06, 0.20, -0.44),
      // Padded shoulder straps
      at(new RoundedBoxGeometry(0.056, 0.034, 0.22, 2, 0.014), -0.155, 0.195, 0.13, 0.30),
      at(new RoundedBoxGeometry(0.056, 0.034, 0.22, 2, 0.014), 0.155, 0.195, 0.13, 0.30)
    ], M.vest));

    // Real painted "POLICE K-9" velcro side patches
    const patchGeo = new THREE.PlaneGeometry(0.24, 0.088);
    const pL = new THREE.Mesh(patchGeo, M.k9Patch);
    pL.position.set(-0.238, 0.165, -0.02);
    pL.rotation.y = -Math.PI / 2;
    const pR = new THREE.Mesh(patchGeo, M.k9Patch);
    pR.position.set(0.238, 0.165, -0.02);
    pR.rotation.y = Math.PI / 2;
    this.chest.add(pL, pR);

    // Stitched red leather collar + brass badge, D-ring leash loop & side buckles
    this.chest.add(meshOf([
      at(new THREE.TorusGeometry(0.154, 0.026, 8, 22), 0, 0.195, 0.33, Math.PI / 2 + 0.52, 0, 0)
    ], M.collar));
    this.chest.add(meshOf([
      at(new THREE.CylinderGeometry(0.042, 0.042, 0.014, 14), 0, 0.045, 0.47, Math.PI / 2 - 0.25),
      at(new THREE.TorusGeometry(0.036, 0.010, 8, 16), 0, 0.252, -0.02, 0, Math.PI / 2, 0),
      at(new RoundedBoxGeometry(0.028, 0.040, 0.054, 1, 0.008), -0.236, 0.02, -0.04),
      at(new RoundedBoxGeometry(0.028, 0.040, 0.054, 1, 0.008), 0.236, 0.02, -0.04)
    ], M.brass, { cast: false }));

    // ---- Sloped Croup & Muscular Hindquarters (clean smooth saddle coat) ----
    const hipGeo = latheProfile([
      [0.01, -0.34], [0.145, -0.22], [0.215, -0.02], [0.205, 0.18], [0.15, 0.30], [0.01, 0.36]
    ], 18);
    hipGeo.rotateX(Math.PI / 2 - 0.09);
    hipGeo.scale(0.88, 0.96, 1.0);
    hipGeo.translate(0, -0.01, 0.08);
    this.rear.add(meshOf([hipGeo], M.coat));
    this.rear.add(meshOf([
      at(sphere(0.156, 14, 10), -0.14, -0.05, -0.04, 0, 0, 0, [0.80, 1.18, 1.14]),
      at(sphere(0.156, 14, 10), 0.14, -0.05, -0.04, 0, 0, 0, [0.80, 1.18, 1.14])
    ], M.tan));

    // ---- Sculpted Aristocratic Wedge German Shepherd Head ----
    this.head = new THREE.Group();
    this.head.position.set(0, 0.33, 0.44);
    this.chest.add(this.head);

    const muzzleGeo = latheProfile([
      [0.008, 0.0], [0.048, 0.05], [0.072, 0.17], [0.098, 0.31]
    ], 14);
    const earGeoL = makeEarGeometry(1);
    const earGeoR = makeEarGeometry(-1);

    this.head.add(meshOf([
      at(sphere(0.150, 16, 12), 0, 0.02, -0.01, 0, 0, 0, [0.90, 0.88, 1.16]),
      at(sphere(0.082, 12, 10), -0.080, -0.032, 0.04, 0, 0, 0, [0.84, 0.82, 1.06]),
      at(sphere(0.082, 12, 10), 0.080, -0.032, 0.04, 0, 0, 0, [0.84, 0.82, 1.06]),
      at(muzzleGeo, 0, -0.030, 0.345, -Math.PI / 2, 0, 0, [0.88, 1.0, 0.78])
    ], M.tan));

    // Sleek dark Shepherd mask across brow, muzzle bridge & rounded erect ears
    this.head.add(meshOf([
      at(sphere(0.122, 14, 10), 0, 0.062, 0.008, 0, 0, 0, [0.84, 0.66, 1.08]),
      at(capsule(0.044, 0.18), 0, -0.006, 0.225, Math.PI / 2 + 0.06, 0, 0, [0.95, 1.0, 0.64]),
      at(earGeoL, -0.095, 0.115, -0.045, 0.16, 0.18, 0.16),
      at(earGeoR, 0.095, 0.115, -0.045, 0.16, -0.18, -0.16)
    ], M.saddle));

    // Smooth forward-facing inner pink ear pockets sitting cleanly in front of ear backs
    const innerEar = makeEarGeometry(1);
    innerEar.scale(0.60, 0.70, 0.35);
    this.head.add(meshOf([
      at(innerEar, -0.094, 0.125, -0.022, 0.18, 0.18, 0.16),
      at(innerEar, 0.094, 0.125, -0.022, 0.18, -0.18, -0.16)
    ], M.earInner, { cast: false }));

    // Cream eyebrow pips + soft cheek tufts
    this.head.add(meshOf([
      at(sphere(0.022, 8, 6), -0.056, 0.082, 0.132, 0, 0, 0.24, [1.22, 0.70, 0.68]),
      at(sphere(0.022, 8, 6), 0.056, 0.082, 0.132, 0, 0, -0.24, [1.22, 0.70, 0.68])
    ], M.cream, { cast: false }));

    // Wet sculpted nose & canine fangs
    this.head.add(meshOf([
      at(new RoundedBoxGeometry(0.062, 0.046, 0.052, 3, 0.022), 0, -0.028, 0.350)
    ], M.nose));
    this.head.add(meshOf([
      at(new THREE.ConeGeometry(0.011, 0.036, 6), -0.032, -0.056, 0.282, Math.PI),
      at(new THREE.ConeGeometry(0.011, 0.036, 6), 0.032, -0.056, 0.282, Math.PI)
    ], M.tooth, { cast: false }));

    // Articulated Lower Jaw pivot
    this.jaw = new THREE.Group();
    this.jaw.position.set(0, -0.070, 0.06);
    this.head.add(this.jaw);
    this.jaw.add(meshOf([
      at(new RoundedBoxGeometry(0.100, 0.040, 0.205, 3, 0.018), 0, -0.024, 0.13, 0.08)
    ], M.tan));
    this.jaw.add(meshOf([
      at(new RoundedBoxGeometry(0.088, 0.022, 0.155, 2, 0.010), 0, -0.004, 0.13)
    ], M.maw, { cast: false }));
    this.jaw.add(meshOf([
      at(new RoundedBoxGeometry(0.060, 0.015, 0.138, 2, 0.007), 0, -0.012, 0.18, 0.28)
    ], M.tongue, { cast: false }));
    this.jaw.add(meshOf([
      at(new THREE.ConeGeometry(0.009, 0.028, 6), -0.026, 0.006, 0.205),
      at(new THREE.ConeGeometry(0.009, 0.028, 6), 0.026, 0.006, 0.205)
    ], M.tooth, { cast: false }));

    // Alert dark-amber eyes with sharp pupil & catchlights
    this.head.add(meshOf([
      at(sphere(0.024, 10, 8), -0.066, 0.046, 0.140),
      at(sphere(0.024, 10, 8), 0.066, 0.046, 0.140)
    ], M.eyeIris, { cast: false }));
    this.head.add(meshOf([
      at(sphere(0.015, 8, 6), -0.068, 0.046, 0.157),
      at(sphere(0.015, 8, 6), 0.068, 0.046, 0.157)
    ], M.pupil, { cast: false }));
    this.head.add(meshOf([
      at(sphere(0.007, 6, 6), -0.062, 0.054, 0.167),
      at(sphere(0.007, 6, 6), 0.072, 0.054, 0.167)
    ], M.catchlight, { cast: false }));

    // ---- 4 Sculpted Angulated GSD Legs + Detailed Paws with Claws ----
    const upperFrontGeo = latheProfile([
      [0.046, -0.15], [0.060, -0.04], [0.084, 0.10], [0.072, 0.16], [0.01, 0.17]
    ], 12);
    const upperHindGeo = latheProfile([
      [0.052, -0.16], [0.072, -0.02], [0.104, 0.11], [0.086, 0.17], [0.01, 0.18]
    ], 12);
    const shinGeo = latheProfile([
      [0.034, -0.14], [0.040, 0.0], [0.050, 0.13], [0.01, 0.14]
    ], 10);

    const buildPawParts = () => ([
      at(new RoundedBoxGeometry(0.106, 0.070, 0.144, 3, 0.032), 0, -0.044, 0.025),
      at(sphere(0.025, 8, 6), -0.032, -0.055, 0.088, 0, 0, 0, [0.9, 0.85, 1.2]),
      at(sphere(0.027, 8, 6), 0, -0.055, 0.096, 0, 0, 0, [0.9, 0.85, 1.25]),
      at(sphere(0.025, 8, 6), 0.032, -0.055, 0.088, 0, 0, 0, [0.9, 0.85, 1.2])
    ]);
    const buildClawParts = () => ([
      at(new THREE.ConeGeometry(0.010, 0.024, 5), -0.032, -0.068, 0.116, Math.PI * 0.56),
      at(new THREE.ConeGeometry(0.010, 0.024, 5), 0, -0.068, 0.125, Math.PI * 0.56),
      at(new THREE.ConeGeometry(0.010, 0.024, 5), 0.032, -0.068, 0.116, Math.PI * 0.56)
    ]);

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
      paw.add(meshOf(buildPawParts(), M.cream));
      paw.add(meshOf(buildClawParts(), M.claw, { cast: false }));
      return { hip, knee, paw };
    };

    const makeHindLeg = (x, z) => {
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
      paw.add(meshOf(buildPawParts(), M.cream));
      paw.add(meshOf(buildClawParts(), M.claw, { cast: false }));
      return { hip, knee, paw };
    };

    this.legFL = makeFrontLeg(-0.162, 0.13);
    this.legFR = makeFrontLeg(0.162, 0.13);
    this.legBL = makeHindLeg(-0.172, -0.04);
    this.legBR = makeHindLeg(0.172, -0.04);

    // ---- Smooth Continuous Curved Feathered GSD Saber Tail ----
    this.tailRoot = new THREE.Group();
    this.tailRoot.position.set(0, 0.06, -0.24);
    this.rear.add(this.tailRoot);
    this.tailRoot.add(meshOf([makeTailGeometry()], M.saddle));

    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.49, 22),
      new THREE.MeshBasicMaterial({ color: 0x0d0906, transparent: true, opacity: 0.30, depthWrite: false })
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
      // Alert planted K-9 Guard & Bark Stance beside the arrested runner
      const barkPhase = this.stateT * 12.5;
      const barkSnap = Math.max(0, Math.sin(barkPhase));
      const lunge = Math.sin(this.stateT * 6.2) * 0.035;

      this.body.position.y = 0.72 + barkSnap * 0.03;
      this.body.rotation.x = -0.08 - barkSnap * 0.05;
      this.chest.rotation.x = -0.10 - barkSnap * 0.06;
      this.rear.rotation.x = 0.12;

      this.legFL.hip.rotation.x = -0.24 + lunge;
      this.legFR.hip.rotation.x = -0.18 - lunge;
      this.legFL.knee.rotation.x = 0.12;
      this.legFR.knee.rotation.x = 0.08;
      this.legFL.paw.rotation.x = 0.12;
      this.legFR.paw.rotation.x = 0.08;

      this.legBL.hip.rotation.x = 0.20;
      this.legBR.hip.rotation.x = 0.24;
      this.legBL.knee.rotation.x = -0.18;
      this.legBR.knee.rotation.x = -0.20;
      this.legBL.paw.rotation.x = 0;
      this.legBR.paw.rotation.x = 0;

      this.head.rotation.x = -0.28 - barkSnap * 0.14;
      this.head.rotation.y = Math.sin(this.stateT * 3.0) * 0.10;
      if (this.jaw) this.jaw.rotation.x = 0.10 + barkSnap * 0.36;

      if (this.tailRoot) {
        this.tailRoot.rotation.x = 0.26;
        this.tailRoot.rotation.y = Math.sin(this.stateT * 11.0) * 0.28;
      }
      this.root.rotation.z = 0;
      if (this.blob) this.blob.material.opacity = 0.32;
      return;
    }

    if (mode === 'walk') {
      const stride = 0.56;
      this.phase += dt * (Math.max(0.85, speed) / stride) * Math.PI * 2;
      const p = this.phase;
      const walkSwing = (leg, phase, isHind) => {
        const s = Math.sin(phase);
        const lift = Math.max(0, Math.cos(phase));
        leg.hip.rotation.x = -s * (isHind ? 0.50 : 0.54);
        leg.knee.rotation.x = (isHind ? 0.44 : -0.58) * lift;
        leg.paw.rotation.x = lift * 0.30 - Math.max(0, s) * 0.16;
      };
      walkSwing(this.legFL, p, false);
      walkSwing(this.legBR, p + 0.35, true);
      walkSwing(this.legFR, p + Math.PI, false);
      walkSwing(this.legBL, p + Math.PI + 0.35, true);
      this.body.position.y += ((0.74 + Math.abs(Math.sin(p)) * 0.042) - this.body.position.y) * Math.min(1, dt * 16);
      this.body.rotation.x += (Math.sin(p * 2) * 0.028 - this.body.rotation.x) * Math.min(1, dt * 16);
      this.chest.rotation.x = -0.04 + Math.sin(p) * 0.032;
      this.rear.rotation.x = 0.04 - Math.sin(p) * 0.032;
      this.head.rotation.x = -0.10 + Math.sin(p * 2) * 0.042;
      this.head.rotation.y = Math.sin(this.stateT * 2.1) * 0.09;
      if (this.jaw) this.jaw.rotation.x = 0.10 + Math.max(0, Math.sin(p)) * 0.08;
      if (this.tailRoot) {
        this.tailRoot.rotation.x = -0.08;
        this.tailRoot.rotation.y = Math.sin(this.stateT * 5.8) * 0.22;
      }
      this.root.rotation.z = Math.sin(p) * 0.030;
      if (this.blob) this.blob.material.opacity = 0.30;
      return;
    }

    if (mode === 'idle' || mode === 'pose' || speed < 0.2) {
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
      this.head.rotation.y = Math.sin(this.stateT * 1.1) * 0.14;
      if (this.jaw) this.jaw.rotation.x = 0.14 + Math.max(0, Math.sin(this.stateT * 6.0)) * 0.10;
      if (this.tailRoot) {
        this.tailRoot.rotation.x = -0.14;
        this.tailRoot.rotation.y = Math.sin(this.stateT * 3.0) * 0.16;
      }
      this.root.rotation.z = 0;
      if (this.blob) this.blob.material.opacity = 0.28;
      return;
    }

    // Athletic German Shepherd Gallop calibrated to root.scale = 0.68
    const stride = 1.20 + Math.min(0.65, speed * 0.025);
    this.phase += dt * (Math.max(1.2, speed) / stride) * Math.PI * 2;
    const p = this.phase;

    const front = Math.sin(p);
    const back = Math.sin(p - 0.9);
    const blendK = Math.min(1, dt * 16);

    this.chest.rotation.x += ((-0.05 + front * 0.15) - this.chest.rotation.x) * blendK;
    this.rear.rotation.x += ((0.06 - back * 0.16) - this.rear.rotation.x) * blendK;
    this.body.position.y += ((0.76 + Math.max(0, Math.sin(p)) * 0.095) - this.body.position.y) * blendK;
    this.body.rotation.x += ((front * 0.068) - this.body.rotation.x) * blendK;

    const swing = (leg, phase, reach, kneeBend) => {
      leg.hip.rotation.x = Math.sin(phase) * reach;
      leg.knee.rotation.x = -Math.max(0, Math.sin(phase - 0.8)) * kneeBend;
      leg.paw.rotation.x = Math.max(0, Math.sin(phase - 1.4)) * 0.38;
    };
    swing(this.legFL, p, 0.64, 0.90);
    swing(this.legFR, p + 1.05, 0.64, 0.90);
    swing(this.legBL, p - 0.85, 0.72, 1.02);
    swing(this.legBR, p + 0.35, 0.72, 1.02);

    if (this.tailRoot) {
      this.tailRoot.rotation.x = -0.05 + Math.sin(p * 0.5) * 0.14;
      this.tailRoot.rotation.y = Math.sin(p * 0.45) * 0.22;
    }

    this.head.rotation.x += ((0.04 - front * 0.09) - this.head.rotation.x) * blendK;
    this.head.rotation.y += (((s.lean || 0) * -0.28) - this.head.rotation.y) * blendK;
    if (this.jaw) this.jaw.rotation.x = 0.14 + Math.max(0, Math.sin(p)) * 0.10;

    this.lean += ((s.lean || 0) - this.lean) * Math.min(1, dt * 8);
    this.root.rotation.z = -this.lean * 0.12;

    if (this.blob) this.blob.material.opacity = 0.22 + Math.max(0, -Math.sin(p)) * 0.14;
  }

  dispose() {
    this.root.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
    for (const m of Object.values(this.mats)) m.dispose?.();
    this.blob?.material.dispose();
  }
}
