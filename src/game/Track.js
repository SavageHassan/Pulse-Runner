import * as THREE from 'three';
import { CONFIG, LANE_X, SEGMENT_LENGTH, ROW_SPACING, ROWS_PER_SEGMENT } from '../core/Config.js';
import { Pool } from '../core/Pool.js';
import { Rng } from '../core/Rng.js';
import { log } from '../core/Log.js';
import { cellRequirement, CHARS } from './segments.js';
import { solveRows } from './validator.js';
import { pickPowerup } from './Powerups.js';
import { KIT } from '../world/WorldKit.js';
import { RAIL } from '../world/RailKit.js';
import { STREET } from '../world/StreetKit.js';
import { LAHORE_SCENERY } from '../world/LahoreScenery.js';
import { LAHORE_CROWD, onCrowdModelsReady } from '../world/LahoreCrowd.js';
import { HEADINGS, turnLeft, turnRight, localToWorld } from './DirectionSystem.js';
import { cloneDropInProp } from '../world/ModelRegistry.js';
import { addOutline } from '../world/Outline.js';

const LANE_W = 2.3;

/** Build-and-outline helper for pooled objects the player has to read fast. */
function outlined(obj, ratio) {
  addOutline(obj, { ratio });
  return obj;
}

/**
 * Streams authored segments in front of the player and recycles them behind.
 *
 * Nothing is created during a run: obstacles, props, floor tiles, capsules and
 * fork gantries all come from pools. Collision uses the authored row grid (the
 * same data the validator proves solvable), so what the player sees and what
 * the game tests are guaranteed to agree.
 */
export class Track {
  constructor(scene, materials, generator, quality) {
    this.scene = scene;
    this.M = materials;
    this.gen = generator;
    this.q = quality;
    this.root = new THREE.Group();
    scene.add(this.root);

    this.segments = [];
    this.nextZ = -48;
    this.heading = 0;
    this.cursorX = 0;
    this.cursorZ = -48;
    this.lastBeat = null;
    this.onBeatChange = null;
    this.onForkSpawn = null;

    const P = (f, r, label) => new Pool(f, r, { label, warnAt: CONFIG.perf.poolWarnSize });
    const hide = (o) => { o.visible = false; this.root.remove(o); };
    this.pools = {
      segment: P(() => { const g = new THREE.Group(); return g; }, (g) => { g.visible = true; g.position.set(0, 0, 0); }, 'segment'),
      floorTile: P(() => this._makeFloorTile(), (m) => { m.visible = true; }, 'floorTile'),
      blocker: P(() => this._variants('blocker'), (o) => { o.visible = true; }, 'blocker'),
      low: P(() => this._variants('low'), (o) => { o.visible = true; }, 'low'),
      over: P(() => this._variants('over'), (o) => { o.visible = true; }, 'over'),
      gap: P(() => outlined(KIT.buildGapEdge(this.M), 0.03), (o) => { o.visible = true; }, 'gap'),
      // Length is deliberately just under one obstacle row: a car that spanned
      // several rows would cover cells the grid says are passable, and the
      // player would read the picture rather than the truth.
      tram: P(() => outlined(RAIL.buildTrainCar(this.M, { livery: this._trainLivery++, length: 5.6 }), 0.02),
        (o) => { o.visible = true; }, 'tram'),
      capsule: P(() => KIT.buildCapsule(this.M), (o) => { o.visible = true; o.scale.setScalar(1); }, 'capsule'),
      kerb: P(() => this._makeKerb(), (o) => { o.visible = true; }, 'kerb'),
      pu_magnet: P(() => outlined(KIT.buildPowerup(this.M, 'magnet'), 0.05), (o) => { o.visible = true; }, 'pu_magnet'),
      pu_shield: P(() => outlined(KIT.buildPowerup(this.M, 'shield'), 0.05), (o) => { o.visible = true; }, 'pu_shield'),
      pu_boost: P(() => outlined(KIT.buildPowerup(this.M, 'boost'), 0.05), (o) => { o.visible = true; }, 'pu_boost'),
      pu_double: P(() => outlined(KIT.buildPowerup(this.M, 'double'), 0.05), (o) => { o.visible = true; }, 'pu_double'),
      pu_jetpack: P(() => outlined(KIT.buildPowerup(this.M, 'jetpack'), 0.05), (o) => { o.visible = true; }, 'pu_jetpack'),
      pu_sneakers: P(() => outlined(KIT.buildPowerup(this.M, 'sneakers'), 0.05), (o) => { o.visible = true; }, 'pu_sneakers'),
      pu_rickshaw: P(() => outlined(KIT.buildPowerup(this.M, 'rickshaw'), 0.05), (o) => { o.visible = true; }, 'pu_rickshaw'),
      fork: P(() => this._makeForkGantry(), (o) => { o.visible = true; if (o.userData.armLeft) o.userData.armLeft.visible = true; if (o.userData.armRight) o.userData.armRight.visible = true; }, 'fork')
    };
    // One pool per prop kind. Props used to be cloned per segment, which meant
    // a long run kept allocating geometry; they are pooled by kind now, so only
    // the first few of each kind are ever built.
    this.propPools = {};
    this._trainLivery = 0;
    this._tileVariant = 0;
    this.propCache = {};
    onCrowdModelsReady(() => {
      for (const k of ['npcChaiwala', 'npcUncle', 'npcShopper0', 'npcShopper1', 'npcShopper2', 'npcKid']) {
        delete this.propCache[k];
        if (this.propPools?.[k]) delete this.propPools[k];
      }
    });   // kind -> prebuilt variations, cloned only to fill a pool
    this.activeTrams = [];
    this.activeCapsules = [];
    this.activePowerups = [];
    this._puBag = [];
    this.overrideBeat = null;
    this.activeSnatches = [];
    this.animLamps = [];
    this.activeCrowd = [];
    this._hide = hide;
  }

  // ----------------------------------------------------------- factories ---
  _variants(kind) {
    // One object per obstacle kind holding a visual variant per beat; only the
    // matching child is shown, so a pooled obstacle can serve any district.
    const g = new THREE.Group();
    const beats = ['market', 'flooded', 'viaduct', 'seawall', 'surge'];
    const seen = new Map();
    for (const b of beats) {
      const key = kind === 'blocker' ? (b === 'viaduct' || b === 'surge' ? 'works' : (b === 'flooded' || b === 'seawall' ? 'bags' : 'market'))
        : kind === 'over' ? (b === 'market' || b === 'flooded' ? 'canvas' : 'bare')
          : 'single';
      if (!seen.has(key)) {
        const build = kind === 'blocker' ? KIT.buildBlocker : kind === 'low' ? KIT.buildLowBarrier : KIT.buildOverhead;
        const child = build(this.M, b);
        child.userData.variantKey = key;
        child.visible = false;
        g.add(child);
        seen.set(key, child);
      }
      g.userData[b] = seen.get(key);
    }
    g.userData.kind = kind;
    addOutline(g, { ratio: 0.03 });
    return g;
  }

  /**
   * One lane x one row of permanent way.
   *
   * The rails themselves mark the lanes, which is both more readable and more
   * honest than the painted dividers this replaced: a lane IS a track, so the
   * player reads the route the way they would read a real station throat.
   */
  _makeFloorTile() {
    const g = new THREE.Group();
    const road = STREET.buildStreetTile(this.M, { variant: this._tileVariant++ });
    const rail = RAIL.buildRailTile(this.M);
    rail.visible = false;
    g.add(road, rail);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(LANE_W, ROW_SPACING), this.M.water);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.07;
    water.visible = false;
    g.add(water);
    g.userData = { road, rail, water };
    return g;
  }

  _makeForkGantry() {
    const g = new THREE.Group();
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b4859, roughness: 0.85 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const kerbY = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 });
    const kerbB = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });
    const brickMat = new THREE.MeshStandardMaterial({ color: 0x9f3c2d, roughness: 0.72 });
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xf4e4c1, roughness: 0.68 });
    const tealMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.55 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.35, roughness: 0.3 });
    const winGlow = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
    const greenSign = new THREE.MeshStandardMaterial({ color: 0x0f6b3a, roughness: 0.4 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.4 });

    // Wide 14x14m Chowk asphalt plaza connecting straight, Left (+7m), and Right (-7m) roads seamlessly
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.14, 14.0), roadMat);
    plaza.position.set(0, -0.04, 0);
    g.add(plaza);

    // TWO REAL 3D PERPENDICULAR BRANCHING LAHORE STREETS (Left +X and Right -X, 30m preview arms)
    // Placed in separate groups so commitTurn can hide the chosen preview arm when real segments spawn at ±7m!
    for (const side of [-1, 1]) {
      const armGroup = new THREE.Group();
      const arm = new THREE.Mesh(new THREE.BoxGeometry(30, 0.14, 7.6), roadMat);
      arm.position.set(side * 22.0, -0.04, 0);
      armGroup.add(arm);

      // Dashed white lane lines down both branching streets
      for (let dx = 8.5; dx < 36; dx += 3.2) {
        for (const lz of [-1.2, 1.2]) {
          const dash = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.03, 0.14), stripeMat);
          dash.position.set(side * dx, 0.04, lz);
          armGroup.add(dash);
        }
      }

      // Alternating yellow-black kerbs + brick sidewalks along both sides of the branching street
      for (const kz of [-4.0, 4.0]) {
        const kb = new THREE.Mesh(new THREE.BoxGeometry(30, 0.24, 0.36), kerbY);
        kb.position.set(side * 22.0, 0.10, kz);
        const sw = new THREE.Mesh(new THREE.BoxGeometry(30, 0.22, 2.8), creamMat);
        sw.position.set(side * 22.0, 0.09, kz + Math.sign(kz) * 1.55);
        armGroup.add(kb, sw);
      }

      // Real flanking Lahore shopfronts + glowing windows + striped awnings lining both branching passages!
      for (let i = 0; i < 4; i++) {
        const bx = side * (10.5 + i * 7.2);
        const h = 6.2 + (i % 2) * 1.8;
        const bMat = i % 2 === 0 ? brickMat : tealMat;
        for (const bz of [-7.4, 7.4]) {
          const bldg = new THREE.Mesh(new THREE.BoxGeometry(6.4, h, 3.6), bMat);
          bldg.position.set(bx, h / 2, bz);
          const trim = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.35, 3.8), goldMat);
          trim.position.set(bx, h - 0.3, bz);
          const awn = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.14, 1.4), i % 2 === 0 ? kerbY : brickMat);
          awn.position.set(bx, 2.8, bz - Math.sign(bz) * 2.3);
          const win = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 0.12), winGlow);
          win.position.set(bx, 4.3, bz - Math.sign(bz) * 1.82);
          armGroup.add(bldg, trim, awn, win);
        }
      }
      if (side === 1) g.userData.armLeft = armGroup;
      else g.userData.armRight = armGroup;
      g.add(armGroup);
    }

    // Pakistani Green Overhead Highway Chowk Gantry
    for (const sx of [-4.3, 4.3]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 5.4, 8), pillarMat);
      post.position.set(sx, 2.7, -4.4);
      g.add(post);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(9.0, 1.15, 0.26), greenSign);
    board.position.set(0, 4.85, -4.4);
    const border = new THREE.Mesh(new THREE.BoxGeometry(9.2, 1.28, 0.20), stripeMat);
    border.position.set(0, 4.85, -4.38);
    const lampL = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0x54ff9d }));
    lampL.position.set(3.4, 4.85, -4.6);
    const lampR = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe04a }));
    lampR.position.set(-3.4, 4.85, -4.6);
    g.add(board, border, lampL, lampR);

    // FULL-HEIGHT 9.5m LAHORE MUGHAL-ARCH BUILDING FACADE closing off the dead-end of 2-Way T-Junctions!
    // (No straight road ever peeks behind it — you genuinely see a real Lahore city block facing you!)
    const wallG = new THREE.Group();
    const facade = new THREE.Mesh(new THREE.BoxGeometry(17.5, 9.6, 3.6), brickMat);
    facade.position.set(0, 4.8, 6.4);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(17.8, 1.1, 3.9), creamMat);
    plinth.position.set(0, 0.55, 6.4);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(18.0, 0.55, 4.0), goldMat);
    cornice.position.set(0, 9.4, 6.4);
    // Grand Mughal central arch & glowing jharoka windows
    const archFrame = new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.2, 0.5), creamMat);
    archFrame.position.set(0, 3.4, 4.55);
    const archDark = new THREE.Mesh(new THREE.BoxGeometry(4.2, 4.2, 0.55), kerbB);
    archDark.position.set(0, 2.9, 4.5);
    for (const wx of [-5.6, 5.6]) {
      const win1 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.4, 0.2), winGlow);
      win1.position.set(wx, 5.8, 4.58);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), creamMat);
      dome.position.set(wx, 10.2, 6.4);
      wallG.add(win1, dome);
    }
    const centerDome = new THREE.Mesh(new THREE.SphereGeometry(1.8, 14, 10), goldMat);
    centerDome.position.set(0, 10.6, 6.4);
    // Glowing green directional turn chevrons mounted cleanly on the Mughal archway pointing LEFT & RIGHT!
    const arrMat = new THREE.MeshBasicMaterial({ color: 0x54ff9d });
    const arrL = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.35, 4), arrMat);
    arrL.rotation.z = -Math.PI / 2; arrL.position.set(2.4, 2.5, 4.15);
    const arrR = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.35, 4), arrMat);
    arrR.rotation.z = Math.PI / 2; arrR.position.set(-2.4, 2.5, 4.15);
    wallG.add(facade, plinth, cornice, archFrame, archDark, centerDome, arrL, arrR);
    wallG.name = 'deadEndWall';

    g.add(wallG);
    g.userData = { lamps: [lampL, lampR], deadEndWall: wallG };
    return g;
  }

  _propPool(kind) {
    if (!this.propPools[kind]) {
      this.propPools[kind] = new Pool(
        () => this._buildProp(kind, this._propRng()),
        (o) => { o.visible = true; o.scale.setScalar(1); o.rotation.set(0, 0, 0); },
        { label: `prop:${kind}`, warnAt: 60 }
      );
    }
    return this.propPools[kind];
  }

  _propRng() { this._prng = this._prng || new Rng(0x51ed270b); return this._prng; }

  /** Acquire a pooled prop of `kind`, remembering its kind so it can be released. */
  _prop(kind) {
    const p = this._propPool(kind).acquire();
    p.userData.propKind = kind;
    return p;
  }

  _buildProp(kind, rng) {
    if (!this.propCache[kind]) {
      const builders = {
        awning: () => KIT.buildAwning(this.M, rng), stall: () => KIT.buildStall(this.M, rng),
        crates: () => KIT.buildCrates(this.M, rng), bollard: () => KIT.buildBollard(this.M),
        bicycle: () => KIT.buildBicycle(this.M), puddle: () => KIT.buildPuddle(this.M, rng),
        sandbags: () => KIT.buildSandbags(this.M, rng), column: () => KIT.buildColumn(this.M),
        lamp: () => KIT.buildWarningLamp(this.M), cable: () => KIT.buildCableSpan(this.M, 11, 0.8),
        shop: () => KIT.buildShopfront(this.M, rng),
        catenaryL: () => RAIL.buildCatenaryMast(this.M, { side: -1 }),
        catenaryR: () => RAIL.buildCatenaryMast(this.M, { side: 1 }),
        signal: () => RAIL.buildSignal(this.M),
        platform: () => RAIL.buildPlatform(this.M, { length: 24, side: 1 }),
        canalTree: () => LAHORE_SCENERY.buildFairyLitTree(this.M, rng),
        footbridge: () => LAHORE_SCENERY.buildCanalBridge(this.M),
        neonCafe: () => LAHORE_SCENERY.buildMMAlamPlaza(this.M),
        palmTree: () => KIT.buildPalmTree(this.M, rng),
        delhiGate: () => LAHORE_SCENERY.buildDelhiGateArch(this.M),
        neonArch: () => LAHORE_SCENERY.buildLibertyNeonArch(this.M),
        haveli0: () => cloneDropInProp('brickBuilding') || LAHORE_SCENERY.buildFoodStreetHaveli(this.M, rng, 0),
        haveli1: () => cloneDropInProp('cafeBuilding') || LAHORE_SCENERY.buildFoodStreetHaveli(this.M, rng, 1),
        haveli2: () => cloneDropInProp('cornerBuilding') || LAHORE_SCENERY.buildFoodStreetHaveli(this.M, rng, 2),
        haveli3: () => cloneDropInProp('brickBuilding') || LAHORE_SCENERY.buildFoodStreetHaveli(this.M, rng, 3),
        wazirKhan: () => LAHORE_SCENERY.buildWazirKhanMinaret(this.M),
        chaiDhaba: () => cloneDropInProp('cafeBuilding') || LAHORE_SCENERY.buildChaiDhaba(this.M),
        mallGPO: () => LAHORE_SCENERY.buildMallRoadGPO(this.M),
        anarkali: () => cloneDropInProp('cafeBuilding') || LAHORE_SCENERY.buildAnarkaliBazaar(this.M),
        canalWater: () => LAHORE_SCENERY.buildCanalWaterStrip(this.M, { length: SEGMENT_LENGTH }),
        neonTower0: () => cloneDropInProp('cornerBuilding') || LAHORE_SCENERY.buildNeonTower(this.M, 0),
        neonTower1: () => LAHORE_SCENERY.buildNeonTower(this.M, 1),
        npcChaiwala: () => LAHORE_CROWD.buildLahoreNPC('chaiwala'),
        npcUncle: () => LAHORE_CROWD.buildLahoreNPC('uncle'),
        npcShopper0: () => LAHORE_CROWD.buildLahoreNPC('shopper0'),
        npcShopper1: () => LAHORE_CROWD.buildLahoreNPC('shopper1'),
        npcShopper2: () => LAHORE_CROWD.buildLahoreNPC('shopper2'),
        npcKid: () => LAHORE_CROWD.buildLahoreNPC('kid'),
        foodTable: () => LAHORE_CROWD.buildFoodStreetTable(),
        cd70Red: () => LAHORE_CROWD.buildCD70Bike(0xdc2626),
        cd70Black: () => LAHORE_CROWD.buildCD70Bike(0x1e293b),
        galiAlley: () => LAHORE_CROWD.buildGaliAlley()
      };
      // 3 pre-built variations per kind is enough variety at running speed.
      this.propCache[kind] = Array.from({ length: 3 }, () => builders[kind]());
    }
    const list = this.propCache[kind];
    return list[Math.floor(rng.next() * list.length)].clone(true);
  }

  /** Kerb / side deck: one pooled object per side with per-beat parts toggled. */
  _makeKerb() {
    const g = new THREE.Group();
    const k = STREET.buildKerb(this.M, { length: SEGMENT_LENGTH });
    k.position.set(-1.05, 0, 0);
    const rail = new THREE.Group();
    rail.visible = false;
    const wall = new THREE.Group();
    wall.visible = false;
    g.add(k, rail, wall);
    g.userData = { rail, wall };
    return g;
  }

  // ---------------------------------------------------------------- build ---
  /**
   * Build one of every obstacle and prop up front. Without this the first
   * segment of a new district pays for its geometry mid-run, which showed up
   * as ~100 ms frame spikes in the soak test.
   */
  prewarm() {
    const kinds = ['awning', 'stall', 'crates', 'bollard', 'bicycle', 'puddle', 'sandbags', 'column', 'lamp', 'cable', 'shop'];
    const taken = [];
    for (const k of kinds) taken.push([k, this._prop(k)]);
    for (const [k, o] of taken) this.propPools[k].release(o);
    for (const k of ['blocker', 'low', 'over', 'gap', 'tram', 'capsule', 'kerb', 'fork']) {
      const o = this.pools[k].acquire();
      this.pools[k].release(o);
    }
  }

  reset(startZ = 0) {
    for (const s of [...this.segments]) this._recycle(s);
    this.segments.length = 0;
    this.activeTrams.length = 0;
    this.activeCapsules.length = 0;
    this.activePowerups.length = 0;
    this._puBag.length = 0;
    this.overrideBeat = null;
    this.activeSnatches.length = 0;
    this.animLamps.length = 0;
    this.activeCrowd.length = 0;
    this.nextZ = startZ;
    this.heading = 0;
    this.cursorX = 0;
    this.cursorZ = startZ;
    this.lastBeat = null;
  }

  /**
   * Make sure `aheadSegments` are present in front of the player.
   *
   * `maxPerCall` keeps a frame from building several segments at once. During
   * a run one is plenty — the look-ahead is four segments deep, so there is
   * always slack — and batching them was a visible frame spike. Priming at the
   * start of a run passes a larger budget, where a pause costs nothing.
   */
  ensureAhead(playerZ, speed, maxPerCall = 1) {
    const want = playerZ + CONFIG.track.aheadSegments * SEGMENT_LENGTH;
    let guard = 0;
    while (this.nextZ < want && guard++ < maxPerCall) {
      const desc = this.gen.next({ distance: Math.max(0, this.nextZ), speed });
      this._spawn(desc, this.nextZ, speed);
      this.nextZ += SEGMENT_LENGTH;
    }
    // recycle behind
    const cutoff = playerZ - CONFIG.track.behindSegments * SEGMENT_LENGTH;
    for (const s of [...this.segments]) if (s.zStart + SEGMENT_LENGTH < cutoff) this._recycle(s);
  }

  _spawn(desc, zStart, speed = CONFIG.run.startSpeed) {
    const beatId = this.overrideBeat || desc.beat.id;
    if (beatId !== this.lastBeat) { this.lastBeat = beatId; this.onBeatChange?.(desc.beat); }

    const seg = {
      zStart, originX: this.cursorX, originZ: this.cursorZ, heading: this.heading, rows: desc.rows, beat: beatId, risk: desc.risk, isFork: desc.isFork,
      reward: desc.reward, index: desc.index, cells: [], capsules: [], powerups: [], snatches: [], tiles: [], props: [], extras: [],
      group: this.pools.segment.acquire()
    };
    const h = HEADINGS[this.heading & 3];
    seg.group.position.set(seg.originX, 0, seg.originZ);
    seg.group.rotation.y = h.yaw;
    this.cursorX += h.fx * SEGMENT_LENGTH;
    this.cursorZ += h.fz * SEGMENT_LENGTH;
    this.root.add(seg.group);
    const rng = new Rng((this.gen.seed ^ (desc.index * 0x85ebca6b)) >>> 0);

    // ---- floor: one tile per row per lane, so a gap is a real hole ---------
    for (let r = 0; r < ROWS_PER_SEGMENT; r++) {
      const row = desc.rows[r] || '...';
      for (let l = 0; l < 3; l++) {
        const isGap = row[l] === CHARS.GAP;
        const tile = this.pools.floorTile.acquire();
        tile.position.set(LANE_X[l], 0, r * ROW_SPACING + ROW_SPACING / 2);
        const isRail = false; // Continuous 3-lane Lahore city road all the way across every district
        tile.userData.water.visible = false;
        tile.userData.road.visible = !isGap && !isRail;
        if (tile.userData.rail) tile.userData.rail.visible = !isGap && isRail;
        tile.userData.water.visible = tile.userData.water.visible && !isGap;
        tile.visible = true;
        seg.group.add(tile);
        seg.tiles.push(tile);
      }
    }
    // kerbs / side decks give the three lanes a readable edge
    for (const side of [-1, 1]) {
      const kerb = this.pools.kerb.acquire();
      kerb.position.set(side * (LANE_X[2] + 2.3), 0, 0);
      kerb.scale.x = side;
      kerb.userData.rail.visible = (beatId === 'viaduct' || beatId === 'surge');
      kerb.userData.wall.visible = (beatId === 'seawall' && side === -1);
      seg.group.add(kerb);
      seg.extras.push({ pool: 'kerb', obj: kerb });
    }

    // ---- obstacles and capsules from the authored grid ---------------------
    for (let r = 0; r < ROWS_PER_SEGMENT; r++) {
      const row = desc.rows[r] || '...';
      const z = r * ROW_SPACING + ROW_SPACING / 2;
      for (let l = 0; l < 3; l++) {
        const ch = row[l];
        if (ch === CHARS.EMPTY) continue;
        if (ch === CHARS.COIN) {
          this._capsuleAt(seg, r, l, zStart + z, 1.0);
          continue;
        }
        let obj = null;
        if (ch === CHARS.BLOCK) { obj = this.pools.blocker.acquire(); this._showVariant(obj, beatId); }
        else if (ch === CHARS.LOW) { obj = this.pools.low.acquire(); this._showVariant(obj, beatId); }
        else if (ch === CHARS.OVER) { obj = this.pools.over.acquire(); this._showVariant(obj, beatId); }
        else if (ch === CHARS.GAP) { obj = this.pools.gap.acquire(); }
        else if (ch === CHARS.TRAM) {
          obj = this.pools.tram.acquire();
          const tram = { obj, lane: l, z: zStart + z, phase: rng.next() * Math.PI * 2 };
          this.activeTrams.push(tram);
          seg.extras.push({ pool: 'tram', obj, tram });
          // warning lamp one row earlier, on the kerb, so the cue is early
          const lamp = this._prop('lamp');
          lamp.position.set(LANE_X[l] + (l === 0 ? -1.6 : 1.6), 0, Math.max(0, z - ROW_SPACING * 1.5));
          seg.group.add(lamp);
          seg.props.push(lamp);
          this.animLamps.push(lamp.userData?.lamp ? lamp : null);
        }
        if (!obj) continue;
        obj.position.set(LANE_X[l], 0, z);
        seg.group.add(obj);
        const kind = ch === CHARS.BLOCK ? 'blocker' : ch === CHARS.LOW ? 'low' : ch === CHARS.OVER ? 'over' : ch === CHARS.GAP ? 'gap' : 'tram';
        if (kind !== 'tram') seg.extras.push({ pool: kind, obj });
        seg.cells.push({ row: r, lane: l, ch, z: zStart + z, kind, obj });
      }
    }

    // ---- capsule lines and power-ups ---------------------------------------
    this._layCapsules(seg, desc, rng, speed);
    this._maybePowerup(seg, desc, rng);
    this._spawnRoadsideSnatch(seg, desc, rng);

    // ---- fork gantry -------------------------------------------------------
    if (false && desc.isFork) { // Turns/forks disabled per user request: pure uninterrupted Lahore street running
      const gantry = this.pools.fork.acquire();
      gantry.position.set(0, 0, ROW_SPACING * 2);
      seg.group.add(gantry);
      const jTypes = ['T_JUNCTION', 'CROSS_CHOWK', 'T_JUNCTION', 'L_LEFT', 'T_JUNCTION', 'L_RIGHT'];
      seg.juncType = jTypes[Math.floor(seg.index / 2) % jTypes.length];
      seg.isThreeWay = (seg.juncType === 'CROSS_CHOWK');
      seg.openLeft = (seg.juncType !== 'L_RIGHT');
      seg.openRight = (seg.juncType !== 'L_LEFT');
      seg.openStraight = seg.isThreeWay;
      const dw = gantry.getObjectByName('deadEndWall');
      if (dw) dw.visible = !seg.openStraight;
      seg.extras.push({ pool: 'fork', obj: gantry });
      seg.decisionZ = zStart + ROW_SPACING * 4.5;   // generous decision window
      seg.decided = false;
      this.animLamps.push(gantry);
      this.onForkSpawn?.(seg);
    }

    // ---- side dressing -----------------------------------------------------
    this._dress(seg, beatId, rng);
    this.segments.push(seg);
    return seg;
  }

  /** Place one capsule and register it for collection and recycling. */

  /** Spawn weaving Subway Surfers aerial coin trails right at Jetpack flight height (y = 7.9m). */
  spawnSkyCoins(fromZ, span = 140) {
    const startZ = fromZ + 12;
    const endZ = startZ + span;
    let lane = 1;
    let stepIdx = 0;
    for (let z = startZ; z < endZ; z += 3.2) {
      // Smooth wave across the 3 sky lanes every 7 coins
      if (stepIdx > 0 && stepIdx % 7 === 0) {
        lane = (lane + (stepIdx % 14 === 0 ? 1 : 2)) % 3;
      }
      stepIdx++;
      // Attach to whichever active segment owns this world Z (or the nearest ahead segment)
      let seg = this.segments.find((s) => z >= s.zStart && z < s.zStart + SEGMENT_LENGTH);
      if (!seg && this.segments.length) seg = this.segments[this.segments.length - 1];
      if (!seg) continue;
      this._capsuleAt(seg, 0, lane, z, 7.95);
    }
  }

  _capsuleAt(seg, row, lane, worldZ, y) {
    const cap = this.pools.capsule.acquire();
    cap.position.set(LANE_X[lane], y, worldZ - seg.zStart);
    cap.userData.baseY = y;
    seg.group.add(cap);
    const entry = { obj: cap, row, lane, z: worldZ, y, taken: false, seg };
    seg.capsules.push(entry);
    this.activeCapsules.push(entry);
    return entry;
  }

  /**
   * Lay capsules along a line the player can actually run.
   *
   * The validator already computes a viable route through the segment, so the
   * same solver is reused here to put the capsule trail *on* that route —
   * arcing over anything that has to be jumped. Collecting therefore teaches
   * the line instead of being scattered decoration, and risk segments get a
   * second trail in a neighbouring lane to make the bigger payout visible.
   */
  _layCapsules(seg, desc, rng, speed) {
    const res = solveRows(desc.rows, speed, 1);
    if (!res.ok || !res.path) return;
    const taken = new Set(seg.capsules.map((c) => `${c.row},${c.lane}`));
    for (const step of res.path) {
      const row = desc.rows[step.r];
      if (!row) continue;
      const z = seg.zStart + step.r * ROW_SPACING + ROW_SPACING / 2;
      if (step.act === 'jump') {
        // three capsules in an arc over the obstacle being cleared
        for (const [dz, y] of [[-1.7, 1.35], [0, 2.05], [1.7, 1.35]]) {
          this._capsuleAt(seg, step.r, step.lane, z + dz, y);
        }
        continue;
      }
      if (step.act === 'slide') continue;              // nothing to collect while prone
      if (row[step.lane] !== CHARS.EMPTY) continue;    // never inside an obstacle
      const key = `${step.r},${step.lane}`;
      if (taken.has(key)) continue;
      taken.add(key);
      this._capsuleAt(seg, step.r, step.lane, z, 1.0);
      // a half-step capsule keeps the trail continuous at speed
      if (rng.chance(0.7)) this._capsuleAt(seg, step.r, step.lane, z + ROW_SPACING / 2, 1.0);
    }

    if (!seg.risk) return;
    // risk route: a second, denser trail so the reward is legible from a distance
    for (let r = 1; r < ROWS_PER_SEGMENT - 1; r++) {
      const row = desc.rows[r];
      for (let l = 0; l < 3; l++) {
        if (row[l] !== CHARS.EMPTY) continue;
        const key = `${r},${l}`;
        if (taken.has(key)) continue;
        if (!rng.chance(0.55)) continue;
        taken.add(key);
        this._capsuleAt(seg, r, l, seg.zStart + r * ROW_SPACING + ROW_SPACING / 2, 1.0);
      }
    }
  }

  /** One power-up every few segments, always on a lane that needs no action. */

  _spawnRoadsideSnatch(seg, desc, rng) {
    if (seg.zStart < 0) return;
    const kinds = [
      { id: 'samosa', label: 'SAMOSA PLATE', pts: 150, coins: 5, color: 0xffb703, shout: 'CHAI-WALA: "OYE!! MERA SAMOSA CHHOR!!"' },
      { id: 'chai', label: 'HOT CHAI CUP', pts: 150, coins: 5, color: 0xfb8500, shout: 'DHABA UNCLE: "CHAI CHOR!! CHACHA PAKRO ISAY!!"' },
      { id: 'charkhi', label: 'BASANT CHARKHI', pts: 200, coins: 8, color: 0xff006e, shout: 'KITE KID: "MERA CHARKHI WAPIS DO!!"' },
      { id: 'golgappa', label: 'GOL GAPPAY', pts: 175, coins: 6, color: 0x06d6a0, shout: 'VENDOR: "OYE! GOL GAPPAY LE BHAGA!!"' }
    ];
    const item = kinds[Math.floor(rng.next() * kinds.length)];
    // Place on outer lane 0 (left) or lane 2 (right) at a free row
    const lane = rng.next() < 0.5 ? 0 : 2;
    let pickRow = 3;
    for (let r = 2; r < ROWS_PER_SEGMENT - 1; r++) {
      if ((desc.rows[r]?.[lane] || '.') === '.') { pickRow = r; break; }
    }
    const localZ = pickRow * ROW_SPACING + ROW_SPACING / 2;
    const worldZ = seg.zStart + localZ;
    const sideSign = lane === 0 ? -1 : 1;

    const grp = new THREE.Group();
    grp.position.set(sideSign * 4.75, 0, localZ);

    // Small wooden stall / tray + glowing snatchable item + pulsing beacon ring
    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.78, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.7 })
    );
    tray.position.y = 0.39;
    const prop = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.20, 0),
      new THREE.MeshStandardMaterial({ color: item.color, emissive: item.color, emissiveIntensity: 0.75, roughness: 0.2 })
    );
    prop.position.set(-sideSign * 1.15, 1.15, 0);
    prop.name = 'snatchProp';
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.30, 0.036, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0xffe04a })
    );
    ring.position.set(-sideSign * 1.15, 1.15, 0);
    ring.name = 'snatchRing';

    // Real 3D Poly Pizza Lahori vendor bystander behind the tray!
    const vendor = LAHORE_CROWD.buildLahoreNPC(lane === 0 ? 'chaiwala' : 'shopper0');
    vendor.position.set(sideSign * 0.55, 0, 0);
    vendor.rotation.y = lane === 0 ? Math.PI / 2 : -Math.PI / 2;
    grp.add(tray, prop, ring, vendor);
    seg.group.add(grp);

    const entry = { obj: grp, prop, ring, lane, z: worldZ, taken: false, item };
    seg.snatches.push(entry);
    this.activeSnatches.push(entry);
  }

  _maybePowerup(seg, desc, rng) {
    const cfg = CONFIG.powerups;
    if (desc.index % cfg.spawnEverySegments !== 0) return;
    if (!rng.chance(cfg.spawnChance)) return;

    const options = [];
    for (let r = 2; r < ROWS_PER_SEGMENT - 1; r++) {
      for (let l = 0; l < 3; l++) {
        if (cellRequirement(desc.rows[r][l]) === 'free') options.push({ r, l });
      }
    }
    if (!options.length) return;
    const spot = options[Math.floor(rng.next() * options.length)];
    // Bag-shuffled draw across all 7 power-ups so players experience every power-up without repeats!
    if (!this._puBag.length) {
      this._puBag = ['jetpack', 'magnet', 'sneakers', 'rickshaw', 'shield', 'double', 'boost'];
      for (let i = this._puBag.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [this._puBag[i], this._puBag[j]] = [this._puBag[j], this._puBag[i]];
      }
    }
    const kind = this._puBag.pop();
    const worldZ = seg.zStart + spot.r * ROW_SPACING + ROW_SPACING / 2;

    // clear any capsule sharing the spot so the pickup reads on its own
    for (const c of [...seg.capsules]) {
      if (c.row === spot.r && c.lane === spot.l) {
        c.taken = true;
        c.obj.visible = false;
        seg.group.remove(c.obj);
        this.pools.capsule.release(c.obj);
        seg.capsules.splice(seg.capsules.indexOf(c), 1);
        this.activeCapsules.splice(this.activeCapsules.indexOf(c), 1);
      }
    }

    const obj = this.pools[`pu_${kind}`].acquire();
    obj.position.set(LANE_X[spot.l], 1.25, worldZ - seg.zStart);
    seg.group.add(obj);
    const entry = { obj, kind, lane: spot.l, z: worldZ, taken: false };
    seg.powerups.push(entry);
    this.activePowerups.push(entry);
  }

  _showVariant(obj, beatId) {
    const want = obj.userData[beatId] || obj.children[0];
    for (const c of obj.children) c.visible = (c === want);
  }

  _dress(seg, beatId, rng) {
    const place = (kind, x, z, ry = 0, scale = 1) => {
      const p = this._prop(kind);
      p.position.set(x, 0, z);
      p.rotation.y = ry;
      if (scale !== 1) p.scale.setScalar(scale);
      seg.group.add(p);
      seg.props.push(p);
      if (p.userData?.isCrowd) {
        p.userData.worldZ = seg.zStart + z;
        p.userData.side = x < 0 ? -1 : 1;
        this.activeCrowd.push(p);
      }
      return p;
    };
    const edge = LANE_X[2] + 3.4; // inner edge of sidewalk is ~4.7m, building wall sits at ~7.6m

    // Ornate Lahore streetlamp + glowing sagging fairy-light / Basant bunting garland
    const lampSide = seg.index % 2 === 0 ? -1 : 1;
    place(lampSide < 0 ? 'catenaryL' : 'catenaryR', lampSide * (edge + 0.2), 14, 0);

    if (beatId === 'market') {
      // ANDROON FOOD STREET: Continuous 6-slot interlocking Havelis, Chai Dhabas,
      // Wazir Khan Minarets & recessed Galis + lively sidewalk crowd, diners & parked CD-70 bikes!
      const leftWall  = ['haveli0', 'chaiDhaba', 'galiAlley', 'wazirKhan', 'haveli2', 'haveli1'];
      const rightWall = ['haveli1', 'wazirKhan', 'haveli3', 'galiAlley', 'chaiDhaba', 'haveli0'];
      const shift = seg.index % 6;
      for (let i = 0; i < 6; i++) {
        const z = 4 + i * 8;
        place(leftWall[(i + shift) % 6], -edge - 2.4, z, Math.PI / 2);
        place(rightWall[(i + shift) % 6], edge + 2.4, z, -Math.PI / 2);
      }
      // Side-standing Lahori characters + Food Street diners + parked CD-70 motorbikes on sidewalks
      place('npcChaiwala', -edge + 0.5, 10, Math.PI / 2);
      place('foodTable',   -edge + 0.85, 22, Math.PI / 2);
      place('npcKid',      -edge + 0.15, 36, Math.PI / 2);
      place('cd70Red',     -edge - 0.15, 43, 0.35);

      place('npcShopper0',  edge - 0.45, 7, -Math.PI / 2);
      place('cd70Black',    edge + 0.15, 17, -0.4);
      place('npcUncle',     edge - 0.35, 29, -Math.PI / 2);
      place('foodTable',    edge - 0.85, 40, -Math.PI / 2);

      // Lahore Junction Railway Station Platform & Signals alongside the tracks!
      if (seg.index % 2 === 0) {
        // railway platform removed for full city road
        
        place('delhiGate', 0, 34, 0);
      } else {
        // railway platform removed for full city road
        place('footbridge', 0, 26, 0);
      }

    } else if (beatId === 'flooded') {
      // ANARKALI BAZAAR: Continuous packed textile bazaars & painted havelis + vibrant shoppers!
      const leftWall  = ['anarkali', 'haveli0', 'anarkali', 'chaiDhaba', 'galiAlley', 'haveli2'];
      const rightWall = ['haveli1', 'anarkali', 'wazirKhan', 'anarkali', 'haveli3', 'galiAlley'];
      const shift = seg.index % 6;
      for (let i = 0; i < 6; i++) {
        const z = 4 + i * 8;
        place(leftWall[(i + shift) % 6], -edge - 2.3, z, Math.PI / 2);
        place(rightWall[(i + shift) % 6], edge + 2.3, z, -Math.PI / 2);
      }
      place('npcShopper0', -edge + 0.4, 8, Math.PI / 2);
      place('npcShopper1', -edge + 0.3, 18, Math.PI / 2);
      place('cd70Red',     -edge - 0.15, 28, 0.3);
      place('npcUncle',    -edge + 0.45, 40, Math.PI / 2);

      place('npcKid',       edge - 0.2, 11, -Math.PI / 2);
      place('npcShopper2',  edge - 0.4, 24, -Math.PI / 2);
      place('npcChaiwala',  edge - 0.45, 35, -Math.PI / 2);
      place('cd70Black',    edge + 0.15, 44, -0.35);

      if (seg.index % 2 === 1) {
        
      }

    } else if (beatId === 'viaduct') {
      // CANAL ROAD: Illuminated Lahore Canal with glowing paper-boat lanterns on the left,
      // fairy-lit Banyan trees, strolling locals & kids along the bank, and Canal Bridges overhead!
      place('canalWater', -edge - 1.2, 0, 0);
      for (let i = 0; i < 5; i++) {
        const z = 5 + i * 9.5;
        place('canalTree', -edge - 1.1, z, i * 1.4);
        place('canalTree', edge + 1.5, z + 4, i * 1.9);
      }
      // Strolling locals & kids admiring the illuminated Canal
      place('npcShopper1', -edge + 0.25, 14, Math.PI / 2);
      place('npcKid',      -edge + 0.20, 32, Math.PI / 2);
      place('npcUncle',     edge - 0.35, 20, -Math.PI / 2);
      place('cd70Red',      edge + 0.15, 38, -0.3);
      place('mallGPO',      edge + 4.8, 24, -Math.PI / 2);

      if (seg.index % 2 === 0) place('footbridge', 0, 28, 0);

    } else if (beatId === 'seawall') {
      // LIBERTY & MALL ROAD: Continuous grand Red-Brick GPO Clock Towers, Wazir Khan domes & palms!
      const leftWall  = ['mallGPO', 'haveli3', 'wazirKhan', 'galiAlley', 'chaiDhaba', 'haveli1'];
      const rightWall = ['haveli2', 'mallGPO', 'anarkali', 'haveli0', 'galiAlley', 'wazirKhan'];
      const shift = seg.index % 6;
      for (let i = 0; i < 6; i++) {
        const z = 4 + i * 8;
        place(leftWall[(i + shift) % 6], -edge - 2.6, z, Math.PI / 2);
        place(rightWall[(i + shift) % 6], edge + 2.6, z, -Math.PI / 2);
        if (i % 3 === 0) {
          place('palmTree', -edge + 0.15, z + 4, i * 1.1);
          place('palmTree', edge - 0.15, z + 4, i * 1.7);
        }
      }
      place('npcUncle',    -edge + 0.35, 12, Math.PI / 2);
      place('cd70Black',   -edge - 0.15, 26, 0.35);
      place('npcShopper0',  edge - 0.35, 18, -Math.PI / 2);
      place('npcKid',       edge - 0.20, 38, -Math.PI / 2);

      if (seg.index % 2 === 0) place('delhiGate', 0, 30, 0);

    } else if (beatId === 'surge') {
      // GULBERG / MM ALAM NIGHT STRIP: Continuous glowing blue-LED plazas, neon towers,
      // outdoor café diners, night shoppers, parked bikes & glowing neon portal arches!
      const leftWall  = ['neonCafe', 'neonTower0', 'neonTower1', 'neonCafe', 'neonTower0', 'neonTower1'];
      const rightWall = ['neonTower1', 'neonCafe', 'neonTower0', 'neonTower1', 'neonCafe', 'neonTower0'];
      const shift = seg.index % 6;
      for (let i = 0; i < 6; i++) {
        const z = 4 + i * 8;
        place(leftWall[(i + shift) % 6], -edge - 2.6, z, Math.PI / 2);
        place(rightWall[(i + shift) % 6], edge + 2.6, z, -Math.PI / 2);
        if (i % 3 === 1) {
          place('palmTree', -edge + 0.15, z + 4, i * 1.3);
          place('palmTree', edge - 0.15, z + 4, i * 1.6);
        }
      }
      place('foodTable',   -edge + 0.85, 14, Math.PI / 2);
      place('npcShopper2', -edge + 0.35, 32, Math.PI / 2);
      place('cd70Red',      edge + 0.15, 10, -0.35);
      place('npcShopper1',  edge - 0.35, 26, -Math.PI / 2);
      place('foodTable',    edge - 0.85, 40, -Math.PI / 2);

      if (seg.index % 2 === 0) place('neonArch', 0, 28, 0);
    }
  }

  _recycle(seg) {
    for (const t of seg.tiles) { t.visible = false; this.pools.floorTile.release(t); seg.group.remove(t); }
    for (const p of seg.props) {
      seg.group.remove(p);
      p.visible = false;
      this.propPools[p.userData.propKind]?.release(p);
    }
    for (const e of seg.extras) {
      seg.group.remove(e.obj);
      e.obj.visible = false;
      this.pools[e.pool]?.release(e.obj);
      if (e.tram) { const i = this.activeTrams.indexOf(e.tram); if (i >= 0) this.activeTrams.splice(i, 1); }
    }
    for (const c of seg.capsules) {
      seg.group.remove(c.obj);
      c.obj.visible = false;
      this.pools.capsule.release(c.obj);
      const i = this.activeCapsules.indexOf(c);
      if (i >= 0) this.activeCapsules.splice(i, 1);
    }
    for (const sn of (seg.snatches || [])) { if (sn.obj?.parent) sn.obj.parent.remove(sn.obj); }
    this.activeSnatches = this.activeSnatches.filter((sn) => sn.obj && sn.obj.parent);
    for (const p of seg.powerups) {
      seg.group.remove(p.obj);
      p.obj.visible = false;
      this.pools[`pu_${p.kind}`].release(p.obj);
      const i = this.activePowerups.indexOf(p);
      if (i >= 0) this.activePowerups.splice(i, 1);
    }
    this.animLamps = this.animLamps.filter((o) => o && o.parent);
    this.activeCrowd = this.activeCrowd.filter((o) => o && o.parent);
    seg.group.clear();
    this.root.remove(seg.group);
    this.pools.segment.release(seg.group);
    const i = this.segments.indexOf(seg);
    if (i >= 0) this.segments.splice(i, 1);
  }

  /** Cells (obstacle rows) the player crossed between two Z positions. */

  /** Commit a true 90-degree Temple Run turn at a Chowk junction:
   *  prunes old straight segments past the junction and pivots the world cursor
   *  90 degrees onto the chosen perpendicular Lahore street!
   */
  commitTurn(seg, dir) {
    const newHeading = dir === 'left' ? turnLeft(seg.heading) : turnRight(seg.heading);
    const localCenter = seg.decisionZ - seg.zStart;
    const exitPos = localToWorld(seg.originX, seg.originZ, seg.heading, localCenter, dir === 'left' ? 7 : -7);
    const newStartZ = seg.decisionZ + 7;

    const keep = [];
    for (const s of this.segments) {
      if (s.zStart > seg.zStart) {
        this._recycle(s);
      } else {
        keep.push(s);
      }
    }
    this.segments = keep;
    seg.decided = true;
    for (const ex of seg.extras || []) {
      if (ex.pool === 'fork' && ex.obj?.userData) {
        if (dir === 'left' && ex.obj.userData.armLeft) ex.obj.userData.armLeft.visible = false;
        if (dir === 'right' && ex.obj.userData.armRight) ex.obj.userData.armRight.visible = false;
      }
    }

    this.heading = newHeading;
    this.cursorX = exitPos.x;
    this.cursorZ = exitPos.z;
    this.nextZ = newStartZ;
    return { newHeading, originX: exitPos.x, originZ: exitPos.z, zStart: newStartZ };
  }

  /** Floating-origin recentering so coordinates stay near (0,0) across any distance/direction. */
  shiftOrigin(dx, dz) {
    this.cursorX -= dx;
    this.cursorZ -= dz;
    for (const s of this.segments) {
      s.originX -= dx;
      s.originZ -= dz;
      s.group.position.x -= dx;
      s.group.position.z -= dz;
    }
  }

  crossings(z0, z1) {
    const out = [];
    for (const s of this.segments) {
      if (s.zStart + SEGMENT_LENGTH < z0 - 4 || s.zStart > z1 + 4) continue;
      for (const c of s.cells) {
        const halfD = c.kind === 'tram' ? 2.35 : c.kind === 'blocker' ? 0.85 : 0.45;
        if (z1 >= c.z - halfD && z0 <= c.z + halfD) out.push(c);
      }
    }
    return out;
  }

  /** Requirement for a lane at a given Z, used for the near-miss check. */
  requirementAt(z, lane) {
    for (const s of this.segments) {
      if (z < s.zStart || z >= s.zStart + SEGMENT_LENGTH) continue;
      const r = Math.floor((z - s.zStart) / ROW_SPACING);
      const ch = s.rows[r]?.[lane] ?? '.';
      return cellRequirement(ch);
    }
    return 'free';
  }

  segmentAt(z) {
    return this.segments.find((s) => z >= s.zStart && z < s.zStart + SEGMENT_LENGTH) || null;
  }

  /** Fork decision lines the player crossed; the caller applies the choice. */
  forkCrossings(z0, z1) {
    const out = [];
    for (const s of this.segments) {
      if (s.isFork && s.openStraight && !s.decided && s.decisionZ > z0 && s.decisionZ <= z1) { s.decided = true; out.push(s); }
    }
    return out;
  }


  /** Hide straight segments behind an undecided 2-Way T-Junction so the Mughal facade truly ends the road until you turn! */
  _syncJunctionOcclusion(playerZ) {
    const blockingFork = this.segments.find((s) => s.isFork && !s.isThreeWay && !s.decided && s.decisionZ > playerZ - 2);
    for (const s of this.segments) {
      if (!s.group) continue;
      if (blockingFork && s.zStart > blockingFork.zStart) {
        s.group.visible = false;
      } else {
        s.group.visible = true;
      }
    }
  }

  update(dt, playerZ, speed) {
    this._syncJunctionOcclusion(playerZ);
    this.time = (this.time || 0) + dt;
    // Animate side-standing Lahori NPCs: gentle idle bob + excited wave & head turn as you sprint past!
    const t = this.time;
    for (let i = 0; i < this.activeCrowd.length; i++) {
      const npc = this.activeCrowd[i];
      const u = npc.userData;
      if (!u || !u.isCrowd) continue;
      if (!npc._body) {
        npc._body = npc.getObjectByName('npcBody');
        npc._head = npc.getObjectByName('npcHead');
        npc._armR = npc.getObjectByName('npcArmR');
      }
      if (!npc._body) continue;
      const dz = u.worldZ - playerZ;
      if (dz < -14 || dz > 58) continue;
      const near = Math.abs(dz) < 12;
      const waveSpeed = near ? 11.0 : 2.6;
      const amp = near ? 0.09 : 0.025;
      npc._body.position.y = u.baseY + Math.abs(Math.sin(t * waveSpeed + u.phase)) * amp;
      if (npc._armR) {
        npc._armR.rotation.z = near
          ? 2.35 + Math.sin(t * 14.0 + u.phase) * 0.45
          : 0.15 + Math.sin(t * 2.2 + u.phase) * 0.12;
      }
      if (npc._head) {
        const lookYaw = near ? Math.max(-0.7, Math.min(0.7, (-dz * u.side) * 0.08)) : Math.sin(t * 1.4 + u.phase) * 0.18;
        npc._head.rotation.y = lookYaw;
      }
    }
    // capsules spin and bob
    for (const c of this.activeCapsules) {
      const o = c.obj;
      if (c.taken) {
        // Pickup pop: a quick scale-up before it disappears. A collectible
        // that simply vanishes gives the player nothing to feel.
        if (c.pop == null) continue;
        c.pop += dt / CONFIG.juice.capsulePopTime;
        if (c.pop >= 1) { o.visible = false; c.pop = null; continue; }
        const k = c.pop;
        o.scale.setScalar(Math.max(0.05, 1.15 - k * 1.15));
        o.position.y += dt * 4.0;
        o.position.y += dt * 3.2;
        o.rotation.y += dt * 9;
        continue;
      }
      if (c.pulled) continue;
      o.rotation.y += dt * 2.2;
      o.position.y = (o.userData.baseY ?? 1.0) + Math.sin(this.time * 3 + c.z) * 0.08;
    }
    for (const sn of this.activeSnatches) { if (!sn.taken && sn.prop) { sn.prop.rotation.y += dt * 3.2; sn.ring.rotation.y -= dt * 2.2; } }
    for (const p of this.activePowerups) {
      if (p.taken) continue;
      const o = p.obj;
      o.rotation.y += dt * 1.5;
      o.position.y = 1.25 + Math.sin(this.time * 2.2 + p.z) * 0.12;
      const u = o.userData;
      if (u.ring) u.ring.rotation.z += dt * 2.4;
      if (u.halo) u.halo.scale.setScalar(1 + Math.sin(this.time * 4 + p.z) * 0.08);
    }
    // trams roll along their lane toward the player, warning lamps flash
    for (const t of this.activeTrams) {
      const body = t.obj.userData.body;
      if (body) body.position.z = Math.sin(this.time * 0.9 + t.phase) * 1.6;
      t.obj.rotation.y = 0;
    }
    const flash = (Math.sin(this.time * 7) > 0) ? 1.5 : 0.25;
    for (const l of this.animLamps) {
      if (!l) continue;
      const lamps = l.userData?.lamps || (l.userData?.lamp ? [l.userData.lamp] : []);
      for (const lamp of lamps) if (lamp?.material) lamp.material.emissiveIntensity = flash;
    }
  }

  setQuality(q) { this.q = q; }

  get poolStats() {
    const out = {};
    for (const [k, p] of Object.entries(this.pools)) out[k] = p.stats;
    for (const [k, p] of Object.entries(this.propPools)) out[k] = p.stats;
    return out;
  }

  dispose() {
    this.reset();
    this.scene.remove(this.root);
    for (const list of Object.values(this.propCache)) {
      for (const o of list) o.traverse?.((m) => m.geometry?.dispose?.());
    }
    log.info('track disposed');
  }
}
