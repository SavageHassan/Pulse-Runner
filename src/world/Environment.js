import * as THREE from 'three';
import { hillY, offRoad } from './Hills.js';
import { rollMist } from './Mist.js';
import { Rain } from './Rain.js';
import { hash3 } from './StaticBake.js';
import { surfaceDetail, nightGlow } from './SurfaceDetail.js';
import { PALETTE } from './Materials.js';
import { KIT } from './WorldKit.js';
import { getLahoreAssets } from './LahoreTextures.js';
import { Rng } from '../core/Rng.js';
import { log } from '../core/Log.js';

/** Sun relative to the patch of road it lights: low and from the side, for long shadows. */
const SUN_OFFSET = new THREE.Vector3(-28, 24, -17), UP = new THREE.Vector3(0, 1, 0), _sun = new THREE.Vector3();

/**
 * Lahore Sky, Lighting, Horizon Landmarks & Basant Kites.
 *
 * Transitions smoothly across five iconic Lahore atmospheres as distance climbs:
 *   market  -> Androon Food Street (golden late-afternoon sun)
 *   flooded -> Anarkali Bazaar     (vibrant warm sunset amber & rose)
 *   viaduct -> Canal Road          (lush golden-teal evening twilight)
 *   seawall -> Liberty & Mall Road (royal dusk indigo + warm city glow)
 *   surge   -> Gulberg Night Strip (electric Lahore night with neon rim light)
 */
export class Environment {
  constructor(scene, materials, quality, renderer) {
    this.scene = scene;
    this.M = materials;
    this.q = quality;
    this.renderer = renderer;
    this.rng = new Rng(20260401);
    this.sunward = new THREE.Vector3();
    this.time = 0;
    this.beat = 'market';
    this.surge = 0;
    this.group = new THREE.Group();
    scene.add(this.group);
    this._sky();
    this._lights();
    this._ground();
    this._landmarks();
    this.bands = [];
    this._skyline();
    this.spray = null;
    if (this.q.spray) this._weather();
    this._rainfall();
    this._envProbe();
  }

  _envProbe() {
    if (!this.renderer || !this.q.envMap) return;
    try {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.pmrem.compileEquirectangularShader?.();
      this.envScene = this._reflectionScene();
      this.refreshEnv();
    } catch (err) {
      log.warn('environment probe unavailable', err?.message);
      this.pmrem = null;
    }
  }

  /**
   * What shiny surfaces reflect: the live sky, a dark street, a building line on
   * each side and a sun far brighter than white, so paint and glass get a real
   * highlight.
   */
  _reflectionScene() {
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(this.sky.geometry, this.sky.material));
    const add = (geo, hex, x, y, z, gain = 1) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(gain), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      s.add(m);
      return m;
    };
    add(new THREE.CircleGeometry(300, 24), 0x5b5650, 0, -2, 0).rotation.x = -Math.PI / 2;
    for (let i = 0; i < 9; i++) {
      for (const side of [-1, 1]) {
        const h = 7 + hash3(i, side, 3) * 9;
        add(new THREE.BoxGeometry(8, h, 11), side > 0 ? 0xb58a63 : 0x8d7a66, side * 24, h / 2 - 2, (i - 4) * 14);
      }
    }
    add(new THREE.SphereGeometry(9, 12, 8), 0xffe0b0, SUN_OFFSET.x * 5, SUN_OFFSET.y * 5, SUN_OFFSET.z * 5, 40);
    return s;
  }

  refreshEnv() {
    if (!this.pmrem || !this.envScene) return;
    const next = offRoad(() => this.pmrem.fromScene(this.envScene, 0, 0.1, 900));
    this.envTarget?.dispose();
    this.envTarget = next;
    this.scene.environment = next.texture;
    this.scene.environmentIntensity = 0.9;
  }

  _sky() {
    const geo = new THREE.SphereGeometry(380, 32, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x1678d0) },
        mid: { value: new THREE.Color(0x6ecbff) },
        bot: { value: new THREE.Color(0xffeec2) },
        fogCol: { value: new THREE.Color(0xcdebfb) },
        sunDir: { value: new THREE.Vector3(-0.26, 0.36, 0.89).normalize() },
        sunCol: { value: new THREE.Color(0xfff6cf) },
        cloudCol: { value: new THREE.Color(0xffffff) },
        uTime: { value: 0 },
        storm: { value: 0 },
        glow: { value: 0.16 }
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 w = modelMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: `
        uniform vec3 top;
        uniform vec3 mid;
        uniform vec3 bot;
        uniform vec3 fogCol;
        uniform vec3 sunDir;
        uniform vec3 sunCol;
        uniform vec3 cloudCol;
        uniform float uTime;
        uniform float storm;
        uniform float glow;
        varying vec3 vDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise2(p);
            p = p * 2.03 + vec2(17.1, 31.7);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -1.0, 1.0);
          float up = max(h, 0.0);

          // Rich cerulean-to-golden atmospheric gradient
          vec3 sky = mix(bot, mid, smoothstep(0.0, 0.22, up));
          sky = mix(sky, top, smoothstep(0.18, 0.78, up));

          // Mie solar scattering & bright crisp sun disc
          float sunDot = max(dot(d, normalize(sunDir)), 0.0);
          float halo = pow(sunDot, 12.0) * 0.45 + pow(sunDot, 72.0) * 0.52;
          float disc = smoothstep(0.9960, 0.9986, sunDot);
          sky += sunCol * halo * (1.0 - storm * 0.65);
          sky = mix(sky, vec3(1.0, 0.99, 0.94), disc * (1.0 - storm * 0.7));

          // Clouds lit from the sun's side: the second, offset sample tells lit edges from dark bellies
          if (h > 0.03) {
            vec2 uv = d.xz / (d.y + 0.20) * 1.25 + vec2(uTime * 0.008, uTime * 0.003);
            float n = fbm(uv);
            float dens = smoothstep(0.47, 0.70, n) * smoothstep(0.03, 0.16, h);
            if (dens > 0.0) {
              float lit = clamp(0.55 + (n - fbm(uv + normalize(sunDir.xz) * 0.16)) * 3.2, 0.0, 1.0);
              vec3 belly = mix(mid, cloudCol, 0.42) * 0.82;
              vec3 cLit = mix(belly, cloudCol * 0.90 + sunCol * 0.14, lit);
              cLit += sunCol * pow(sunDot, 6.0) * (1.0 - dens) * 0.55;
              sky = mix(sky, cLit, dens * 0.92);
            }
          }

          // Subtle twinkling twilight & night stars during dusk / Gulberg Night Strip
          if (storm > 0.12 && h > 0.08) {
            vec2 sq = (d.xz / (d.y + 0.35)) * 68.0, sp = floor(sq);
            float sh = hash21(sp);
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.2 + sh * 40.0);
            float star = step(0.975, sh) * (1.0 - smoothstep(0.04, 0.16, length(fract(sq) - 0.5))) * smoothstep(0.08, 0.35, h) * smoothstep(0.12, 0.34, storm);
            sky += vec3(0.92, 0.95, 1.0) * star * twinkle * 0.9;
          }

          sky = mix(sky, sky * vec3(0.68, 0.62, 0.80), storm * 0.38);

          float horizonFade = 1.0 - smoothstep(-0.04, 0.13, h);
          sky = mix(sky, fogCol + sunCol * pow(sunDot, 6.0) * glow, horizonFade);   // the same air as Mist.js

          sky += (hash21(gl_FragCoord.xy) - 0.5) / 160.0;   // breaks up colour banding
          gl_FragColor = vec4(sky, 1.0);
        }
      `
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 5;   // after the city, so only visible sky pixels are shaded
    this.group.add(this.sky);

    this.scene.fog = new THREE.Fog(0xd4ecfc, 92, 205);
  }

  _lights() {
    this.hemi = new THREE.HemisphereLight(0xe4f5ff, 0xa8b8a4, this.q.envMap ? 0.5 : 1.2);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffe3bd, 3.7);
    this.sun.position.set(-20, 34, -10);
    if (this.q.shadows) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(this.q.shadowMap, this.q.shadowMap);
      const d = 24;
      Object.assign(this.sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 1, far: 86 });
      this.sun.shadow.bias = -0.0005;
      this.sun.shadow.normalBias = 0.022;
    }
    this.scene.add(this.sun);
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;

    this.fill = new THREE.DirectionalLight(0xaad8ff, 0.3);
    this.fill.position.set(14, 9, 14);
    this.scene.add(this.fill);

    this.rim = new THREE.DirectionalLight(0xffe4b5, 0.65);
    this.rim.position.set(7, 4.5, 26);
    this.scene.add(this.rim);
    this.rimTarget = new THREE.Object3D();
    this.scene.add(this.rimTarget);
    this.rim.target = this.rimTarget;
  }

  _ground() {
    // Rows every few metres where it can be seen, so the ground follows the hills
    const geo = new THREE.PlaneGeometry(2400, 2400, 1, 102), at = geo.attributes.position;
    for (let i = 0; i < at.count; i++) {
      const row = i >> 1;
      if (row > 0 && row < 102) at.setY(i, (51 - row) * 5);
      geo.attributes.uv.setY(i, at.getY(i) / 2400 + 0.5);
    }
    let groundTex = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#e8efe2';
      ctx.fillRect(0, 0, 256, 256);
      // Soft mowed parkland turf bands + organic grain so outer vista never looks like flat plastic
      for (let x = 0; x < 256; x += 64) {
        ctx.fillStyle = x % 128 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(24,52,22,0.07)';
        ctx.fillRect(x, 0, 32, 256);
      }
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(20,46,20,0.09)';
        ctx.fillRect((i * 59) % 256, (i * 113) % 256, 2, 2);
      }
      groundTex = new THREE.CanvasTexture(c);
      groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
      groundTex.repeat.set(90, 90);
      groundTex.colorSpace = THREE.SRGBColorSpace;
      groundTex.anisotropy = 4;
    }
    this.groundMat = new THREE.MeshStandardMaterial({
      color: 0x7aa668,
      map: groundTex,
      roughness: 0.94,
      metalness: 0.0
    });
    this.groundTex = groundTex;
    this.ground = new THREE.Mesh(geo, this.groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.38;
    this.ground.receiveShadow = false;
    this.group.add(this.ground);
  }

  /** Iconic Lahore skyline landmarks + floating Basant kites. */
  _landmarks() {
    this.badshahi = KIT.buildBadshahiMosque(this.M);
    this.badshahi.visible = true;
    this.badshahi.scale.setScalar(0.95);
    this.badshahi.position.set(-72, -0.4, 185);
    this.badshahi.rotation.y = 0.25;
    this.group.add(this.badshahi);

    this.minar = KIT.buildMinarEPakistan(this.M);
    this.minar.scale.setScalar(1.05);
    this.minar.position.set(68, -0.4, 200);
    this.minar.visible = true;
    this.group.add(this.minar);

    // Floating colourful Basant Kites (Patang) bobbing in the Lahore sky
    const kiteColors = [0xff4d6d, 0xffc83d, 0x22d3ee, 0xa855f7, 0x22c55e, 0xf97316];

    // Cheels (black kites) circling on the warm air, as they do over the old city
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.32, 0.62, 0.16, 0.1, 0, 0, -0.16, 0.62, 0.16, 0.1, 1.3, 0.1, -0.22, 0, 0, -0.16,
      0, 0, 0.32, 0, 0, -0.16, -0.62, 0.16, 0.1, -0.62, 0.16, 0.1, 0, 0, -0.16, -1.3, 0.1, -0.22,
      0, 0, 0.5, 0.09, 0, -0.1, -0.09, 0, -0.1, 0, 0, -0.1, 0.2, 0, -0.62, -0.2, 0, -0.62,
    ], 3));
    this.birds = new THREE.InstancedMesh(wing, new THREE.MeshBasicMaterial({ color: 0x3a2f28, side: THREE.DoubleSide }), 9);
    this.birds.frustumCulled = false;
    this._bird = new THREE.Object3D();
    this.group.add(this.birds);

    this.kites = [];
    for (let i = 0; i < 6; i++) {
      const k = KIT.buildBasantKite(this.M, kiteColors[i % kiteColors.length]);
      this.group.add(k);
      this.kites.push({
        obj: k,
        baseX: -28 + i * 11 + (i % 2 ? 3 : -2),
        baseY: 14 + (i % 3) * 4.5,
        baseZ: 45 + i * 16,
        phase: i * 1.35
      });
    }
  }

  _skyline() {
    this.bands = [];
    const rng = this.rng;
    const span = 300;
    const items = [];
    const addItem = (obj, x, y, z, ry) => {
      obj.position.set(x, y, z);
      obj.rotation.y = ry;
      items.push({ obj, baseZ: z + 80 });
    };

    // A handful of designs, repeated: the clones share geometry, and with three
    // staggered layers a side nobody can pick out a twin.
    const make = (n, build) => Array.from({ length: n }, build);
    const low = make(6, () => KIT.buildCartoonTownBlock(this.M, rng, 0));
    const tall = make(9, () => KIT.buildCartoonTownBlock(this.M, rng, 1));
    const trees = [
      ...make(3, () => KIT.buildPalmTree(this.M, rng)),
      ...make(3, () => KIT.buildCanalTree(this.M, rng))
    ];
    const pick = (list) => {
      const o = new THREE.Object3D();
      o.userData.geometry = list[Math.floor(rng.next() * list.length)].children[0].geometry;
      return o;
    };

    for (const side of [-1, 1]) {
      const faceYaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      // Layer 1: neighbourhood blocks and trees just behind the avenue
      for (let z = -80; z < span - 80; z += 15 + rng.next() * 5) {
        addItem(pick(rng.chance(0.45) ? tall : low), side * (25.5 + rng.next() * 7.5), -0.35, z, faceYaw + (rng.next() - 0.5) * 0.06);
        if (rng.chance(0.75)) {
          const tree = pick(trees);
          tree.scale.setScalar(1.0 + rng.next() * 0.35);
          addItem(tree, side * (20.5 + rng.next() * 4.0), -0.35, z + 7.2, rng.next() * Math.PI * 2);
        }
      }
      // Layer 2: taller blocks
      for (let z = -80; z < span - 80; z += 16 + rng.next() * 6) {
        addItem(pick(tall), side * (42 + rng.next() * 14), -0.35, z, faceYaw + (rng.next() - 0.5) * 0.10);
      }
      // Layer 3: outer skyline
      for (let z = -80; z < span - 80; z += 18 + rng.next() * 7) {
        const sil = pick(tall);
        sil.scale.set(1.4, 1.65, 1.4);
        addItem(sil, side * (66 + rng.next() * 24), -0.5, z, faceYaw + (rng.next() - 0.5) * 0.14);
      }
    }

    // The whole skyline is one batched draw; each entry is still culled on its own.
    const designs = [...low, ...tall, ...trees].map((d) => d.children[0].geometry);
    const verts = designs.reduce((n, g) => n + g.getAttribute('position').count, 0);
    const batch = new THREE.BatchedMesh(items.length, verts, 0, surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 })));
    batch.frustumCulled = false;
    const ids = new Map(designs.map((g) => [g, batch.addGeometry(g)]));
    for (const it of items) it.id = batch.addInstance(ids.get(it.obj.userData.geometry));
    for (const g of designs) g.dispose();
    this.group.add(batch);
    this.bands.push({ batch, span, rate: 0.65, items });
  }

  _rainfall() {
    this.wet = this.haze = this.shine = 0;
    this.rain = new Rain();
    this.rain.setDensity(this.q.rain);
    this.group.add(this.rain.group);
    this._grey = new THREE.Color();
    this._mix = new THREE.Color();
    this._roads = ['road', 'roadCrosswalk'].map((k) => getLahoreAssets()[k]);
  }

  _weather() {
    // Warm golden dust motes / festive city sparkles with soft radial glow sprite
    const n = 56;
    const pos = new Float32Array(n * 3);
    this.sprayVel = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 44;
      pos[i * 3 + 1] = 1.6 + Math.random() * 11;
      pos[i * 3 + 2] = Math.random() * 72 - 8;
      this.sprayVel[i] = 0.6 + Math.random() * 1.4;
    }
    let moteTex = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,250,225,1)');
      g.addColorStop(0.45, 'rgba(255,228,150,0.65)');
      g.addColorStop(1, 'rgba(255,210,120,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
      moteTex = new THREE.CanvasTexture(c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.sprayMat = new THREE.PointsMaterial({
      color: 0xffe8a8, map: moteTex, size: 0.42, transparent: true, opacity: 0.42,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    this.sprayTex = moteTex;
    this.spray = new THREE.Points(geo, this.sprayMat);
    this.spray.frustumCulled = false;
    this.sprayCount = n;
    this.scene.add(this.spray);
  }

  setBeat(beatId) {
    // Re-shoot the reflections once the sky has finished fading to the new mood
    if (beatId !== this.beat) this._envIn = 3;
    this.beat = beatId;
    const moods = {
      // City Set - Proto Series clean sunlit sky & green parkland floor
      market:  { top: 0x1680d8, mid: 0x6ecbff, bot: 0xeaf6ff, fog: 0xd4ecfc, sunCol: 0xfff6dc, cloudCol: 0xffffff, sun: 1.75, hemi: 1.32, storm: 0.0,  ground: 0x7da86b },
      // Anarkali Bazaar: warm vivid golden-hour coral & turquoise sky
      flooded: { top: 0x3b69c4, mid: 0xf4976c, bot: 0xffe094, fog: 0xf5cfa8, sunCol: 0xffd28a, cloudCol: 0xfff0df, sun: 1.85, hemi: 1.05, storm: 0.02, ground: 0x8ea378 },
      // Canal Road: lush twilight emerald & warm horizon
      viaduct: { top: 0x1e5c70, mid: 0x5fa89b, bot: 0xf4d299, fog: 0xb7d4c8, sunCol: 0xffe0a8, cloudCol: 0xe6f6ef, sun: 1.65, hemi: 0.95, storm: 0.08, ground: 0x5b7a5e },
      // Liberty & Mall Road: royal Lahore dusk indigo
      seawall: { top: 0x1a2654, mid: 0x5c4278, bot: 0xd9896c, fog: 0x8e6f8c, sunCol: 0xffb38a, cloudCol: 0xd8c8de, sun: 1.05, hemi: 0.80, storm: 0.22, ground: 0x625a66 },
      // Gulberg Night Strip: electric night with neon rim glow
      surge:   { top: 0x0b1126, mid: 0x1e2547, bot: 0x522959, fog: 0x2b2447, sunCol: 0x88b4ff, cloudCol: 0x4b587c, sun: 0.62, hemi: 0.66, storm: 0.35, ground: 0x262638 }
    };
    const m = moods[beatId] || moods.market;
    this.target = {
      ...m,
      topC: new THREE.Color(m.top),
      midC: new THREE.Color(m.mid),
      botC: new THREE.Color(m.bot),
      sunColC: new THREE.Color(m.sunCol),
      cloudColC: new THREE.Color(m.cloudCol),
      fogC: new THREE.Color(m.fog),
      groundC: new THREE.Color(m.ground)
    };
    const rim = {
      market:  { c: 0xffe2ad, i: 0.65 },
      flooded: { c: 0xffb38a, i: 0.75 },
      viaduct: { c: 0xaef0d8, i: 0.72 },
      seawall: { c: 0xd9b3ff, i: 0.88 },
      surge:   { c: 0x22d3ee, i: 1.15 }
    }[beatId] || { c: 0xffe2ad, i: 0.65 };
    this.targetRim = { ...rim, col: new THREE.Color(rim.c) };
  }

  triggerSurge(seconds = 2.6) {
    this.surgeTimer = seconds;
    this.surgeTotal = seconds;
  }

  update(dt, { worldX = 0, worldZ = null, distanceZ = null, playerZ = 0, yaw = 0, speed = 0, camHeight = 3.4, rain = 0, smog = 0 } = {}) {
    this.time += dt;
    this.wet += (rain - this.wet) * Math.min(1, dt * 0.7);
    this.haze += (smog - this.haze) * Math.min(1, dt * 0.7);
    this.rain.update(dt, { wet: this.wet, speed, along: distanceZ ?? playerZ, across: worldX });
    const { wet, haze } = this, dull = Math.max(wet * 0.6, haze * 0.75);
    this.scene.fog.far = this.q.fogFar * (1 - 0.42 * haze - 0.15 * wet);
    this.scene.fog.near = this.q.fogFar * 0.44 * (1 - 0.72 * haze - 0.3 * wet);
    // Something to see in it: a wet road, or the canal alongside
    this.shine += ((this.beat === 'viaduct' ? 1 : 0) - this.shine) * Math.min(1, dt * 1.5);
    for (const m of this._roads) { m.roughness = 0.82 - 0.6 * wet; m.color.setScalar(1 - 0.38 * wet); }
    if (this._envIn > 0 && (this._envIn -= dt) <= 0) this.refreshEnv();
    this.sky.material.uniforms.uTime.value = this.time;
    const t = this.target;
    if (t) {
      const k = Math.min(1, dt * 1.2);
      const u = this.sky.material.uniforms;
      // Monsoon cloud is slate, winter smog a warm grey, each as light as the hour allows
      const light = (t.fogC.r + t.fogC.g + t.fogC.b) / 3;
      this._grey.setRGB(1, haze > wet ? 0.93 : 1.04, haze > wet ? 0.8 : 1.1).multiplyScalar(light * (haze > wet ? 0.92 : 0.7));
      const dulled = (c) => this._mix.copy(c).lerp(this._grey, dull);
      u.top.value.lerp(dulled(t.topC), k);
      u.mid.value.lerp(dulled(t.midC), k);
      u.bot.value.lerp(dulled(t.botC), k);
      u.sunCol.value.lerp(t.sunColC, k);
      u.cloudCol.value.lerp(t.cloudColC, k);
      u.storm.value += (t.storm - u.storm.value) * k;
      nightGlow.value = Math.max(THREE.MathUtils.smoothstep(u.storm.value, 0.05, 0.3), dull);   // lamps come on in bad weather too
      for (const m of getLahoreAssets().nightSigns) m.emissiveIntensity = 0.95 * nightGlow.value;
      u.glow.value = 0.16 * (1 - 0.8 * dull);
      this.sun.intensity += (t.sun * 2.1 * (1 - 0.8 * dull) - this.sun.intensity) * k;
      this.hemi.intensity += (t.hemi * (this.scene.environment ? 0.38 : 0.9) - this.hemi.intensity) * k;
      this.scene.fog.color.lerp(dulled(t.fogC), k);
      u.fogCol.value.copy(this.scene.fog.color);
      this.groundMat.color.lerp(t.groundC, k);
    }

    if (this.surgeTimer > 0) {
      this.surgeTimer -= dt;
      this.surge = Math.sin((1 - this.surgeTimer / this.surgeTotal) * Math.PI);
      if (this.surgeTimer <= 0) this.surge = 0;
    }

    const wx = worldX;
    const wz = worldZ ?? playerZ;
    const dist = distanceZ ?? playerZ;

    // Sky and sun come round a corner with the camera
    this.group.position.set(wx, 0, wz);
    this.group.rotation.y = yaw;
    const sun = _sun.copy(SUN_OFFSET).applyAxisAngle(UP, yaw);
    // Texel-snap directional sun shadow frustum to eliminate shimmering/crawling shadows while running!
    const texelWorld = this.q?.shadowMap ? (48 / this.q.shadowMap) : 0.05;
    const snapX = Math.round(wx / texelWorld) * texelWorld;
    const snapZ = Math.round(wz / texelWorld) * texelWorld;
    const u = this.sky.material.uniforms;
    rollMist({
      time: this.time, density: 0.007 + 0.012 * wet + 0.03 * haze + 0.008 * nightGlow.value, glow: u.glow.value,
      sunDir: this.sunward.copy(u.sunDir.value).applyAxisAngle(UP, yaw), sunCol: u.sunCol.value, camHeight,
    });
    const up = hillY(snapZ + 10);
    this.sunTarget.position.set(snapX, up, snapZ + 10);
    this.sun.position.set(snapX + sun.x, up + sun.y, snapZ + 10 + sun.z);
    this.fill.position.set(wx + 14, 9, wz + 14);
    this.rim.position.set(wx + 7, 4.5, wz + 26);
    this.rimTarget.position.set(wx, 1.2, wz);
    if (this.targetRim) {
      this.rim.color.lerp(this.targetRim.col, Math.min(1, dt * 1.2));
      this.rim.intensity += (this.targetRim.i - this.rim.intensity) * Math.min(1, dt * 1.2);
    }

    for (let i = 0; i < this.birds.count; i++) {
      const flock = i % 3, a = this.time * (0.22 + i * 0.013) + i * 2.4, r = 9 + (i % 4) * 4, o = this._bird;
      o.position.set((flock - 1) * 34 + Math.cos(a) * r, 34 + flock * 7 + (i % 4) * 2.5 + Math.sin(a * 0.7) * 2, 88 + flock * 22 + Math.sin(a) * r);
      o.rotation.set(0, -a, 0.42);   // facing along the circle, banked into it
      o.scale.setScalar(1.5);
      o.updateMatrix();
      this.birds.setMatrixAt(i, o.matrix);
    }
    this.birds.instanceMatrix.needsUpdate = true;

    // Gently bob the Basant kites across the Lahore sky
    for (const k of this.kites) {
      const a = this.time * 1.4 + k.phase;
      k.obj.position.set(
        k.baseX + Math.sin(a * 0.7) * 3.5,
        k.baseY + Math.cos(a * 1.1) * 1.8,
        k.baseZ + Math.sin(a * 0.4) * 4.0
      );
      k.obj.rotation.z = Math.sin(a * 1.3) * 0.22;
      k.obj.rotation.y = Math.cos(a * 0.6) * 0.35;
    }

    // Seamlessly wrap flanking Cartoon Town neighborhoods & city silhouettes past fogFar (no popping!)
    const maxVisZ = (this.q?.fogFar || 205) + 15;
    for (const b of this.bands) {
      if (!b.items) continue;
      const offset = dist * b.rate;
      for (const item of b.items) {
        const z = ((((item.baseZ - offset) % b.span) + b.span) % b.span) - 80;
        // The run camera never looks back; the menu and arrest cameras do, but only at the near blocks.
        const show = z > -40 && z < maxVisZ;
        b.batch.setVisibleAt(item.id, show);
        if (!show) continue;
        item.obj.position.z = z;
        item.obj.updateMatrix();
        b.batch.setMatrixAt(item.id, item.obj.matrix);
      }
    }

    // Floating warm golden dust / city sparkles
    if (this.spray) {
      const p = this.spray.geometry.attributes.position.array;
      for (let i = 0; i < this.sprayCount; i++) {
        p[i * 3 + 1] += Math.sin(this.time * 1.5 + i) * dt * 0.35;
        p[i * 3 + 2] -= dt * (speed * 0.25 + 2);
        if (p[i * 3 + 2] < -15) {
          p[i * 3] = (Math.random() - 0.5) * 48;
          p[i * 3 + 1] = 2 + Math.random() * 14;
          p[i * 3 + 2] = 65 + Math.random() * 25;
        }
      }
      this.spray.geometry.attributes.position.needsUpdate = true;
      this.spray.position.set(wx, 0, wz);
    }
  }

  /** `live`: mid-run, so nothing that makes every material rebuild (a second-long freeze). */
  setQuality(q, live = false) {
    const hadProbe = this.q?.envMap;
    this.q = q;
    if (hadProbe && !q.envMap && this.pmrem && !live) {
      this.scene.environment = null;
      this.envTarget?.dispose();
      this.envTarget = null;
      this.pmrem.dispose();
      this.pmrem = null;
      log.info('environment probe released on quality downgrade');
    }
    this.scene.fog.near = Math.round(q.fogFar * 0.44);
    this.scene.fog.far = q.fogFar;
    if (!live) this.sun.castShadow = !!q.shadows;
    this.sun.shadow.intensity = q.shadows ? 1 : 0;
    this.renderer.shadowMap.autoUpdate = !!q.shadows;
    if (q.shadows && (this.sun.shadow.mapSize.x !== q.shadowMap || this.sun.shadow.mapSize.y !== q.shadowMap)) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    }
    if (this.spray) this.spray.visible = !!q.spray;
    this.rain.setDensity(q.rain);
  }

  dispose() {
    this.envTarget?.dispose();
    this.pmrem?.dispose();
    this.scene.environment = null;
    this.groundTex?.dispose();
    this.sprayTex?.dispose();
    this.scene.remove(this.rim, this.rimTarget);
    this.scene.remove(this.group, this.sun, this.hemi, this.fill, this.sunTarget);
    this.group.traverse((o) => { if (o.isMesh || o.isPoints) { o.geometry?.dispose?.(); } });
    this.sky.material.dispose();
    this.sprayMat?.dispose();
    this.rain.dispose();
  }
}
