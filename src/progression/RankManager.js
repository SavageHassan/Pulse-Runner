// Maps total XP to the 8 player ranks and detects single or multiple rank-ups.

import { RANKS, RANKS_BY_ID } from './ProgressionConfig.js';

export class RankManager {
  constructor(ranks = RANKS) {
    this.ranks = [...ranks].sort((a, b) => a.minXp - b.minXp);
  }

  getRankById(rankId) {
    return RANKS_BY_ID[rankId] || this.ranks[0];
  }

  getRankForXP(totalXP) {
    const xp = Math.max(0, Math.floor(Number(totalXP) || 0));
    let current = this.ranks[0];
    for (const r of this.ranks) {
      if (xp >= r.minXp) current = r;
      else break;
    }
    return current;
  }

  getProgressSnapshot(totalXP) {
    const xp = Math.max(0, Math.floor(Number(totalXP) || 0));
    const current = this.getRankForXP(xp);
    const idx = this.ranks.findIndex((r) => r.id === current.id);
    const next = idx >= 0 && idx < this.ranks.length - 1 ? this.ranks[idx + 1] : null;

    if (!next) {
      return {
        current,
        next: null,
        totalXP: xp,
        spanStart: current.minXp,
        spanEnd: current.minXp,
        pct: 100,
        remainingXP: 0,
        isMaxRank: true,
        summaryLine: `${current.title.toUpperCase()} | ${xp.toLocaleString()} XP | MAX RANK`,
      };
    }

    const span = Math.max(1, next.minXp - current.minXp);
    const into = Math.max(0, xp - current.minXp);
    const pct = Math.min(100, Math.round((into / span) * 100));
    const remainingXP = Math.max(0, next.minXp - xp);

    return {
      current,
      next,
      totalXP: xp,
      spanStart: current.minXp,
      spanEnd: next.minXp,
      pct,
      remainingXP,
      isMaxRank: false,
      summaryLine: `${current.title.toUpperCase()} | ${xp.toLocaleString()} / ${next.minXp.toLocaleString()} XP | ${pct}% progress | ${remainingXP.toLocaleString()} XP to ${next.title}.`,
    };
  }

  // Updates state.currentRank and returns array of all newly crossed ranks in order.
  syncRank(state) {
    const prevRank = this.getRankById(state.currentRank);
    const newRank = this.getRankForXP(state.totalXP);
    const rankUps = [];

    if (newRank.order > prevRank.order) {
      for (const r of this.ranks) {
        if (r.order > prevRank.order && r.order <= newRank.order) {
          rankUps.push(r);
        }
      }
      state.currentRank = newRank.id;
    } else if (newRank.id !== state.currentRank) {
      state.currentRank = newRank.id;
    }

    return rankUps;
  }
}
