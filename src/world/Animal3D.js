import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { furShells, muscle, pair, rigid, sculpt, toSkin } from './Sculpt.js';
import { softShadowMaterial } from './SoftShadow.js';

/**
 * Sheru, the police German Shepherd, in metres (66 cm at the shoulder).
 *
 * One sculpted skin on a real skeleton, with fur grown from it. Feet are placed
 * on the road first and the legs solved to reach them, so they do not slide or
 * float whatever the body above is doing.
 */
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// name: [parent, rest position]
const BONES = {
  spine: [null, [0, 0.56, -0.04]],
  hips: ['spine', [0, 0.56, -0.14]],
  chest: ['spine', [0, 0.57, 0.04]],
  neck: ['chest', [0, 0.62, 0.24]],
  head: ['neck', [0, 0.82, 0.40]],
  jaw: ['head', [0, 0.808, 0.435]],
  tail1: ['hips', [0, 0.60, -0.37]],
  tail2: ['tail1', [0, 0.47, -0.47]],
  tail3: ['tail2', [0, 0.33, -0.52]]
};
for (const [n, s] of [['L', 1], ['R', -1]]) {
  BONES[`ear${n}`] = ['head', [s * 0.05, 0.90, 0.395]];
  BONES[`armA${n}`] = ['chest', [s * 0.085, 0.53, 0.19]];
  BONES[`armB${n}`] = [`armA${n}`, [s * 0.09, 0.355, 0.095]];
  BONES[`armC${n}`] = [`armB${n}`, [s * 0.09, 0.125, 0.155]];
  BONES[`legA${n}`] = ['hips', [s * 0.075, 0.54, -0.27]];
  BONES[`legB${n}`] = [`legA${n}`, [s * 0.088, 0.355, -0.18]];
  BONES[`legC${n}`] = [`legB${n}`, [s * 0.085, 0.185, -0.375]];
}
const NAMES = Object.keys(BONES), at = (n) => BONES[n][1];
const side = (s) => (s > 0 ? 'L' : 'R');

const BODY = [
  muscle('chest', [0, 0.525, 0.12], 0.176, undefined, undefined, { s: [0.72, 1.02, 1.32], k: 0.06 }),
  muscle('spine', [0, 0.565, 0.02], 0.128, [0, 0.572, -0.18], 0.105, { s: [0.88, 1, 1], k: 0.07 }),
  muscle('hips', [0, 0.562, -0.18], 0.108, [0, 0.545, -0.32], 0.092, { k: 0.06 }),
  muscle('chest', [0, 0.625, 0.14], 0.062, [0, 0.625, -0.04], 0.05, { k: 0.06 }),
  muscle('chest', [0, 0.50, 0.27], 0.07, undefined, undefined, { s: [1.05, 1.2, 0.9], k: 0.06 }),
  muscle('neck', [0, 0.60, 0.215], 0.126, [0, 0.775, 0.365], 0.090, { s: [1, 1, 1], k: 0.06 }),
  muscle('tail1', at('tail1'), 0.036, at('tail2'), 0.050, { k: 0.04 }),
  muscle('tail2', at('tail2'), 0.050, at('tail3'), 0.047, { k: 0.02 }),
  muscle('tail3', at('tail3'), 0.047, [0, 0.20, -0.51], 0.010, { k: 0.02 }),
  ...pair((s) => {
    const S = side(s), x = s * 0.09;
    const paw = (b, y, z) => [
      muscle(b, [x, 0.038, z], 0.035, [x, 0.032, z + 0.030], 0.031, { s: [1.05, 0.95, 1], k: 0.014 }),
      ...[-0.021, -0.007, 0.007, 0.021].map((o) => muscle(b, [x + o * 0.8, 0.026, z + 0.03], 0.013, [x + o * 1.1, 0.018, z + 0.058 - Math.abs(o) * 0.45], 0.0125, { k: 0.005 }))
    ];
    return [
      muscle(`armA${S}`, [s * 0.078, 0.575, 0.12], 0.062, [s * 0.09, 0.455, 0.22], 0.056, { s: [0.7, 1, 1], k: 0.05 }),
      muscle(`armA${S}`, [s * 0.088, 0.46, 0.20], 0.058, at(`armB${S}`), 0.042, { s: [0.85, 1, 1], k: 0.04 }),
      muscle(`armB${S}`, at(`armB${S}`), 0.045, at(`armC${S}`), 0.030, { k: 0.02 }),
      muscle(`armC${S}`, at(`armC${S}`), 0.031, [x, 0.045, 0.18], 0.029, { k: 0.015 }),
      ...paw(`armC${S}`, 0.03, 0.185),
      muscle(`legA${S}`, [s * 0.066, 0.545, -0.275], 0.094, at(`legB${S}`), 0.052, { s: [0.62, 1, 1.05], k: 0.05 }),
      muscle(`legB${S}`, at(`legB${S}`), 0.055, at(`legC${S}`), 0.028, { s: [0.85, 1, 1], k: 0.03 }),
      muscle(`legC${S}`, at(`legC${S}`), 0.029, [x, 0.045, -0.335], 0.027, { k: 0.015 }),
      ...paw(`legC${S}`, 0.03, -0.325)
    ];
  })
];
const HEAD = [
  muscle('neck', [0, 0.70, 0.30], 0.090, [0, 0.80, 0.375], 0.072, { s: [0.9, 1, 1], k: 0.04 }),
  muscle('head', [0, 0.862, 0.415], 0.074, undefined, undefined, { s: [0.92, 0.84, 1.08], k: 0.03 }),
  muscle('head', [0, 0.842, 0.47], 0.046, [0, 0.832, 0.592], 0.027, { s: [0.92, 0.84, 1], k: 0.022 }),
  muscle('head', [0, 0.836, 0.602], 0.018, undefined, undefined, { s: [1.05, 0.9, 0.8], k: 0.01 }),
  ...pair((s) => [
    muscle('head', [s * 0.040, 0.832, 0.425], 0.043, undefined, undefined, { k: 0.025 }),
    muscle('head', [s * 0.017, 0.879, 0.492], 0.0125, [s * 0.056, 0.897, 0.456], 0.0145, { k: 0.007 }),   // a scowl: the brow drops to the nose
    muscle('head', [s * 0.020, 0.852, 0.535], 0.0075, [s * 0.026, 0.842, 0.572], 0.007, { k: 0.006 }),
    muscle('head', [s * 0.0135, 0.816, 0.575], 0.017, [s * 0.026, 0.816, 0.49], 0.021, { k: 0.012 }),
    muscle('head', [s * 0.045, 0.869, 0.488], 0.014, undefined, undefined, { cut: true, k: 0.008 }),
    // Ears: tall, upright, cupped forward
    muscle(`ear${side(s)}`, [s * 0.048, 0.905, 0.395], 0.038, [s * 0.068, 1.006, 0.392], 0.010, { s: [1.25, 1, 0.42], k: 0.012 }),
    muscle(`ear${side(s)}`, [s * 0.047, 0.925, 0.417], 0.024, [s * 0.063, 0.985, 0.407], 0.006, { s: [1.25, 1, 0.55], cut: true, k: 0.006 })
  ])
];
const JAW = [
  muscle('jaw', [0, 0.800, 0.44], 0.031, [0, 0.790, 0.575], 0.015, { s: [1.05, 0.7, 1], k: 0.01 }),
];
const TONGUE = [muscle('jaw', [0, 0.806, 0.47], 0.017, [0, 0.800, 0.565], 0.013, { s: [1, 0.35, 1], k: 0.01 })];

const ss = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const rgb = (h) => new THREE.Color(h);
const TAN = rgb(0xb5692a), DEEP = rgb(0x7d3f17), CREAM = rgb(0xd0a266), BLACK = rgb(0x12100f), INNER = rgb(0x6e4a40);

/** Black saddle and mask over tan, cream underneath; last value is fur length. */
function coat(x, y, z, nx, ny, nz) {
  const wob = Math.sin(z * 23 + x * 17) * 0.02 + Math.sin(z * 51 - y * 33) * 0.008;
  const c = TAN.clone().lerp(DEEP, 0.4 * ss(Math.sin(z * 19 + y * 13), -0.2, 1));
  const body = ss(y, 0.40, 0.50);
  c.lerp(CREAM, ss(-ny, 0.15, 0.8) * 0.75);
  c.lerp(CREAM, ss(z, 0.24, 0.32) * ss(-ny + nz, 0.5, 1.2) * ss(0.70 - y, 0, 0.12) * 0.7);
  c.lerp(BLACK, ss(y + wob - Math.max(0, z - 0.16) * 0.55, 0.500, 0.575) * ss(ny, -0.5, 0.05) * body);
  if (z < -0.36 && y > 0.18) c.lerp(BLACK, 0.45 + 0.5 * ss(ny - nz, 0, 1));
  if (z < -0.30 && z > -0.42) c.lerp(CREAM, ss(-nz, 0.35, 0.9) * ss(0.55 - y, 0, 0.08) * ss(y, 0.30, 0.38) * 0.8);   // pale breeches, seen from behind
  let fur = 0.017;
  if (y < 0.40 && z > -0.42) fur = 0.005 + 0.012 * ss(y, 0.22, 0.40);
  if (z < -0.40 && y > 0.19) fur = 0.042;
  if (z > 0.14 && y > 0.52 && y < 0.80) fur = 0.030;
  if (Math.abs(x) < 0.05 && ny > 0.55 && y > 0.6 && z < 0.3) fur = 0.040;   // hackles up
  if (y < 0.055) { c.lerp(CREAM, 0.35); fur = 0.002; }
  return [c.r, c.g, c.b, fur];
}
function face(x, y, z, nx, ny, nz) {
  const c = TAN.clone(), ax = Math.abs(x);
  let fur = 0.026;
  if (y > 0.80 || z > 0.42) fur = 0.011;
  c.lerp(CREAM, ss(ax, 0.03, 0.06) * ss(0.86 - y, 0, 0.04) * 0.5);
  c.lerp(BLACK, ss(z + (y - 0.83) * 0.9, 0.485, 0.550) * 0.95);                          // muzzle
  c.lerp(BLACK, ss(0.023 - Math.hypot(ax - 0.044, y - 0.868), 0, 0.007) * ss(z, 0.43, 0.46)); // eye liner
  c.lerp(BLACK, ss(y - ax * 0.45, 0.862, 0.872) * ss(z, 0.45, 0.47) * 0.75);                 // dark brow
  c.lerp(BLACK, ss(y, 0.885, 0.915) * ss(0.44 - z, 0, 0.05) * 0.7);                      // crown
  if (z < 0.40) c.lerp(BLACK, ss(ny - nz, 0.1, 1) * 0.8);
  if (z > 0.475) fur = 0.004;
  if (y > 0.915) { fur = 0.005; c.lerp(BLACK, 0.9); if (nz > 0.45) { c.copy(INNER).lerp(BLACK, 0.7 * ss(y, 0.96, 1.0)); fur = 0; } }
  return [c.r, c.g, c.b, fur];
}

let parts = null;
function build() {
  if (parts) return parts;
  // The two halves are cut from the same muscles; the seam sits under the collar
  const body = sculpt({ muscles: BODY, cell: 0.0125, falloff: 0.05, bones: NAMES, paint: coat, clip: (x, y, z, d) => Math.max(d, y + z - 1.095) });
  const head = sculpt({ muscles: HEAD, cell: 0.0072, falloff: 0.035, bones: NAMES, paint: face, clip: (x, y, z, d) => Math.max(d, 1.07 - y - z) });
  const jaw = sculpt({ muscles: JAW, cell: 0.006, falloff: 0.03, bones: NAMES, paint: (x, y, z, nx, ny) => { const c = ny > 0.5 ? rgb(0x3a1216) : BLACK.clone().lerp(TAN, ss(0.52 - z, 0, 0.06)); return [c.r, c.g, c.b, ny > 0.2 ? 0 : 0.004]; } });
  const skin = BufferGeometryUtils.mergeGeometries([body, head, jaw]);
  const tongue = sculpt({ muscles: TONGUE, cell: 0.005, falloff: 0.03, bones: NAMES });
  // Harness: the dog's own surface, pushed out a little and cut to shape
  const harness = sculpt({
    muscles: BODY.filter((m) => !/^(arm[BC]|leg|tail)/.test(m.bone)), cell: 0.0105, falloff: 0.05, bones: NAMES,
    clip: (x, y, z, d) => {
      const saddle = Math.max(0.565 - y - Math.max(0, 0.02 - Math.abs(z - 0.06)) * 0.4, Math.abs(z - 0.05) - 0.115);
      const girth = Math.abs(z + 0.015) - 0.021, chest = Math.max(Math.abs(y - 0.70 + z * 0.62) - 0.020, 0.07 - z);
      return Math.max(d - 0.021, -(d - 0.006), Math.min(saddle, girth, chest));
    }
  });
  const h = NAMES.indexOf('head'), j = NAMES.indexOf('jaw'), eyes = [], glint = [], ivory = [], spark = [], lids = [];
  for (const s of [-1, 1]) {
    eyes.push(rigid(new THREE.SphereGeometry(0.0135, 18, 14).translate(s * 0.0405, 0.8665, 0.4790), h));
    glint.push(rigid(new THREE.SphereGeometry(0.0062, 12, 10).translate(s * 0.0425, 0.8665, 0.4882), h));
    spark.push(rigid(new THREE.SphereGeometry(0.0020, 8, 6).translate(s * 0.0430 + 0.002, 0.8695, 0.4930), h));
    // Upper lid: a dark cap over the eye, lowest at the nose
    lids.push(rigid(new THREE.SphereGeometry(0.0158, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.42).rotateX(0.42).rotateZ(s * 0.5).translate(s * 0.0405, 0.8665, 0.4790), h));
    // Nostrils sit proud of the nose as two dark commas
    glint.push(rigid(new THREE.SphereGeometry(0.0052, 10, 8).scale(1, 0.8, 0.6).translate(s * 0.0095, 0.8390, 0.6235), h));
    const tooth = (x, y, z, r, len, dir, b) => ivory.push(rigid(new THREE.ConeGeometry(r, len, 7).rotateX(dir > 0 ? 0 : Math.PI).translate(s * x, y, z), b));
    tooth(0.0175, 0.800, 0.585, 0.0062, 0.034, -1, h); tooth(0.0160, 0.812, 0.571, 0.0055, 0.028, 1, j);
    for (let i = 0; i < 4; i++) { tooth(0.0205 + i * 0.0018, 0.804, 0.562 - i * 0.017, 0.0048, 0.016, -1, h); tooth(0.0180 + i * 0.0022, 0.806, 0.552 - i * 0.017, 0.0045, 0.014, 1, j); }
    for (const x of [0.004, 0.011]) { tooth(x, 0.806, 0.600, 0.0034, 0.013, -1, h); tooth(x, 0.803, 0.584, 0.0032, 0.011, 1, j); }
  }
  const nose = rigid(new THREE.SphereGeometry(0.0195, 20, 14).scale(1.12, 0.82, 0.8).translate(0, 0.8405, 0.6090), h);
  const patch = [];
  {   // Across the back, the right way up for the camera that follows the chase
    const g = new THREE.PlaneGeometry(0.15, 0.078, 12, 6).rotateX(-Math.PI / 2).rotateY(Math.PI), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const q = toSkin(BODY, [P.getX(i), 0.95, P.getZ(i) + 0.005], [0, -1, 0]);
      P.setXYZ(i, q[0] * 1.12, q[1] + 0.029, q[2]);
    }
    g.computeVertexNormals();
    patch.push(rigid(g, NAMES.indexOf('chest')));
  }
  for (const s of [-1, 1]) {
    const g = new THREE.PlaneGeometry(0.15, 0.052, 10, 4).rotateY(s * Math.PI / 2), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const p = [s * 0.25, P.getY(i) + 0.605, P.getZ(i) + 0.05], q = toSkin(BODY, p, [-s, 0, 0]);
      P.setXYZ(i, q[0] + s * 0.0275, q[1], q[2]);
    }
    g.computeVertexNormals();
    patch.push(rigid(g, NAMES.indexOf('chest')));
  }
  const collar = rigid(new THREE.TorusGeometry(0.105, 0.014, 10, 32).scale(1.02, 1.08, 1.5).rotateX(-0.86).translate(0, 0.705, 0.305), NAMES.indexOf('neck'));
  const m = BufferGeometryUtils.mergeGeometries, chestBone = NAMES.indexOf('chest'), neckBone = NAMES.indexOf('neck');
  const steel = [   // name tag, and the ring the lead clips to
    rigid(new THREE.CylinderGeometry(0.026, 0.026, 0.007, 20).rotateX(Math.PI / 2 - 0.35).translate(0, 0.612, 0.378), neckBone),
    rigid(new THREE.TorusGeometry(0.017, 0.0045, 8, 16).translate(0, 0.722, -0.052), chestBone)
  ];
  const studs = [];   // spikes all round the collar
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8, spike = new THREE.ConeGeometry(0.0095, 0.034, 8).rotateZ(-Math.PI / 2).translate(0.128, 0, 0).rotateZ(a);
    studs.push(rigid(spike.scale(1.02, 1.08, 1.5).rotateX(-0.86).translate(0, 0.705, 0.305), neckBone));
  }
  const handle = rigid(new THREE.TorusGeometry(0.044, 0.0095, 8, 16, Math.PI).translate(0, 0.712, 0.112), chestBone);
  parts = { skin, tongue, harness, handle, nose: m([nose, ...lids]), brass: m([...steel, ...studs]), eyes: m(eyes), glint: m(glint), spark: m(spark), ivory: m(ivory), patch: m(patch), collar };
  return parts;
}

function patchTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 90;
  const x = c.getContext('2d');
  x.fillStyle = '#0c2f7a'; x.fillRect(0, 0, 256, 90);
  for (let i = 0; i < 32; i++) { x.fillStyle = i % 2 ? '#ffffff' : '#0a1838'; x.fillRect((i >> 1) * 32 + (i % 2) * 16, 0, 16, 9); x.fillRect((i >> 1) * 32 + (1 - i % 2) * 16, 81, 16, 9); }
  x.fillStyle = '#f1f4f8'; x.font = '900 52px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('POLICE', 128, 48);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Royal blue webbing with hi-vis tape at the saddle's edges and along the chest strap. */
function harnessMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x143c94, roughness: 0.62 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = `varying vec3 vRest;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = position;');
    sh.fragmentShader = `varying vec3 vRest;\n${sh.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
      float tape = vRest.y > 0.565 ? 1.0 - smoothstep(0.010, 0.013, abs(abs(vRest.z - 0.05) - 0.096)) : 0.0;
      if (vRest.z > 0.16) tape = max(tape, 1.0 - smoothstep(0.006, 0.009, abs(vRest.y - 0.70 + vRest.z * 0.62)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.93, 0.05), tape);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(0.24, 0.28, 0.01) * tape;');
  };
  return m;
}

const ang = (y, z) => Math.atan2(z, y);
const mix = (a, b, k) => a + (b - a) * k;

export class Animal3D {
  constructor() {
    this.isRig = true;
    this.root = new THREE.Group();
    this.state = 'run';
    this.stateT = 0;
    this.phase = 0;
    this.lean = 0;
    this.pace = 0;          // 0 standing, 1 walking, 2 galloping: gaits blend instead of popping

    const g = build(), std = (o) => new THREE.MeshStandardMaterial(o);
    this.b = {};
    for (const n of NAMES) {
      const [parent, p] = BONES[n], o = parent ? at(parent) : [0, 0, 0], bone = new THREE.Bone();
      bone.name = n;
      bone.position.set(p[0] - o[0], p[1] - o[1], p[2] - o[2]);
      this.b[n] = bone;
      if (parent) this.b[parent].add(bone);
    }
    this.root.add(this.b.spine);
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(NAMES.map((n) => this.b[n]));
    const fur = furShells(g.skin, 9, { strand: 0.0052 });
    this.mats = {
      skin: std({ vertexColors: true, roughness: 0.8 }),
      fur: fur.material,
      harness: harnessMaterial(),
      handle: std({ color: 0x11182a, roughness: 0.7 }),
      nose: std({ color: 0x171314, roughness: 0.28 }),
      brass: std({ color: 0xdfe6ee, roughness: 0.2, metalness: 0.75, emissive: 0x2c3238 }),
      spark: std({ color: 0xffffff, emissive: 0xffffff }),
      patch: std({ map: patchTexture(), roughness: 0.7 }),
      collar: std({ color: 0x15100e, roughness: 0.45 }),
      tongue: std({ color: 0xf0697c, roughness: 0.35 }),
      ivory: std({ color: 0xf3ecdc, roughness: 0.3 }),
      eyes: std({ color: 0xffa51f, roughness: 0.08, emissive: 0xff7a00, emissiveIntensity: 0.55 }),
      glint: std({ color: 0x060404, roughness: 0.03 })
    };
    for (const [k, mat] of Object.entries(this.mats)) {
      const m = new THREE.SkinnedMesh(k === 'fur' ? fur.geometry : g[k], mat);
      m.name = `sheru-${k}`;
      m.frustumCulled = false;
      m.castShadow = k === 'skin' || k === 'harness';
      m.userData.noOutline = true;
      this.root.add(m);
      m.bind(skeleton, new THREE.Matrix4());
    }
    this.fur = fur.geometry;
    this.b.head.scale.setScalar(1.22);   // after binding: enlarges the head on the same skin

    const span = (a, b) => { const p = at(a), q = Array.isArray(b) ? b : at(b); return { y: q[1] - p[1], z: q[2] - p[2], len: Math.hypot(q[1] - p[1], q[2] - p[2]), a: ang(q[1] - p[1], q[2] - p[2]) }; };
    // Order: phase of each foot in a gallop (rotary) and in a walk
    this.legs = [['leg', 'L', 0, 0], ['leg', 'R', 0.13, 0.5], ['arm', 'L', 0.62, 0.25], ['arm', 'R', 0.50, 0.75]].map(([k, S, gallop, walk]) => ({
      A: this.b[`${k}A${S}`], B: this.b[`${k}B${S}`], C: this.b[`${k}C${S}`], front: k === 'arm', gallop, walk,
      up: span(`${k}A${S}`, `${k}B${S}`), low: span(`${k}B${S}`, `${k}C${S}`),
      foot: at(`${k}C${S}`), bend: k === 'arm' ? 1 : -1
    }));

    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.25), softShadowMaterial(0.6));
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.y = 0.015;
    this.root.add(this.blob);
  }

  /** Fewer hair layers on weaker machines. */
  setFur(layers) { this.fur.instanceCount = layers; }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.stateT = 0;
  }

  setCosmetic() {}

  /** Bend one leg so its wrist or hock lands on (y, z) measured from the road under the dog. */
  _reach(leg, y, z, curl) {
    const p = leg.A.parent;
    const t = p.worldToLocal(this.root.localToWorld(this._t.set(0, y, z)));
    const dy = t.y - leg.A.position.y, dz = t.z - leg.A.position.z, L1 = leg.up.len, L2 = leg.low.len;
    const D = Math.min(L1 + L2 - 0.004, Math.max(Math.abs(L1 - L2) + 0.02, Math.hypot(dy, dz)));
    const base = ang(dy, dz);
    const a1 = base + leg.bend * Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D))));
    const a2 = ang(Math.cos(base) * D - Math.cos(a1) * L1, Math.sin(base) * D - Math.sin(a1) * L1);
    leg.A.rotation.x = a1 - leg.up.a;
    leg.B.rotation.x = a2 - leg.low.a - leg.A.rotation.x;
    let pitch = 0;
    for (let o = p; o && o !== this.root; o = o.parent) pitch += o.rotation.x;
    leg.C.rotation.x = curl - pitch - leg.A.rotation.x - leg.B.rotation.x;
  }

  update(dt, s = {}) {
    const mode = s.mode || this.state || 'run', speed = Math.max(0, s.speed || 0), b = this.b;
    this.setState(mode);
    this.stateT += dt;
    this._t ||= V(0, 0, 0);
    const barking = mode === 'capture' || mode === 'alert';
    const want = barking || mode === 'idle' || mode === 'pose' || speed < 0.2 ? 0 : mode === 'walk' || speed < 2.6 ? 1 : 2;
    this.pace += (want - this.pace) * Math.min(1, dt * 9);
    const walk = Math.min(1, this.pace), run = Math.max(0, this.pace - 1), still = 1 - walk;

    // Ground covered per cycle sets the cadence, so feet match the road speed
    const stride = mix(0.62, 1.7 + Math.min(1.3, speed * 0.07), run), duty = mix(0.62, 0.24, run);
    this.phase = (this.phase + dt * Math.max(speed, want ? 1.2 : 0) / stride) % 1;
    const c = this.phase * Math.PI * 2, t = this.stateT, breath = Math.sin(t * (barking ? 9 : 3.4));

    // A gallop folds the spine as the hind legs swing under, then throws it straight
    const fold = Math.sin(c + 0.5) * run, bark = barking ? Math.max(0, Math.sin(t * 11)) ** 3 : 0;
    b.spine.position.y = at('spine')[1] + run * (0.02 + 0.055 * Math.sin(c * 1 - 1.2)) - 0.012 * walk * (1 - run) * Math.cos(c * 2) - (barking ? 0.035 : 0) + still * breath * 0.002;
    b.spine.rotation.x = run * 0.10 * Math.sin(c - 0.4) + (barking ? 0.05 - bark * 0.05 : 0);
    b.hips.rotation.x = -fold * 0.30 + (barking ? -0.05 : 0);
    b.chest.rotation.x = fold * 0.20;
    b.spine.rotation.z = walk * (1 - run) * Math.sin(c) * 0.03;
    b.hips.rotation.y = walk * (1 - run) * Math.sin(c) * 0.07;
    b.chest.scale.setScalar(1 + (0.5 + 0.5 * breath) * 0.012);

    this.lean += ((s.lean || 0) - this.lean) * Math.min(1, dt * 8);
    this.root.rotation.z = -this.lean * 0.14;

    // Head holds level while the body works; ears and tail trail behind
    const pitch = b.spine.rotation.x + b.chest.rotation.x;
    b.neck.rotation.x = mix(barking ? -0.05 : Math.sin(t * 0.9) * 0.05, 0.42, run) + walk * (1 - run) * 0.12 - pitch * 0.5;
    b.head.rotation.x = -b.neck.rotation.x - pitch + (barking ? -0.10 - bark * 0.22 : 0.05 * run);
    b.head.rotation.y = still * (barking ? 0 : Math.sin(t * 0.7) * 0.35) - this.lean * 0.3;
    b.head.rotation.z = still * (barking ? 0 : Math.sin(t * 0.43) * 0.10);
    b.jaw.rotation.x = 0.20 + 0.04 * breath + run * (0.16 + 0.06 * Math.sin(c)) + bark * 0.42;
    for (const [n, k] of [['L', 1], ['R', -1]]) {
      const ear = b[`ear${n}`];
      ear.rotation.x = -run * (0.55 + 0.10 * Math.sin(c * 2)) - (barking ? -0.12 : 0);
      ear.rotation.z = -k * (still * Math.max(0, Math.sin(t * 1.7 + k)) ** 12 * 0.35);
    }
    const wag = barking ? 0.10 : mix(Math.sin(t * 7) * 0.30, Math.sin(c) * 0.10, run);
    b.tail1.rotation.x = mix(barking ? 0.75 : 0.10, 1.05 + 0.15 * Math.sin(c + 1), run);
    b.tail2.rotation.x = mix(barking ? 0.35 : 0.06, 0.18 + 0.18 * Math.sin(c), run);
    b.tail3.rotation.x = mix(0.12, 0.10 + 0.22 * Math.sin(c - 1), run);
    b.tail1.rotation.y = wag; b.tail2.rotation.y = wag * 0.8; b.tail3.rotation.y = wag * 0.7;

    this.root.updateWorldMatrix(true, true);
    for (const leg of this.legs) {
      const u = (this.phase + mix(leg.walk, leg.gallop, run)) % 1;
      const travel = stride * duty * mix(1, 0.78, run);       // how far the road moves under a planted foot
      let z = 0, lift = 0, curl = 0;
      if (u < duty) {
        const k = u / duty;
        z = travel * (0.5 - k);
        curl = -0.75 * Math.max(0, k - 0.65) / 0.35 * walk;
      } else {
        const k = (u - duty) / (1 - duty), e = k * k * (3 - 2 * k);
        z = travel * (e - 0.5);
        lift = Math.sin(k * Math.PI) * mix(0.07, leg.front ? 0.17 : 0.13, run);
        curl = (leg.front ? -1.5 : -0.9) * Math.sin(Math.min(1, k * 1.25) * Math.PI) * mix(0.7, 1, run) - 0.75 * Math.max(0, 1 - k * 5);
      }
      const brace = barking ? (leg.front ? 0.05 : -0.05) : 0;
      // Heel-off lifts the wrist while the toes stay down
      const heel = Math.max(0, -curl) * 0.05 * (lift ? 0 : 1);
      this._reach(leg, leg.foot[1] + (lift + heel) * walk, leg.foot[2] + z * walk + brace + (leg.front ? 0.02 : 0.03) * run, -curl * walk * -1);
    }
    this.blob.material.opacity = 0.6 - run * 0.18 * Math.max(0, Math.sin(c - 1.2));
  }

  dispose() {
    for (const m of Object.values(this.mats)) m.dispose();
    this.fur.dispose();
    this.blob.geometry.dispose();
    this.blob.material.dispose();
  }
}
