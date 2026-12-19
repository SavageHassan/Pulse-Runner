// Evaluates all 33 achievements (26 core + 7 Lahore-themed) from real event data.

import { ACHIEVEMENTS } from './ProgressionConfig.js';

const LAHORE_SUB_IDS = [
  'lahore_explorer',
  'minar_master',
  'badshahi_legend',
  'anarkali_hustler',
  'food_street_runner',
  'lahore_da_sher',
];

export class AchievementManager {
  constructor(achievements = ACHIEVEMENTS) {
    this.achievements = achievements;
  }

  _metricValue(state, metric, goldMedalsCount = 0) {
    switch (metric) {
      case 'specialTypesCount':
        return Array.isArray(state.specialTypesCollected) ? state.specialTypesCollected.length : 0;
      case 'daysPlayedCount':
        return Array.isArray(state.daysPlayed) ? state.daysPlayed.length : 0;
      case 'visitedWalledCity':
        return state.lahore?.visitedWalledCity ? 1 : 0;
      case 'visitedMinar':
        return state.lahore?.visitedMinar ? 1 : 0;
      case 'badshahiBestDistance':
        return state.lahore?.badshahiBestDistance || 0;
      case 'anarkaliCoins':
        return state.lahore?.anarkaliCoins || 0;
      case 'foodStreetBestSec':
        return state.lahore?.foodStreetBestSec || 0;
      case 'goldMedalsCount':
        return goldMedalsCount;
      case 'lahoreChallengesCompleted': {
        let count = 0;
        for (const id of LAHORE_SUB_IDS) {
          if (state.achievements?.[id]?.completed) count++;
        }
        return count;
      }
      case 'otherAchievementsCount': {
        let count = 0;
        for (const a of this.achievements) {
          if (a.id === 'perfectionist') continue;
          if (state.achievements?.[a.id]?.completed) count++;
        }
        return count;
      }
      default:
        return Math.max(0, Number(state[metric]) || 0);
    }
  }

  // Two-pass evaluation so dependent achievements (City Conqueror, Perfectionist)
  // see newly completed prerequisites inside the same call without double-counting.
  evaluateAll(state, goldMedalsCount = 0) {
    const newlyCompleted = [];
    if (!state.achievements || typeof state.achievements !== 'object') state.achievements = {};

    const pass = () => {
      let changed = false;
      for (const ach of this.achievements) {
        if (!state.achievements[ach.id]) {
          state.achievements[ach.id] = { completed: false, claimed: false, completedAt: null };
        }
        const rec = state.achievements[ach.id];
        if (rec.completed) continue;

        const val = this._metricValue(state, ach.metric, goldMedalsCount);
        if (val >= ach.target) {
          rec.completed = true;
          rec.completedAt = Date.now();
          newlyCompleted.push({
            id: ach.id,
            title: ach.title,
            category: ach.category,
            description: ach.description,
            xpReward: ach.xpReward,
          });
          changed = true;
        }
      }
      return changed;
    };

    // Run up to 3 passes to settle City Conqueror -> Perfectionist chains
    for (let i = 0; i < 3; i++) {
      if (!pass()) break;
    }

    return newlyCompleted;
  }

  getAchievementViews(state, category = 'all', goldMedalsCount = 0) {
    const list = category === 'all'
      ? this.achievements
      : this.achievements.filter((a) => a.category === category);

    return list.map((ach) => {
      const rec = state.achievements?.[ach.id] || { completed: false, claimed: false, completedAt: null };
      const raw = this._metricValue(state, ach.metric, goldMedalsCount);
      const value = rec.completed ? ach.target : Math.min(raw, ach.target);
      const pct = Math.min(100, Math.round((value / Math.max(1, ach.target)) * 100));
      return {
        ...ach,
        value,
        rawValue: raw,
        pct,
        completed: !!rec.completed,
        claimed: !!rec.claimed,
        completedAt: rec.completedAt,
      };
    });
  }

  getSummary(state) {
    let completed = 0;
    let claimed = 0;
    for (const ach of this.achievements) {
      const rec = state.achievements?.[ach.id];
      if (rec?.completed) completed++;
      if (rec?.claimed) claimed++;
    }
    return { total: this.achievements.length, completed, claimed };
  }
}
