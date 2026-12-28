import * as THREE from 'three';
import { HILL_GLSL, hillUniform } from './Hills.js';

const DEPTH = 42, HEIGHT = 15, FALL = 24;

/** Rain as particles moved on the graphics chip: streaks in the air and rings where drops land. Two draws, none when dry. */
export class Rain {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.u = { uHills: hillUniform, uTime: { value: 0 }, uRun: { value: 0 }, uAcross: { value: 0 }, uSpeed: { value: 0 }, uWet: { value: 0 }, uTint: { value: new THREE.Color(0xd6e8f5) } };
    this.streaks = this._field(1400, 26, `
      vec3 seat = vec3(across(26.0), mod(seed.y * ${HEIGHT}.0 - uTime * ${FALL}.0 * (0.8 + 0.5 * seed.w), ${HEIGHT}.0), along());
      float pace = 0.8 + 0.5 * seed.w;
      vec4 low = modelMatrix * vec4(seat, 1.0), high = modelMatrix * vec4(seat + vec3(0.05, 0.8 * pace, 0.8 * uSpeed / ${FALL}.0), 1.0);
      float lift = hillY(low.z);
      low.y += lift; high.y += lift;
      vec3 a = (viewMatrix * low).xyz, b = (viewMatrix * high).xyz;
      vec3 side = normalize(cross(b - a, a)) * (0.008 + 0.0013 * length(a));
      gl_Position = projectionMatrix * vec4(mix(a, b, uv.y) + side * (uv.x - 0.5) * 2.0, 1.0);
      vFade = smoothstep(1.5, 4.0, -a.z) * (1.0 - smoothstep(24.0, 36.0, -a.z));`, `
      gl_FragColor = vec4(uTint, uWet * vFade * 0.75 * (1.0 - abs(vUv.x * 2.0 - 1.0)) * smoothstep(0.0, 0.25, vUv.y) * (1.0 - 0.6 * vUv.y));`);
    this.rings = this._field(420, 15, `
      float beat = uTime * (1.5 + seed.w) + seed.y * 9.0, age = fract(beat);
      vec3 seat = vec3(across(15.0), 0.03, along());
      // Beyond the kerb they land on the pavement
      seat.y += step(3.6, abs(seat.x + uAcross)) * 0.21;
      float r = 0.03 + 0.12 * age;
      vec4 at = modelMatrix * vec4(seat + vec3(uv.x - 0.5, 0.0, 0.5 - uv.y) * 2.0 * r, 1.0);
      at.y += hillY(at.z);
      gl_Position = projectionMatrix * viewMatrix * at;
      vFade = (1.0 - age) * (1.0 - smoothstep(14.0, 26.0, seat.z));`, `
      float d = length(vUv * 2.0 - 1.0);
      gl_FragColor = vec4(uTint, uWet * vFade * 0.5 * smoothstep(0.3, 0.8, d) * (1.0 - smoothstep(0.8, 1.0, d)));`);
    this.group.add(this.streaks, this.rings);
  }

  _field(count, width, place, paint) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, Math.random), 4));
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `${HILL_GLSL}
        attribute vec4 seed;
        uniform float uTime, uRun, uAcross, uSpeed;
        varying vec2 vUv; varying float vFade;
        // Drops stay over their spot in the street as the runner passes
        float across(float w) { return mod(seed.x * w - uAcross, w) - w * 0.5; }
        float along() { return mod(seed.z * ${DEPTH}.0 - uRun, ${DEPTH}.0) - 8.0; }
        void main() { vUv = uv; ${place} }`,
      fragmentShader: `uniform vec3 uTint; uniform float uWet; varying vec2 vUv; varying float vFade; void main() { ${paint} }`,
    }));
    m.frustumCulled = false;
    m.renderOrder = 6;
    m.userData.most = count;
    return m;
  }

  setDensity(k) { for (const m of this.group.children) m.geometry.instanceCount = Math.round(m.userData.most * k); }

  update(dt, { wet, speed, along, across }) {
    this.group.visible = wet > 0.02;
    if (!this.group.visible) { this.u.uTime.value = 0; return; }
    this.u.uTime.value += dt;
    this.u.uRun.value = along % DEPTH;
    this.u.uAcross.value = across;
    this.u.uSpeed.value = speed;
    this.u.uWet.value = wet;
  }

  dispose() { for (const m of this.group.children) { m.geometry.dispose(); m.material.dispose(); } }
}
