// Manages 3 rotating daily challenges keyed to local calendar date (YYYY-MM-DD).
// Persists progress across browser refreshes and enforces one-time XP claims.

import { DAILY_CHALLENGE_POOL } from './ProgressionConfig.js';
import { getLocalDateKey } from './ProgressionStorage.js';

function dateHash(dateKey) {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export class ChallengeManager {
  constructor(pool = DAILY_CHALLENGE_POOL) {
    this.pool = pool;
    this._byId = new Map();
    for (const group of Object.values(pool)) {
      for (const item of group) {
        this._byId.set(item.id, item);
      }
    }
  }

  getDefinition(id) {
    return this._byId.get(id) || null;
  }

  // Deterministically selects 3 daily challenges (distance, coins, obstacles) for dateKey.
  generateForDate(dateKey) {
    const h = dateHash(dateKey);
    const dist = this.pool.distance[h % this.pool.distance.length];
    const coins = this.pool.coins[(h >> 3) % this.pool.coins.length];
    const obs = this.pool.obstacles[(h >> 6) % this.pool.obstacles.length];
    return [dist, coins, obs];
  }

  ensureToday(state, date = new Date()) {
    const today = typeof date === 'string' ? date : getLocalDateKey(date);
    if (
      state.dailyChallenges &&
      state.dailyChallenges.date === today &&
      Array.isArray(state.dailyChallenges.items) &&
      state.dailyChallenges.items.length === 3
    ) {
      return state.dailyChallenges;
    }

    const defs = this.generateForDate(today);
    state.dailyChallenges = {
      date: today,
      items: defs.map((def) => ({
        id: def.id,
        progress: 0,
        completed: false,
        claimed: false,
      })),
    };
    return state.dailyChallenges;
  }

  // Applies delta progress to matching daily challenges; returns newly completed items.
  recordProgress(state, type, amount, date = new Date()) {
    const delta = Math.max(0, Number(amount) || 0);
    if (delta <= 0) return [];
    const dc = this.ensureToday(state, date);
    const newlyCompleted = [];

    for (const item of dc.items) {
      const def = this.getDefinition(item.id);
      if (!def || def.type !== type || item.completed) continue;
      item.progress = Math.min(def.target, (Number(item.progress) || 0) + delta);
      if (item.progress >= def.target) {
        item.completed = true;
        newlyCompleted.push({
          ...def,
          progress: item.progress,
          date: dc.date,
        });
      }
    }

    return newlyCompleted;
  }

  claim(state, challengeId, date = new Date()) {
    const dc = this.ensureToday(state, date);
    const item = dc.items.find((it) => it.id === challengeId);
    if (!item || !item.completed || item.claimed) return null;
    const def = this.getDefinition(item.id);
    if (!def) return null;
    item.claimed = true;
    return { ...def, date: dc.date };
  }

  getViews(state, date = new Date()) {
    const dc = this.ensureToday(state, date);
    return dc.items
      .map((item) => {
        const def = this.getDefinition(item.id);
        if (!def) return null;
        return {
          ...def,
          date: dc.date,
          progress: Math.min(def.target, Math.floor(Number(item.progress) || 0)),
          pct: Math.min(100, Math.round((Math.min(def.target, Number(item.progress) || 0) / Math.max(1, def.target)) * 100)),
          completed: !!item.completed,
          claimed: !!item.claimed,
        };
      })
      .filter(Boolean);
  }
}
