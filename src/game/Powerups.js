import { CONFIG } from '../core/Config.js';

/**
 * All 7 Lahore Runner Power-ups (upgradeable in the Shop!).
 * Preserves full compatibility with existing PowerupState & chase tests.
 */
export const POWERUPS = {
  magnet: {
    id: 'magnet', name: 'Coin Magnet', glyph: '🧲', color: 0x2dd4bf,
    duration: (lv = 1) => CONFIG.powerups.magnetSeconds * (1 + (lv - 1) * 0.18),
    blurb: 'Pulls nearby coins across all 3 lanes'
  },
  jetpack: {
    id: 'jetpack', name: 'Sky Jetpack', glyph: '🚀', color: 0x38bdf8,
    duration: (lv = 1) => (CONFIG.powerups.jetpackSeconds || 7) * (1 + (lv - 1) * 0.18),
    blurb: 'Soar high above tracks & obstacles collecting aerial coins'
  },
  sneakers: {
    id: 'sneakers', name: 'Super Sneakers', glyph: '👟', color: 0xa3e635,
    duration: (lv = 1) => (CONFIG.powerups.sneakersSeconds || 9) * (1 + (lv - 1) * 0.18),
    blurb: 'Super-high leaps over trains & tall obstacles'
  },
  double: {
    id: 'double', name: '2x Multiplier', glyph: '×2', color: 0xffd400,
    duration: (lv = 1) => CONFIG.powerups.doubleSeconds * (1 + (lv - 1) * 0.18),
    blurb: 'Doubles all coins and score earned'
  },
  shield: {
    id: 'shield', name: 'Street Shield', glyph: '🛡', color: 0x60a5fa,
    duration: () => 0,
    charges: () => CONFIG.powerups.shieldHits,
    blurb: 'Absorbs a collision that would end your run'
  },
  boost: {
    id: 'boost', name: 'Lahore Express', glyph: '⚡', color: 0xffb24d,
    duration: (lv = 1) => CONFIG.powerups.boostSeconds * (1 + (lv - 1) * 0.15),
    charges: () => CONFIG.powerups.dashCharges,
    banked: true,
    blurb: 'Banked Dash: blast forward smashing hazards & shaking off the Officer'
  },
  rickshaw: {
    id: 'rickshaw', name: 'Rickshaw Rush', glyph: '🛺', color: 0x22c55e,
    duration: (lv = 1) => (CONFIG.powerups.rickshawSeconds || 6.5) * (1 + (lv - 1) * 0.18),
    blurb: 'Surf a Turbo Truck-Art Rickshaw smashing through obstacles'
  }
};

export const POWERUP_IDS = Object.keys(POWERUPS);

export function pickPowerup(rng) {
  return rng.weighted([
    { id: 'magnet', weight: 2.6 },
    { id: 'double', weight: 2.4 },
    { id: 'jetpack', weight: 1.8 },
    { id: 'sneakers', weight: 2.0 },
    { id: 'boost', weight: 2.0 },
    { id: 'rickshaw', weight: 1.6 },
    { id: 'shield', weight: 1.4 }
  ]).id;
}

export class PowerupState {
  constructor(bus) {
    this.bus = bus;
    this.upgrades = { magnet: 1, jetpack: 1, sneakers: 1, double: 1, shield: 1, boost: 1, rickshaw: 1 };
    this.reset();
  }

  setUpgrades(u) {
    if (u && typeof u === 'object') this.upgrades = { ...this.upgrades, ...u };
  }

  reset() {
    this.timers = { magnet: 0, jetpack: 0, sneakers: 0, boost: 0, double: 0, rickshaw: 0 };
    this.shield = 0;
    this.dash = 0;
    this.rush = 0;       // 0..100 Lahore Rush meter
    this.rushTimer = 0;  // active Lahore Rush countdown
    this.collected = 0;
    this.dashesFired = 0;
  }

  _dur(id) {
    const def = POWERUPS[id];
    const lv = this.upgrades?.[id] || 1;
    return def ? def.duration(lv) : 0;
  }

  grant(id) {
    const def = POWERUPS[id];
    if (!def) return false;
    this.collected++;
    if (id === 'shield') {
      this.shield = Math.min(2, this.shield + def.charges());
    } else if (def.banked) {
      this.dash = Math.min(def.charges(), this.dash + 1);
    } else {
      this.timers[id] = Math.max(this.timers[id] || 0, this._dur(id));
    }
    this.bus?.emit('powerup', { id });
    return true;
  }

  addRush(amount) {
    if (this.rushTimer > 0) return false;
    this.rush = Math.min(100, this.rush + amount);
    if (this.rush >= 100) {
      this.rush = 0;
      this.rushTimer = 7.0;
      this.bus?.emit('lahoreRush');
      return true;
    }
    return false;
  }

  update(dt) {
    const expired = [];
    for (const k of Object.keys(this.timers)) {
      if (this.timers[k] <= 0) continue;
      this.timers[k] = Math.max(0, this.timers[k] - dt);
      if (this.timers[k] === 0) expired.push(k);
    }
    if (this.rushTimer > 0) {
      this.rushTimer = Math.max(0, this.rushTimer - dt);
      if (this.rushTimer === 0) expired.push('rush');
    }
    for (const k of expired) this.bus?.emit('powerupEnd', { id: k });
    return expired;
  }

  fireDash() {
    if (this.dash <= 0 || this.timers.boost > 0) return false;
    this.dash--;
    this.dashesFired++;
    this.timers.boost = this._dur('boost');
    this.bus?.emit('dashFired');
    return true;
  }

  get dashReady() { return this.dash > 0 && this.timers.boost <= 0; }

  absorb() {
    if (this.shield <= 0) return false;
    this.shield--;
    this.bus?.emit('shieldBreak');
    return true;
  }

  get magnet() { return this.timers.magnet > 0 || this.rushTimer > 0; }
  get jetpack() { return this.timers.jetpack > 0; }
  get sneakers() { return this.timers.sneakers > 0; }
  get rickshaw() { return this.timers.rickshaw > 0; }
  get boost() { return this.timers.boost > 0 || this.timers.rickshaw > 0; }
  get rushActive() { return this.rushTimer > 0; }
  get scoreMultiplier() { return (this.timers.double > 0 ? 2 : 1) * (this.rushTimer > 0 ? 2 : 1); }

  get active() {
    const out = [];
    for (const k of ['jetpack', 'rickshaw', 'boost', 'magnet', 'sneakers', 'double']) {
      if (this.timers[k] > 0) {
        out.push({ id: k, glyph: POWERUPS[k].glyph, seconds: this.timers[k], total: this._dur(k) });
      }
    }
    if (this.rushTimer > 0) {
      out.push({ id: 'rush', glyph: '🔥', seconds: this.rushTimer, total: 7.0 });
    }
    if (this.shield > 0) out.push({ id: 'shield', glyph: POWERUPS.shield.glyph, charges: this.shield });
    return out;
  }
}
