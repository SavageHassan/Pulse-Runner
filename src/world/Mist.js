import * as THREE from 'three';
import './Hills.js';
import { surfaceFrame } from './SurfaceDetail.js';

/**
 * Volumetric fog: every surface walks the air between itself and the camera and adds up drifting banks that
 * lie thick along the street and thin out above it, lit from the sun's side. Worked out per surface rather than
 * from screen depth, which iPhone browsers do not give. It starts past the next obstacle, so it never hides one.
 */
const STEPS = 4;
/** [frame x: a, b, shift, time], [frame z: a, b, shift, density], [towards the sun, glow], [sun colour, camera height]. Shared by reference. */
const MIST = new Float32Array(16);
MIST[0] = MIST[5] = 1;
const _dir = new THREE.Vector3();

/** Call once a frame. `density` 0.02 is a clear morning. `sunDir` is where the glow comes from, in the scene. */
export function rollMist({ time, density, glow, sunDir, sunCol, camHeight }) {
  const f = surfaceFrame.elements;   // column-major; keeps the banks still when the world is moved or turned
  _dir.copy(sunDir).normalize();
  MIST.set([f[0], f[3], f[6], time, f[1], f[4], f[7], density, _dir.x, _dir.y, _dir.z, glow, sunCol.r, sunCol.g, sunCol.b, camHeight]);
}

const C = THREE.ShaderChunk;
const add = (chunk, before, code) => {
  if (!C[chunk].includes(before)) throw new Error(`three.js changed its ${chunk} shader`);
  C[chunk] = C[chunk].replace(before, code);
};
add('fog_pars_vertex', 'varying float vFogDepth;', 'varying float vFogDepth;\nvarying vec4 vMist;');
add('fog_vertex', 'vFogDepth = - mvPosition.z;', `vFogDepth = - mvPosition.z;
  vMist.xyz = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;   // from the camera, in scene directions
  vMist.w = abs(cameraPosition.y + vMist.y - hillY(cameraPosition.z + vMist.z));`);
add('fog_pars_fragment', 'varying float vFogDepth;', `varying float vFogDepth;
  varying vec4 vMist;
  uniform vec4 uMist[4];
  float mistAlong() {
    float far = max(0.0, length(vMist.xyz) - 14.0), sum = 0.0;
    for (int i = 0; i < ${STEPS}; i++) {
      float t = (float(i) + 0.5) / ${STEPS}.0;
      vec3 at = vec3(cameraPosition.xz + vMist.xz * t, 1.0);
      vec2 p = vec2(dot(uMist[0].xyz, at), dot(uMist[1].xyz, at));
      float s = uMist[0].w;
      float bank = 0.5 + 0.5 * sin(p.x * 0.11 + s * 0.21 + 1.7 * sin(p.y * 0.07 - s * 0.09)) * cos(p.y * 0.05 - s * 0.16 + 1.3 * sin(p.x * 0.06));
      sum += exp(-0.32 * mix(uMist[3].w, vMist.w, t)) * (0.35 + 1.3 * bank);
    }
    return 1.0 - exp(-uMist[1].w * far * sum / ${STEPS}.0);
  }`);
add('fog_fragment', 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', `
  float towardsSun = max(dot(normalize(vMist.xyz), uMist[2].xyz), 0.0);
  vec3 air = fogColor + uMist[3].rgb * pow(towardsSun, 6.0) * uMist[2].w;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, air, 1.0 - (1.0 - fogFactor) * (1.0 - mistAlong()));`);
// As with the hills: three.js passes typed arrays through, so every material reads MIST itself
for (const lib of Object.values(THREE.ShaderLib)) if (lib.uniforms?.fogColor) lib.uniforms.uMist = { value: MIST };
