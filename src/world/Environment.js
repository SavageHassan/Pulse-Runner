import * as THREE from 'three';
import { PALETTE } from './Materials.js';
import { KIT } from './WorldKit.js';
import { Rng } from '../core/Rng.js';
import { log } from '../core/Log.js';

/**
 * Sky, light, weather and the far depth layers.
 *
 * Depth is built from four bands so the district reads as a place rather than a
 * corridor: near props (segment kit), the playable track, a midground city
 * silhouette that scrolls slowly, and a far ocean/skyline/sky dome that barely
 * moves. Fog is used for atmospheric perspective only — it is always further
 * away than the furthest obstacle the player must react to.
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
    this.surge = 0;          // 0..1 set-piece intensity
    this.group = new THREE.Group();
    scene.add(this.group);
    this._sky();
    this._lights();
    this._ocean();
    this._ground();
    this._skyline();
    this._weather();
    this._envProbe();
  }

  /**
   * Image-based lighting from the sky itself.
   *
   * Without this, metal and glass have nothing to reflect and every material
   * resolves to flat diffuse shading — the main reason untextured primitives
   * look like untextured primitives. A PMREM probe of the sky gradient gives
   * the oxidised metal, the glass and the water something real to pick up, and
   * it is regenerated when the district mood changes so reflections track the
   * storm.
   */
  _envProbe() {
    if (!this.renderer || !this.q.envMap) return;
    try {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envScene = new THREE.Scene();
      const probe = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), this.sky.material);
      this.envScene.add(probe);
      // a dim ground card so the lower hemisphere is not pure black
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 40),
        new THREE.MeshBasicMaterial({ color: 0x5d5343 })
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

  /** Expensive (~60-100 ms). Called once at startup, never mid-run. */
  refreshEnv() {
    if (!this.pmrem) return;
    const next = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    this.envTarget?.dispose();
    this.envTarget = next;
    this.scene.environment = next.texture;
    this.scene.environmentIntensity = 0.5;
    this._envAt = performance.now();
  }

  // ------------------------------------------------------------------ sky ---
  _sky() {
    const geo = new THREE.SphereGeometry(360, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x4d6b7d) },
        mid: { value: new THREE.Color(0x9fb0b4) },
        bot: { value: new THREE.Color(0xe3d6bd) },
        storm: { value: 0 }
      },
      vertexShader: `varying float h; void main(){ vec4 w = modelMatrix * vec4(position,1.0); h = normalize(position).y; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform float storm; varying float h;
        void main(){
          float t = clamp(h*0.5+0.5, 0.0, 1.0);
          vec3 c = mix(bot, mid, smoothstep(0.35, 0.55, t));
          c = mix(c, top, smoothstep(0.55, 0.95, t));
          c = mix(c, c * vec3(0.55,0.6,0.68), storm);
          gl_FragColor = vec4(c, 1.0);
        }`
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.group.add(this.sky);

    // Fog starts well past the furthest obstacle the player must react to, so
    // it adds depth without ever softening a hazard edge they need to read.
    this.scene.fog = new THREE.Fog(0xb9c2bd, 95, this.q.fogFar);
  }

  _lights() {
    this.hemi = new THREE.HemisphereLight(0xe8f4ff, 0x9c8463, 0.95);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff1cf, 2.0);
    this.sun.position.set(-15, 34, -6);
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

    // cool bounce from the water, keeps the character's shadow side readable
    this.fill = new THREE.DirectionalLight(0x9fd0cc, 0.4);
    this.fill.position.set(14, 8, 14);
    this.scene.add(this.fill);

    // Rim light from ahead of the runner. The courier is seen from behind the
    // whole game, so a back-lit edge is what separates them from the road.
    this.rim = new THREE.DirectionalLight(0xcfeaff, 0.62);
    this.rim.position.set(7, 4.2, 26);
    this.scene.add(this.rim);
    this.rimTarget = new THREE.Object3D();
    this.scene.add(this.rimTarget);
    this.rim.target = this.rimTarget;
  }

  /**
   * The ground the railway sits in.
   *
   * Without this you see straight past the edge of the track bed into the
   * void — and, worse, onto the ocean plane, which filled the bottom of the
   * frame with a flat teal band in every district. A wide yard surface under
   * everything fixes both and gives the trackside props something to stand on.
   */
  _ground() {
    const geo = new THREE.PlaneGeometry(260, 420);
    this.groundMat = this.M.sidewalk.clone();
    // Pavement grey, not field khaki: this plane is visible past the kerbs and
    // in the near field below the carriageway, so it has to read as more city.
    this.groundMat.color.setHex(0x6d6a63);
    this.ground = new THREE.Mesh(geo, this.groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.36;
    this.ground.receiveShadow = false;   // a 260x420 shadow receiver, for nothing visible
    this.group.add(this.ground);
  }

  _ocean() {
    const geo = new THREE.PlaneGeometry(900, 900, 24, 24);
    this.oceanMat = this.M.ocean.clone();
    this.ocean = new THREE.Mesh(geo, this.oceanMat);
    this.ocean.rotation.x = -Math.PI / 2;
    this.ocean.position.set(-120, -3.2, 0);
    this.ocean.receiveShadow = false;
    this.group.add(this.ocean);
    this.oceanBase = geo.attributes.position.array.slice();

    this.lighthouse = KIT.buildLighthouse(this.M);
    this.lighthouse.position.set(-180, -2, 240);
    this.group.add(this.lighthouse);

    // gulls: three silhouettes circling far out, cheap and atmospheric
    this.gulls = [];
    for (let i = 0; i < 3; i++) {
      const g = KIT.buildGull(this.M);
      g.scale.setScalar(2.2 + i * 0.6);
      this.group.add(g);
      this.gulls.push({ obj: g, r: 40 + i * 18, a: i * 2.1, y: 16 + i * 5 });
    }
  }

  /** Midground skyline: two scrolling rings of building blocks, no per-frame cost. */
  _skyline() {
    this.skyline = new THREE.Group();
    this.group.add(this.skyline);
    this.bands = [];
    for (const band of [{ x: -46, n: 14, s: 1.0, z: 150 }, { x: 44, n: 14, s: 1.3, z: 150 }]) {
      const row = new THREE.Group();
      for (let i = 0; i < band.n; i++) {
        const b = KIT.buildMidBuilding(this.M, this.rng);
        b.position.set(band.x + (this.rng.next() - 0.5) * 16, -1, i * (band.z / band.n) * 2.2);
        b.scale.setScalar(band.s);
        row.add(b);
      }
      this.skyline.add(row);
      this.bands.push({ row, span: band.n * (band.z / band.n) * 2.2 });
    }
  }

  _weather() {
    // Wind-blown spray / rain as a single additive point cloud (one draw call).
    const count = this.q.spray ? 900 : 0;
    this.sprayCount = count;
    if (!count) { this.spray = null; return; }
    const pos = new Float32Array(count * 3);
    this.sprayVel = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 60;
      pos[i * 3 + 1] = Math.random() * 22;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 140;
      this.sprayVel[i] = 6 + Math.random() * 10;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.sprayMat = new THREE.PointsMaterial({
      color: 0xdfeeea, size: 0.09, transparent: true, opacity: 0.0,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
    });
    this.spray = new THREE.Points(geo, this.sprayMat);
    this.spray.frustumCulled = false;
    this.group.add(this.spray);
  }

  /** Beat-driven mood. Called when the district beat changes. */
  setBeat(beatId) {
    if (this.beat === beatId) return;
    this.beat = beatId;
    const moods = {
      // Brighter and bluer than the original storm palette. The muted
      // "sun-faded concrete" direction was faithful to the brief and read as
      // drab on a phone; the genre this sits in lives on saturated colour and
      // high contrast, and hazard cues are easier to pop against it.
      market:  { top: 0x2f7fb5, mid: 0x9fd0e0, bot: 0xffe9bd, sun: 2.0,  hemi: 0.95, fog: 0xcfe0dc, storm: 0.0,  spray: 0.0 },
      flooded: { top: 0x2d74a8, mid: 0x95c6d8, bot: 0xf6dcb0, sun: 1.8,  hemi: 0.9,  fog: 0xc2d6d4, storm: 0.15, spray: 0.12 },
      viaduct: { top: 0x2a6391, mid: 0x86b0c2, bot: 0xe6ccaa, sun: 1.55, hemi: 0.84, fog: 0xb2c6c6, storm: 0.3,  spray: 0.2 },
      seawall: { top: 0x27506f, mid: 0x7496a8, bot: 0xcbb99e, sun: 1.3,  hemi: 0.76, fog: 0x9fb2b6, storm: 0.5,  spray: 0.45 },
      surge:   { top: 0x1e3850, mid: 0x5c7889, bot: 0xa39383, sun: 1.0,  hemi: 0.64, fog: 0x86989f, storm: 0.78, spray: 0.7 }
    };
    this.target = moods[beatId] || moods.market;
    // NOTE: the reflection probe is deliberately NOT regenerated here.
    // Measured at 63-98 ms per regeneration, and a district change fires it
    // mid-run — it was the whole p99 frame-time tail in the soak. The mood
    // shift is carried by the sky, the lights and the fog, which cross-fade
    // for free; a static probe for subtle reflections is not worth a visible
    // hitch every time the district changes.
    this.targetRim = {
      market: { c: 0xffe3bd, i: 0.55 }, flooded: { c: 0xdcecf2, i: 0.62 },
      viaduct: { c: 0xcfe2f2, i: 0.7 }, seawall: { c: 0xc3dcf0, i: 0.8 },
      surge: { c: 0xaecde6, i: 0.95 }
    }[beatId] || { c: 0xffe3bd, i: 0.55 };
  }

  /** Short telegraphed surge: raises water, pushes spray, dims light briefly. */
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
      if (this.sprayMat) {
        const want = reducedEffects ? Math.min(0.2, t.spray) : t.spray;
        this.sprayMat.opacity += (want * 0.8 - this.sprayMat.opacity) * k;
      }
    }

    // surge set piece
    if (this.surgeTimer > 0) {
      this.surgeTimer -= dt;
      this.surge = Math.sin((1 - this.surgeTimer / this.surgeTotal) * Math.PI);
      if (this.surgeTimer <= 0) this.surge = 0;
    }

    // keep the world centred on the player so nothing has to be re-created
    this.group.position.z = playerZ;
    // The ocean belongs to the coastal districts only. Inland it is simply a
    // huge plane sitting below the camera, filling the lower frame.
    const coastal = this.beat === 'seawall' || this.beat === 'surge';
    this.ocean.visible = coastal;
    this.lighthouse.visible = coastal;
    this.sunTarget.position.set(0, 0, playerZ + 10);
    this.sun.position.set(-15, 34, playerZ - 6);
    this.fill.position.set(14, 8, playerZ + 14);
    this.rim.position.set(7, 4.2, playerZ + 26);
    this.rimTarget.position.set(0, 1.2, playerZ);
    if (this.targetRim) {
      this.rim.color.lerp(new THREE.Color(this.targetRim.c), Math.min(1, dt * 1.2));
      this.rim.intensity += (this.targetRim.i - this.rim.intensity) * Math.min(1, dt * 1.2);
    }

    this.ocean.position.y = -3.2 + this.surge * 2.2;

    // ocean swell: displace a low-res grid, cheap and reads as water
    const pos = this.ocean.geometry.attributes.position;
    const arr = pos.array, base = this.oceanBase;
    const amp = 0.5 + this.surge * 1.6;
    for (let i = 0; i < arr.length; i += 3) {
      const x = base[i], y = base[i + 1];
      arr[i + 2] = base[i + 2] + Math.sin(x * 0.045 + this.time * 1.1) * amp + Math.cos(y * 0.06 + this.time * 0.8) * amp * 0.6;
    }
    pos.needsUpdate = true;

    // lighthouse beam pulse
    const lamp = this.lighthouse.userData.lamp;
    if (lamp) lamp.material.emissiveIntensity = 0.8 + Math.abs(Math.sin(this.time * 0.7)) * 1.6;

    // gulls
    for (const g of this.gulls) {
      g.a += dt * 0.25;
      g.obj.position.set(-70 + Math.cos(g.a) * g.r, g.y + Math.sin(g.a * 2) * 2, playerZ + 60 + Math.sin(g.a) * g.r);
      g.obj.rotation.y = -g.a;
      const w = Math.sin(this.time * 6 + g.a) * 0.5;
      g.obj.userData.wings[0].rotation.z = w;
      g.obj.userData.wings[1].rotation.z = -w;
    }

    // scroll midground bands
    for (const b of this.bands) {
      b.row.position.z = playerZ - ((playerZ * 0.55) % b.span) - b.span * 0.3;
    }

    // spray drifts toward the camera and recycles
    if (this.spray && this.sprayMat.opacity > 0.01) {
      const p = this.spray.geometry.attributes.position.array;
      const fall = dt * (8 + speed * 0.5);
      for (let i = 0; i < this.sprayCount; i++) {
        p[i * 3 + 1] -= fall * (0.6 + this.sprayVel[i] * 0.05);
        p[i * 3] += dt * (2 + this.surge * 10);
        p[i * 3 + 2] -= dt * (speed * 0.35);
        if (p[i * 3 + 1] < -2 || p[i * 3 + 2] < -70) {
          p[i * 3] = (Math.random() - 0.5) * 60;
          p[i * 3 + 1] = 16 + Math.random() * 8;
          p[i * 3 + 2] = 40 + Math.random() * 60;
        }
      }
      this.spray.geometry.attributes.position.needsUpdate = true;
      this.spray.position.z = playerZ;
    }
  }

  setQuality(q) {
    const hadProbe = this.q?.envMap;
    this.q = q;
    // Honour a downgrade: the probe and its texture are pure cost once the
    // tier says no environment map, and the runtime governor can drop tiers
    // after the probe was already built.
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
    if (this.sprayMat && !q.spray) this.sprayMat.opacity = 0;
  }

  dispose() {
    this.envTarget?.dispose();
    this.pmrem?.dispose();
    this.scene.environment = null;
    this.scene.remove(this.rim, this.rimTarget);
    this.scene.remove(this.group, this.sun, this.hemi, this.fill, this.sunTarget);
    this.group.traverse((o) => { if (o.isMesh || o.isPoints) { o.geometry?.dispose?.(); } });
    this.sky.material.dispose();
    this.oceanMat.dispose();
    this.sprayMat?.dispose();
  }
}
