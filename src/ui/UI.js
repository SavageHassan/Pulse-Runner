import { computeTotalXp, getMedalProgress, getBadgeStatuses, medalShieldSvg } from '../game/Medals.js';
import { t, applyStaticStrings } from './i18n.js';
import { COSMETICS, cosmeticById, characterMeta, unlockProgress } from '../game/Cosmetics.js';
import { POWERUPS, POWERUP_IDS } from '../game/Powerups.js';
import { dayKey } from '../game/Goals.js';
import { ART_ASSETS } from '../world/ArtAssets.js';
import { MENU_ART } from '../world/MenuArt.js';
import { STORY_PANELS } from '../world/StoryArt.js';
import { LAHORE_NODES, LAHORE_NODE_LIST, renderLahoreMiniMap, renderFullLahoreMap } from '../world/LahoreMap.js';
import { getCachedPortrait, generateCosmeticPortraits, renderCharacterPortrait } from '../world/PortraitStudio.js';
import { svgIcon } from './Icons.js';
import { ProgressionUI } from './ProgressionUI.js';

const $ = (id) => document.getElementById(id);

/**
 * Screen and HUD controller. Pure DOM: large touch targets, safe-area padding
 * and real text nodes, so the OS text size and screen-reader settings apply.
 * The HUD never draws over the lanes — it stays inside the top band.
 */
export class UI {
  constructor(bus) {
    this.bus = bus;
    this.screens = {
      home: $('screen-home'), tutorial: $('screen-tutorial'), pause: $('screen-pause'),
      results: $('screen-results'), settings: $('screen-settings'),
      cosmetics: $('screen-cosmetics'), goals: $('screen-goals'), story: $('screen-story'), map: $('screen-map'), cutscene: $('screen-cutscene'), shop: $('screen-shop'), daily: $('screen-daily'),
      progression: $('screen-progression')
    };
    this.progressionUI = new ProgressionUI(bus);
    this.hud = $('hud');
    this.el = {
      distance: $('hud-distance'), score: $('hud-score'), best: $('hud-best'), mult: $('hud-mult'),
      caps: $('hud-caps'), beat: $('hud-beat'), ghost: $('hud-ghost'), ghostText: $('hud-ghost-text'),
      toasts: $('toasts'), fork: $('fork-prompt'), fps: $('fps'),
      surgeRail: $('surge-rail'), surgeFill: $('surge-fill'), surgeGap: $('surge-gap'),
      surgeEdge: $('surge-edge'), puRow: $('pu-row'),
      dashBtn: $('btn-dash'), dashCount: $('dash-count'), dashRing: $('dash-ring'),
      homeCoins: $('home-coins'), homeBest: $('home-best'), homeFar: $('home-far'), homeRuns: $('home-runs'), homeNotice: $('home-notice'), rush: $('hud-rush')
    };
    this.current = 'home';
    this.settingsReturn = 'home';
    applyStaticStrings();
    this._wire();
  }

  _wire() {
    const click = (id, fn) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('click', (e) => { e.preventDefault(); this.bus.emit('sfx', 'ui'); fn(); });
    };
    click('btn-play', () => this.bus.emit('ui:play'));
    click('btn-story', () => this.show('story'));
    click('btn-home-heist', () => this.show('story'));
    click('btn-map', () => { if (window.__game?._openCityMap) window.__game._openCityMap(); else this.bus.emit('ui:map'); });
    click('btn-story-back', () => this.show('home'));
    click('btn-story-cutscene', () => this.playCutscene(() => this.show('home')));
    click('btn-story-run', () => this.bus.emit('ui:play'));
    click('btn-tutorial', () => this.bus.emit('ui:tutorial'));
    click('btn-tut-start', () => this.bus.emit('ui:tutorialDone'));
    click('btn-pause', () => this.bus.emit('ui:pause'));
    // The Dash control is deliberately not routed through the generic click
    // helper: it must fire on pointerdown for the same responsiveness as a
    // swipe, and it must not play the UI click sound over the dash sound.
    const dash = $('btn-dash');
    if (dash) {
      const fire = (e) => { e.preventDefault(); e.stopPropagation(); this.bus.emit('ui:dash'); };
      dash.addEventListener('pointerdown', fire);
      dash.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
    }
    click('btn-resume', () => this.bus.emit('ui:resume'));
    click('btn-pause-restart', () => this.bus.emit('ui:play'));
    click('btn-revive', () => this.bus.emit('ui:revive'));
    click('btn-shop', () => { this.shopReturn = 'home'; this.bus.emit('ui:openShop'); this.show('shop'); });
    click('btn-shop-back', () => {
      const ret = this.shopReturn || 'home';
      this.shopReturn = 'home';
      if (ret === 'results' && this._lastResults) this._refreshReviveBtn(this._lastProfile);
      this.show(ret);
    });
    click('btn-daily', () => { this.bus.emit('ui:openDaily'); this.show('daily'); });
    click('btn-daily-back', () => this.show('home'));
    click('btn-daily-claim', () => this.bus.emit('ui:claimDaily'));
    click('btn-tap-stage', () => this.bus.emit('ui:play'));
    click('btn-top-revives', () => { this.shopReturn = 'home'; this.bus.emit('ui:openShop'); this.show('shop'); });
    click('btn-top-coins', () => { this.shopReturn = 'home'; this.bus.emit('ui:openShop'); this.show('shop'); });
    click('btn-top-missions', () => this.show('goals'));
    click('btn-daily-nav', () => { this.bus.emit('ui:openDaily'); this.show('daily'); });
    click('btn-districts', () => this.show('story'));
    // Inject Nano Banana transparent 3D graffiti logo & 4 illustrated bottom nav tiles!
    const setImg = (id, src) => { const el = $(id); if (el && src) el.src = src; };
    setImg('nb-logo-img', MENU_ART.logo);
    setImg('nb-nav-missions', MENU_ART.missions);
    setImg('nb-nav-runners', MENU_ART.runners);
    setImg('nb-nav-shop', MENU_ART.shop);
    setImg('nb-nav-rewards', MENU_ART.rewards);
    click('btn-quit', () => this.bus.emit('ui:quit'));
    click('btn-retry', () => this.bus.emit('ui:play'));
    click('btn-home', () => this.bus.emit('ui:home'));
    click('btn-res-shop', () => { this.shopReturn = 'results'; this.bus.emit('ui:openShop'); this.show('shop'); });
    click('btn-res-runners', () => { this.cosReturn = 'results'; this.show('cosmetics'); });
    click('btn-progression', () => { this.progReturn = 'home'; this.progressionUI.render(); this.show('progression'); });
    click('btn-res-prog', () => { this.progReturn = 'results'; this.progressionUI.render(); this.show('progression'); });
    click('btn-prog-back', () => {
      const ret = this.progReturn || 'home';
      this.progReturn = 'home';
      this.show(ret);
    });
    click('btn-goals', () => this.show('goals'));
    click('btn-goals-back', () => this.show('home'));
    click('btn-cosmetics', () => { this.cosReturn = 'home'; this.show('cosmetics'); });
    click('btn-cos-back', () => {
      const ret = this.cosReturn || 'home';
      this.cosReturn = 'home';
      if (ret === 'results' && this._lastResults) this._refreshResultsTeaser(this._lastProfile);
      this.show(ret);
    });
    click('btn-settings', () => { this.settingsReturn = this.current; this.show('settings'); });
    click('btn-pause-settings', () => { this.settingsReturn = 'pause'; this.show('settings'); });
    click('btn-settings-back', () => this.show(this.settingsReturn || 'home'));
    click('btn-clear-ghost', () => this.bus.emit('ui:clearGhost'));
    click('btn-wipe', () => {
      if (this._wipeArmed) { this.bus.emit('ui:wipe'); this._wipeArmed = false; $('btn-wipe').textContent = t('set.wipe'); }
      else { this._wipeArmed = true; $('btn-wipe').textContent = 'Tap again to confirm'; setTimeout(() => { this._wipeArmed = false; $('btn-wipe').textContent = t('set.wipe'); }, 4000); }
    });
  }

  // ------------------------------------------------------------- screens ---
  show(name) {
    if (name !== 'results' && this._resAnimId) {
      cancelAnimationFrame(this._resAnimId);
      this._resAnimId = 0;
    }
    for (const [k, el] of Object.entries(this.screens)) if (el) el.hidden = k !== name;
    this.hud.hidden = name !== null;
    this.current = name;
    if (name !== null) this.setForkPrompt(false);
    if (name === 'cosmetics') {
      generateCosmeticPortraits((id, url) => this._applyPortrait(id, url));
    }
    this.bus.emit('ui:screen', name);
  }
  showGame() {
    if (this._resAnimId) {
      cancelAnimationFrame(this._resAnimId);
      this._resAnimId = 0;
    }
    for (const el of Object.values(this.screens)) if (el) el.hidden = true;
    this.hud.hidden = false;
    if (!document.getElementById('lahore-minimap')?.innerHTML) this.updateMiniMap('junction', new Set(['junction']));
    this.current = null;
    this.bus.emit('ui:screen', null);
  }

  // ----------------------------------------------------------------- HUD ---
  setHud({ distance, score, best, capsules, mult, beat }) {
    if (distance != null) this.el.distance.innerHTML = `${Math.floor(distance)}<small>m</small>`;
    if (score != null) this.el.score.textContent = Math.floor(score).toLocaleString();
    if (best != null) this.el.best.textContent = best > 0 ? `BEST ${Math.floor(best).toLocaleString()}` : '';
    if (mult != null && this.el.mult) {
      const m = Math.max(1, Math.round(mult));
      this.el.mult.textContent = `×${m}`;
      this.el.mult.classList.toggle('hot', m > 1);
    }
    if (capsules != null) this.el.caps.textContent = capsules;
    if (beat) this.el.beat.textContent = beat.toUpperCase();
  }
  setGhostStatus(deltaMetres) {
    if (deltaMetres == null) { this.el.ghost.hidden = true; return; }
    this.el.ghost.hidden = false;
    const ahead = deltaMetres >= 0;
    this.el.ghostText.textContent = `${ahead ? '+' : ''}${deltaMetres.toFixed(0)} m`;
    this.el.ghost.style.color = ahead ? 'var(--seaglass)' : '#ffd0c6';
  }
  setSurge() {}

  setForkPrompt(dist, leftName, rightName, isThreeWay = false) {
    const el = this.el.fork;
    if (!el) return;
    if (dist == null || dist === false || dist > 44 || dist < 0) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<span class="fork-sign">${svgIcon('turnLeft', 14)} ${leftName || 'LEFT'}</span> <span class="fork-mid">${isThreeWay ? `${svgIcon('arrowUp', 13)} STRAIGHT` : 'TURN ' + dist + 'm'}</span> <span class="fork-sign">${rightName || 'RIGHT'} ${svgIcon('turnRight', 14)}</span>`;
  }

  /**
   * The banked Dash control.
   * @param {{charges:number, ready:boolean, active:boolean, seconds:number, total:number}} s
   */
  setDash(s) {
    const b = this.el.dashBtn;
    if (!b) return;
    if (!s) { b.hidden = true; this._dashSig = null; return; }
    b.hidden = false;
    const sig = `${s.charges}|${s.ready}|${s.active}|${s.active ? Math.ceil(s.seconds * 4) : 0}`;
    if (sig === this._dashSig) return;
    this._dashSig = sig;
    this.el.dashCount.textContent = s.charges;
    b.classList.toggle('empty', s.charges === 0 && !s.active);
    b.classList.toggle('ready', s.ready);
    b.classList.toggle('active', s.active);
    b.disabled = !s.ready;
    this.el.dashRing.style.setProperty('--p', s.active && s.total ? String((s.seconds / s.total) * 100) : '0');
  }

  /** Active power-up chips with live countdowns. */
  setPowerups(list) {
    const row = this.el.puRow;
    const sig = list.map((p) => `${p.id}:${p.charges ?? Math.ceil(p.seconds * 5)}`).join('|');
    if (sig === this._puSig) return;      // avoid rebuilding the DOM every frame
    this._puSig = sig;
    row.textContent = '';
    for (const p of list) {
      const el = document.createElement('div');
      el.className = `pu pu-${p.id}`;
      const g = document.createElement('b');
      g.innerHTML = svgIcon(p.id, 15);
      el.appendChild(g);
      if (p.charges != null) {
        const s = document.createElement('small');
        s.textContent = `x${p.charges}`;
        el.appendChild(s);
      } else {
        const bar = document.createElement('div');
        bar.className = 'pu-bar';
        const i = document.createElement('i');
        i.style.width = `${Math.max(0, Math.min(100, (p.seconds / p.total) * 100))}%`;
        bar.appendChild(i);
        const s = document.createElement('small');
        s.textContent = `${Math.ceil(p.seconds)}s`;
        el.append(bar, s);
      }
      row.appendChild(el);
    }
  }




  showCityMap(selectedId, discovered, onPick) {
    let cur = selectedId || 'junction';
    const draw = () => {
      const wrap = $('full-map-wrap');
      if (wrap) {
        wrap.innerHTML = renderFullLahoreMap(cur, discovered);
        wrap.querySelectorAll('.map-node').forEach((g) => {
          g.addEventListener('click', () => {
            cur = g.getAttribute('data-node');
            onPick?.(cur, false);
            draw();
          });
        });
      }
      const n = LAHORE_NODES[cur] || LAHORE_NODES.junction;
      if ($('map-progress')) $('map-progress').textContent = `Explored ${discovered?.size || 1} / ${LAHORE_NODE_LIST.length} Lahore Roads & Chowks | Tap any Chowk to start there`;
      if ($('map-sel-name')) $('map-sel-name').textContent = n.name;
      if ($('map-sel-branches')) $('map-sel-branches').textContent = `Left: ${LAHORE_NODES[n.left]?.short || ''}  |  Right: ${LAHORE_NODES[n.right]?.short || ''}`;
    };
    const closeBtn = document.querySelector('#screen-map [data-back]');
    if (closeBtn) closeBtn.onclick = () => this.show('home');
    const runBtn = $('btn-map-run');
    if (runBtn) runBtn.onclick = () => { this.show(null); onPick?.(cur, true); };
    draw();
    this.show('map');
  }

  updateMiniMap(nodeId, visited, heading = 0) {
    const el = document.getElementById('lahore-minimap');
    if (el) el.innerHTML = renderLahoreMiniMap(nodeId, visited, heading);
  }

  arcadePop(text, kind = 'good') {
    const box = document.getElementById('arcade-popups');
    if (!box) return;
    const d = document.createElement('div');
    d.className = `arcade-pop ${kind}`;
    d.textContent = text;
    box.appendChild(d);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => d.remove(), 950);
  }

  setCombo(mult, streak) {
    const el = document.getElementById('hud-combo');
    if (!el) return;
    if (mult > 1) {
      el.hidden = false;
      el.innerHTML = `${svgIcon('bolt', 13)} ×${mult} (${streak})`;
    } else {
      el.hidden = true;
    }
  }

  setSpeedLines(on) {
    const el = document.getElementById('speed-lines');
    if (el) el.hidden = !on;
  }

  toast(text, kind = 'good') {
    const d = document.createElement('div');
    d.className = `toast ${kind}`;
    d.textContent = text;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.remove(), 1200);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
  }

  setFps(text) {
    if (!text) { this.el.fps.hidden = true; return; }
    this.el.fps.hidden = false;
    this.el.fps.textContent = text;
  }

  bindProgression(manager, callbacks = {}) {
    this.progressionUI.bind(manager, callbacks);
  }
  showRankUps(rankUps, rankProgress, snap) {
    this.progressionUI.showRankUps(rankUps, rankProgress, snap);
  }

  // --------------------------------------------------------------- home ----
  setHome(profile, notices = [], progressionSnap = null) {
    this.el.homeBest.textContent = Math.floor(profile.stats.bestScore).toLocaleString();
    if (this.el.homeCoins) this.el.homeCoins.textContent = Math.floor(profile.coins || 0).toLocaleString();
    const revEl = $('home-revives');
    if (revEl) revEl.textContent = profile.revives ?? 2;
    const allG = [...(profile.goals?.daily || []), ...(profile.goals?.weekly || [])];
    const doneG = allG.filter((g) => g.done).length;
    const mBar = $('home-mission-bar');
    const mTxt = $('home-mission-text');
    if (mBar && allG.length) mBar.style.width = `${Math.max(12, Math.round((doneG / allG.length) * 100))}%`;
    if (mTxt) mTxt.textContent = `${doneG}/${allG.length || 5}`;
    const dDot = $('daily-dot');
    if (dDot) dDot.hidden = (profile.dailyReward?.lastDay === dayKey());
    this.el.homeFar.textContent = `${Math.floor(profile.stats.farthest)}m`;
    this.el.homeRuns.textContent = profile.stats.runs;
    this.el.homeNotice.textContent = notices.join(' ');
    if (progressionSnap) this.progressionUI.updateHomeBadge(progressionSnap);
    else if (this.progressionUI.manager) this.progressionUI.updateHomeBadge(this.progressionUI.manager.getSnapshot());
  }

  // ------------------------------------------------------------ results ----
  _refreshReviveBtn(profile) {
    const btn = $('btn-revive');
    if (!btn) return;
    const rev = profile?.revives || 0;
    const coins = profile?.coins || 0;
    if (rev > 0) {
      btn.disabled = false;
      btn.innerHTML = `${svgIcon('bolt', 18)} <span>Revive &amp; Keep Running</span> <small class="res-rev-tag">${rev} LEFT</small>`;
    } else if (coins >= 100) {
      btn.disabled = false;
      btn.innerHTML = `${svgIcon('bolt', 18)} <span>Revive &amp; Keep Running</span> <small class="res-rev-tag res-rev-coin">${svgIcon('coin', 13)} 100</small>`;
    } else {
      btn.disabled = true;
      btn.innerHTML = `${svgIcon('bolt', 18)} <span>Need 1 Revive or 100 Coins</span>`;
    }
  }

  _refreshResultsTeaser(profile) {
    const card = $('res-teaser');
    if (!card || !profile) { if (card) card.hidden = true; return; }
    const owned = new Set(profile.cosmetics?.owned || ['harbor-standard']);
    const stats = profile.stats || {};
    let bestRunner = null;
    let bestRatio = -1;
    for (const c of COSMETICS) {
      if (owned.has(c.id)) continue;
      const prog = unlockProgress(c, stats);
      const ratio = prog.need > 0 ? prog.have / prog.need : 0;
      if (ratio >= bestRatio) {
        bestRatio = ratio;
        bestRunner = { c, prog, meta: characterMeta(c.id) };
      }
    }
    const titleEl = $('res-teaser-title');
    const ctaEl = $('res-teaser-cta');
    const barEl = $('res-teaser-bar');
    const subEl = $('res-teaser-sub');
    if (bestRunner) {
      const { c, prog, meta } = bestRunner;
      const pct = Math.max(8, Math.min(100, Math.round((prog.have / prog.need) * 100)));
      const canBuy = meta.price > 0 && (profile.coins || 0) >= meta.price;
      card.hidden = false;
      if (titleEl) titleEl.innerHTML = `${svgIcon('runner', 15)} Next Runner: ${c.name}`;
      if (ctaEl) ctaEl.textContent = canBuy ? 'UNLOCK NOW' : 'RUNNERS';
      if (barEl) barEl.style.width = `${canBuy ? 100 : pct}%`;
      if (subEl) subEl.textContent = canBuy
        ? `Ready! Unlock ${c.name} for ${meta.price.toLocaleString()} coins.`
        : `${Math.floor(prog.have).toLocaleString()} / ${prog.need.toLocaleString()} (${c.unlock.label})`;
      card.onclick = () => {
        this.bus.emit('sfx', 'ui');
        this.cosReturn = 'results';
        this.show('cosmetics');
      };
      return;
    }
    // All runners owned — highlight next power-up upgrade!
    let nextPu = null;
    for (const id of POWERUP_IDS) {
      const lv = profile.upgrades?.[id] || 1;
      if (lv < 5) {
        const cost = lv * 200;
        if (!nextPu || cost < nextPu.cost) nextPu = { id, def: POWERUPS[id], lv, cost };
      }
    }
    if (nextPu) {
      const pct = Math.max(10, Math.min(100, Math.round(((profile.coins || 0) / nextPu.cost) * 100)));
      card.hidden = false;
      if (titleEl) titleEl.innerHTML = `${svgIcon(nextPu.id, 15)} Upgrade ${nextPu.def.name} (Lv ${nextPu.lv + 1})`;
      if (ctaEl) ctaEl.textContent = (profile.coins || 0) >= nextPu.cost ? 'UPGRADE' : 'SHOP';
      if (barEl) barEl.style.width = `${pct}%`;
      if (subEl) subEl.textContent = `${Math.floor(profile.coins || 0).toLocaleString()} / ${nextPu.cost.toLocaleString()} coins for next upgrade.`;
      card.onclick = () => {
        this.bus.emit('sfx', 'ui');
        this.shopReturn = 'results';
        this.bus.emit('ui:openShop');
        this.show('shop');
      };
      return;
    }
    card.hidden = true;
  }

  showResults({ score, distance, capsules, best, isPB, notes, beatName, crashKind, profile, runXp = 0, rankUp = false, progressionSummary = null, progressionSnap = null }) {
    this._lastProfile = profile;
    this._lastResults = { score, distance, capsules, best, isPB };
    try { this.progressionUI.renderPostRunSummary(progressionSummary, progressionSnap); } catch {}
    if (this._resAnimId) {
      cancelAnimationFrame(this._resAnimId);
      this._resAnimId = 0;
    }

    const finalScore = Math.max(0, Math.floor(score || 0));
    const finalDist = Math.max(0, Math.floor(distance || 0));
    const finalCaps = Math.max(0, Math.floor(capsules || 0));
    const finalBest = Math.max(0, Math.floor(best || 0));

    // Rank & dynamic Lahore dispatch so every post-run screen feels fresh
    const rank =
      finalScore >= 12000 ? 'SHAHI GUDDA LEGEND' :
      finalScore >= 6000 ? 'GULBERG PHANTOM' :
      finalScore >= 2500 ? 'CANAL DAREDEVIL' :
      finalScore >= 900 ? 'ANARKALI SPRINTER' :
      'BASANT ROOKIE';
    const medalStats = profile?.stats || {};
    const medalProg = getMedalProgress(computeTotalXp(medalStats));
    const rankEl = $('res-rank');
    if (rankEl) {
      rankEl.textContent = `${medalProg.tier.short} TIER`;
      rankEl.style.background = `linear-gradient(180deg, ${medalProg.tier.colorLight}, ${medalProg.tier.color})`;
      rankEl.style.color = '#0f172a';
    }
    const medalCard = $('res-medal-card');
    if (medalCard) {
      medalCard.hidden = !!progressionSummary;
      medalCard.style.setProperty('--tier-color', medalProg.tier.color);
      medalCard.style.setProperty('--tier-glow', medalProg.tier.glow);
      medalCard.classList.toggle('is-rank-up', !!rankUp);
      const shieldEl = $('res-medal-shield');
      if (shieldEl) shieldEl.innerHTML = medalShieldSvg(medalProg.tier, 46);
      const nameEl = $('res-medal-name');
      if (nameEl) nameEl.textContent = medalProg.tier.name;
      const gainEl = $('res-medal-xp-gain');
      if (gainEl) gainEl.textContent = `+${Math.max(0, Math.floor(runXp))} XP`;
      const upEl = $('res-medal-up');
      if (upEl) upEl.hidden = !rankUp;
      const barEl = $('res-medal-bar');
      if (barEl) {
        barEl.style.width = `${medalProg.pct}%`;
        barEl.style.background = `linear-gradient(90deg, ${medalProg.tier.color}, ${medalProg.tier.colorLight})`;
      }
      const subEl = $('res-medal-sub');
      if (subEl) {
        subEl.textContent = medalProg.isMax
          ? `${medalProg.xp.toLocaleString()} XP | MAX TIER REACHED`
          : `${medalProg.intoXp.toLocaleString()} / ${medalProg.spanXp.toLocaleString()} XP to ${medalProg.next.name}`;
      }
      const badgeRow = $('res-badge-row');
      if (badgeRow) {
        const badges = getBadgeStatuses(medalStats);
        badgeRow.innerHTML = badges.map((b) => {
          const dots = [1, 2, 3, 4].map((lv) =>
            `<i class="${lv <= b.level ? 'on' : ''}" style="${lv <= b.level ? `background:${b.tierColor}` : ''}"></i>`
          ).join('');
          return `<div class="res-badge-chip${b.level > 0 ? ' has-lv' : ''}" title="${b.label}: ${b.tierName}${b.nextGoal ? ` (next: ${b.nextGoal}${b.unit})` : ' (MAX)'}">
            <span class="rb-ico">${svgIcon(b.icon, 16)}</span>
            <span class="rb-lbl">${b.label}</span>
            <span class="rb-dots">${dots}</span>
          </div>`;
        }).join('');
      }
    }

    const runnerFull = cosmeticById(profile?.cosmetics?.selected || 'harbor-standard')?.name || 'Rumi';
    const rName = runnerFull.split(/\s*[-–—:|]\s*/)[0].trim();
    const dispatches = {
      tram: [
        `Traffic locked down in ${beatName || 'Lahore'}. Sheru is still barking at the bumper!`,
        `Chacha Rasheed cut off the ${beatName || 'city'} lane before ${rName} could vault clear.`
      ],
      blocker: [
        `A parked street cart in ${beatName || 'Old Lahore'} slowed ${rName} down just long enough.`,
        `Chacha caught up beside the ${beatName || 'bazaar'} stalls while Sheru guarded the lane.`
      ],
      barrier: [
        `Busted at the ${beatName || 'Lahore'} barricade. Watch those red-white roadblocks!`,
        `The roadblock tripped ${rName}'s stride while Chacha sprinted in for the grab.`
      ],
      overhead: [
        `Clipped an awning in ${beatName || 'the bazaar'}. Swipe down early for tight arches!`,
        `Low market sign snagged ${rName} mid-dash through ${beatName || 'Lahore'}.`
      ],
      fall: [
        `Roadwork pit in ${beatName || 'Lahore'} ended the streak. Leap the open trenches!`,
        `Chacha Rasheed reached the excavation trench seconds after ${rName} tumbled.`
      ],
      quit: [
        `Run paused by ${rName} in ${beatName || 'Lahore'}. Ready for the next chase?`
      ]
    };
    const pool = dispatches[crashKind] || [
      `Chacha Rasheed & Sheru closed the gap on ${rName} in ${beatName || 'Lahore'}!`
    ];
    const pick = pool[(finalScore + finalDist) % pool.length];
    const dispEl = $('res-dispatch');
    if (dispEl) dispEl.textContent = pick;

    const scoreCard = $('res-score-card');
    if (scoreCard) scoreCard.classList.toggle('is-pb', !!isPB);
    $('res-pb').hidden = !isPB;

    const ul = $('res-notes');
    ul.textContent = '';
    for (const n of notes || []) {
      const li = document.createElement('li');
      li.textContent = n;
      ul.appendChild(li);
    }

    try {
      this._refreshReviveBtn(profile);
      this._refreshResultsTeaser(profile);
    } catch {}

    // Re-trigger staggered CSS card entrance on every run
    const body = this.screens.results?.querySelector('.res-body');
    if (body) {
      body.classList.remove('res-anim');
      void body.offsetWidth;
      body.classList.add('res-anim');
    }

    this.show('results');

    // Smooth Subway-Surfers count-up ticker
    const scoreEl = $('res-score');
    const distEl = $('res-distance');
    const capsEl = $('res-caps');
    const bestEl = $('res-best');
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      scoreEl.textContent = finalScore.toLocaleString();
      distEl.textContent = `${finalDist}m`;
      capsEl.textContent = finalCaps.toLocaleString();
      bestEl.textContent = finalBest.toLocaleString();
      return;
    }
    const start = performance.now();
    const dur = 720;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      scoreEl.textContent = Math.floor(finalScore * ease).toLocaleString();
      distEl.textContent = `${Math.floor(finalDist * ease)}m`;
      capsEl.textContent = Math.floor(finalCaps * ease).toLocaleString();
      bestEl.textContent = Math.floor(finalBest * ease).toLocaleString();
      if (p < 1) this._resAnimId = requestAnimationFrame(tick);
      else this._resAnimId = 0;
    };
    this._resAnimId = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------- settings -----
  bindSettings(settings, onChange) {
    const map = [
      ['set-music', 'music', 'range'], ['set-sfx', 'sfx', 'range'], ['set-mute', 'mute', 'check'],
      ['set-sens', 'sensitivity', 'range'], ['set-tapzones', 'tapZones', 'check'], ['set-haptics', 'haptics', 'check'],
      ['set-shake', 'reducedShake', 'check'], ['set-hicon', 'highContrast', 'check'], ['set-ghost', 'showGhost', 'check'],
      ['set-quality', 'quality', 'select'], ['set-fps', 'showFps', 'check']
    ];
    this._settingsMap = map;
    for (const [id, key, kind] of map) {
      const el = $(id);
      if (!el) continue;
      if (kind === 'check') el.checked = !!settings[key];
      else el.value = settings[key];
      el.addEventListener('input', () => {
        const v = kind === 'check' ? el.checked : (kind === 'range' ? Number(el.value) : el.value);
        onChange(key, v);
      });
    }
  }
  syncSettings(settings) {
    for (const [id, key, kind] of this._settingsMap || []) {
      const el = $(id);
      if (!el) continue;
      if (kind === 'check') el.checked = !!settings[key];
      else el.value = settings[key];
    }
  }

  playCutscene(onDone) {
    let idx = 0;
    let timer = null;
    const finish = () => {
      clearTimeout(timer);
      this._csOnDone = null;
      if (this.screens.cutscene) this.screens.cutscene.hidden = true;
      onDone?.();
    };
    const render = () => {
      const p = STORY_PANELS[idx];
      if (!p) { finish(); return; }
      const img = $('cs-img');
      if (img) img.src = p.img;
      if ($('cs-badge')) $('cs-badge').textContent = p.badge;
      if ($('cs-speaker')) $('cs-speaker').textContent = p.speaker;
      if ($('cs-line')) $('cs-line').textContent = p.line;
      for (let i = 0; i < 3; i++) {
        const d = $(`cs-d${i}`);
        if (d) d.classList.toggle('on', i === idx);
      }
      if ($('btn-cs-next')) {
        $('btn-cs-next').innerHTML = idx === STORY_PANELS.length - 1
          ? `RUN! ${svgIcon('runner', 15)}`
          : `NEXT ${svgIcon('play', 13)}`;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { idx++; render(); }, 3200);
    };
    const skip = $('btn-cs-skip');
    const next = $('btn-cs-next');
    if (skip) skip.onclick = () => { this.bus.emit('sfx', 'ui'); finish(); };
    if (next) next.onclick = () => { this.bus.emit('sfx', 'ui'); idx++; render(); };
    this.show('cutscene');
    render();
  }

  showOfficerCallout(msg, who = 'RAILWAY OFFICER') {
    const el = $('officer-callout');
    if (!el) return;
    if ($('callout-img') && ART_ASSETS.officerPortrait) $('callout-img').src = ART_ASSETS.officerPortrait;
    if ($('callout-who')) $('callout-who').textContent = who;
    if ($('callout-msg')) $('callout-msg').textContent = msg;
    el.hidden = false;
    clearTimeout(this._calloutTimer);
    this._calloutTimer = setTimeout(() => { el.hidden = true; }, 4800);
  }

  showIntroBanner(text) {
    const el = $('intro-banner');
    const tx = $('intro-banner-text');
    if (!el || !tx) return;
    const offImg = ART_ASSETS.officerPortrait ? `<img src="${ART_ASSETS.officerPortrait}" alt="Officer" style="width:44px;height:44px;border-radius:12px;border:2px solid #facc15;object-fit:cover;flex:0 0 44px">` : '';
    tx.innerHTML = `<span style="display:flex;align-items:center;gap:10px">${offImg}<span>${text}</span></span>`;
    el.hidden = false;
    clearTimeout(this._introTimer);
    this._introTimer = setTimeout(() => { el.hidden = true; }, 4800);
    const skip = $('btn-skip-intro');
    if (skip && !skip._wired) {
      skip._wired = true;
      skip.addEventListener('click', () => { el.hidden = true; });
    }
  }

  setRush(pct, active) {
    const el = this.el.rush;
    if (!el) return;
    el.classList.toggle('active', !!active);
    el.innerHTML = active
      ? `${svgIcon('flame', 13)} LAHORE RUSH 2X!`
      : `${svgIcon('flame', 13)} RUSH ${Math.floor(pct)}%`;
  }

  _setPortraitImg(img, frame, id, url) {
    if (!img || !url) return;
    if (img.getAttribute('src') === url && img.complete && img.naturalWidth > 0) {
      img.classList.add('ready');
      frame?.classList.add('has-img');
      return;
    }
    img.onload = () => {
      img.classList.add('ready');
      frame?.classList.add('has-img');
    };
    img.onerror = () => {
      img.classList.remove('ready');
      frame?.classList.remove('has-img');
      img.removeAttribute('src');
      if (img.dataset.fallbackTried) return;
      img.dataset.fallbackTried = '1';
      renderCharacterPortrait(id, { skipStaticUrl: true }).then((dataUrl) => {
        if (dataUrl && img.isConnected) {
          this._setPortraitImg(img, frame, id, dataUrl);
        }
      });
    };
    img.src = url;
    if (img.complete && img.naturalWidth > 0) {
      img.classList.add('ready');
      frame?.classList.add('has-img');
    }
  }

  _applyPortrait(id, url) {
    if (!url) return;
    const grid = $('cosmetic-grid');
    if (!grid) return;
    const img = grid.querySelector(`img[data-portrait-id="${id}"]`);
    if (!img) return;
    const frame = img.closest('.cos-portrait');
    this._setPortraitImg(img, frame, id, url);
  }

  // --------------------------------------------------------- cosmetics -----
  renderCosmetics(profile, onSelect, onBuy) {
    const grid = $('cosmetic-grid');
    if (!grid) return;
    grid.textContent = '';

    for (const c of COSMETICS) {
      const sel = profile.cosmetics.selected === c.id;
      const card = document.createElement('button');
      card.className = `card cos-card${sel ? ' sel' : ''}`;
      card.type = 'button';

      const portrait = document.createElement('div');
      portrait.className = 'cos-portrait';
      const fallback = document.createElement('span');
      fallback.className = 'cos-portrait-ph';
      fallback.innerHTML = svgIcon('runner', 34);
      const av = document.createElement('img');
      av.alt = c.name;
      av.setAttribute('data-portrait-id', c.id);
      const cached = getCachedPortrait(c.id);
      if (cached) {
        this._setPortraitImg(av, portrait, c.id, cached);
      }
      portrait.append(fallback, av);

      const sw = document.createElement('div');
      sw.className = 'swatches';
      for (const col of [c.jacket, c.accent, c.trousers, c.capsule]) {
        const i = document.createElement('i');
        i.style.background = `#${col.toString(16).padStart(6, '0')}`;
        sw.appendChild(i);
      }

      const b = document.createElement('b');
      b.className = 'cos-name';
      b.innerHTML = `${c.name}${sel ? ` ${svgIcon('check', 14)}` : ''}`;

      const meta = characterMeta(c.id);
      const role = document.createElement('small');
      role.className = 'cos-role';
      role.textContent = meta.role || '';

      const sig = document.createElement('small');
      sig.className = 'cos-sig';
      sig.innerHTML = `${svgIcon('hyper', 12)} <span>${meta.specialName}: ${meta.specialBlurb}</span>`;

      const s2 = document.createElement('small');
      s2.className = 'cos-blurb';
      s2.textContent = c.blurb;

      const status = document.createElement('span');
      status.className = `cos-status${sel ? ' equipped' : ''}`;
      status.innerHTML = sel ? `EQUIPPED ${svgIcon('check', 12)}` : 'SELECT RUNNER';

      card.append(portrait, b, role, sw, sig, s2, status);
      card.addEventListener('click', () => {
        this.bus.emit('sfx', 'ui');
        onSelect(c.id);
      });
      grid.appendChild(card);
    }

    if (this.current === 'cosmetics') {
      generateCosmeticPortraits((id, url) => this._applyPortrait(id, url));
    }
  }

  // -------------------------------------------------------------- shop -----
  renderShop(profile, onUpgrade, onBuyRevive) {
    const coinsEl = $('shop-coins');
    if (coinsEl) coinsEl.textContent = Math.floor(profile.coins || 0).toLocaleString();
    const grid = $('shop-grid');
    if (!grid) return;
    grid.textContent = '';

    // Revive token pack card
    const revCard = document.createElement('div');
    revCard.className = 'shop-card';
    revCard.innerHTML = `<b>${svgIcon('bolt', 16)} Revive Token (Owned: ${profile.revives || 0})</b><small>Continue running right where you fell with brief invulnerability.</small>`;
    const revBtn = document.createElement('button');
    revBtn.className = 'btn btn-primary';
    revBtn.type = 'button';
    revBtn.style.minHeight = '40px';
    revBtn.style.fontSize = '13px';
    revBtn.innerHTML = `Buy 1 Revive: ${svgIcon('coin', 14)} 150`;
    revBtn.disabled = (profile.coins || 0) < 150;
    revBtn.addEventListener('click', () => { this.bus.emit('sfx', 'ui'); onBuyRevive(); });
    revCard.appendChild(revBtn);
    grid.appendChild(revCard);

    // 8 Power-Up Upgrade cards (Lv 1 -> Lv 5)
    for (const id of POWERUP_IDS) {
      const def = POWERUPS[id];
      const lv = profile.upgrades?.[id] || 1;
      const cost = lv * 200;
      const card = document.createElement('div');
      card.className = 'shop-card';
      const art = id === 'rickshaw' && ART_ASSETS.rickshawPortrait ? `<img src="${ART_ASSETS.rickshawPortrait}" alt="Rickshaw" style="width:52px;height:52px;border-radius:10px;object-fit:cover;float:right;margin-left:8px;border:2px solid #facc15">` : '';
      card.innerHTML = `${art}<b>${svgIcon(id, 16)} ${def.name} (Lv ${lv}/5)</b><small>${def.blurb}</small>`;
      const btn = document.createElement('button');
      btn.className = lv >= 5 ? 'btn btn-quiet' : 'btn btn-primary';
      btn.type = 'button';
      btn.style.minHeight = '40px';
      btn.style.fontSize = '13px';
      btn.innerHTML = lv >= 5 ? `MAX LEVEL ${svgIcon('check', 14)}` : `Upgrade Lv ${lv + 1}: ${svgIcon('coin', 14)} ${cost}`;
      btn.disabled = lv >= 5 || (profile.coins || 0) < cost;
      btn.addEventListener('click', () => { this.bus.emit('sfx', 'ui'); onUpgrade(id, cost); });
      card.appendChild(btn);
      grid.appendChild(card);
    }
  }

  // ------------------------------------------------------------- daily -----
  renderDaily(profile, onClaim) {
    const REWARDS = [
      { day: 1, icon: 'coin', text: '150 Coins', coins: 150 },
      { day: 2, icon: 'coin', text: '250 Coins', coins: 250 },
      { day: 3, icon: 'bolt', text: '+1 Revive', revives: 1 },
      { day: 4, icon: 'coin', text: '400 Coins', coins: 400 },
      { day: 5, icon: 'coin', text: '500 Coins', coins: 500 },
      { day: 6, icon: 'bolt', text: '+2 Revives', revives: 2 },
      { day: 7, icon: 'coin', text: '1,000 Coins', coins: 1000 }
    ];
    const today = dayKey();
    const dr = profile.dailyReward || { lastDay: null, streak: 0 };
    const claimedToday = dr.lastDay === today;
    const nextDay = claimedToday ? dr.streak : ((dr.streak % 7) + 1);

    const grid = $('daily-grid');
    if (grid) {
      grid.textContent = '';
      for (const r of REWARDS) {
        const div = document.createElement('div');
        const isClaimed = r.day <= dr.streak && (claimedToday || r.day < nextDay);
        const isToday = !claimedToday && r.day === nextDay;
        div.className = `daily-card${isClaimed ? ' claimed' : ''}${isToday ? ' today' : ''}`;
        div.innerHTML = `<b>Day ${r.day}${isClaimed ? ` ${svgIcon('check', 14)}` : ''}</b><small>${svgIcon(r.icon, 14)} ${r.text}</small>`;
        grid.appendChild(div);
      }
    }
    const btn = $('btn-daily-claim');
    const sub = $('daily-sub');
    if (btn) {
      btn.disabled = claimedToday;
      btn.innerHTML = claimedToday ? `Already Claimed Today ${svgIcon('check', 15)}` : `Claim Day ${nextDay} Reward`;
    }
    if (sub) {
      sub.textContent = claimedToday
        ? `Streak: ${dr.streak} day(s). Come back tomorrow for your next bonus!`
        : `Day ${nextDay} reward is ready to claim!`;
    }
  }

  // ------------------------------------------------------------- goals -----
  renderGoals(goals, onClaim) {
    const claimed = new Set(goals.profile.claimedGoals || []);
    const draw = (listEl, items) => {
      if (!listEl) return;
      listEl.textContent = '';
      if (!items.length) {
        const li = document.createElement('li');
        li.className = 'goal';
        li.textContent = 'No active goals';
        listEl.appendChild(li);
        return;
      }
      for (const g of items) {
        const li = document.createElement('li');
        li.className = `goal${g.done ? ' done' : ''}`;
        const head = document.createElement('div');
        head.className = 'goal-head';
        const name = document.createElement('span');
        name.textContent = g.text;
        const val = document.createElement('span');
        val.innerHTML = g.done ? svgIcon('check', 15) : `${Math.floor(g.progress).toLocaleString()}/${g.target.toLocaleString()}`;
        head.append(name, val);
        const small = document.createElement('small');
        small.innerHTML = `Reward: ${svgIcon('coin', 12)} +${g.reward} coins`;
        const bar = document.createElement('div');
        bar.className = 'bar';
        const fill = document.createElement('i');
        fill.style.width = `${Math.min(100, (g.progress / g.target) * 100)}%`;
        bar.appendChild(fill);
        li.append(head, small, bar);

        if (g.done && !claimed.has(g.key) && onClaim) {
          const btn = document.createElement('button');
          btn.className = 'btn btn-primary';
          btn.type = 'button';
          btn.style.minHeight = '36px';
          btn.style.fontSize = '12px';
          btn.style.marginTop = '6px';
          btn.innerHTML = `Claim ${svgIcon('coin', 13)} +${g.reward} Coins`;
          btn.addEventListener('click', () => { this.bus.emit('sfx', 'ui'); onClaim(g); });
          li.appendChild(btn);
        } else if (g.done && claimed.has(g.key)) {
          const tag = document.createElement('small');
          tag.style.color = '#4ade80';
          tag.innerHTML = `Reward Claimed ${svgIcon('check', 12)}`;
          li.appendChild(tag);
        }
        listEl.appendChild(li);
      }
    };
    draw($('goal-daily'), goals.profile.goals.daily);
    draw($('goal-weekly'), goals.profile.goals.weekly);
  }

  fatal(message) {
    const box = $('boot-error');
    $('boot-error-text').textContent = message;
    box.hidden = false;
  }
}
