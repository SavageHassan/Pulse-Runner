import { deckAt } from './SetPieces.js';
import { CONFIG, LANE_X } from '../core/Config.js';
import { ACTIONS } from '../input/InputManager.js';
import { HEADINGS, localToWorld } from './DirectionSystem.js';

const COLLIDE_X = 1.05;   // |x - laneX| below this counts as being in that lane
const AIR_CLEAR_Y = 0.70; // feet height that clears a low barrier
const GAP_CLEAR_Y = 0.32; // feet height that clears a deck gap edge
const NEAR_MISS_WINDOW = 0.26;
const CLOSE_CALL = 0.38;  // seconds since leaving a car's lane that still make passing it a near miss
const BRUSH_X = 0.5;      // this far out of a car's lane and still leaving, a late swerve slips by

/**
 * Distance to move this frame toward a lane `gap` metres away.
 *
 * Covers most of the gap at once and then settles, so the runner is clear of
 * the old lane sooner than the constant-rate slide the validator assumes.
 */
export function laneStep(gap, dt) {
  const linear = (Math.abs(LANE_X[1] - LANE_X[0]) / CONFIG.move.laneChangeTime) * dt;
  return Math.max(linear * 0.45, gap * (1 - Math.exp(-22 * dt)));
}

/**
 * Player movement and collision resolution.
 *
 * Fairness features:
 *  - buffered actions: a swipe that arrives slightly too early still fires.
 *  - coyote time: a jump just after leaving the deck still works.
 *  - a short invulnerability after a stumble, so one mistake cannot chain.
 *  - collision uses the same authored row grid the validator proves solvable.
 */
export class Runner {
  constructor(bus, power = null) {
    this.bus = bus;
    this.power = power;   // PowerupState, set by Game
    this.reset();
  }

  reset() {
    this.lane = 1;
    this.targetLane = 1;
    this.prevLane = 1;
    this.x = LANE_X[1];
    this.y = 0;
    this.vy = 0;
    this.z = 0;
    this.heading = 0;
    this.segOriginX = 0;
    this.segOriginZ = 0;
    this.segZStart = 0;
    this.worldX = 0;
    this.worldZ = 0;
    this.bufferedTurn = null;
    this.speed = CONFIG.run.startSpeed;
    this.boostV = 0;
    this.grounded = true;
    this.sliding = false;
    this.slideT = 0;
    this.slideCd = 0;
    this.rollSeq = 0;
    this.lastGroundedAt = 0;
    this.time = 0;
    this.mode = 'run';
    this.stumbleT = 0;
    this.invulnT = 0;
    this.liftV = 0;
    this.chaserHotT = 0;
    this.alive = true;
    this.diving = false;
    this.crashKind = null;
    this.deck = 0;
    this.lean = 0;
    this.inLaneAt = [-9, -9, -9];   // when the runner was last in front of each lane
    this.closeCalls = [];           // cars being passed at close range, judged once they are behind
    this.stats = { capsules: 0, nearMisses: 0, jumps: 0, slides: 0, laneChanges: 0, stumbles: 0, powerups: 0, smashed: 0, shielded: 0, dodges: 0, over: 0, under: 0 };
  }

  setTurnFrame(heading, originX, originZ, zStart) {
    this.heading = heading;
    this.segOriginX = originX;
    this.segOriginZ = originZ;
    this.segZStart = zStart;
    this.z = Math.max(this.z, zStart);
    this.lane = 1;
    this.targetLane = 1;
    this.x = 0;
    const wp = localToWorld(originX, originZ, heading, this.z - zStart, this.x);
    this.worldX = wp.x;
    this.worldZ = wp.z;
  }

  revive() {
    this.alive = true;
    this.crashKind = null;
    this.stumbleT = 0;
    this.chaserHotT = 0;
    this.invulnT = 2.8;
    this.y = 0;
    this.vy = 0;
    this.grounded = true;
    this.sliding = false;
    this.diving = false;
    this.slideT = 0;
    this.slideCd = 0;
    this.mode = 'run';
  }

  get laneLean() {
    const target = LANE_X[this.targetLane];
    return Math.max(-1, Math.min(1, (target - this.x) / 2.3));
  }

  /** Apply one buffered action if it is currently legal. */
  _consume(input, track) {
    const m = CONFIG.move;
    // Lane changes are always legal (including mid-air, which players expect).
    let act = input.take((a) => a === ACTIONS.LEFT || a === ACTIONS.RIGHT);
    if (act) {
      const turnDir = act === ACTIONS.LEFT ? 'left' : 'right';
      const nextFork = track?.segments?.find((s) => s.isFork && !s.decided && s.decisionZ > this.z - 4.0);
      const distToFork = nextFork ? (nextFork.decisionZ - this.z) : Infinity;
      const canTurn = nextFork && ((turnDir === 'left' && nextFork.openLeft !== false) || (turnDir === 'right' && nextFork.openRight !== false));
      if (canTurn && distToFork <= 8.5 && distToFork >= -3.5) {
        this.bufferedTurn = null;
        this.bus.emit('commitTurn', { seg: nextFork, dir: turnDir });
      } else if (canTurn && distToFork > 8.5 && distToFork <= 15.0) {
        this.bufferedTurn = { dir: turnDir, expiresAt: this.time + 0.42, seg: nextFork };
        const dir = act === ACTIONS.LEFT ? 1 : -1;
        const next = Math.max(0, Math.min(2, this.targetLane + dir));
        if (next !== this.targetLane) { this.prevLane = this.targetLane; this.targetLane = next; this.stats.laneChanges++; this.bus.emit('sfx', 'lane'); }
      } else {
        const dir = act === ACTIONS.LEFT ? 1 : -1; // +X is screen-left in segment-local space
        const next = Math.max(0, Math.min(2, this.targetLane + dir));
        if (next !== this.targetLane) { this.prevLane = this.targetLane; this.targetLane = next; this.stats.laneChanges++; this.bus.emit('sfx', 'lane'); }
      }
    }
    // Jump: grounded, or inside the coyote window after leaving the ground.
    const canJump = this.grounded || (this.time - this.lastGroundedAt) <= CONFIG.input.coyoteTime;
    act = input.take((a) => a === ACTIONS.JUMP);
    if (act) {
      const wearSneakers = !!this.power?.sneakers;
      const rideCycle = !!this.power?.cycle;
      const jumpMult = wearSneakers ? 1.38 : (rideCycle ? 1.18 : 1);
      if (canJump && !this.sliding) {
        this.vy = m.jumpVelocity * jumpMult;
        this.grounded = false;
        this.stats.jumps++;
        this.bus.emit('sfx', 'jump');
        this.bus.emit('jump', { sneakers: wearSneakers, cycle: rideCycle, fromSlide: false });
      } else if (this.sliding) {
        // cancel a slide into a jump: responsive, and never a free pass because
        // the slide clearance is dropped the same frame
        this.sliding = false; this.slideT = 0;
        this.vy = m.jumpVelocity * (wearSneakers ? 1.30 : (rideCycle ? 1.12 : 0.94));
        this.grounded = false;
        this.stats.jumps++;
        this.bus.emit('sfx', 'jump');
        this.bus.emit('jump', { sneakers: wearSneakers, cycle: rideCycle, fromSlide: true });
      } else {
        input.push(ACTIONS.JUMP, 'rebuffer'); // keep it alive inside the buffer window
      }
    }
    act = input.take((a) => a === ACTIONS.SLIDE);
    if (act) {
      if ((this.slideCd <= 0 && !this.sliding) || (this.sliding && this.slideT < 0.22 && this.grounded)) {
        this.sliding = true;
        this.slideT = m.slideTime;
        this.stats.slides++;
        this.bus.emit('sfx', 'slide');
        // In the air this is a dive: slam straight down, then execute full roll on landing!
        if (!this.grounded) {
          this.vy = -m.airDiveSpeed;
          this.diving = true;
          this.bus.emit('dive');
        } else {
          this.rollSeq = (this.rollSeq || 0) + 1;
        }
      } else if (!this.grounded && !this.diving) {
        this.vy = -m.airDiveSpeed;
        this.diving = true;
        this.sliding = true;
        this.slideT = m.slideTime;
        this.bus.emit('dive');
      }
    }
  }

  update(dt, input, track) {
    if (!this.alive) { this.time += dt; return; }
    const m = CONFIG.move;
    const r = CONFIG.run;
    this.time += dt;

    if (this.stumbleT > 0) this.stumbleT = Math.max(0, this.stumbleT - dt);
    if (this.invulnT > 0) this.invulnT = Math.max(0, this.invulnT - dt);
    if (this.chaserHotT > 0) this.chaserHotT = Math.max(0, this.chaserHotT - dt);
    if (this.slideCd > 0) this.slideCd = Math.max(0, this.slideCd - dt);

    this._consume(input, track);

    // speed ramp: time + distance, capped
    const ramp = r.accelPerSecond * dt + r.speedPerDistance * this.speed * dt;
    const penalty = 1 - 0.45 * Math.min(1, this.stumbleT / 0.35);   // runs back up to pace, no snap
    this.speed = Math.min(r.maxSpeed, this.speed + ramp);
    // Boost is added on top of the capped run speed rather than raising the
    // cap, so the dash is a distinct burst and the pattern validator's speed
    // assumptions still hold for everything it generated.
    const boost = (this.power?.boost ? CONFIG.powerups.boostSpeedBonus : 0)
      + (this.power?.jetpack ? 11 : 0)
      + (this.power?.rickshaw ? 5.0 : 0)
      + (this.power?.cycle ? 4.5 : 0);
    this.boostV += (boost - this.boostV) * (1 - Math.exp(-7 * dt));
    const effSpeed = (this.speed + this.boostV) * penalty;
    this.effSpeed = effSpeed;

    // Launches hard and eases into the new lane
    const targetX = LANE_X[this.targetLane];
    const dx = targetX - this.x;
    const step = laneStep(Math.abs(dx), dt);
    this.x = Math.abs(dx) <= step ? targetX : this.x + Math.sign(dx) * step;
    if (this.x === targetX) this.lane = this.targetLane;
    for (let l = 0; l < 3; l++) if (this._inLane(l)) this.inLaneAt[l] = this.time;

    // Jetpack aerial flight mode: soar high above all overhead bridges, arches & traffic!
    if (this.power?.jetpack) {
      this.sliding = false;
      this.diving = false;
      this.slideT = 0;
      this.grounded = false;
      this.vy = 0;
      this._wasJetpack = true;
      // Gathers speed off the ground: at full speed from the first frame it looked like a jump cut
      this.liftV += (49 * (12.6 - this.y) - 14 * this.liftV) * dt;
      this.y += this.liftV * dt;
    } else {
      this.liftV = 0;
      if (this._wasJetpack) {
        this._wasJetpack = false;
        this.invulnT = Math.max(this.invulnT, 1.8);
      }
    // vertical + Subway Surfers vehicle rooftop support!
    if (this.sliding) {
      this.slideT -= dt;
      if (this.slideT <= 0) { this.sliding = false; this.slideCd = m.slideCooldown; }
    }
    const groundY = this._roofSupportAt(track);
    if (!this.grounded) {
      const wearSneakers = !!this.power?.sneakers;
      const rideCycle = !!this.power?.cycle;
      const baseG = wearSneakers ? m.gravity * 0.94 : (rideCycle ? m.gravity * 0.96 : m.gravity);
      const g = (this.vy > 0 && !input.heldJump && !wearSneakers && !rideCycle) ? m.jumpCutGravity : baseG;
      // Average of old and new velocity: the exact arc at any frame rate
      const v0 = this.vy;
      this.vy += g * dt;
      this.y += (v0 + this.vy) * 0.5 * dt;
      if (this.y <= groundY && this.vy <= 0) {
        const impact = Math.abs(this.vy);
        const wasDiving = !!this.diving;
        this.y = groundY; this.vy = 0; this.grounded = true; this.diving = false;
        this.lastGroundedAt = this.time;
        if (wasDiving) {
          this.sliding = true;
          this.slideT = m.slideTime;
          this.slideCd = 0;
          this.rollSeq = (this.rollSeq || 0) + 1;
        }
        this.bus.emit('sfx', 'land');
        // Impact strength drives the landing squash, so a dive lands harder
        // than a hop.
        this.bus.emit('land', { impact, sneakers: wearSneakers });
      }
    } else {
      if (groundY > this.y && this.y >= groundY - 0.35) {
        this.y = groundY;
      } else if (this.y > groundY + 0.05) {
        this.grounded = false;
      }
      this.lastGroundedAt = this.time;
    }

    }

    const z0 = this.z;
    this.z += effSpeed * dt;
    // The ground itself climbs to the rooftops and back: feet stay on it, and nobody sinks into it
    const was = this.deck;
    this.deck = deckAt(this.z);
    if (this.y < this.deck || (this.grounded && Math.abs(this.y - was) < 0.06)) {
      this.y = this.deck;
      if (!this.grounded) { this.vy = 0; this.grounded = true; }
    }

    // 1. Fire buffered 90-degree turn as soon as we enter the Chowk Turn Window
    if (this.bufferedTurn) {
      if (this.time > this.bufferedTurn.expiresAt) {
        this.bufferedTurn = null;
      } else {
        const f = this.bufferedTurn.seg;
        if (f && !f.decided && (f.decisionZ - this.z) <= 8.5 && (f.decisionZ - this.z) >= -3.5) {
          const dir = this.bufferedTurn.dir;
          this.bufferedTurn = null;
          this.bus.emit('commitTurn', { seg: f, dir });
        }
      }
    }

    // 2. Dead-end wall check on T_JUNCTION / L_LEFT / L_RIGHT (no running through walls!)
    const wallFork = track?.segments?.find((s) => s.isFork && !s.decided && !s.openStraight && s.decisionZ <= this.z + 1.0 && s.decisionZ >= z0 - 6.0);
    if (wallFork) {
      const firstOpen = wallFork.openLeft !== false ? 'left' : 'right';
      if (this.power?.jetpack && this.z >= wallFork.decisionZ) {
        this.bus.emit('commitTurn', { seg: wallFork, dir: firstOpen, auto: 'jetpack' });
      } else if (this.z >= wallFork.decisionZ + 3.6) {
        if (this.power?.boost || this.power?.rickshaw || this.power?.cycle || this.power?.absorb?.()) {
          const pick = (this.x >= 0 && wallFork.openLeft !== false) ? 'left' : (wallFork.openRight !== false ? 'right' : firstOpen);
          this.bus.emit('commitTurn', { seg: wallFork, dir: pick, auto: 'shield' });
        } else {
          this.z = wallFork.decisionZ + 3.6;
          this.alive = false;
          this.crashKind = 'WALL_IMPACT';
          this.mode = 'crash';
          this.bus.emit('crash', { kind: 'WALL_IMPACT', cell: wallFork });
        }
      }
    }

    // 3. Update true 3D world position from active segment origin + 4-heading transform
    const wp = localToWorld(this.segOriginX, this.segOriginZ, this.heading, this.z - this.segZStart, this.x);
    this.worldX = wp.x;
    this.worldZ = wp.z;

    // mode for the animator
    this.mode = this.stumbleT > 0 ? 'stumble' : (!this.grounded ? 'air' : (this.sliding ? 'slide' : 'run'));
    this.lean = this.laneLean;

    this._collide(track, z0, this.z);
    this._pickups(track, dt);
    return effSpeed;
  }

  _roofSupportAt(track) {
    if (!track?.crossings || this.y - this.deck < 0.45) return this.deck;
    const nearby = track.crossings(this.z - 0.35, this.z + 0.35);
    let best = this.deck;
    for (const c of nearby) {
      if (c.kind !== 'tram' && c.kind !== 'blocker') continue;
      if (!this._inLane(c.lane)) continue;
      const activeChild = c.obj?.children?.find((ch) => ch.visible);
      const ud = (c.obj?.userData?.roofY != null) ? c.obj.userData : (activeChild?.userData || c.obj?.userData || {});
      const jumpable = ud.jumpable !== false && (ud.clearHeight ?? 1.8) < 2.4;
      if (!jumpable) continue;
      const roofY = ud.roofY ?? ud.clearHeight ?? 1.42;
      if (this.y >= roofY - 0.36 && roofY > best) best = roofY;
    }
    return best;
  }

  _inLane(lane) { return Math.abs(this.x - LANE_X[lane]) < COLLIDE_X; }

  _nearMiss(c) {
    if (c._nm || c._hit) return;
    c._nm = true;
    this.stats.nearMisses++;
    this.bus.emit('nearMiss', { z: c.z, lane: c.lane, kind: c.kind });
  }

  _collide(track, z0, z1) {
    const h = this.y - this.deck;   // above whatever is underfoot
    if (this.power?.jetpack || h > 3.6) return;
    const crossings = track.crossings(z0, z1);
    // Only a car that is fully behind, and was never touched, was a near miss
    this.closeCalls = this.closeCalls.filter((c) => crossings.includes(c) || void this._nearMiss(c));
    for (const c of crossings) {
      const isObstacle = c.kind === 'blocker' || c.kind === 'tram' || c.kind === 'low' || c.kind === 'gap' || c.kind === 'over';
      const sameLane = this._inLane(c.lane);
      if (!sameLane) {
        // near miss: out of a car's way at the last moment
        if ((c.kind === 'blocker' || c.kind === 'tram') && this.time - this.inLaneAt[c.lane] < CLOSE_CALL && !this.closeCalls.includes(c)) this.closeCalls.push(c);
        if (isObstacle) this._dodge(c);
        continue;
      }
      if (c.kind === 'blocker' || c.kind === 'tram') {
        const activeChild = c.obj?.children?.find((ch) => ch.visible);
        const ud = (c.obj?.userData?.clearHeight != null) ? c.obj.userData : (activeChild?.userData || c.obj?.userData || {});
        const clearH = ud.clearHeight ?? (c.kind === 'tram' ? 1.82 : 1.95);
        const jumpable = ud.jumpable !== false && clearH < 2.4;
        const roofY = ud.roofY ?? clearH;
        if (this.y >= clearH || (jumpable && this.y >= roofY - 0.32 && this.vy <= 3.0)) {
          if (jumpable && this.y < roofY) {
            this.y = roofY;
            this.vy = 0;
            this.grounded = true;
          }
          this._dodge(c, 'over');
          if (this.y < clearH + 0.48) this._nearMiss(c);
          continue;
        }
        if (this.power?.cycle && c.kind === 'blocker' && !c._vaulted && this.y >= 0.98) {
          c._vaulted = true;
          this.vy = Math.max(this.vy, 7.6);
          this.grounded = false;
          this.stats.nearMisses++;
          this.bus.emit('parkourVault', { cell: c, z: c.z });
          continue;
        }
        const midSwitch = Math.abs(this.x - LANE_X[this.targetLane]) > 0.35;
        const off = this.x - LANE_X[c.lane], leaving = this.targetLane !== c.lane;
        if (leaving && Math.abs(off) > BRUSH_X) {
          if (!this.closeCalls.includes(c)) this.closeCalls.push(c);
          continue;
        }
        if (midSwitch && this.power?.cycle && !c._vaulted) {
          c._vaulted = true;
          if (!leaving) this.targetLane = this.prevLane;
          this.vy = Math.max(this.vy, 4.4);
          this.grounded = false;
          this.bus.emit('parkourVault', { cell: c, z: c.z });
          continue;
        }
        if (midSwitch && this.stumbleT <= 0 && !this.power?.boost) {
          // Swerved into its side: bounce off the door, back to the old lane. Caught while
          // getting out of its way: keep going, never back through the car.
          if (!leaving && this.invulnT <= 0) {
            this.targetLane = this.prevLane;
            this.x = LANE_X[c.lane] + Math.sign(off) * COLLIDE_X;
          }
          this._hit('sidebump', c);
        } else {
          this._hit(c.kind === 'tram' ? 'tram' : 'blocker', c);
        }
        continue;
      }
      if (c.kind === 'low') {
        if (this.power?.cycle && !c._vaulted && h >= 0.22) {
          c._vaulted = true;
          this.vy = Math.max(this.vy, 7.8);
          this.grounded = false;
          this.stats.nearMisses++;
          this.bus.emit('parkourVault', { cell: c, z: c.z });
          continue;
        }
        if (h >= AIR_CLEAR_Y) {
          this._dodge(c, 'over');
          if (h < AIR_CLEAR_Y + NEAR_MISS_WINDOW) this._nearMiss(c);
        } else this._hit('barrier', c);
        continue;
      }
      if (c.kind === 'gap') {
        if (h >= GAP_CLEAR_Y) {
          this._dodge(c, 'over');
          if (h < GAP_CLEAR_Y + NEAR_MISS_WINDOW) this._nearMiss(c);
        } else this._hit('fall', c);
        continue;
      }
      if (c.kind === 'over') {
        if (this.sliding && h < 0.2) {
          this._dodge(c, 'under');
          if (this.slideT < 0.12) this._nearMiss(c);
        } else this._hit('overhead', c);
      }
    }
  }

  /** Count an obstacle beaten cleanly, once, and how: 'over', 'under' or 'round'. */
  _dodge(c, how = 'round') {
    if (c._dodged || c._hit || !this.alive) return;
    c._dodged = true;
    this.stats.dodges++;
    if (how !== 'round') this.stats[how]++;
    this.bus.emit('obstacleDodged', { z: c.z, lane: c.lane, kind: c.kind, how, timeSec: this.time });
  }

  /** Ran into the officer blocking the lane: costs a stumble, or the run if Chacha is already at your heels. */
  hitOfficer(clearLane) {
    this.prevLane = this.targetLane;
    this.targetLane = clearLane;
    this._hit('sidebump');
  }

  _hit(kind, cell) {
    const fresh = cell && !cell._hit;
    if (cell) cell._hit = true;
    if (this.invulnT > 0) {
      if (fresh && kind !== 'fall') this.bus.emit('brush', { cell });   // no harm done, but it is still heard
      return;
    }

    // Courier Dash smashes through anything solid. A deck gap is still a gap.
    if (this.power?.boost && kind !== 'fall') {
      this.stats.smashed++;
      this.invulnT = Math.max(this.invulnT, 0.12);
      this.bus.emit('smash', { kind, cell });
      return;
    }

    // Hoverboard-style vehicle crash save: Auto-Rickshaw or Lahore Cycle shatters to absorb the hit!
    if (this.power?.crashSaveVehicle && kind !== 'fall') {
      const saved = this.power.crashSaveVehicle();
      if (saved) {
        this.stats.smashed++;
        this.invulnT = 1.85;
        this.stumbleT = 0;
        this.chaserHotT = Math.max(this.chaserHotT, 2.0);
        this.bus.emit('smash', { kind, cell, vehicle: saved });
        return;
      }
    }

    // Subway Surfers stumble -> close chase tension:
    // A stumble or tripping over a low barrier knocks you off stride and puts Chacha right at your heels.
    // A second stumble while Chacha is hot on your heels gets you caught!
    const stumbleEligible = kind === 'sidebump' || kind === 'barrier';
    let fatal = !stumbleEligible || this.stumbleT > 0 || this.chaserHotT > 0;
    let outKind = fatal && stumbleEligible && this.chaserHotT > 0 ? 'caught' : kind;
    if (fatal && this.deck > 1) outKind = 'fall';   // Chacha is down in the street: a crash up here is a fall

    if (fatal && this.power?.absorb()) {
      // Street Shield turns a run-ending hit into a clean recovery once.
      fatal = false;
      this.stats.shielded++;
      this.stumbleT = 0;
      this.chaserHotT = Math.max(this.chaserHotT, 4.0);
    }
    if (fatal) {
      this.alive = false;
      this.crashKind = outKind;
      this.mode = 'crash';
      this.bus.emit('crash', { kind: outKind, cell });
    } else {
      if (kind === 'barrier' && cell) {
        cell._tripped = true;
        cell._tripT = 0;
      }
      this.stumbleT = CONFIG.move.stumbleTime;
      this.invulnT = kind === 'sidebump'
        ? CONFIG.move.stumbleTime * 0.85
        : CONFIG.move.stumbleTime + CONFIG.move.recoverInvuln;
      this.chaserHotT = 6.5;
      this.stats.stumbles++;
      this.speed = Math.max(CONFIG.run.startSpeed, this.speed - 2.2);
      this.bus.emit('stumble', { kind, cell });
    }
  }

  _pickups(track, dt) {
    const magnet = !!this.power?.magnet;
    const radius = magnet ? CONFIG.powerups.magnetRadius : 0;

    for (const c of track.activeCapsules) {
      if (c.taken) continue;
      const dz = c.z - this.z;

      if (c.pulled || (magnet && dz > -2.5 && dz < radius)) {
        // Home smoothly in X, Y, and Z until collected so pulled coins never stall mid-air.
        c.pulled = true;
        const distK = Math.max(0, 1 - Math.abs(dz) / Math.max(1, radius));
        const k = 1 - Math.pow(0.82 - distK * 0.42, dt * 60);
        const o = c.obj;
        const localX = this.x;
        const localY = Math.max(0.5, this.y + 0.9);
        o.position.x += (localX - o.position.x) * k;
        o.position.y += (localY - o.position.y) * k;
        c.z += (this.z - c.z) * Math.min(1, k * 0.65);
        if (c.seg) o.position.z = c.z - c.seg.zStart;
        if (Math.abs(c.z - this.z) < 1.8 && Math.abs(o.position.x - this.x) < 1.5 && Math.abs(o.position.y - localY) < 1.8) {
          this._takeCapsule(c);
        }
        continue;
      }

      if (Math.abs(dz) > 1.1) continue;
      if (!this._inLane(c.lane)) continue;
      if (this.y - this.deck > 2.25 && (c.y ?? 1.0) - this.deck < 1.3) continue;
      const vReach = this.power?.sneakers ? 2.25 : 1.65;
      if (Math.abs((c.y ?? 1.0) - (this.y + 0.85)) > vReach) continue;
      this._takeCapsule(c);
    }

    for (const sn of (track.activeSnatches || [])) {
      if (sn.taken) continue;
      if (this.y - this.deck > 3.0) continue;
      if (Math.abs(sn.z - this.z) > 1.6) continue;
      if (!this._inLane(sn.lane)) continue;
      sn.taken = true;
      this.chaserHotT = Math.max(this.chaserHotT, 3.2);
      if (sn.prop) sn.prop.visible = false;
      if (sn.ring) sn.ring.visible = false;
      this.bus.emit('snatch', { sn, item: sn.item, prop: sn.prop, sideSign: sn.sideSign });
    }

    for (const p of track.activePowerups) {
      if (p.taken) continue;
      if (this.y - this.deck > 3.2) continue;
      if (Math.abs(p.z - this.z) > 1.35) continue;
      if (!this._inLane(p.lane)) continue;
      p.taken = true;
      p.pop = 0;
      if (p.kind !== 'chirag') this.stats.powerups++;
      this.bus.emit('powerupPickup', { kind: p.kind, z: p.z, lane: p.lane });
    }

    for (const mb of (track.activeMysteryBoxes || [])) {
      if (mb.taken) continue;
      if (this.y - this.deck > 3.2) continue;
      if (Math.abs(mb.z - this.z) > 1.35) continue;
      if (!this._inLane(mb.lane)) continue;
      mb.taken = true;
      mb.pop = 0;
      this.bus.emit('mysteryBox', { z: mb.z, lane: mb.lane });
    }

    for (const wl of (track.activeWordLetters || [])) {
      if (wl.taken) continue;
      if (this.y - this.deck > 3.2) continue;
      if (Math.abs(wl.z - this.z) > 1.35) continue;
      if (!this._inLane(wl.lane)) continue;
      wl.taken = true;
      wl.pop = 0;
      this.bus.emit('wordLetter', { letter: wl.letter, z: wl.z, lane: wl.lane });
    }
  }

  _takeCapsule(c) {
    c.taken = true;
    // Left visible for a moment so the track can play the pickup pop; the
    // track hides it when the pop finishes.
    c.pop = 0;
    this.stats.capsules++;
    if (this.chaserHotT > 0) this.chaserHotT = Math.max(0, this.chaserHotT - 0.14);
    this.bus.emit('capsule', { z: c.z, lane: c.lane });
  }

  /** Snapshot used by the ghost recorder. */
  sample() {
    const state = !this.grounded ? 1 : (this.sliding ? 2 : (this.stumbleT > 0 ? 3 : 0));
    return [Math.round(this.time * 1000) / 1000, Math.round(this.z * 100) / 100, Math.round(this.x * 100) / 100, Math.round(this.y * 100) / 100, state];
  }
}
