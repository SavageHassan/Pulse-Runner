import * as THREE from 'three';
import { PALETTE } from './Materials.js';
import { KIT } from './WorldKit.js';
import { getLahoreAssets } from './LahoreTextures.js';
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
    this.spray = null;
    this._envProbe();
  }

  _envProbe() {
    if (!this.renderer || !this.q.envMap) return;
    try {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envScene = new THREE.Scene();
      const probe = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), this.sky.material);
      this.envScene.add(probe);
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 40),
        new THREE.MeshBasicMaterial({ color: 0x6b5744 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -4;
      this.envScene.add(ground);
      this.refreshEnv();
    } catch (err) {
      log.warn('environment probe unavailable', err?.message);
      this.pmrem = null;
    }
  }

  refreshEnv() {
    if (!this.pmrem) return;
    const next = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    this.envTarget?.dispose();
    this.envTarget = next;
    this.scene.environment = next.texture;
    this.scene.environmentIntensity = 0.52;
    this._envAt = performance.now();
  }

  _sky() {
    const geo = new THREE.SphereGeometry(360, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x286da8) },
        mid: { value: new THREE.Color(0xf0b27a) },
        bot: { value: new THREE.Color(0xffe5b4) },
        storm: { value: 0 }
      },
      vertexShader: `varying float h; void main(){ vec4 w = modelMatrix * vec4(position,1.0); h = normalize(position).y; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform float storm; varying float h;
        void main(){
          float t = clamp(h*0.5+0.5, 0.0, 1.0);
          vec3 c = mix(bot, mid, smoothstep(0.35, 0.56, t));
          c = mix(c, top, smoothstep(0.56, 0.94, t));
          c = mix(c, c * vec3(0.62,0.58,0.74), storm * 0.45);
          gl_FragColor = vec4(c, 1.0);
        }`
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.group.add(this.sky);

    this.scene.fog = new THREE.Fog(0xd9edf7, 165, 340);
  }

  _lights() {
    this.hemi = new THREE.HemisphereLight(0xe4f5ff, 0xb8a696, 1.65);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff8e8, 1.95);
    this.sun.position.set(-16, 32, -8);
    if (this.q.shadows) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(this.q.shadowMap, this.q.shadowMap);
      const d = 26;
      Object.assign(this.sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 1, far: 90 });
      this.sun.shadow.bias = -0.0012;
      this.sun.shadow.normalBias = 0.02;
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
    const geo = new THREE.PlaneGeometry(320, 460);
    this.groundMat = this.M.sidewalk.clone();
    this.groundMat.color.setHex(0x826b58);
    this.ground = new THREE.Mesh(geo, this.groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -1.2;
    this.ground.receiveShadow = false;
    this.group.add(this.ground);
  }

  /** Iconic Lahore skyline landmarks + floating Basant kites. */
  _landmarks() {
    const assets = getLahoreAssets();
    if (assets.skylineArt) {
      // Sweeping studio-painted Lahore skyline panorama (Badshahi Mosque, Minar-e-Pakistan, golden clouds & Basant kites!)
      const panoGeo = new THREE.CylinderGeometry(240, 240, 145, 32, 1, true, Math.PI * 0.62, Math.PI * 0.76);
      const pano = new THREE.Mesh(panoGeo, assets.skylineArt);
      pano.position.set(0, 56, 0);
      this.group.add(pano);
    }
    this.badshahi = KIT.buildBadshahiMosque(this.M);
    this.badshahi.visible = !assets.skylineArt;
    this.badshahi.position.set(-85, -0.4, 210);
    this.badshahi.rotation.y = 0.25;
    this.group.add(this.badshahi);

    this.minar = KIT.buildMinarEPakistan(this.M);
    this.minar.position.set(82, -0.4, 235);
    this.minar.visible = !assets.skylineArt;
    this.group.add(this.minar);

    // Floating colourful Basant Kites (Patang) bobbing in the Lahore sky
    const kiteColors = [0xff4d6d, 0xffc83d, 0x22d3ee, 0xa855f7, 0x22c55e, 0xf97316];
    // Glowing golden sun disc high in the Lahore sky
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(14, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff4c2 })
    );
    sunDisc.position.set(-55, 88, 250);
    this.group.add(sunDisc);

    // Stylized fluffy 3D Subway Surfers-style cartoon clouds drifting overhead
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0xfff5e0, emissiveIntensity: 0.32, roughness: 0.9
    });
    this.clouds = [];
    for (let i = 0; i < 7; i++) {
      const c = new THREE.Group();
      const s1 = new THREE.Mesh(new THREE.SphereGeometry(5.5, 10, 8), cloudMat);
      const s2 = new THREE.Mesh(new THREE.SphereGeometry(4.2, 10, 8), cloudMat);
      s2.position.set(4.5, -0.8, 0.5);
      const s3 = new THREE.Mesh(new THREE.SphereGeometry(3.8, 10, 8), cloudMat);
      s3.position.set(-4.3, -1.0, -0.4);
      c.add(s1, s2, s3);
      c.scale.set(1.3, 0.72, 0.85);
      const cx = -95 + i * 32;
      const cy = 44 + (i % 3) * 11;
      const cz = 115 + (i % 4) * 34;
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
    for (const side of [-1, 1]) {
      const row = new THREE.Group();
      const span = 260;
      for (let z = -60; z < span; z += 14 + rng.next() * 7) {
        const b = KIT.buildMidBuilding(this.M, rng);
        b.position.set(side * (22 + rng.next() * 24), -0.4, z);
        b.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        row.add(b);
      }
      this.group.add(row);
      this.bands.push({ row, span });
    }
  }

  _weather() {
    // Warm golden dust motes / festive city sparkles
    const n = 90;
    const pos = new Float32Array(n * 3);
    this.sprayVel = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 48;
      pos[i * 3 + 1] = 2 + Math.random() * 14;
      pos[i * 3 + 2] = Math.random() * 80 - 10;
      this.sprayVel[i] = 0.6 + Math.random() * 1.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.sprayMat = new THREE.PointsMaterial({
      color: 0xffe4a0, size: 0.22, transparent: true, opacity: 0.25, depthWrite: false
    });
    this.spray = new THREE.Points(geo, this.sprayMat);
    this.sprayCount = n;
    this.scene.add(this.spray);
  }

  setBeat(beatId) {
    this.beat = beatId;
    const moods = {
      // Androon Food Street: crisp bright Subway Surfers turquoise-to-gold sunlit Lahore sky!
      market:  { top: 0x2ca2e8, mid: 0x89d9fb, bot: 0xfff0c8, sun: 1.95, hemi: 1.60, fog: 0xd6eefc, storm: 0.0,  ground: 0x6a6760 },
      // Anarkali Bazaar: warm vivid golden-hour coral & turquoise sky
      flooded: { top: 0x3b69c4, mid: 0xf4976c, bot: 0xffe094, sun: 2.15, hemi: 1.05, fog: 0xf5cfa8, storm: 0.02, ground: 0x58524c },
      // Canal Road: lush twilight emerald & warm horizon
      viaduct: { top: 0x1e5c70, mid: 0x5fa89b, bot: 0xf4d299, sun: 1.75, hemi: 0.9,  fog: 0xb7d4c8, storm: 0.08, ground: 0x3b6944 },
      // Liberty & Mall Road: royal Lahore dusk indigo
      seawall: { top: 0x1a2654, mid: 0x5c4278, bot: 0xd9896c, sun: 1.45, hemi: 0.82, fog: 0x8e6f8c, storm: 0.22, ground: 0x58515c },
      // Gulberg Night Strip: electric night with neon rim glow
      surge:   { top: 0x0b1126, mid: 0x1e2547, bot: 0x522959, sun: 1.25, hemi: 0.78, fog: 0x2b2447, storm: 0.35, ground: 0x2a2b38 }
    };
    this.target = moods[beatId] || moods.market;
    this.targetRim = {
      market:  { c: 0xffe2ad, i: 0.65 },
      flooded: { c: 0xffb38a, i: 0.75 },
      viaduct: { c: 0xaef0d8, i: 0.72 },
      seawall: { c: 0xd9b3ff, i: 0.88 },
      surge:   { c: 0x22d3ee, i: 1.15 }
    }[beatId] || { c: 0xffe2ad, i: 0.65 };
  }

  triggerSurge(seconds = 2.6) {
    this.surgeTimer = seconds;
    this.surgeTotal = seconds;
  }

  update(dt, { playerZ = 0, speed = 0, reducedEffects = false } = {}) {
    this.time += dt;
    const t = this.target;
    if (t) {
      const k = Math.min(1, dt * 1.2);
      this.sky.material.uniforms.top.value.lerp(new THREE.Color(t.top), k);
      this.sky.material.uniforms.mid.value.lerp(new THREE.Color(t.mid), k);
      this.sky.material.uniforms.bot.value.lerp(new THREE.Color(t.bot), k);
      this.sky.material.uniforms.storm.value += (t.storm - this.sky.material.uniforms.storm.value) * k;
      this.sun.intensity += (t.sun - this.sun.intensity) * k;
      this.hemi.intensity += (t.hemi - this.hemi.intensity) * k;
      this.scene.fog.color.lerp(new THREE.Color(t.fog), k);
      this.groundMat.color.lerp(new THREE.Color(t.ground), k);
    }

    if (this.surgeTimer > 0) {
      this.surgeTimer -= dt;
      this.surge = Math.sin((1 - this.surgeTimer / this.surgeTotal) * Math.PI);
      if (this.surgeTimer <= 0) this.surge = 0;
    }

    this.group.position.z = playerZ;
    this.sunTarget.position.set(0, 0, playerZ + 10);
    this.sun.position.set(-16, 32, playerZ - 8);
    this.fill.position.set(14, 9, playerZ + 14);
    this.rim.position.set(7, 4.5, playerZ + 26);
    this.rimTarget.position.set(0, 1.2, playerZ);
    if (this.targetRim) {
      this.rim.color.lerp(new THREE.Color(this.targetRim.c), Math.min(1, dt * 1.2));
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

    for (const b of this.bands) {
      b.row.position.z = playerZ - ((playerZ * 0.55) % b.span) - b.span * 0.3;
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
      this.spray.position.z = playerZ;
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
    this.scene.fog.far = q.fogFar;
    this.sun.castShadow = !!q.shadows;
    if (q.shadows) this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
  }

  dispose() {
    this.envTarget?.dispose();
    this.pmrem?.dispose();
    this.scene.environment = null;
    this.scene.remove(this.rim, this.rimTarget);
    this.scene.remove(this.group, this.sun, this.hemi, this.fill, this.sunTarget);
    this.group.traverse((o) => { if (o.isMesh || o.isPoints) { o.geometry?.dispose?.(); } });
    this.sky.material.dispose();
    this.sprayMat?.dispose();
  }
}
