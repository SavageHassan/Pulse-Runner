// Evaluates all 15 medals × 3 tiers (Bronze, Silver, Gold) from real player stats.

import { MEDALS, MEDAL_TIER_KEYS } from './ProgressionConfig.js';

export class MedalManager {
  constructor(medals = MEDALS) {
    this.medals = medals;
  }

  _getMetricValue(state, medal, tierDef = null) {
    const stat = tierDef?.stat || medal.stat;
    if (stat === 'lastManProgress') {
      return state.runsOver2Min || 0;
    }
    return Math.max(0, Number(state[stat]) || 0);
  }

  // Evaluates every medal and tier; unlocks newly earned tiers and returns them.
  evaluateAll(state) {
    const newlyUnlocked = [];
    if (!state.medals || typeof state.medals !== 'object') state.medals = {};

    for (const medal of this.medals) {
      if (!state.medals[medal.id]) {
        state.medals[medal.id] = { bronze: false, silver: false, gold: false };
      }
      const record = state.medals[medal.id];

      for (const tierDef of medal.tiers) {
        if (record[tierDef.tier]) continue;
        const val = this._getMetricValue(state, medal, tierDef);
        if (val >= tierDef.target) {
          record[tierDef.tier] = true;
          newlyUnlocked.push({
            medalId: medal.id,
            title: medal.title,
            category: medal.category,
            tier: tierDef.tier,
            label: tierDef.label,
            value: val,
            target: tierDef.target,
          });
        }
      }
    }

    return newlyUnlocked;
  }

  getGoldCount(state) {
    let n = 0;
    for (const medal of this.medals) {
      if (state.medals?.[medal.id]?.gold) n++;
    }
    return n;
  }

  getUnlockedTierCount(state) {
    let n = 0;
    for (const medal of this.medals) {
      const rec = state.medals?.[medal.id];
      if (!rec) continue;
      for (const k of MEDAL_TIER_KEYS) {
        if (rec[k]) n++;
      }
    }
    return n;
  }

  getHighestTier(state, medalId) {
    const rec = state.medals?.[medalId];
    if (!rec) return 'locked';
    if (rec.gold) return 'gold';
    if (rec.silver) return 'silver';
    if (rec.bronze) return 'bronze';
    return 'locked';
  }

  getMedalViews(state, category = 'all') {
    const list = category === 'all'
      ? this.medals
      : this.medals.filter((m) => m.category === category);

    return list.map((medal) => {
      const rec = state.medals?.[medal.id] || { bronze: false, silver: false, gold: false };
      const highestTier = rec.gold ? 'gold' : rec.silver ? 'silver' : rec.bronze ? 'bronze' : 'locked';
      const nextTierDef = medal.tiers.find((t) => !rec[t.tier]) || null;
      const activeTierDef = nextTierDef || medal.tiers[medal.tiers.length - 1];
      const currentValue = this._getMetricValue(state, medal, activeTierDef);
      const targetValue = activeTierDef.target;
      const pct = nextTierDef
        ? Math.min(100, Math.round((currentValue / Math.max(1, targetValue)) * 100))
        : 100;

      const status = rec.gold ? 'completed' : highestTier !== 'locked' || currentValue > 0 ? 'in_progress' : 'locked';

      return {
        ...medal,
        unlocked: { ...rec },
        highestTier,
        status,
        nextTier: nextTierDef ? nextTierDef.tier : null,
        currentValue,
        targetValue,
        pct,
        tiersDetail: medal.tiers.map((t) => {
          const val = this._getMetricValue(state, medal, t);
          return {
            ...t,
            done: !!rec[t.tier],
            value: Math.min(val, t.target),
            rawValue: val,
            pct: Math.min(100, Math.round((val / Math.max(1, t.target)) * 100)),
          };
        }),
      };
    });
  }
}
