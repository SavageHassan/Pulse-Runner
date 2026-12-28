import * as THREE from 'three';
import { flip } from './Hills.js';
import { outlineMaterials } from './Outline.js';

/**
 * Planar reflections in wet asphalt and the canal. The city is drawn a second time, small, with every height turned
 * over at the road surface, so it follows the hills; the wet surfaces then read that picture at their own pixel.
 */
const tMirror = { value: null };
/** strength, 1 / width, 1 / height, how wet the road is */
const uMirror = { value: new THREE.Vector4() };
const uMirrorTime = { value: 0 };
const FAR = 85;

export const MIRROR_GLSL = 'uniform sampler2D tMirror; uniform vec4 uMirror; uniform float uMirrorTime;\n';
export function mirrorUniforms(shader) { Object.assign(shader.uniforms, { tMirror, uMirror, uMirrorTime }); }

/** Canal water: slow ripples over the reflection. */
export function buildWaterMat() {
  const m = new THREE.MeshStandardMaterial({ color: 0x0d5563, roughness: 0.12, metalness: 0.3 });
  m.onBeforeCompile = (shader) => {
    mirrorUniforms(shader);
    shader.vertexShader = `varying vec3 vWater;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWater = position;');
    shader.fragmentShader = `varying vec3 vWater;\n${MIRROR_GLSL}${shader.fragmentShader}`.replace('#include <opaque_fragment>', `
      if (uMirror.x > 0.0) {
        vec2 w = vec2(sin(vWater.z * 2.1 + uMirrorTime * 1.4 + sin(vWater.x * 1.7)), sin(vWater.z * 3.7 - uMirrorTime * 1.9 + vWater.x * 0.8)) * 0.006;
        vec3 seen = texture2D(tMirror, gl_FragCoord.xy * uMirror.yz + w).rgb;
        float face = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight = mix(outgoingLight, seen, uMirror.x * (0.25 + 0.65 * pow(1.0 - face, 3.0)));
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'canal';
  return m;
}

export class Mirror {
  constructor(renderer, scene, camera) {
    Object.assign(this, { renderer, scene, camera });
    this.hidden = [];        // sky, ground, rain: not worth drawing twice
    this.surfaces = [];      // the materials that show the picture must not be in it
    this.target = null;
    this.size = new THREE.Vector2();
    this.fog = new THREE.Color();
    // Turning the world over turns every triangle round with it
    const gl = this.gl = renderer.getContext(), set = gl.frontFace.bind(gl);
    let last = gl.CCW;
    const facing = (m) => set(flip[0] ? gl.CW + gl.CCW - m : m);
    gl.frontFace = (m) => { last = m; facing(m); };
    this.refresh = () => facing(last);
  }

  /** `strength` 0 costs nothing. `scale` is the picture's size against the screen. */
  render({ strength, wet, scale, dt }) {
    uMirrorTime.value = (uMirrorTime.value + dt) % 1000;
    uMirror.value.set(scale > 0 ? strength : 0, 0, 0, wet);
    if (uMirror.value.x < 0.02) { uMirror.value.x = 0; return; }
    const { renderer, scene, camera } = this;
    renderer.getDrawingBufferSize(this.size);
    uMirror.value.y = 1 / this.size.x; uMirror.value.z = 1 / this.size.y;
    const w = Math.max(1, Math.round(this.size.x * scale)), h = Math.max(1, Math.round(this.size.y * scale));
    this.target ||= new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    this.target.setSize(w, h);

    const { far } = camera, shadows = renderer.shadowMap.autoUpdate, clear = renderer.getClearColor(this.fog), alpha = renderer.getClearAlpha();
    const off = [...this.surfaces, ...outlineMaterials.values()];   // nobody can see an ink line in a puddle
    const was = clear.clone(), shown = this.hidden.filter((o) => o.visible), into = renderer.getRenderTarget();
    try {
      tMirror.value = null;
      for (const o of shown) o.visible = false;
      for (const m of off) m.visible = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearColor(scene.fog.color, 1);
      camera.far = FAR; camera.updateProjectionMatrix();
      flip[0] = 1; this.refresh();
      renderer.setRenderTarget(this.target);
      renderer.clear();
      renderer.render(scene, camera);
    } finally {
      flip[0] = 0; this.refresh();
      renderer.setRenderTarget(into);
      camera.far = far; camera.updateProjectionMatrix();
      renderer.setClearColor(was, alpha);
      renderer.shadowMap.autoUpdate = shadows;
      for (const m of off) m.visible = true;
      for (const o of shown) o.visible = true;
      tMirror.value = this.target.texture;
    }
  }
}
