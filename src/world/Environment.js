import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PALETTE } from './Materials.js';
import { KIT } from './WorldKit.js';
import { Rng } from '../core/Rng.js';
import { log } from '../core/Log.js';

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
    this._envProbe();
  }

  _envProbe() {
    if (!this.renderer || !this.q.envMap) return;
    try {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.pmrem.compileEquirectangularShader?.();
      this.envScene = new RoomEnvironment(this.renderer);
      this.refreshEnv();
    } catch (err) {
      log.warn('environment probe unavailable', err?.message);
      this.pmrem = null;
    }
  }

  refreshEnv() {
    if (!this.pmrem || !this.envScene) return;
    const next = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    this.envTarget?.dispose();
    this.envTarget = next;
    this.scene.environment = next.texture;
    this.scene.environmentIntensity = 0.96;
    this._envAt = performance.now();
    // Free studio helper scene after baking PMREM to reduce GPU/CPU memory
    this.envScene.dispose?.();
    this.envScene = null;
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
        storm: { value: 0 }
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
          for (int i = 0; i < 3; i++) {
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

          // High-contrast sunlit cumulus cloud bands drifting lazily
          if (h > 0.04) {
            vec2 uv = d.xz / (d.y + 0.26);
            uv = uv * 1.15 + vec2(uTime * 0.011, uTime * 0.004);
            float n = fbm(uv);
            float cMask = smoothstep(0.46, 0.67, n) * smoothstep(0.04, 0.19, h);
            float rim = smoothstep(0.44, 0.56, n) * pow(sunDot, 2.5);
            vec3 cLit = mix(cloudCol * 0.90, sunCol * 0.42 + cloudCol * 0.78, pow(sunDot, 3.0) * 0.65 + 0.35 + rim * 0.35);
            sky = mix(sky, cLit, cMask * 0.80);
          }

          // Subtle twinkling twilight & night stars during dusk / Gulberg Night Strip
          if (storm > 0.12 && h > 0.08) {
            vec2 sp = floor((d.xz / (d.y + 0.35)) * 68.0);
            float sh = hash21(sp);
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.2 + sh * 40.0);
            float star = step(0.992, sh) * smoothstep(0.08, 0.35, h) * smoothstep(0.12, 0.34, storm);
            sky += vec3(0.92, 0.95, 1.0) * star * twinkle * 0.9;
          }

          sky = mix(sky, sky * vec3(0.68, 0.62, 0.80), storm * 0.38);

          float horizonFade = 1.0 - smoothstep(-0.04, 0.13, h);
          sky = mix(sky, fogCol, horizonFade);

          gl_FragColor = vec4(sky, 1.0);
        }
      `
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.group.add(this.sky);

    this.scene.fog = new THREE.Fog(0xd4ecfc, 92, 205);
  }

  _lights() {
    this.hemi = new THREE.HemisphereLight(0xe4f5ff, 0xa8b8a4, 1.32);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff5e0, 1.85);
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

    this.fill = new THREE.DirectionalLight(0xaad8ff, 0.85);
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
    const geo = new THREE.PlaneGeometry(2400, 2400);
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

    // Multi-puff stylized 3D clouds merged into 1 shared BufferGeometry (12 meshes instead of 48)
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0xfff8ec, emissiveIntensity: 0.42, roughness: 0.85
    });
    const puffAt = (r, x, y, z) => {
      const g = new THREE.SphereGeometry(r, 10, 8);
      const ng = g.index ? g.toNonIndexed() : g;
      for (const a of Object.keys(ng.attributes)) if (a !== 'position' && a !== 'normal') ng.deleteAttribute(a);
      if (x || y || z) ng.translate(x, y, z);
      return ng;
    };
    const cloudGeo = BufferGeometryUtils.mergeGeometries([
      puffAt(5.6, 0, 0, 0),
      puffAt(4.4, 4.4, -0.7, 0.5),
      puffAt(4.0, -4.3, -0.9, -0.4),
      puffAt(3.2, 1.2, 1.8, -0.6)
    ], false);
    this.clouds = [];
    for (let i = 0; i < 12; i++) {
      const c = new THREE.Mesh(cloudGeo, cloudMat);
      c.castShadow = false;
      c.receiveShadow = false;
      c.scale.set(1.4, 0.72, 0.9);
      const cx = -125 + i * 24;
      const cy = 36 + (i % 4) * 10;
      const cz = 100 + (i % 4) * 32;
      c.position.set(cx, cy, cz);
      this.group.add(c);
      this.clouds.push({ obj: c, baseX: cx, phase: i * 1.1 });
    }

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
    const row = new THREE.Group();

    const addItem = (obj, x, y, z, ry) => {
      obj.position.set(x, y, z);
      obj.rotation.y = ry;
      row.add(obj);
      items.push({ obj, baseZ: z + 80 });
    };

    for (const side of [-1, 1]) {
      const faceYaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      // Layer 1: Inner Proto-Series apartment blocks & stylized park trees behind the main avenue
      for (let z = -80; z < span - 80; z += 15 + rng.next() * 5) {
        const block = KIT.buildCartoonTownBlock(this.M, rng, rng.chance(0.45) ? 1 : 0);
        addItem(block, side * (25.5 + rng.next() * 7.5), -0.35, z, faceYaw + (rng.next() - 0.5) * 0.06);
        if (rng.chance(0.75)) {
          const tree = rng.chance(0.6) ? KIT.buildPalmTree(this.M, rng) : KIT.buildCanalTree(this.M, rng);
          tree.scale.setScalar(1.0 + rng.next() * 0.35);
          addItem(tree, side * (20.5 + rng.next() * 4.0), -0.35, z + 7.2, rng.next() * Math.PI * 2);
        }
      }
      // Layer 2: Taller Proto-Series stepped towers forming deep city blocks
      for (let z = -80; z < span - 80; z += 16 + rng.next() * 6) {
        const block = KIT.buildCartoonTownBlock(this.M, rng, 1);
        addItem(block, side * (42 + rng.next() * 14), -0.35, z, faceYaw + (rng.next() - 0.5) * 0.10);
        if (rng.chance(0.5)) {
          const tree = KIT.buildPalmTree(this.M, rng);
          tree.scale.setScalar(1.2 + rng.next() * 0.35);
          addItem(tree, side * (36 + rng.next() * 5), -0.35, z + 8.0, rng.next() * Math.PI * 2);
        }
      }
      // Layer 3: Outer stylized high-rise skyline silhouettes
      for (let z = -80; z < span - 80; z += 18 + rng.next() * 7) {
        const sil = KIT.buildCartoonTownBlock(this.M, rng, 1);
        sil.scale.set(1.4, 1.65, 1.4);
        addItem(sil, side * (66 + rng.next() * 24), -0.5, z, faceYaw + (rng.next() - 0.5) * 0.14);
      }
    }

    this.group.add(row);
    this.bands.push({ row, span, rate: 0.65, items });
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
    this.beat = beatId;
    const moods = {
      // City Set - Proto Series clean sunlit sky & green parkland floor
      market:  { top: 0x1680d8, mid: 0x6ecbff, bot: 0xeaf6ff, fog: 0xd4ecfc, sunCol: 0xfff6dc, cloudCol: 0xffffff, sun: 1.75, hemi: 1.32, storm: 0.0,  ground: 0x7da86b },
      // Anarkali Bazaar: warm vivid golden-hour coral & turquoise sky
      flooded: { top: 0x3b69c4, mid: 0xf4976c, bot: 0xffe094, fog: 0xf5cfa8, sunCol: 0xffd28a, cloudCol: 0xfff0df, sun: 1.85, hemi: 1.05, storm: 0.02, ground: 0x8ea378 },
      // Canal Road: lush twilight emerald & warm horizon
      viaduct: { top: 0x1e5c70, mid: 0x5fa89b, bot: 0xf4d299, fog: 0xb7d4c8, sunCol: 0xffe0a8, cloudCol: 0xe6f6ef, sun: 1.65, hemi: 0.95, storm: 0.08, ground: 0x5b7a5e },
      // Liberty & Mall Road: royal Lahore dusk indigo
      seawall: { top: 0x1a2654, mid: 0x5c4278, bot: 0xd9896c, fog: 0x8e6f8c, sunCol: 0xffb38a, cloudCol: 0xd8c8de, sun: 1.40, hemi: 0.85, storm: 0.22, ground: 0x625a66 },
      // Gulberg Night Strip: electric night with neon rim glow
      surge:   { top: 0x0b1126, mid: 0x1e2547, bot: 0x522959, fog: 0x2b2447, sunCol: 0x88b4ff, cloudCol: 0x4b587c, sun: 1.25, hemi: 0.80, storm: 0.35, ground: 0x262638 }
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

  update(dt, { worldX = 0, worldZ = null, distanceZ = null, playerZ = 0, speed = 0, reducedEffects = false } = {}) {
    this.time += dt;
    this.sky.material.uniforms.uTime.value = this.time;
    const t = this.target;
    if (t) {
      const k = Math.min(1, dt * 1.2);
      const u = this.sky.material.uniforms;
      u.top.value.lerp(t.topC, k);
      u.mid.value.lerp(t.midC, k);
      u.bot.value.lerp(t.botC, k);
      u.sunCol.value.lerp(t.sunColC, k);
      u.cloudCol.value.lerp(t.cloudColC, k);
      u.storm.value += (t.storm - u.storm.value) * k;
      this.sun.intensity += (t.sun - this.sun.intensity) * k;
      this.hemi.intensity += (t.hemi - this.hemi.intensity) * k;
      this.scene.fog.color.lerp(t.fogC, k);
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

    this.group.position.set(wx, 0, wz);
    // Texel-snap directional sun shadow frustum to eliminate shimmering/crawling shadows while running!
    const texelWorld = this.q?.shadowMap ? (48 / this.q.shadowMap) : 0.05;
    const snapX = Math.round(wx / texelWorld) * texelWorld;
    const snapZ = Math.round(wz / texelWorld) * texelWorld;
    this.sunTarget.position.set(snapX, 0, snapZ + 10);
    this.sun.position.set(snapX - 16, 32, snapZ - 8);
    this.fill.position.set(wx + 14, 9, wz + 14);
    this.rim.position.set(wx + 7, 4.5, wz + 26);
    this.rimTarget.position.set(wx, 1.2, wz);
    if (this.targetRim) {
      this.rim.color.lerp(this.targetRim.col, Math.min(1, dt * 1.2));
      this.rim.intensity += (this.targetRim.i - this.rim.intensity) * Math.min(1, dt * 1.2);
    }

    if (this.clouds) {
      for (const cl of this.clouds) {
        cl.obj.position.x = cl.baseX + Math.sin(this.time * 0.12 + cl.phase) * 8.0;
      }
    }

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
        item.obj.position.z = z;
        item.obj.visible = z > -55 && z < maxVisZ;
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

  setQuality(q) {
    const hadProbe = this.q?.envMap;
    this.q = q;
    if (hadProbe && !q.envMap && this.pmrem) {
      this.scene.environment = null;
      this.envTarget?.dispose();
      this.envTarget = null;
      this.pmrem.dispose();
      this.pmrem = null;
      log.info('environment probe released on quality downgrade');
    }
    this.scene.fog.near = Math.round(q.fogFar * 0.44);
    this.scene.fog.far = q.fogFar;
    this.sun.castShadow = !!q.shadows;
    if (q.shadows && (this.sun.shadow.mapSize.x !== q.shadowMap || this.sun.shadow.mapSize.y !== q.shadowMap)) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    }
    if (this.spray) this.spray.visible = !!q.spray;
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
  }
}
