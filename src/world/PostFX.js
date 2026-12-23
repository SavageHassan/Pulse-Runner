import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { log } from '../core/Log.js';

/**
 * Screen-space finishing pass.
 *
 * This is most of the difference between "engine primitives on a grey plane"
 * and something that reads as a photographed place: restrained bloom on the
 * amber lamps and capsules, a cinematic grade (lift/contrast/saturation and a
 * warm-cool split), a vignette, and a very small chromatic fringe at the edges.
 *
 * Deliberately restrained per the art brief: bloom threshold stays high so only
 * genuine light sources glow, and nothing here reduces hazard contrast.
 */

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.14 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.05 },
    uLift: { value: new THREE.Color(0x0c0d14) },
    uWarm: { value: new THREE.Color(0xfff1d6) },
    uCool: { value: new THREE.Color(0xc4e4ff) },
    uFringe: { value: 0.0012 },
    uFlash: { value: 0.0 },
    uFlashColor: { value: new THREE.Color(0xff6a3d) },
    uSpeed: { value: 0.0 },
    uTime: { value: 0 },
    uLines: { value: 0.0 },
    tDepth: { value: null },
    uNearFar: { value: new THREE.Vector2(0.3, 900) },
    uTexel: { value: new THREE.Vector2() },
    uFocus: { value: 45 },
    uBlur: { value: 0 },
    uTaps: { value: 22 }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uVignette, uContrast, uSaturation, uFringe, uFlash, uSpeed;
    uniform float uTime, uLines;
    uniform vec3 uLift, uWarm, uCool, uFlashColor;
    uniform highp sampler2D tDepth;
    uniform vec2 uNearFar, uTexel;
    uniform float uFocus, uBlur, uTaps;
    varying vec2 vUv;

    // Lens blur radius in pixels. Only behind the focus distance: anything the
    // player has to react to stays sharp.
    float coc(vec2 uv) {
      float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
      float d = 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x));
      return uBlur * max(0.0, 1.0 - uFocus / d);
    }

    vec3 lensBlur(vec3 sharp, float radius) {
      vec3 sum = sharp;
      float total = 1.0;
      for (int i = 1; i < 72; i++) {
        if (float(i) > uTaps) break;
        float r = sqrt(float(i) / uTaps) * radius;
        float a = float(i) * 2.39996;
        vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uTexel;
        vec3 s = texture2D(tDiffuse, uv).rgb;
        // A sharp foreground must not smear into the blur behind it
        float w = smoothstep(r - 1.5, r + 0.5, coc(uv) + 0.5);
        // Bright points open into discs, as they do in a real lens
        w *= 1.0 + min(dot(s, vec3(0.333)), 2.0) * 0.6;
        sum += s * w;
        total += w;
      }
      return sum / total;
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);

      // Chromatic fringe grows towards the edges and with speed. Tiny on
      // purpose — enough to soften the "rendered boxes" feel, never enough to
      // blur an obstacle edge near the centre where the player is reading.
      float fr = uFringe * (1.0 + uSpeed * 1.8);
      vec3 col;
      if (fr > 0.00025 && r2 > 0.03) {
        col.r = texture2D(tDiffuse, vUv + c * fr).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - c * fr).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      if (uBlur > 0.0) {
        float radius = coc(vUv);
        if (radius > 0.6) col = lensBlur(col, radius);
      }

      // Split tone: warm highlights, cool shadows. Pulled halfway back to
      // white so it tints the image instead of draining it — an earlier pass
      // multiplied by a saturated blue and turned the warm concrete green.
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 tint = mix(mix(uCool, uWarm, smoothstep(0.2, 0.8, lum)), vec3(1.0), 0.45);
      col *= tint;

      // This runs on linear light, where mid-grey is 0.18. Pivoting at 0.5 pushed
      // every dark surface below zero and turned asphalt and shade solid navy.
      col = 0.18 * pow(max(col, 0.0) / 0.18, vec3(uContrast));
      col = mix(vec3(lum), col, uSaturation);
      col += uLift * (1.0 - smoothstep(0.0, 0.45, lum));

      // Speed streaks: radial, edges only, and proportional to pace. They sell
      // velocity without touching the centre of the screen where the player is
      // reading the lanes.
      if (uLines > 0.001) {
        float ang = atan(c.y, c.x);
        float streak = smoothstep(0.86, 1.0, sin(ang * 52.0 + sin(ang * 7.0) * 2.0));
        float mask = smoothstep(0.10, 0.30, r2) * uLines;
        col += vec3(1.0, 0.97, 0.92) * streak * mask * 0.22;
      }

      // vignette
      col *= 1.0 - uVignette * smoothstep(0.26, 1.15, r2);

      // damage / surge flash, strongest at the edges so the centre stays readable
      col = mix(col, uFlashColor, uFlash * smoothstep(0.02, 0.6, r2));

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `
};

// Safari's engine (every iPhone browser) gives the grade pass no usable depth, and without it the lens blurs everything
const LENS = !/^Apple/.test(globalThis.navigator?.vendor || '');

export class PostFX {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = false;
    this.quality = quality;
    try {
      // Outlines are drawn as inverted-hull geometry (see Outline.js), not in
      // screen space. A depth texture attached to the composer's ping-pong
      // targets ends up sampled while the same texture is attached to the
      // bound framebuffer, which is a feedback loop: GL_INVALID_OPERATION and
      // a black screen.
      this.composer = new EffectComposer(renderer);
      // The scene is drawn into renderTarget2; the passes after it swap an even
      // number of times, so it is the only target that needs multisampling.
      this.sceneTarget = this.composer.renderTarget2;
      // Safe to sample in the grade pass, which writes to the other target. Never
      // share this texture between the two: that is the feedback loop above.
      this.sceneTarget.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
      this.renderPass = new RenderPass(scene, camera);
      this.composer.addPass(this.renderPass);

      // Crisp selective bloom (threshold 1.02) so headlights, lamps, coins & power-ups shimmer cleanly
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.38, 1.02);
      this.composer.addPass(this.bloom);

      this.grade = new ShaderPass(GradeShader);
      this.composer.addPass(this.grade);

      this.output = new OutputPass();
      this.composer.addPass(this.output);

      this.smaa = null;
      this.enabled = true;
      this.setQuality(quality);
    } catch (err) {
      // A device without float render targets still gets the game, just flat.
      log.warn('post-processing unavailable — rendering without it', err?.message);
      this.enabled = false;
    }
  }

  setQuality(q) {
    this.quality = q;
    if (!this.enabled) return;
    if (this.sceneTarget.samples !== (q.msaa ?? 0)) {
      this.sceneTarget.samples = q.msaa ?? 0;
      this.sceneTarget.dispose();   // reallocated with the new sample count on next use
    }
    this.bloom.strength = q.bloom ?? 0.5;
    this.bloom.enabled = (q.bloom ?? 0) > 0;
    this.grade.uniforms.uFringe.value = q.fringe ?? 0.0016;
    if (q.smaa && !this.smaa) {
      this.smaa = new SMAAPass(1, 1);
      // keep SMAA before the output pass
      this.composer.insertPass(this.smaa, this.composer.passes.length - 1);
      this.setSize(this._w || 1, this._h || 1);
    } else if (!q.smaa && this.smaa) {
      this.smaa.enabled = false;
    } else if (q.smaa && this.smaa) {
      this.smaa.enabled = true;
    }
  }

  setSize(w, h) {
    this._w = w; this._h = h;
    if (!this.enabled) return;
    const dpr = this.renderer.getPixelRatio();
    this.composer.setSize(w, h);
    // Quarter-res bloom on the lower tiers: it is a blur, so nobody can see
    // the difference, and it is the most expensive pass in this stack.
    const bs = this.quality?.bloomScale ?? 0.5;
    this.bloom.setSize(Math.max(1, w * dpr * bs), Math.max(1, h * dpr * bs));
    this.smaa?.setSize(w * dpr, h * dpr);
  }

  /** Per-frame grade inputs: 0..1 speed, 0..1 hit flash. */
  update(dt, { speed = 0, flash = 0, flashColor, lines = null, showcase = false } = {}) {
    if (!this.enabled) return;
    const u = this.grade.uniforms;
    u.uTime.value += dt;
    const { width, height } = this.sceneTarget;
    u.tDepth.value = this.sceneTarget.depthTexture;
    u.uTexel.value.set(1 / width, 1 / height);
    u.uNearFar.value.set(this.camera.near, this.camera.far);
    // Menu: shallow portrait lens on the runner. Run: only the far street softens.
    u.uTaps.value = showcase ? 70 : 22;
    u.uFocus.value = showcase ? 6.4 : 48;
    u.uBlur.value = height * (showcase ? 0.011 : 0.0032) * (LENS ? this.quality?.dof ?? 0 : 0);
    u.uSpeed.value += (speed - u.uSpeed.value) * Math.min(1, dt * 3);
    u.uFlash.value = flash;
    // Streaks only open up in the top third of the speed range.
    const wantLines = lines != null ? lines : Math.max(0, (u.uSpeed.value - 0.55) / 0.45);
    u.uLines.value += (wantLines - u.uLines.value) * Math.min(1, dt * 4);
    if (flashColor) u.uFlashColor.value.setHex(flashColor);
  }

  render() {
    if (this.enabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() { this.composer?.dispose?.(); }
}
