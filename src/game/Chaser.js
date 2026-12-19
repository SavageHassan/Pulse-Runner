import { CONFIG } from '../core/Config.js';

/**
 * The Surge: the storm front chasing the courier.
 *
 * This is the answer to "why am I running?" — the ghost is your past, the
 * Surge is what the city is running from. It is deliberately not a racer with
 * its own pathing; it is a pressure value in metres that the player manages:
 *
 *   closes faster the further you have run      (difficulty ramp)
 *   pushed back by capsules, near misses, risk  (rewards the intended play)
 *   lurches forward on a stumble                (mistakes cost ground)
 *   caught at zero                              (a clean, readable loss)
 *
 * Keeping it as one number means it can never trap the player behind an
 * obstacle or produce an unwinnable state, and it is trivially testable.
 */
export class Chaser {
  constructor(bus) {
    this.bus = bus;
    this.reset();
  }

  reset() {
    const c = CONFIG.chaser;
    this.gap = c.startGap;
    this.grace = c.graceSeconds;
    this.caught = false;
    this.closest = c.startGap;
    this.warned = false;
    this.lurch = 0;
  }

  /** Metres per second it is currently gaining, before player pushback. */
  pressure(distance) {
    const c = CONFIG.chaser;
    return Math.min(c.maxPressure, c.basePressure + (distance / 100) * c.pressurePer100m);
  }

  push(metres) {
    this.gap = Math.min(CONFIG.chaser.maxGap, this.gap + metres);
  }

  revive(metres = 14) {
    this.caught = false;
    this.warned = false;
    this.lurch = 0;
    this.grace = Math.max(this.grace || 0, 2.0);
    this.gap = Math.min(CONFIG.chaser.maxGap, Math.max(metres, this.gap + metres));
  }

  penalise(metres) {
    this.gap = Math.max(0, this.gap - metres);
    this.lurch = 1;
  }

  /**
   * @param {number} dt seconds
   * @param {{distance:number, alive:boolean, boosting:boolean}} ctx
   */
  update(dt, { distance = 0, alive = true, boosting = false } = {}) {
    if (!alive || this.caught) return this.state;
    if (this.lurch > 0) this.lurch = Math.max(0, this.lurch - dt * 1.6);

    if (this.grace > 0) {
      this.grace = Math.max(0, this.grace - dt);
      return this.state;
    }
    // Boost outruns it outright rather than merely slowing it, so the player
    // feels the dash instead of reading it on a meter.
    const rate = boosting ? -CONFIG.chaser.boostPush * 0.35 : this.pressure(distance);
    this.gap = Math.max(0, Math.min(CONFIG.chaser.maxGap, this.gap - rate * dt));
    this.closest = Math.min(this.closest, this.gap);

    const near = this.gap <= CONFIG.chaser.minVisibleGap;
    if (near && !this.warned) { this.warned = true; this.bus?.emit('surgeNear'); }
    if (!near && this.warned && this.gap > CONFIG.chaser.minVisibleGap + 5) this.warned = false;

    if (this.gap <= 0.001) {
      this.caught = true;
      this.bus?.emit('surgeCaught');
    }
    return this.state;
  }

  get state() {
    const c = CONFIG.chaser;
    return {
      gap: this.gap,
      caught: this.caught,
      // 0 = comfortable, 1 = about to be taken
      threat: Math.max(0, Math.min(1, 1 - this.gap / c.minVisibleGap)),
      meter: Math.max(0, Math.min(1, this.gap / c.maxGap)),
      lurch: this.lurch
    };
  }
}
