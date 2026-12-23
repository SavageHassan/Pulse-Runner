// Progression UI controller: renders the Home Rank Badge, the 3-tab Progression
// screen (Rank / Badges / Achievements), the Badge Detail Sheet, Daily Challenges,
// Trail & Frame cosmetic selectors, Post-Run Progression Summary, and the
// celebratory Rank-Up Overlay (supports multiple rank-ups in one run).

import { MEDAL_CATEGORIES, ACHIEVEMENT_CATEGORIES } from '../progression/ProgressionConfig.js';
import { renderRankEmblemSvg, renderMedalSvg, renderAchievementEmblemSvg } from './ProgressionArt.js';

const $ = (id) => document.getElementById(id);

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class ProgressionUI {
  constructor(bus) {
    this.bus = bus;
    this.manager = null;
    this.callbacks = {};
    this.activeTab = 'rank';
    this.medalFilter = 'all';
    this.achFilter = 'all';
    this._selectedMedalId = null;
    this._rankUpQueue = [];
    this._rankUpOpen = false;
    this._wired = false;
  }

  bind(manager, callbacks = {}) {
    this.manager = manager;
    this.callbacks = callbacks;
    this._wire();
  }

  _wire() {
    if (this._wired) return;
    this._wired = true;

    const tabs = document.querySelectorAll('#screen-progression [data-prog-tab]');
    tabs.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        this.bus.emit('sfx', 'ui');
        this.activeTab = btn.getAttribute('data-prog-tab') || 'rank';
        this.render();
      });
    });

    const detailClose = $('btn-medal-detail-close');
    if (detailClose) {
      detailClose.addEventListener('click', (e) => {
        e.preventDefault();
        this.bus.emit('sfx', 'uiBack');
        this.closeMedalDetail();
      });
    }

    const detailBackdrop = $('prog-medal-detail');
    if (detailBackdrop) {
      detailBackdrop.addEventListener('click', (e) => {
        if (e.target === detailBackdrop) this.closeMedalDetail();
      });
    }

    const rankContinue = $('btn-rankup-continue');
    if (rankContinue) {
      rankContinue.addEventListener('click', (e) => {
        e.preventDefault();
        this.bus.emit('sfx', 'ui');
        this._advanceRankUpQueue();
      });
    }
  }

  updateHomeBadge(snap) {
    const btn = $('btn-progression');
    if (!btn || !snap) return;
    const { rankProgress, equippedFrame } = snap;
    const emblemEl = $('home-prog-emblem');
    const titleEl = $('home-prog-title');
    const barEl = $('home-prog-bar');
    const xpEl = $('home-prog-xp');

    btn.style.setProperty('--rank-accent', rankProgress.current.accent || '#f5b935');
    if (emblemEl) emblemEl.innerHTML = renderRankEmblemSvg(rankProgress.current.id, 38, { frameId: equippedFrame });
    if (titleEl) titleEl.textContent = rankProgress.current.title.toUpperCase();
    if (barEl) barEl.style.width = `${rankProgress.pct}%`;
    if (xpEl) xpEl.textContent = rankProgress.isMaxRank
      ? `${rankProgress.totalXP.toLocaleString()} XP`
      : `${rankProgress.totalXP.toLocaleString()} / ${rankProgress.spanEnd.toLocaleString()}`;
    const badgeDot = $('badges-dot');
    if (badgeDot) badgeDot.hidden = !snap.medalStats.claimable;
  }

  render() {
    if (!this.manager) return;
    const snap = this.manager.getSnapshot();

    // Update tab button states
    document.querySelectorAll('#screen-progression [data-prog-tab]').forEach((btn) => {
      const isAct = btn.getAttribute('data-prog-tab') === this.activeTab;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });

    // Update header summary counters
    const medalCountEl = $('prog-hdr-medals');
    if (medalCountEl) medalCountEl.textContent = `${snap.medalStats.unlockedTiers}/${snap.medalStats.totalTiers}`;
    const achCountEl = $('prog-hdr-achs');
    if (achCountEl) achCountEl.textContent = `${snap.achievementStats.completed}/${snap.achievementStats.total}`;

    const rankPane = $('prog-pane-rank');
    const medalsPane = $('prog-pane-medals');
    const achsPane = $('prog-pane-achievements');
    if (rankPane) rankPane.hidden = this.activeTab !== 'rank';
    if (medalsPane) medalsPane.hidden = this.activeTab !== 'medals';
    if (achsPane) achsPane.hidden = this.activeTab !== 'achievements';

    if (this.activeTab === 'rank') this._renderRankTab(snap);
    else if (this.activeTab === 'medals') this._renderMedalsTab(snap);
    else this._renderAchievementsTab(snap);
  }

  _closestHtml(snap) {
    return `<div class="prog-closest">${snap.closest.map((m) => ({ ...m, next: m.tiersDetail.find((t) => !t.done) })).map((m) => `
      <button type="button" class="prog-closest-row" data-open-medal="${esc(m.id)}">
        ${renderMedalSvg(m.id, m.next.tier, 40)}
        <span><b>${esc(m.title)} <em>${esc(m.next.tier)}</em></b><small>${esc(m.next.label)}</small>
          <span class="prog-bar"><i style="width:${m.pct}%"></i></span></span>
        <span class="prog-ach-status">${m.currentValue.toLocaleString()} / ${m.targetValue.toLocaleString()}</span>
      </button>`).join('')}</div>`;
  }

  _wireMedals(host) {
    host.querySelectorAll('[data-open-medal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.bus.emit('sfx', 'ui');
        this.openMedalDetail(btn.getAttribute('data-open-medal'));
      });
    });
  }

  /** Daily XP challenges, shown with the other missions. */
  renderChallenges() {
    const host = $('goal-challenges');
    if (!host || !this.manager) return;
    const { dailyChallenges } = this.manager.getSnapshot();
    const dailyHtml = (dailyChallenges || []).map((ch) => {
      const action = ch.claimed
        ? `<span class="prog-daily-status is-claimed">Claimed</span>`
        : ch.completed
          ? `<button class="prog-claim-btn" type="button" data-claim-daily="${esc(ch.id)}">Claim +${ch.xpReward} XP</button>`
          : `<span class="prog-daily-status">${ch.progress.toLocaleString()} / ${ch.target.toLocaleString()} ${esc(ch.unit)}</span>`;
      return `
        <div class="prog-daily-card${ch.completed ? ' is-done' : ''}${ch.claimed ? ' is-claimed' : ''}">
          <div class="prog-daily-head">
            <div>
              <b>${esc(ch.title)}</b>
              <small>${esc(ch.description)}</small>
            </div>
            <span class="prog-xp-tag">+${ch.xpReward} XP</span>
          </div>
          <div class="prog-bar-row">
            <div class="prog-bar"><i style="width:${ch.pct}%"></i></div>
            ${action}
          </div>
        </div>
      `;
    }).join('');

    host.innerHTML = dailyHtml;
    host.querySelectorAll('[data-claim-daily]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-claim-daily');
        this.callbacks.onClaimDaily?.(id);
        this.renderChallenges();
      });
    });
  }

  _renderRankTab(snap) {
    const host = $('prog-pane-rank');
    if (!host) return;
    const { rankProgress, allRanks, trails, frames, equippedFrame } = snap;
    const cur = rankProgress.current;
    const next = rankProgress.next;

    const frameCls = equippedFrame && equippedFrame !== 'default' ? ` is-${equippedFrame}` : '';

    const trailHtml = trails.map((tr) => `
      <button type="button" class="prog-cos-chip${tr.equipped ? ' is-equipped' : ''}${!tr.unlocked ? ' is-locked' : ''}" data-equip-trail="${esc(tr.id)}" ${tr.unlocked ? '' : 'disabled'}>
        <span class="prog-cos-swatch" style="${tr.color ? `background:${tr.color};box-shadow:0 0 10px ${tr.color}` : 'background:#475569'}"></span>
        <span class="prog-cos-meta"><b>${esc(tr.title)}</b><small>${tr.equipped ? 'Equipped' : tr.unlocked ? 'Tap to equip' : esc(tr.description)}</small></span>
      </button>
    `).join('');

    const frameHtml = frames.map((fr) => `
      <button type="button" class="prog-cos-chip${fr.equipped ? ' is-equipped' : ''}${!fr.unlocked ? ' is-locked' : ''}" data-equip-frame="${esc(fr.id)}" ${fr.unlocked ? '' : 'disabled'}>
        <span class="prog-frame-swatch is-${esc(fr.id)}"></span>
        <span class="prog-cos-meta"><b>${esc(fr.title)}</b><small>${fr.equipped ? 'Equipped' : fr.unlocked ? 'Tap to equip' : esc(fr.description)}</small></span>
      </button>
    `).join('');

    const ladderHtml = allRanks.map((r) => `
      <div class="prog-ladder-row${r.current ? ' is-current' : ''}${r.unlocked ? ' is-unlocked' : ' is-locked'}" style="--rank-accent:${esc(r.accent)}">
        <div class="prog-ladder-emblem">${renderRankEmblemSvg(r.id, 46, { frameId: r.current ? equippedFrame : 'default' })}</div>
        <div class="prog-ladder-info">
          <div class="prog-ladder-title">
            <b>${r.order}. ${esc(r.title)}</b>
            <span class="prog-ladder-xp">${r.minXp.toLocaleString()} XP</span>
          </div>
          <small>${esc(r.rewardSummary)}</small>
        </div>
        <span class="prog-ladder-state">${r.current ? 'Current' : r.unlocked ? 'Reached' : 'Locked'}</span>
      </div>
    `).join('');

    host.innerHTML = `
      <div class="prog-rank-hero${frameCls}" style="--rank-accent:${esc(cur.accent)}">
        <div class="prog-rank-emblem-wrap">
          ${renderRankEmblemSvg(cur.id, 98, { frameId: equippedFrame })}
        </div>
        <div class="prog-rank-details">
          <div class="prog-rank-kicker">Rank ${cur.order} of ${allRanks.length}</div>
          <h3 class="prog-rank-name">${esc(cur.title)}</h3>
          <p class="prog-rank-desc">${esc(cur.description)}</p>
          <div class="prog-bar prog-bar-lg"><i style="width:${rankProgress.pct}%;background:linear-gradient(90deg, ${esc(cur.palette[1])}, ${esc(cur.palette[0])})"></i></div>
          <div class="prog-rank-stats">${esc(rankProgress.summaryLine)}</div>
          ${next ? `<div class="prog-next-reward">Next unlock: <b>${esc(next.title)}</b> (${esc(next.rewardSummary)})</div>` : `<div class="prog-next-reward">All 8 ranks conquered. You rule the streets of Lahore!</div>`}
        </div>
      </div>

      <div class="prog-section">
        <div class="prog-sec-head">
          <h4>Closest badges</h4>
          <small>Each one pays coins and XP</small>
        </div>
        ${this._closestHtml(snap)}
      </div>

      <div class="prog-section">
        <div class="prog-sec-head">
          <h4>Unlocked Trails &amp; Profile Frames</h4>
          <small>Cosmetic rewards from rank advancement</small>
        </div>
        <div class="prog-sub-label">Running Trail</div>
        <div class="prog-cos-grid">${trailHtml}</div>
        <div class="prog-sub-label">Profile Frame</div>
        <div class="prog-cos-grid">${frameHtml}</div>
      </div>

      <div class="prog-section">
        <div class="prog-sec-head">
          <h4>Rank Ladder</h4>
          <small>Rookie to King of Lahore</small>
        </div>
        <div class="prog-ladder">${ladderHtml}</div>
      </div>
    `;

    this._wireMedals(host);
    host.querySelectorAll('[data-equip-trail]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-equip-trail');
        if (this.callbacks.onEquipTrail?.(id)) this.render();
      });
    });
    host.querySelectorAll('[data-equip-frame]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-equip-frame');
        if (this.callbacks.onEquipFrame?.(id)) this.render();
      });
    });
  }

  _renderMedalsTab(snap) {
    const host = $('prog-pane-medals');
    if (!host) return;
    const filtered = this.medalFilter === 'all'
      ? snap.medals
      : snap.medals.filter((m) => m.category === this.medalFilter);

    const worn = snap.medals.find((m) => m.worn);
    const filterHtml = MEDAL_CATEGORIES.map((c) => `
      <button type="button" class="prog-filter-btn${this.medalFilter === c.id ? ' is-active' : ''}" data-medal-filter="${esc(c.id)}">${esc(c.label)}</button>
    `).join('');

    const cardsHtml = filtered.map((m) => {
      const tierLabel = m.highestTier === 'locked' ? 'Locked' : m.highestTier.charAt(0).toUpperCase() + m.highestTier.slice(1);
      const pips = ['bronze', 'silver', 'gold'].map((t) =>
        `<span class="prog-tier-pip pip-${t}${m.unlocked[t] ? ' is-on' : ''}" title="${t}"></span>`
      ).join('');
      return `
        <button type="button" class="prog-medal-card state-${esc(m.status)} tier-${esc(m.highestTier)}" data-open-medal="${esc(m.id)}">
          ${m.claimable ? '<span class="prog-medal-flag">Claim</span>' : m.worn ? '<span class="prog-medal-flag is-worn">Worn</span>' : ''}
          <div class="prog-medal-art">${renderMedalSvg(m.id, m.highestTier, 72)}</div>
          <b class="prog-medal-title">${esc(m.title)}</b>
          <span class="prog-medal-cat">${esc(m.category)}</span>
          <div class="prog-tier-pips">${pips}</div>
          <span class="prog-tier-label">${esc(tierLabel)}</span>
          <div class="prog-bar"><i style="width:${m.pct}%"></i></div>
          <small class="prog-medal-num">${m.currentValue.toLocaleString()} / ${m.targetValue.toLocaleString()} ${esc(m.unit)}</small>
        </button>
      `;
    }).join('');

    host.innerHTML = `
      <div class="prog-badge-bar">
        <div>${worn ? `Wearing <b>${esc(worn.title)}</b><small>${esc(worn.perk.text)}</small>` : '<b>No badge worn</b><small>Earn a badge, open it and wear it for a small bonus.</small>'}</div>
        ${snap.medalStats.claimable ? `<button type="button" class="prog-claim-btn" data-claim-badges>Claim all ${snap.medalStats.claimable.toLocaleString()} coins</button>` : ''}
      </div>
      <div class="prog-filters">${filterHtml}</div>
      <div class="prog-medal-grid">${cardsHtml}</div>
    `;

    host.querySelectorAll('[data-medal-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.bus.emit('sfx', 'ui');
        this.medalFilter = btn.getAttribute('data-medal-filter') || 'all';
        this.render();
      });
    });

    this._wireMedals(host);
    host.querySelector('[data-claim-badges]')?.addEventListener('click', () => {
      this.callbacks.onClaimBadges?.(null);
      this.render();
    });
  }

  openMedalDetail(medalId) {
    if (!this.manager) return;
    const snap = this.manager.getSnapshot();
    const medal = snap.medals.find((m) => m.id === medalId);
    const modal = $('prog-medal-detail');
    const body = $('prog-medal-detail-body');
    if (!medal || !modal || !body) return;

    this._selectedMedalId = medalId;
    const tiersHtml = medal.tiersDetail.map((t) => `
      <div class="prog-detail-tier tier-${esc(t.tier)}${t.done ? ' is-done' : ''}">
        <div class="prog-detail-tier-art">${renderMedalSvg(medal.id, t.done ? t.tier : 'locked', 52)}</div>
        <div class="prog-detail-tier-info">
          <div class="prog-detail-tier-head">
            <b>${esc(t.tier.toUpperCase())}</b>
            <span>${t.claimed ? 'Collected' : t.done ? `${t.coins} coins ready` : `${t.value.toLocaleString()} / ${t.target.toLocaleString()}`}</span>
          </div>
          <small>${esc(t.label)}</small>
          <small class="prog-perk">${t.coins} coins + 50 XP. Worn: ${esc(t.perk.text)}</small>
          <div class="prog-bar"><i style="width:${t.pct}%"></i></div>
        </div>
      </div>
    `).join('');

    body.innerHTML = `
      <div class="prog-detail-hero">
        ${renderMedalSvg(medal.id, medal.highestTier, 108)}
        <div>
          <span class="prog-detail-cat">${esc(medal.category)}</span>
          <h3>${esc(medal.title)}</h3>
          <p>${esc(medal.description)}</p>
        </div>
      </div>
      <div class="prog-detail-tiers">${tiersHtml}</div>
      <div class="prog-detail-actions">
        ${medal.claimable ? `<button type="button" class="btn btn-primary" data-badge-claim>Claim ${medal.claimable.toLocaleString()} coins</button>` : ''}
        ${medal.perk ? `<button type="button" class="btn" data-badge-wear>${medal.worn ? 'Take off' : 'Wear this badge'}</button>` : ''}
      </div>
    `;
    const act = (sel, fn) => body.querySelector(sel)?.addEventListener('click', () => { fn?.(medalId); this.render(); this.openMedalDetail(medalId); });
    act('[data-badge-claim]', this.callbacks.onClaimBadges);
    act('[data-badge-wear]', this.callbacks.onWearBadge);
    modal.hidden = false;
  }

  closeMedalDetail() {
    const modal = $('prog-medal-detail');
    if (modal) modal.hidden = true;
    this._selectedMedalId = null;
  }

  _renderAchievementsTab(snap) {
    const host = $('prog-pane-achievements');
    if (!host) return;
    const filtered = this.achFilter === 'all'
      ? snap.achievements
      : snap.achievements.filter((a) => a.category === this.achFilter);

    const filterHtml = ACHIEVEMENT_CATEGORIES.map((c) => `
      <button type="button" class="prog-filter-btn${this.achFilter === c.id ? ' is-active' : ''}" data-ach-filter="${esc(c.id)}">${esc(c.label)}</button>
    `).join('');

    const cardsHtml = filtered.map((a) => `
      <div class="prog-ach-card${a.completed ? ' is-done' : ''}${a.category === 'lahore' ? ' is-lahore' : ''}">
        <div class="prog-ach-icon">${renderAchievementEmblemSvg(a.category, a.completed, 40)}</div>
        <div class="prog-ach-body">
          <div class="prog-ach-head">
            <b>${esc(a.title)}</b>
            <span class="prog-xp-tag">+${a.xpReward} XP</span>
          </div>
          <small>${esc(a.description)}</small>
          <div class="prog-bar-row">
            <div class="prog-bar"><i style="width:${a.pct}%"></i></div>
            <span class="prog-ach-status">${a.completed ? 'Completed' : `${a.value.toLocaleString()} / ${a.target.toLocaleString()}`}</span>
          </div>
        </div>
      </div>
    `).join('');

    const lahoreNote = (this.achFilter === 'all' || this.achFilter === 'lahore')
      ? `<p class="prog-note">Tip: Start a run directly from Minar-e-Pakistan, Badshahi Mosque, or Anarkali using the Lahore City Map on the home screen to progress landmark challenges.</p>`
      : '';

    host.innerHTML = `
      <div class="prog-filters">${filterHtml}</div>
      ${lahoreNote}
      <div class="prog-ach-list">${cardsHtml}</div>
    `;

    host.querySelectorAll('[data-ach-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.bus.emit('sfx', 'ui');
        this.achFilter = btn.getAttribute('data-ach-filter') || 'all';
        this.render();
      });
    });
  }

  // ---------- Post-Run Progression Summary (hides empty sections) ----------

  renderPostRunSummary(summary, snap) {
    const container = $('res-progression-summary');
    if (!container) return;
    if (!summary || !snap) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }

    const { xpBreakdown, newMedals, newAchievements, newRewards, rankProgress, distance, coins } = summary;
    const parts = [];
    if (xpBreakdown.distanceXP > 0) parts.push(`Distance +${xpBreakdown.distanceXP}`);
    if (xpBreakdown.coinXP > 0) parts.push(`Coins +${xpBreakdown.coinXP}`);
    if (xpBreakdown.medalXP > 0) parts.push(`Badges +${xpBreakdown.medalXP}`);
    if (xpBreakdown.achievementXP > 0) parts.push(`Achievements +${xpBreakdown.achievementXP}`);
    if (xpBreakdown.recordXP > 0) parts.push(`Record +${xpBreakdown.recordXP}`);
    if (xpBreakdown.missionXP > 0) parts.push(`Mission +${xpBreakdown.missionXP}`);

    const medalsHtml = (newMedals && newMedals.length > 0) ? `
      <div class="res-prog-sub">
        <span class="res-prog-lbl">New Badges</span>
        <div class="res-prog-medals">
          ${newMedals.map((m) => `
            <div class="res-prog-medal-chip">
              ${renderMedalSvg(m.medalId, m.tier, 36)}
              <div><b>${esc(m.title)}</b><small>${esc(m.tier.toUpperCase())}</small></div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : '';

    const achHtml = (newAchievements && newAchievements.length > 0) ? `
      <div class="res-prog-sub">
        <span class="res-prog-lbl">Achievements Completed</span>
        <div class="res-prog-tags">
          ${newAchievements.map((a) => `<span class="res-prog-tag">${esc(a.title)} (+${a.xpReward} XP)</span>`).join('')}
        </div>
      </div>
    ` : '';

    const rewardsHtml = (newRewards && newRewards.length > 0) ? `
      <div class="res-prog-sub">
        <span class="res-prog-lbl">New Rewards Unlocked</span>
        <div class="res-prog-tags">
          ${newRewards.map((r) => `<span class="res-prog-tag is-reward">${esc(r.title)}</span>`).join('')}
        </div>
      </div>
    ` : '';

    container.hidden = false;
    container.innerHTML = `
      <div class="res-prog-head">
        <div class="res-prog-rank">
          ${renderRankEmblemSvg(rankProgress.current.id, 48, { frameId: snap.equippedFrame })}
          <div>
            <b>${esc(rankProgress.current.title)}</b>
            <small>${Math.floor(distance).toLocaleString()}m · ${Math.floor(coins).toLocaleString()} coins</small>
          </div>
        </div>
        <div class="res-prog-xp">+${xpBreakdown.total.toLocaleString()} XP</div>
      </div>
      <div class="prog-bar"><i style="width:${rankProgress.pct}%;background:linear-gradient(90deg, ${esc(rankProgress.current.palette[1])}, ${esc(rankProgress.current.palette[0])})"></i></div>
      <div class="res-prog-meta">${esc(rankProgress.summaryLine)}</div>
      ${parts.length ? `<div class="res-prog-breakdown">${parts.map((p) => `<span>${esc(p)}</span>`).join('')}</div>` : ''}
      ${medalsHtml}
      ${achHtml}
      ${rewardsHtml}
      <div class="res-prog-sub">
        <span class="res-prog-lbl">Closest badges</span>
        ${this._closestHtml(snap)}
      </div>
    `;
    container.querySelectorAll('[data-open-medal]').forEach((b) => b.addEventListener('click', () => $('btn-res-prog')?.click()));
  }

  // ---------- Rank-Up Celebratory Overlay (supports multiple rank-ups!) ----------

  showRankUps(rankUps, rankProgress, snap) {
    if (!Array.isArray(rankUps) || rankUps.length === 0) return;
    this._rankUpQueue.push(...rankUps.map((r) => ({ rank: r, snap })));
    if (!this._rankUpOpen) this._showNextRankUp();
  }

  _showNextRankUp() {
    const item = this._rankUpQueue.shift();
    const overlay = $('rankup-overlay');
    if (!item || !overlay) {
      this._rankUpOpen = false;
      if (overlay) overlay.hidden = true;
      return;
    }

    this._rankUpOpen = true;
    const { rank, snap } = item;
    overlay.style.setProperty('--rank-accent', rank.accent || '#ffd147');
    overlay.classList.toggle('is-royal', rank.id === 'king_of_lahore');

    const emblemEl = $('rankup-emblem');
    if (emblemEl) emblemEl.innerHTML = renderRankEmblemSvg(rank.id, 138, { frameId: snap?.equippedFrame || 'default' });
    const titleEl = $('rankup-title');
    if (titleEl) titleEl.textContent = rank.title;
    const descEl = $('rankup-desc');
    if (descEl) descEl.textContent = rank.description;
    const rewEl = $('rankup-reward');
    if (rewEl) rewEl.textContent = rank.rewardSummary || '';

    const card = overlay.querySelector('.rankup-card');
    if (card) {
      card.classList.remove('is-reveal');
      void card.offsetWidth;
      card.classList.add('is-reveal');
    }
    overlay.hidden = false;
    this.bus.emit('sfx', 'rankUp');
  }

  _advanceRankUpQueue() {
    if (this._rankUpQueue.length > 0) {
      this._showNextRankUp();
    } else {
      const overlay = $('rankup-overlay');
      if (overlay) overlay.hidden = true;
      this._rankUpOpen = false;
    }
  }
}
