import { renderMedalSvg } from './ProgressionArt.js';
import { t, applyStaticStrings } from './i18n.js';
import { COSMETICS, UNLOCK_HOW, cosmeticById, characterMeta, unlockProgress } from '../game/Cosmetics.js';
import { CHIRAGS, POWERUPS, POWERUP_IDS, upgradeCost } from '../game/Powerups.js';
import { MAX_MULTIPLIER, MISSIONS, PER_LEVEL, multiplierOf } from '../game/Missions.js';
import { leaveBoard, loadBoard, newPlayerId, submitScore } from '../core/Scores.js';
import { dailyStreak, dayKey } from '../game/Goals.js';
import { ART_ASSETS } from '../world/ArtAssets.js';
import { STREETS, streetOf } from '../game/Streets.js';
import { BOOSTS, BOXES, HORNS, KITES, PACK, PAINTS, RIDES, boostPrice, dealOf, skipPrice, skippable } from '../game/Shop.js';
import { kiteSvg, logoSvg } from './Brand.js';
import { shareRun } from './ShareCard.js';
import { STORY_PANELS } from '../world/StoryArt.js';
import { LAHORE_NODES, LAHORE_NODE_LIST, renderLahoreMiniMap, renderFullLahoreMap } from '../world/LahoreMap.js';
import { picture, svgIcon } from './Icons.js';
import { ProgressionUI } from './ProgressionUI.js';

const $ = (id) => document.getElementById(id);

const boxPic = (kind, size) => `<span class="box-pic">${picture(`box${kind}`, size, 'shut')}${picture(`box${kind}-open`, size, 'open')}</span>`;

/** Which sound a tap makes. Null where the action has its own (buying, boosts) or nothing was pressed. */
export function tapSound(target) {
  const b = target.closest('button, a[href], select, summary, input, [role="button"]');
  if (!b || b.disabled || b.matches('#btn-dash, #btn-ride, [data-boost], #shop-body .sh-buy, input[type=text], .boot *')) return null;
  if (b.matches('[aria-label="Close"], .btn-quiet, .cs-skip, #btn-skip-intro') || /back|close|quit|home/.test(b.id)) return 'uiBack';
  if (b.matches('.btn-primary, .ss-play-hero, .ss-tap-zone, #rm-pick, .pz-out .sh-buy') || /again|revive|claim|run$/.test(b.id)) return 'uiGo';
  if (b.matches('[data-tab], .prog-tab, [role=tab], select, input')) return 'uiTab';
  return 'ui';
}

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
      progression: $('screen-progression'), ranks: $('screen-ranks')
    };
    this.progressionUI = new ProgressionUI(bus);
    this.hud = $('hud');
    this.el = {
      distance: $('hud-distance'), score: $('hud-score'), best: $('hud-best'), mult: $('hud-mult'),
      caps: $('hud-caps'), beat: $('hud-beat'), ghost: $('hud-ghost'), ghostText: $('hud-ghost-text'),
      toasts: $('toasts'), fork: $('fork-prompt'), fps: $('fps'),
      surgeRail: $('surge-rail'), surgeCop: $('surge-cop'), surgeGap: $('surge-gap'),
      hint: $('run-hint'), puRow: $('pu-row'),
      dashBtn: $('btn-dash'), dashCount: $('dash-count'), dashRing: $('dash-ring'),
      homeCoins: $('home-coins'), homeBest: $('home-best'), homeFar: $('home-far'), homeRuns: $('home-runs'), homeNotice: $('home-notice'), rush: $('hud-rush')
    };
    this.current = 'home';
    this.settingsReturn = 'home';
    this.revivePrice = 1;   // revives, or hundreds of coins, for the next one this run
    applyStaticStrings();
    this._wire();
  }

  _wire() {
    for (const el of document.querySelectorAll('[data-ico]')) el.innerHTML = svgIcon(el.dataset.ico, 30);
    const click = (id, fn) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    };
    // Every control makes a sound, from here and nowhere else
    document.addEventListener('click', (e) => { const s = tapSound(e.target); if (s) this.bus.emit('sfx', s); }, true);
    click('btn-play', () => this.bus.emit('ui:play'));
    click('btn-story', () => this.show('story'));
    click('btn-home-heist', () => this.show('story'));
    click('btn-map', () => { if (window.__game?._openCityMap) window.__game._openCityMap(); else this.bus.emit('ui:map'); });
    click('btn-story-back', () => this.show('home'));
    click('btn-story-cutscene', () => this.playCutscene(() => this.show('home')));
    click('btn-story-run', () => this.bus.emit('ui:play'));
    const help = (from) => {
      this.helpReturn = from;
      $('btn-tut-start').hidden = from === 'pause';
      this.show('tutorial');
    };
    click('btn-tutorial', () => help(this.settingsReturn === 'pause' ? 'pause' : 'home'));
    click('btn-pause-help', () => help('pause'));
    click('btn-tut-back', () => this.show(this.helpReturn || 'home'));
    // Escape closes whatever is open, topmost first; P also ends a pause
    window.addEventListener('keydown', (e) => {
      const resume = this.current === 'pause' && e.key.toLowerCase() === 'p';
      if ((e.key !== 'Escape' && !resume) || e.repeat || !this.current || this.current === 'home') return;
      e.stopImmediatePropagation();   // or the run would read the same press as "pause"
      const modal = $('prog-medal-detail');
      if (modal && !modal.hidden) { this.progressionUI.closeMedalDetail(); return; }
      if (this.current === 'pause') { this.bus.emit('ui:resume'); return; }
      this.screens[this.current]?.querySelector('[data-back], [id$="-back"]')?.click();
    });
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
    $('shop-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      this._shopTab = b.dataset.tab;
      this.renderShop(...this._shopArgs);
      this.screens.shop.querySelector('.scroll').scrollTop = 0;
    });
    $('shop-body').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) { const [act, arg] = JSON.parse(b.dataset.act); this.bus.emit(`ui:${act}`, arg); }
    });
    // Pressed, not clicked: a run does not wait for the finger to lift
    $('start-boosts').addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b) { e.stopPropagation(); this._tapOffer(b); } });
    $('btn-ride').addEventListener('pointerdown', (e) => { e.stopPropagation(); this.bus.emit('ui:useBoost', 'ride'); });
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.target.matches?.('input')) return;
      if (e.code === 'KeyR') this.bus.emit('ui:useBoost', 'ride');
      const b = /^Digit[1-4]$/.test(e.code) && $('start-boosts').children[e.code[5] - 1];
      if (b && !$('start-boosts').hidden) this._tapOffer(b);
    });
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
    click('btn-districts', () => this.show('story'));
    document.getElementById('home-logo').innerHTML = logoSvg();
    document.getElementById('home-sky').innerHTML = [[9, 14, 34, 17, 0], [28, 20, 22, 23, -9], [17, 8, 28, 20, -15]]
      .map(([y0, y1, w, d, wait]) => `<svg viewBox="-42 -52 84 104" style="--y0:${y0}vh;--y1:${y1}vh;--w:${w}px;--d:${d}s;--wait:${wait}s"><g>${kiteSvg(90)}</g></svg>`).join('');
    $('nav-badge-art').innerHTML = renderMedalSvg('marathon_runner', 'gold', 52);
    click('btn-quit', () => this.bus.emit('ui:quit'));
    click('btn-retry', () => this.bus.emit('ui:play'));
    click('btn-home', () => this.bus.emit('ui:home'));
    click('btn-res-shop', () => { this.shopReturn = 'results'; this.bus.emit('ui:openShop'); this.show('shop'); });
    click('btn-res-runners', () => { this.cosReturn = 'results'; this.show('cosmetics'); });
    const openProg = (from, tab) => {
      this.progReturn = from;
      this.progressionUI.activeTab = tab;
      this.progressionUI.render();
      this.show('progression');
    };
    click('btn-progression', () => openProg('home', 'rank'));
    click('btn-badges', () => openProg('home', 'medals'));
    click('btn-res-prog', () => openProg('results', 'medals'));
    click('btn-prog-back', () => {
      const ret = this.progReturn || 'home';
      this.progReturn = 'home';
      this.show(ret);
    });
    click('btn-goals', () => { this.progressionUI.renderChallenges(); this.show('goals'); });
    click('btn-ranks', () => { this.show('ranks'); this._loadRanks('week'); });
    click('btn-ranks-back', () => this.show('home'));
    click('btn-ranks-week', () => this._loadRanks('week'));
    click('btn-ranks-day', () => this._loadRanks('day'));
    click('btn-daily-run', () => this.bus.emit('ui:dailyRun'));
    click('btn-share', () => shareRun(this._lastResults, this._lastProfile).then((said) => said && this.toast(said, 'good')).catch(() => this.toast('COULD NOT MAKE THE PICTURE', 'warn')));
    click('btn-ranks-all', () => this._loadRanks('all'));
    click('btn-ranks-leave', () => this._leaveRanks());
    $('ranks-join').addEventListener('submit', (e) => { e.preventDefault(); this._joinRanks(); });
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
    if (name !== null) this.setTurn(null);
    if (name === 'cosmetics') {
      if (this._wornRunner) this._viewRunner(this._wornRunner);
      $('cosmetic-grid').querySelector('.view')?.scrollIntoView({ block: 'nearest' });
    }
    this.bus.emit('ui:screen', name);
  }
  showGame() {
    if (this._resAnimId) {
      cancelAnimationFrame(this._resAnimId);
      this._resAnimId = 0;
    }
    for (const el of Object.values(this.screens)) if (el) el.hidden = true;
    $('prize').hidden = true;
    this.hud.hidden = false;
    if (!document.getElementById('lahore-minimap')?.innerHTML) this.updateMiniMap('junction', new Set(['junction']));
    this.current = null;
    this.bus.emit('ui:screen', null);
  }

  /** Story moments: film bars instead of the score, until play starts. */
  setCinematic(on, canSkip = true) {
    this.hud.dataset.skip = canSkip ? t('hud.skip') : '';
    this.hud.classList.toggle('cine', on);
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
    this.el.ghost.style.color = ahead ? '' : '#ffd0c6';
  }
  setRunnerFace(id) {
    const s = $('surge-me').style;
    s.backgroundImage = `url(./images/runners/${id}.webp)`;
    s.backgroundPosition = { 'harbor-standard': '-39px -45px', 'trex-mascot': '-119px -80px' }[id] || '';   // the two who do not stand in the middle of their picture
  }

  /** How far back Chacha is, and whether the next trip ends the run. */
  setSurge(s, hot = false) {
    const { surgeRail: rail, surgeCop: cop, surgeGap: gap } = this.el;
    if (!s) { rail.hidden = true; return; }
    const text = hot ? 'TRIP = CAUGHT' : `${Math.round(s.gap)} m`, near = hot || s.threat > 0, pct = Math.round(s.meter * 100);
    const key = `${text}|${near}|${pct}`;
    if (key === this._surgeKey && !rail.hidden) return;
    this._surgeKey = key;
    rail.hidden = false;
    rail.classList.toggle('near', near);
    cop.style.left = `${(100 - pct) * 0.86}%`;   // nose to tail at the end, not on top of each other
    gap.textContent = text;
  }

  /** The word being hunted this time, found letters lit. */
  setWord({ word, got }) {
    const el = $('hud-word');
    el.setAttribute('aria-label', `Word hunt: ${word}, ${got.filter(Boolean).length} of ${word.length} letters`);
    el.innerHTML = [...word].map((c, i) => `<i${got[i] ? ' class="on"' : ''}>${c}</i>`).join('');
  }

  setChirags(n) {
    const el = $('hud-chirag');
    el.setAttribute('aria-label', `Chirags: ${n} of ${CHIRAGS} to call the genie`);
    el.innerHTML = `${picture('chirag', 22)}<b>${n}/${CHIRAGS}</b>`;
    el.classList.toggle('near', n === CHIRAGS - 1);
  }

  /** One-line lesson over the road; null clears it. */
  setHint(text) {
    if (text === this._hint) return;
    this._hint = text;
    this.el.hint.hidden = !text;
    this.el.hint.textContent = text || '';
  }

  /** The sign for a side road coming up; null takes it down. `on` once the swipe has been taken. */
  setTurn(t) {
    const el = this.el.fork, key = t ? `${t.dir}${t.name}${t.on}` : '';
    if (!el || key === this._turnSign) return;
    this._turnSign = key;
    el.hidden = !t;
    if (!t) return;
    const arrow = svgIcon(t.dir > 0 ? 'turnLeft' : 'turnRight', 30), text = `<span><small>${t.on ? 'TURNING' : `SWIPE ${t.dir > 0 ? 'LEFT' : 'RIGHT'}`}</small>${t.name.toUpperCase()}</span>`;
    el.className = `fork-prompt${t.on ? ' on' : ''}`;
    el.innerHTML = t.dir > 0 ? arrow + text : text + arrow;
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
    const sig = `${!!s.trap}|${!!s.lesson}|${s.charges}|${s.ready}|${s.active}|${s.active ? Math.ceil(s.seconds * 4) : 0}`;
    if (sig === this._dashSig) return;
    this._dashSig = sig;
    // With an officer ahead the same button throws the kite
    b.classList.toggle('trap', !!s.trap);
    b.classList.toggle('lesson', !!s.lesson);
    b.setAttribute('aria-label', s.trap ? 'Throw the Kite Trap' : 'Fire Turbo Dash');
    b.querySelector('.dash-glyph').innerHTML = picture(s.trap ? 'patang' : 'boost', 50);
    b.querySelector('.dash-label').textContent = s.trap ? 'KITE' : t('hud.dash');
    this.el.dashCount.textContent = s.trap ? '!' : s.charges;
    b.classList.toggle('empty', s.charges === 0 && !s.active && !s.trap);
    b.classList.toggle('ready', s.ready);
    b.classList.toggle('active', s.active);
    b.disabled = !s.ready && !s.trap;
    this.el.dashRing.style.setProperty('--p', s.active && s.total ? String((s.seconds / s.total) * 100) : '0');
  }

  /** Active power-up chips with live countdowns. */
  setPowerups(list) {
    const row = this.el.puRow;
    for (const el of [...row.children]) if (!list.some((p) => p.id === el.dataset.pu)) el.remove();
    for (const p of list) {
      let el = row.querySelector(`[data-pu="${p.id}"]`);
      if (!el) {
        el = document.createElement('div');
        el.className = 'pu';
        el.dataset.pu = p.id;
        el.innerHTML = `<span>${picture(p.id, 40)}</span><small></small>`;
        row.appendChild(el);
      }
      const timed = p.charges == null, left = Math.ceil(p.seconds), text = timed ? `${left}` : `×${p.charges}`;
      if (timed) el.style.setProperty('--left', Math.max(0, Math.min(1, p.seconds / p.total)).toFixed(2));
      el.classList.toggle('low', timed && p.seconds < 3);
      const s = el.lastElementChild;
      if (s.textContent !== text) s.textContent = text;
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
      const s = streetOf(n.id)?.[1];
      $('map-sel-known').textContent = s ? `Known for: ${s.known}. ${s.how}` : n.id === 'data' ? 'Known for: free milk. Turn in here for a free shield.' : '';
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
    // A long shout takes two lines, so it has the place to itself
    while (box.children.length > ([...box.children].some((c) => c.textContent.length > 24) ? 1 : 2)) box.firstChild.remove();
    setTimeout(() => d.remove(), 950);
  }

  setCombo(mult, streak) {
    const el = document.getElementById('hud-combo');
    if (!el) return;
    if (mult > 1) {
      el.hidden = false;
      el.innerHTML = `${svgIcon('star', 13)} ×${mult} (${streak})`;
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
    this.el.toasts.querySelector('.toast')?.remove();   // one line of news at a time: a pile of them hid the runner
    this.el.toasts.appendChild(d);
    setTimeout(() => d.remove(), 1200);
  }

  /** Something worth knowing, said once. */
  tip(icon, title, text) {
    this.el.toasts.querySelector('.mission-card')?.remove();
    const d = document.createElement('div');
    d.className = 'mission-card tip-card';
    d.innerHTML = `<b>${picture(icon, 26)} ${title}</b><span>${text}</span>`;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.remove(), 5000);
  }

  /** A mission is done, and here is the next one. */
  missionCard({ text, next }) {
    this.el.toasts.querySelector('.mission-card')?.remove();
    const d = document.createElement('div');
    d.className = 'mission-card';
    d.innerHTML = `<b>${svgIcon('check', 15)} ${text}</b><span><em>NEW</em> ${next}</span>`;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.remove(), 3600);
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
    $('nav-mult').textContent = `×${multiplierOf(profile)}`;
    this._profile = profile;
    const allG = [...(profile.goals?.daily || []), ...(profile.goals?.weekly || [])];
    const snap = progressionSnap || this.progressionUI.manager?.getSnapshot();
    const mDot = $('missions-dot');
    if (mDot) mDot.hidden = !(allG.some((g) => g.done && !g.claimed) || snap?.dailyChallenges.some((c) => c.completed && !c.claimed));
    const dDot = $('daily-dot');
    if (dDot) dDot.hidden = (profile.dailyReward?.lastDay === dayKey());
    this.el.homeFar.textContent = `${Math.floor(profile.stats.farthest)}m`;
    this.el.homeRuns.textContent = profile.stats.runs;
    this.el.homeNotice.textContent = notices.join(' ');
    this.progressionUI.updateHomeBadge(snap);
  }

  // ------------------------------------------------------------ results ----
  _refreshReviveBtn(profile) {
    const btn = $('btn-revive');
    if (!btn) return;
    const rev = profile?.revives || 0, coins = profile?.coins || 0, n = this.revivePrice;
    btn.disabled = rev < n && coins < n * 100;
    btn.innerHTML = btn.disabled
      ? `${svgIcon('bolt', 18)} <span>Need ${n} ${n > 1 ? 'Revives' : 'Revive'} or ${(n * 100).toLocaleString()} Coins</span>`
      : `${svgIcon('bolt', 18)} <span>Revive &amp; Keep Running</span> ${rev >= n ? `<small class="res-rev-tag">USE ${n} OF ${rev}</small>` : `<small class="res-rev-tag res-rev-coin">${svgIcon('coin', 13)} ${(n * 100).toLocaleString()}</small>`}`;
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
        bestRunner = { c, prog };
      }
    }
    const titleEl = $('res-teaser-title');
    const ctaEl = $('res-teaser-cta');
    const barEl = $('res-teaser-bar');
    const subEl = $('res-teaser-sub');
    if (bestRunner) {
      const { c, prog } = bestRunner;
      const pct = Math.max(8, Math.min(100, Math.round((prog.have / prog.need) * 100)));
      card.hidden = false;
      if (titleEl) titleEl.innerHTML = `${svgIcon('runner', 15)} How to unlock ${c.name.split(' - ')[0]}`;
      if (ctaEl) ctaEl.textContent = 'RUNNERS';
      if (barEl) barEl.style.width = `${pct}%`;
      if (subEl) subEl.textContent = `${c.unlock.label}: ${Math.floor(prog.have).toLocaleString()} / ${prog.need.toLocaleString()}`;
      card.onclick = () => {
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
        const cost = upgradeCost(lv);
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
        this.shopReturn = 'results';
        this.bus.emit('ui:openShop');
        this.show('shop');
      };
      return;
    }
    card.hidden = true;
  }

  showResults({ score, distance, capsules, best, isPB, notes, catches = [], beatName, crashKind, profile, progressionSummary = null, progressionSnap = null }) {
    this._lastProfile = profile;
    this.setOnlineRank(null);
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

    const rankEl = $('res-rank');
    if (rankEl && progressionSnap) {
      const cur = progressionSnap.rankProgress.current;
      rankEl.textContent = cur.title.toUpperCase();
      rankEl.style.background = `linear-gradient(180deg, ${cur.palette[0]}, ${cur.palette[1]})`;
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

    const got = $('res-catch');
    got.hidden = !catches.length;
    got.innerHTML = `<h3>You caught <small>Bars fill up to your next prize</small></h3><ul>${catches.map((c) => `<li><img src="./images/icons/${c.icon}" alt=""><b>+${c.n}</b><span>${c.name}</span>${c.need ? `<i style="--p:${Math.min(100, 100 * c.have / c.need)}%"></i><small>${c.have.toLocaleString()} / ${c.need.toLocaleString()}</small>` : ''}</li>`).join('')}</ul>`;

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
    if (skip) skip.onclick = () => { finish(); };
    if (next) next.onclick = () => { idx++; render(); };
    this.show('cutscene');
    render();
  }

  showOfficerCallout(msg, who = 'CHACHA') {
    const el = $('officer-callout');
    if (!el) return;
    const img = $('callout-img');
    if (img && ART_ASSETS.officerPortrait) { img.src = ART_ASSETS.officerPortrait; img.hidden = !/rasheed/i.test(who); }
    if ($('callout-who')) $('callout-who').textContent = who;
    // Some lines already carry the speaker's name; the box prints it above
    if ($('callout-msg')) $('callout-msg').textContent = msg.replace(/^[A-Z ]+:\s*"?(.*?)"?$/, '$1');
    el.hidden = false;
    clearTimeout(this._calloutTimer);
    this._calloutTimer = setTimeout(() => { el.hidden = true; }, 4800);
  }

  hideOfficerCallout() { const el = $('officer-callout'); if (el) el.hidden = true; }

  showIntroBanner(text) {
    const el = $('intro-banner');
    const tx = $('intro-banner-text');
    if (!el || !tx) return;
    const offImg = ART_ASSETS.officerPortrait ? `<img src="${ART_ASSETS.officerPortrait}" alt="Chacha Rasheed" style="width:44px;height:44px;border-radius:12px;border:2px solid #facc15;object-fit:cover;flex:0 0 44px">` : '';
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
      ? `${svgIcon('rush', 14)} RUSH!`
      : `${svgIcon('rush', 14)} ${Math.floor(pct)}%`;
  }

  // --------------------------------------------------------- cosmetics -----
  renderCosmetics(profile, onSelect) {
    const grid = $('cosmetic-grid');
    if (!grid) return;
    const hadFocus = grid.contains(document.activeElement);
    grid.replaceChildren(...COSMETICS.map((c) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'rm-tile';
      tile.dataset.id = c.id;
      const locked = !profile.cosmetics.owned.includes(c.id);
      tile.classList.toggle('sel', profile.cosmetics.selected === c.id);
      tile.classList.toggle('lock', locked);
      tile.setAttribute('aria-label', `${c.name}${locked ? `, locked. To unlock: ${c.unlock.label}` : ''}`);
      tile.innerHTML = `<img src="./images/runners/${c.id}.webp" alt="" width="560" height="840" decoding="async"><i>${svgIcon(locked ? 'lock' : 'check', 15)}</i><b>${c.name.split(' - ')[0]}</b>${locked ? `<small>${c.unlock.label}</small>` : ''}`;
      tile.addEventListener('click', () => { this._viewRunner(c.id); });
      return tile;
    }));
    $('rm-count').textContent = `${COSMETICS.filter((c) => profile.cosmetics.owned.includes(c.id)).length}/${COSMETICS.length}`;
    this._profile = profile;
    $('rm-pick').onclick = () => { onSelect(this._viewed); };
    this._wornRunner = profile.cosmetics.selected;
    this._viewRunner(this._wornRunner);
    if (hadFocus) grid.querySelector('.view')?.focus();
  }

  /** Bring one runner to the front of the menu. They are not chosen until the button is pressed. */
  _viewRunner(id) {
    const c = cosmeticById(id), meta = characterMeta(id), worn = id === this._wornRunner, hero = $('rm-hero');
    const locked = !this._profile.cosmetics.owned.includes(id);
    if (this._viewed !== id) { hero.classList.remove('in'); void hero.offsetWidth; hero.classList.add('in'); }
    this._viewed = id;
    hero.src = `./images/runners/${id}.webp`;
    hero.alt = c.blurb;
    $('rm-name').textContent = c.name.split(' - ')[0];
    $('rm-role').textContent = meta.role;
    $('rm-power').innerHTML = locked ? `${svgIcon('lock', 16)}<span><b>To unlock: ${c.unlock.label}</b>${UNLOCK_HOW[c.unlock.stat]}</span>`
      : `${svgIcon('hyper', 16)}<span><b>${meta.specialName}</b>${meta.specialBlurb}</span>`;
    const pick = $('rm-pick');
    const p = unlockProgress(c, this._profile.stats);
    pick.classList.toggle('lock', locked);
    pick.style.setProperty('--p', `${(p.have / p.need) * 100}%`);
    pick.innerHTML = locked ? `${svgIcon('lock', 20)}<span>Locked<small>${Math.floor(p.have).toLocaleString()} / ${p.need.toLocaleString()}</small></span>`
      : worn ? `${svgIcon('check', 20)} ${t('cos.selected')}` : t('cos.select');
    pick.disabled = worn || locked;
    for (const tile of $('cosmetic-grid').children) {
      tile.classList.toggle('view', tile.dataset.id === id);
      tile.setAttribute('aria-pressed', tile.dataset.id === id);
    }
  }

  // -------------------------------------------------------------- shop -----
  renderShop(profile, kitePicture) {
    this._shopArgs = [profile, kitePicture];
    $('shop-coins').textContent = Math.floor(profile.coins).toLocaleString();
    const tab = this._shopTab ||= 'boosts', deal = dealOf(profile), body = $('shop-body');
    for (const b of document.querySelectorAll('#shop-tabs [data-tab]')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    const cost = (n) => `${svgIcon('coin', 15)} ${n.toLocaleString()}`;
    const btn = (act, label, price, cls = '') => `<button type="button" class="sh-buy ${cls}" data-act='${JSON.stringify(act)}' ${price > profile.coins ? 'aria-disabled="true"' : ''}>${label}</button>`;
    const card = (color, art, name, text, foot, tag = '') => `<article class="sh-card"><div class="sh-art" style="--c:${color}">${art}${tag}</div><h3>${name}</h3>${text ? `<p>${text}</p>` : ''}<div class="sh-foot">${foot}</div></article>`;
    const have = (n) => `<span class="sh-have">×${n}</span>`;
    const boost = (id) => {
      const d = BOOSTS[id], n = id === 'revive' ? profile.revives : profile.bag[id], one = boostPrice(profile, id), five = boostPrice(profile, id, PACK);
      const was = deal === id ? `<s>${d.price}</s> ` : '';
      return card(d.color, picture(d.icon, 88), d.name, d.text,
        btn(['buyBoost', { id, n: 1 }], `${was}${cost(one)}`, one) + btn(['buyBoost', { id, n: PACK }], `<small>${PACK} for</small> ${cost(five)}`, five, 'alt'),
        have(n) + (deal === id ? '<span class="sh-deal">40% off today</span>' : ''));
    };
    const wear = (kind, id, d, art, color, text) => {
      const mine = profile[kind], on = mine.selected === id;
      const foot = on ? `<span class="sh-on">${svgIcon('check', 16)} ${kind === 'kites' ? 'Wearing' : 'Using'}</span>`
        : mine.owned.includes(id) ? btn(['pick', { kind, id }], kind === 'kites' ? 'Wear' : 'Use', 0, 'alt') : d.price == null ? `<span class="sh-have" style="position:static">${Math.min(profile.streets[id], STREETS[id].need)} / ${STREETS[id].need} ${STREETS[id].unit}</span>`
        : btn(['pick', { kind, id }], cost(d.price), d.price);
      return card(color, art, d.name, text, foot);
    };
    const pages = {
      boosts: () => {
        const m = skippable(profile), price = skipPrice(profile), order = Object.keys(BOOSTS).sort((a, b) => (b === deal) - (a === deal));
        return `<div class="sh-grid">${order.map(boost).join('')}${m ? card('#7c3aed', picture('skip', 88), 'Mission Skip', `Finishes this one now: ${m.text}.`, btn(['skipMission'], cost(price), price)) : ''}</div>
          <p class="footnote">Start boosts appear as buttons in the first seconds of a run. Tap the ones you want to use.</p>`;
      },
      style: () => `<h3 class="sh-h">Kites</h3><div class="sh-grid">${Object.entries(KITES).map(([id, d]) => wear('kites', id, d, `<img class="sh-kite" src="${kitePicture(id)}" alt="">`, '#7cc7ef')).join('')}</div>
          <p class="footnote">Your runner steals it and carries it all the way. Mehki, the Cyber-Bot and Rex don't wear one on their backs.</p>
          <h3 class="sh-h">Rides</h3><div class="sh-grid">${Object.entries(RIDES).map(([id, d]) => wear('rides', id, d, picture(d.icon, 88), d.color, d.text)).join('')}</div>
          <p class="footnote">This is what a Ride Pass gives you.</p>
          <h3 class="sh-h">Ride paint and lights</h3><div class="sh-grid">${Object.entries(PAINTS).map(([id, d]) => wear('paints', id, d, `<i class="sh-paint" style="--b:${d.body || '#16a34a'};--t:${d.trim || '#ec4899'};--g:${d.glow || 'transparent'};--f:${d.tint || 'none'}">${picture('rickshaw', 72)}</i>`, d.body || '#7cc7ef', STREETS[id]?.how)).join('')}</div>
          <p class="footnote">Goes on the cycle and the rickshaw. Every paint but the factory one lights up the road. The last five are won on the street, not bought.</p>
          <h3 class="sh-h">Horns</h3><div class="sh-grid">${Object.entries(HORNS).map(([id, d]) => wear('horns', id, d, svgIcon('horn', 64), '#f59e0b')).join('')}</div>`,
      upgrades: () => `<div class="sh-grid">${POWERUP_IDS.map((id) => {
        const d = POWERUPS[id], lv = profile.upgrades[id] || 1, price = upgradeCost(lv);
        return card(`#${d.color.toString(16).padStart(6, '0')}`, picture(id, 88), d.name, d.blurb,
          `<span class="lv-pips" role="img" aria-label="Level ${lv} of 5">${[1, 2, 3, 4, 5].map((n) => `<i${n <= lv ? ' class="on"' : ''}></i>`).join('')}</span>`
          + (lv >= 5 ? `<span class="sh-on">${svgIcon('check', 16)} Top level</span>` : btn(['upgrade', id], cost(price), price)));
      }).join('')}</div><p class="footnote">Each level makes the power-up last longer, or lets you carry one more.</p>`,
      boxes: () => `<div class="sh-grid sh-wide">${Object.entries(BOXES).map(([id, b]) => card(b.color, picture(`box${id}`, 132), b.name,
        `<span class="sh-odds">${b.prizes.map((p) => `<span>${p.text}</span><b>${p.odds}%</b>`).join('')}</span>`, btn(['openBox', id], `Open ${cost(b.price)}`, b.price))).join('')}</div>`
    };
    body.innerHTML = pages[tab]();
  }

  _prizeScene(kind, extra = '') {
    return `<i class="pz-rays" style="--c:${BOXES[kind].color}"></i><div class="pz-box">${boxPic(kind, 230)}</div><div class="pz-coins">${Array.from({ length: 16 }, (_, i) => `<i style="--a:${(i * 137) % 100 - 50};--d:${(i % 5) * 0.05}s">${picture('coin', 34)}</i>`).join('')}</div>${extra}<div class="pz-out" role="status"></div>`;
  }

  _prizeOut(prize, label, kitePicture) {
    return `<div class="pz-art">${prize.kite ? `<img class="sh-kite" src="${kitePicture(prize.kite)}" alt="">` : svgIcon(prize.icon, 110)}</div><b>${prize.text}</b><button type="button" class="sh-buy">${label}</button>`;
  }

  showPrize(kind, prize, kitePicture) {
    const el = $('prize');
    el.className = 'prize';
    el.innerHTML = this._prizeScene(kind);
    el.querySelector('.pz-out').innerHTML = this._prizeOut(prize, 'Collect', kitePicture);
    el.hidden = false;
    this.bus.emit('sfx', 'rustle');
    const show = () => { if (el.classList.contains('open')) return; el.classList.add('open'); this.bus.emit('sfx', 'rewardUnlock'); el.querySelector('button').focus(); };
    clearTimeout(this._prizeT);
    this._prizeT = setTimeout(show, 1100);
    el.onclick = () => { if (!el.classList.contains('open')) { clearTimeout(this._prizeT); show(); } else el.hidden = true; };
  }

  /**
   * The chests caught in a run, opened one tap at a time or all together.
   * @param {() => object} open opens one for real and says what was in it
   * @param {() => void} done called once, after the last
   */
  showChests(n, open, done) {
    const el = $('prize');
    let left = n, since = 0;
    clearTimeout(this._prizeT);
    const reveal = (html, cls) => {
      el.querySelector('.pz-out').innerHTML = html;
      el.classList.add('open', ...cls);
      since = performance.now();
      this.bus.emit('sfx', 'rewardUnlock');
      el.querySelector('.pz-out button').focus({ preventScroll: true });
    };
    const label = () => (left ? `Next chest (${left} left)` : 'Collect');
    const closed = () => {
      el.className = 'prize chests';
      el.innerHTML = this._prizeScene('truck', `<div class="pz-head"><b>${n > 1 ? `${n} CHESTS CAUGHT!` : 'YOU CAUGHT A CHEST!'}</b>${n > 1 ? `<span>Chest ${n - left + 1} of ${n}</span>` : ''}</div><div class="pz-foot"><button type="button" class="sh-buy">Tap to open</button>${left > 1 ? `<button type="button" class="pz-all">Open all ${left}</button>` : ''}</div>`);
      el.hidden = false;
      since = performance.now();
      this.bus.emit('sfx', 'rustle');
      el.querySelector('.pz-foot button').focus({ preventScroll: true });
    };
    el.onclick = (e) => {
      if (performance.now() - since < 450) return;   // still tapping from the run
      if (el.classList.contains('open')) {
        if (left) return closed();
        el.hidden = true;
        return done();
      }
      if (!e.target.closest('.pz-all')) { left--; return reveal(this._prizeOut(open(), label()), []); }
      const got = Array.from({ length: left }, open), coins = got.reduce((s, p) => s + (p.coins || 0), 0), rest = new Map();
      left = 0;
      for (const p of got) if (!p.coins) rest.set(p.text, { icon: p.icon, n: (rest.get(p.text)?.n || 0) + 1 });
      reveal(`<ul class="pz-list">${coins ? `<li>${picture('coin', 44)} ${coins.toLocaleString()} coins</li>` : ''}${[...rest].map(([text, p]) => `<li>${svgIcon(p.icon, 44)} ${text} ×${p.n}</li>`).join('')}</ul><button type="button" class="sh-buy">Collect</button>`, ['all']);
    };
    closed();
  }

  /** Boosts from the bag that can still be used at the start of this run. */
  setOffers(ids, bag, left = 6) {
    const row = $('start-boosts');
    row.classList.toggle('in', row.hidden);
    row.hidden = !ids.length;
    row.style.setProperty('--gone', `${left - 6}s`);
    row.innerHTML = ids.map((id, i) => `<button type="button" data-boost="${id}" style="--c:${BOOSTS[id].color}" aria-label="Use ${BOOSTS[id].name}">${picture(BOOSTS[id].icon, 48)}<i>${bag[id]}</i><b>${BOOSTS[id].name.replace(/ (Start|Booster|Trap Start)$/, '')}</b><kbd>${i + 1}</kbd></button>`).join('');
  }

  _tapOffer(b) { this.bus.emit('ui:useBoost', b.dataset.boost); }

  /** What the genie holds out, in the same row; `won` when it is theirs. Null puts it away. */
  setGift(gift, won = false) {
    const row = $('start-boosts');
    if (!gift) { if (row.querySelector('.gift')) { row.hidden = true; row.innerHTML = ''; } return; }
    row.hidden = false;
    row.classList.remove('in');
    row.innerHTML = `<div class="gift${won ? ' won' : ''}">${picture(gift.icon, 64)}<b>${gift.name}</b></div>`;
  }

  setRide(n, ride) {
    const sig = `${n}${ride}`, b = $('btn-ride');
    if (sig === this._rideSig) return;
    this._rideSig = sig;
    b.hidden = !n;
    if (n) b.innerHTML = `${picture(ride, 50)}<i>${n}</i><b>Ride</b><kbd>R</kbd>`;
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
    const dr = { ...profile.dailyReward, streak: dailyStreak(profile.dailyReward) };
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

  // ---------------------------------------------------------- missions -----
  /** The three open missions, wherever they are shown: missions screen, pause and results. */
  renderMissions(view, profile) {
    const done = profile.stats.missions, mult = multiplierOf(profile), left = PER_LEVEL - (done % PER_LEVEL);
    const html = `<b class="ms-head"><span>${done < MISSIONS ? `${done} of ${MISSIONS} done` : `All ${MISSIONS} done. Bonus missions`}</span>`
      + `<em>${mult < MAX_MULTIPLIER ? `${left} more for ×${mult + 1} score` : `×${mult} score`}</em></b>` + view.map((m) => `
        <div class="ms-row">
          <span>${m.text}</span><small>${Math.floor(m.have).toLocaleString()}/${m.target.toLocaleString()}</small>
          <i style="--p:${Math.floor((m.have / m.target) * 100)}%"></i>
        </div>`).join('');
    for (const el of document.querySelectorAll('[data-missions]')) el.innerHTML = html;
  }

  // ------------------------------------------------------ online scores -----
  setOnlineRank(rank, today = false) {
    const el = $('res-online');
    el.hidden = !rank;
    if (rank) el.innerHTML = `${svgIcon('trophy', 15)} You are number ${rank.toLocaleString()} online ${today ? "on today's street" : 'this week'}`;
  }

  async _loadRanks(period) {
    this._period = period;
    const player = this._profile.player, list = $('ranks-list'), note = $('ranks-note');
    for (const [id, p] of [['btn-ranks-day', 'day'], ['btn-ranks-week', 'week'], ['btn-ranks-all', 'all']]) $(id).setAttribute('aria-pressed', p === period);
    $('ranks-join').hidden = !!player.name;
    $('ranks-you').hidden = !player.name;
    $('ranks-name-shown').textContent = player.name;
    note.textContent = 'Loading…';
    list.replaceChildren();
    let board;
    try { board = await loadBoard(period, player.id); } catch (e) {
      $('ranks-join').hidden = true;   // nothing to join
      if (this._period === period) note.textContent = e.said || 'The score table cannot be reached right now. Your runs still count on this device.';
      return;
    }
    if (this._period !== period) return;
    note.textContent = board.players ? `${board.players.toLocaleString()} ${board.players === 1 ? 'runner' : 'runners'} ${{ day: "on today's street", week: 'this week', all: 'so far' }[period]}` : period === 'day' ? 'Nobody has run the daily street yet today. Be the first.' : 'Nobody is on the table yet. Be the first.';
    const row = (r) => {
      const li = document.createElement('li');
      li.className = `rk${r.me ? ' me' : ''}${r.rank <= 3 ? ` top${r.rank}` : ''}`;
      li.innerHTML = `<b class="rk-n">${r.rank}</b><img src="./images/runners/${cosmeticById(r.runner).id}.webp" alt="" width="560" height="840" loading="lazy"><span class="rk-who"><b></b><small>${r.distance.toLocaleString()} m</small></span><b class="rk-s">${r.score.toLocaleString()}</b>`;
      li.querySelector('.rk-who b').textContent = r.name;   // typed by strangers: text only
      return li;
    };
    list.replaceChildren(...board.rows.map(row));
    if (board.me && !board.rows.some((r) => r.me)) list.append(row(board.me));
  }

  async _joinRanks() {
    const profile = this._profile, err = $('ranks-error'), btn = $('btn-ranks-join');
    const player = { id: profile.player.id || newPlayerId(), name: $('ranks-name').value.trim() };
    err.textContent = '';
    btn.disabled = true;
    try {
      await submitScore(profile, { score: profile.stats.bestScore, distance: profile.stats.farthest, career: true }, player);
      profile.player = player;
      this.bus.emit('ui:saved');
      this._loadRanks('all');
    } catch (e) { err.textContent = e.said || 'The score table cannot be reached right now. Try again later.'; }
    btn.disabled = false;
  }

  async _leaveRanks() {
    const profile = this._profile;
    try { await leaveBoard(profile.player.id); } catch { $('ranks-note').textContent = 'Could not reach the table, so you are still on it. Try again later.'; return; }
    profile.player = { id: '', name: '' };
    this.bus.emit('ui:saved');
    this._loadRanks(this._period);
  }

  // ------------------------------------------------------------- goals -----
  renderGoals(goals, onClaim) {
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

        if (g.done && !g.claimed && onClaim) {
          const btn = document.createElement('button');
          btn.className = 'btn btn-primary';
          btn.type = 'button';
          btn.style.minHeight = '36px';
          btn.style.fontSize = '12px';
          btn.style.marginTop = '6px';
          btn.innerHTML = `Claim ${svgIcon('coin', 13)} +${g.reward} Coins`;
          btn.addEventListener('click', () => { onClaim(g); });
          li.appendChild(btn);
        } else if (g.claimed) {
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
