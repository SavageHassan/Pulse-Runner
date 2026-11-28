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
    this.nextZ = 0;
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
      capsule: P(() => outlined(KIT.buildCapsule(this.M), 0.06), (o) => { o.visible = true; o.scale.setScalar(1); }, 'capsule'),
      kerb: P(() => this._makeKerb(), (o) => { o.visible = true; }, 'kerb'),
      pu_magnet: P(() => outlined(KIT.buildPowerup(this.M, 'magnet'), 0.05), (o) => { o.visible = true; }, 'pu_magnet'),
      pu_shield: P(() => outlined(KIT.buildPowerup(this.M, 'shield'), 0.05), (o) => { o.visible = true; }, 'pu_shield'),
      pu_boost: P(() => outlined(KIT.buildPowerup(this.M, 'boost'), 0.05), (o) => { o.visible = true; }, 'pu_boost'),
      pu_double: P(() => outlined(KIT.buildPowerup(this.M, 'double'), 0.05), (o) => { o.visible = true; }, 'pu_double'),
      fork: P(() => this._makeForkGantry(), (o) => { o.visible = true; }, 'fork')
    };
    // One pool per prop kind. Props used to be cloned per segment, which meant
    // a long run kept allocating geometry; they are pooled by kind now, so only
    // the first few of each kind are ever built.
    this.propPools = {};
    this._trainLivery = 0;
    this._tileVariant = 0;
    this.propCache = {};   // kind -> prebuilt variations, cloned only to fill a pool
    this.activeTrams = [];
    this.activeCapsules = [];
    this.activePowerups = [];
    this.animLamps = [];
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
    g.add(road);
    // Standing water for the flooded district, sitting just over the sleepers.
    const water = new THREE.Mesh(new THREE.PlaneGeometry(LANE_W, ROW_SPACING), this.M.water);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.07;
    water.visible = false;
    g.add(water);
    g.userData = { road, water };
    return g;
  }

  _makeForkGantry() {
    const g = new THREE.Group();
    const post = (x) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.6, 0.22), this.M.metal);
      p.position.set(x, 2.3, 0);
      p.castShadow = true;
      return p;
    };
    g.add(post(-3.9), post(3.9));
    const beam = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.3, 0.3), this.M.metalDark);
    beam.position.y = 4.5;
    g.add(beam);
    // Shape-first signposting: one calm chevron on the safe side, three urgent
    // chevrons on the risk side. Colour reinforces, it does not carry meaning.
    const chevron = (x, dir, mat, n) => {
      const grp = new THREE.Group();
      for (let i = 0; i < n; i++) {
        const a = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.75, 3), mat);
        a.rotation.z = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
        a.position.set(x + dir * i * 0.52, 3.85, 0);
        grp.add(a);
      }
      return grp;
    };
    g.add(chevron(-2.4, -1, this.M.seaGlass, 1));
    g.add(chevron(2.4, 1, this.M.hazEdge, 3));
    const lampL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), this.M.seaGlass);
    lampL.position.set(-3.9, 4.75, 0);
    const lampR = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), this.M.amberLamp);
    lampR.position.set(3.9, 4.75, 0);
    g.add(lampL, lampR);
    g.userData.lamps = [lampR];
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
        platform: () => RAIL.buildPlatform(this.M, { length: 24, side: 1 })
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
    const k = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, SEGMENT_LENGTH), this.M.sidewalk);
    k.position.set(0, 0.1, SEGMENT_LENGTH / 2);
    k.receiveShadow = true;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, SEGMENT_LENGTH), this.M.metal);
    rail.position.set(1.0, 0.8, SEGMENT_LENGTH / 2);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.4, SEGMENT_LENGTH), this.M.concreteDark);
    wall.position.set(1.3, 1.0, SEGMENT_LENGTH / 2);
    wall.receiveShadow = true;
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
    this.animLamps.length = 0;
    this.nextZ = startZ;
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
    const beatId = desc.beat.id;
    if (beatId !== this.lastBeat) { this.lastBeat = beatId; this.onBeatChange?.(desc.beat); }

    const seg = {
      zStart, rows: desc.rows, beat: beatId, risk: desc.risk, isFork: desc.isFork,
      reward: desc.reward, index: desc.index, cells: [], capsules: [], powerups: [], tiles: [], props: [], extras: [],
      group: this.pools.segment.acquire()
    };
    seg.group.position.set(0, 0, zStart);
    this.root.add(seg.group);
    const rng = new Rng((this.gen.seed ^ (desc.index * 0x85ebca6b)) >>> 0);

    // ---- floor: one tile per row per lane, so a gap is a real hole ---------
    for (let r = 0; r < ROWS_PER_SEGMENT; r++) {
      const row = desc.rows[r] || '...';
      for (let l = 0; l < 3; l++) {
        const isGap = row[l] === CHARS.GAP;
        const tile = this.pools.floorTile.acquire();
        tile.position.set(LANE_X[l], 0, r * ROW_SPACING + ROW_SPACING / 2);
        tile.userData.water.visible = (beatId === 'flooded' || beatId === 'surge');
        tile.userData.road.visible = !isGap;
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

    // ---- fork gantry -------------------------------------------------------
    if (desc.isFork) {
      const gantry = this.pools.fork.acquire();
      gantry.position.set(0, 0, ROW_SPACING * 2);
      seg.group.add(gantry);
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
  _maybePowerup(seg, desc, rng) {
    const cfg = CONFIG.powerups;
    if (desc.index === 0 || desc.index % cfg.spawnEverySegments !== 0) return;
    if (!rng.chance(cfg.spawnChance)) return;

    const options = [];
    for (let r = 2; r < ROWS_PER_SEGMENT - 1; r++) {
      for (let l = 0; l < 3; l++) {
        if (cellRequirement(desc.rows[r][l]) === 'free') options.push({ r, l });
      }
    }
    if (!options.length) return;
    const spot = options[Math.floor(rng.next() * options.length)];
    const kind = pickPowerup(rng);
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
    const density = this.q.propDensity;
    const place = (kind, x, z, ry = 0, scale = 1) => {
      if (rng.next() > density) return;
      const p = this._prop(kind);
      p.position.set(x, 0, z);
      p.rotation.y = ry;
      if (scale !== 1) p.scale.setScalar(scale);
      seg.group.add(p);
      seg.props.push(p);
    };
    const edge = LANE_X[2] + 3.4;

    // ---- overhead line equipment, every district -------------------------
    // Masts are what make the three tracks read as a railway rather than
    // three strips, so they are placed unconditionally rather than by density.
    for (let i = 0; i < 2; i++) {
      const z = 6 + i * 24;
      const side = i % 2 === 0 ? -1 : 1;
      const mast = this._prop(side < 0 ? 'catenaryL' : 'catenaryR');
      mast.position.set(side * (edge + 0.6), 0, z);
      seg.group.add(mast);
      seg.props.push(mast);
    }
    if (rng.chance(0.45)) {
      const sig = this._prop('signal');
      sig.position.set((rng.chance(0.5) ? -1 : 1) * (edge - 0.4), 0, 10 + rng.next() * 26);
      seg.group.add(sig);
      seg.props.push(sig);
      this.animLamps.push(sig);
    }

    if (beatId === 'market' || beatId === 'flooded') {
      for (let i = 0; i < 4; i++) {
        const z = 4 + i * 12 + rng.next() * 4;
        place('shop', -edge - 1.6, z, Math.PI / 2 + 0.02);
        place('shop', edge + 1.6, z + 6, -Math.PI / 2);
        place(rng.chance(0.5) ? 'stall' : 'crates', -edge + 0.4, z + 3, rng.next());
        place(rng.chance(0.5) ? 'bicycle' : 'crates', edge - 0.4, z - 2, rng.next() * 3);
        if (rng.chance(0.6)) place('awning', -edge + 0.2, z + 7, Math.PI / 2);
        if (rng.chance(0.4)) place('bollard', edge - 1.1, z + 4);
      }
      if (beatId === 'flooded') for (let i = 0; i < 5; i++) place('puddle', (rng.next() - 0.5) * 6, rng.next() * SEGMENT_LENGTH);
      for (let i = 0; i < 2; i++) {
        const c = this._prop('cable');
        c.position.set(0, 5.2 + rng.next(), 8 + i * 22);
        seg.group.add(c); seg.props.push(c);
      }
    } else if (beatId === 'viaduct') {
      for (let i = 0; i < 3; i++) {
        const z = 6 + i * 16;
        place('column', -edge - 2.2, z);
        place('column', edge + 2.2, z + 8);
        place('crates', -edge + 0.6, z + 5, rng.next());
      }
      for (let i = 0; i < 3; i++) {
        const c = this._prop('cable');
        c.position.set(0, 6.4, 6 + i * 16);
        seg.group.add(c); seg.props.push(c);
      }
    } else if (beatId === 'seawall' || beatId === 'surge') {
      for (let i = 0; i < 4; i++) {
        const z = 4 + i * 12;
        place('sandbags', edge - 1.0, z, rng.next());
        place('bollard', edge - 1.8, z + 6);
        if (rng.chance(0.5)) place('lamp', -edge + 0.8, z + 4);
        if (beatId === 'surge') place('crates', edge - 0.2, z + 9, rng.next());
      }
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
    for (const p of seg.powerups) {
      seg.group.remove(p.obj);
      p.obj.visible = false;
      this.pools[`pu_${p.kind}`].release(p.obj);
      const i = this.activePowerups.indexOf(p);
      if (i >= 0) this.activePowerups.splice(i, 1);
    }
    this.animLamps = this.animLamps.filter((o) => o && o.parent);
    seg.group.clear();
    this.root.remove(seg.group);
    this.pools.segment.release(seg.group);
    const i = this.segments.indexOf(seg);
    if (i >= 0) this.segments.splice(i, 1);
  }

  /** Cells (obstacle rows) the player crossed between two Z positions. */
  crossings(z0, z1) {
    const out = [];
    for (const s of this.segments) {
      if (s.zStart + SEGMENT_LENGTH < z0 - 2 || s.zStart > z1 + 2) continue;
      for (const c of s.cells) if (c.z > z0 && c.z <= z1) out.push(c);
    }
    out.sort((a, b) => a.z - b.z);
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
      if (s.isFork && !s.decided && s.decisionZ > z0 && s.decisionZ <= z1) { s.decided = true; out.push(s); }
    }
    return out;
  }

  update(dt, playerZ, speed) {
    this.time = (this.time || 0) + dt;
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
        o.scale.setScalar(1 + k * 1.6);
        o.position.y += dt * 3.2;
        o.rotation.y += dt * 9;
        continue;
      }
      if (c.pulled) continue;
      o.rotation.y += dt * 2.2;
      o.position.y = (o.userData.baseY ?? 1.0) + Math.sin(this.time * 3 + c.z) * 0.08;
    }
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
