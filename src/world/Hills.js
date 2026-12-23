import * as THREE from 'three';

/**
 * Rises and dips in the road. The game itself still plays on flat ground: every
 * vertex is lifted by the height of the road under it as it is drawn, and the
 * camera rides the same curve, so jumps, collisions and coins never change.
 */
const CELL = 180, COUNT = 5;
/** Per hill, in scene units: centre z, half length, height. Shared by reference with every shader. */
const HILLS = new Float32Array(COUNT * 3);
let seed = 1;

const rand = (n) => {
  let t = Math.imul(n ^ seed, 0x9e3779b1);
  t = Math.imul(t ^ (t >>> 15), 0x85ebca6b);
  return ((t ^ (t >>> 13)) >>> 0) / 4294967296;
};

/** Hill number `i` of this run: [centre, half length, height]. Heights are capped so the next obstacle always shows over a crest. */
function hill(i) {
  if (i < 1) return [0, 1, 0];   // the opening is on the flat
  const height = 5.0 + 2.4 * rand(i * 4 + 2);
  return [i * CELL + 20 + (rand(i * 4) - 0.5) * 16, 84 + 8 * rand(i * 4 + 1), rand(i * 4 + 3) < 0.5 ? height : -height];
}

export function seedHills(s) { seed = s >>> 0; }

/** Call once a frame: how far down the road the runner is, and where that is in the scene. */
export function rollHills(distance, worldZ = distance) {
  const first = Math.floor((distance - 100) / CELL) - 1;
  for (let n = 0; n < COUNT; n++) {
    const h = hill(first + n);
    h[0] += worldZ - distance;
    HILLS.set(h, n * 3);
  }
}

/** Height of the road at a scene z. The shader below does the same sum. */
export function hillY(z) {
  let y = 0;
  for (let i = 0; i < HILLS.length; i += 3) {
    y += HILLS[i + 2] * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, Math.abs(z - HILLS[i]) / HILLS[i + 1])));
  }
  return y;
}

/** Draw something that is not on the road (menu portraits, reflections) as it is. */
export function offRoad(draw) {
  const was = HILLS.slice();
  HILLS.fill(0); for (let i = 1; i < HILLS.length; i += 3) HILLS[i] = 1;
  try { return draw(); } finally { HILLS.set(was); }
}
rollHills(0);

export const HILL_GLSL = `
uniform vec3 uHills[${COUNT}];
float hillY(float z) {
  float y = 0.0;
  for (int i = 0; i < ${COUNT}; i++) y += uHills[i].z * (0.5 + 0.5 * cos(3.14159265 * min(1.0, abs(z - uHills[i].x) / uHills[i].y)));
  return y;
}
`;
export const hillUniform = { value: HILLS };

const swap = (chunk, from, to) => {
  if (!THREE.ShaderChunk[chunk].includes(from)) throw new Error(`three.js changed its ${chunk} shader`);
  THREE.ShaderChunk[chunk] = THREE.ShaderChunk[chunk].replace(from, to);
};
THREE.ShaderChunk.common += HILL_GLSL;
swap('project_vertex', 'mvPosition = modelViewMatrix * mvPosition;', 'mvPosition = modelMatrix * mvPosition;\nmvPosition.y += hillY(mvPosition.z);\nmvPosition = viewMatrix * mvPosition;');
swap('worldpos_vertex', 'worldPosition = modelMatrix * worldPosition;', 'worldPosition = modelMatrix * worldPosition;\nworldPosition.y += hillY(worldPosition.z);');
// three.js copies each material's uniforms but passes typed arrays through, so all of them read HILLS itself
for (const lib of Object.values(THREE.ShaderLib)) if (lib.uniforms) lib.uniforms.uHills = hillUniform;

// Things are culled where they are drawn, not where they stand. The flat test stays too: full-screen passes are drawn where they are.
const inView = THREE.Frustum.prototype.intersectsSphere;
THREE.Frustum.prototype.intersectsSphere = function (sphere) {
  if (inView.call(this, sphere)) return true;
  const y = sphere.center.y;
  sphere.center.y += hillY(sphere.center.z);
  const seen = inView.call(this, sphere);
  sphere.center.y = y;
  return seen;
};
