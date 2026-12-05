import { t, applyStaticStrings } from './i18n.js';
import { COSMETICS, cosmeticById, characterMeta, unlockProgress } from '../game/Cosmetics.js';
import { POWERUPS, POWERUP_IDS } from '../game/Powerups.js';
import { dayKey } from '../game/Goals.js';
import { ART_ASSETS } from '../world/ArtAssets.js';
import { MENU_ART } from '../world/MenuArt.js';
import { STORY_PANELS } from '../world/StoryArt.js';
import { LAHORE_NODES, LAHORE_NODE_LIST, renderLahoreMiniMap, renderFullLahoreMap } from '../world/LahoreMap.js';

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
      cosmetics: $('screen-cosmetics'), goals: $('screen-goals'), story: $('screen-story'), map: $('screen-map'), cutscene: $('screen-cutscene'), shop: $('screen-shop'), daily: $('screen-daily')
    };
    this.hud = $('hud');
    this.el = {
      distance: $('hud-distance'), score: $('hud-score'), best: $('hud-best'),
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
    click('btn-map', () => { if (window.__game?._openCityMap) window.__game._openCityMap(); else this.bus.emit('ui:map'); });
    click('btn-story-back', () => this.show('home'));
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
    click('btn-shop', () => { this.bus.emit('ui:openShop'); this.show('shop'); });
    click('btn-shop-back', () => this.show('home'));
    click('btn-daily', () => { this.bus.emit('ui:openDaily'); this.show('daily'); });
    click('btn-daily-back', () => this.show('home'));
    click('btn-daily-claim', () => this.bus.emit('ui:claimDaily'));
    click('btn-tap-stage', () => this.bus.emit('ui:play'));
    click('btn-top-revives', () => { this.bus.emit('ui:openShop'); this.show('shop'); });
    click('btn-top-coins', () => { this.bus.emit('ui:openShop'); this.show('shop'); });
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
    click('btn-goals', () => this.show('goals'));
    click('btn-goals-back', () => this.show('home'));
    click('btn-cosmetics', () => this.show('cosmetics'));
    click('btn-cos-back', () => this.show('home'));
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
    for (const [k, el] of Object.entries(this.screens)) if (el) el.hidden = k !== name;
    this.hud.hidden = name !== null;
    this.current = name;
    if (name !== null) this.setForkPrompt(false);
    this.bus.emit('ui:screen', name);
  }
  showGame() {
    for (const el of Object.values(this.screens)) if (el) el.hidden = true;
    this.hud.hidden = false;
    if (!document.getElementById('lahore-minimap')?.innerHTML) this.updateMiniMap('junction', new Set(['junction']));
    this.current = null;
    this.bus.emit('ui:screen', null);
  }

  // ----------------------------------------------------------------- HUD ---
  setHud({ distance, score, best, capsules, beat }) {
    if (distance != null) this.el.distance.innerHTML = `${Math.floor(distance)}<small>m</small>`;
    if (score != null) this.el.score.textContent = Math.floor(score).toLocaleString();
    if (best != null) this.el.best.textContent = best > 0 ? `BEST ${Math.floor(best).toLocaleString()}` : '';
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
    el.innerHTML = `<span class="fork-sign">↰ ${leftName || 'LEFT'}</span> <span class="fork-mid">${isThreeWay ? '↑ STRAIGHT' : 'TURN ' + dist + 'm'}</span> <span class="fork-sign">${rightName || 'RIGHT'} ↱</span>`;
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
    const sig = list.map((p) => `${p.id}:${p.charges ?? Math.ceil(p.seconds)}`).join('|');
    if (sig === this._puSig) return;      // avoid rebuilding the DOM every frame
    this._puSig = sig;
    row.textContent = '';
    for (const p of list) {
      const el = document.createElement('div');
      el.className = `pu pu-${p.id}`;
      const g = document.createElement('b');
      g.textContent = p.glyph;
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
      if ($('map-progress')) $('map-progress').textContent = `Explored ${discovered?.size || 1} / ${LAHORE_NODE_LIST.length} Lahore Roads & Chowks • Tap any Chowk to start there!`;
      if ($('map-sel-name')) $('map-sel-name').textContent = n.name;
      if ($('map-sel-branches')) $('map-sel-branches').textContent = `↰ ${LAHORE_NODES[n.left]?.short || ''}   |   ${LAHORE_NODES[n.right]?.short || ''} ↱`;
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
      el.textContent = `⚡ ×${mult} (${streak})`;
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

  // --------------------------------------------------------------- home ----
  setHome(profile, notices = []) {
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
  }

  // ------------------------------------------------------------ results ----
  showResults({ score, distance, capsules, best, isPB, notes }) {
    $('res-score').textContent = Math.floor(score).toLocaleString();
    $('res-distance').textContent = `${Math.floor(distance)}m`;
    $('res-caps').textContent = capsules;
    $('res-best').textContent = Math.floor(best).toLocaleString();
    $('res-pb').hidden = !isPB;
    const ul = $('res-notes');
    ul.textContent = '';
    for (const n of notes || []) {
      const li = document.createElement('li');
      li.textContent = n;
      ul.appendChild(li);
    }
    this.show('results');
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
      if ($('btn-cs-next')) $('btn-cs-next').textContent = idx === STORY_PANELS.length - 1 ? 'RUN! 🏃' : 'NEXT ▶';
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
    this._calloutTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  showIntroBanner(text) {
    const el = $('intro-banner');
    const tx = $('intro-banner-text');
    if (!el || !tx) return;
    const offImg = ART_ASSETS.officerPortrait ? `<img src="${ART_ASSETS.officerPortrait}" alt="Officer" style="width:44px;height:44px;border-radius:12px;border:2px solid #facc15;object-fit:cover;flex:0 0 44px">` : '';
    tx.innerHTML = `<span style="display:flex;align-items:center;gap:10px">${offImg}<span>${text}</span></span>`;
    el.hidden = false;
    clearTimeout(this._introTimer);
    this._introTimer = setTimeout(() => { el.hidden = true; }, 3400);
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
    el.textContent = active ? '🔥 LAHORE RUSH 2X!' : `🔥 RUSH ${Math.floor(pct)}%`;
  }

  // --------------------------------------------------------- cosmetics -----
  renderCosmetics(profile, onSelect, onBuy) {
    const grid = $('cosmetic-grid');
    if (!grid) return;
    grid.textContent = '';
    for (const c of COSMETICS) {
      const owned = profile.cosmetics.owned.includes(c.id);
      const sel = profile.cosmetics.selected === c.id;
      const card = document.createElement('button');
      card.className = `card${sel ? ' sel' : ''}${owned ? '' : ' locked'}`;
      card.type = 'button';
      const sw = document.createElement('div');
      sw.className = 'swatches';
      for (const col of [c.jacket, c.accent, c.trousers, c.capsule]) {
        const i = document.createElement('i');
        i.style.background = `#${col.toString(16).padStart(6, '0')}`;
        sw.appendChild(i);
      }
      const b = document.createElement('b');
      b.textContent = `${c.name}${sel ? ' ✓' : ''}`;
      const role = document.createElement('small');
      role.style.color = '#fde047';
      const meta = characterMeta(c.id);
      role.textContent = meta.role || '';
      const s2 = document.createElement('small');
      if (owned) {
        s2.textContent = sel ? 'Equipped — ' + c.blurb : 'Tap to equip — ' + c.blurb;
      } else {
        const canBuy = meta.price > 0 && (profile.coins || 0) >= meta.price;
        s2.textContent = canBuy
          ? `Tap to unlock for 🪙 ${meta.price.toLocaleString()} coins!`
          : `🪙 ${meta.price.toLocaleString()} coins (or ${c.unlock.label})`;
      }
      if (ART_ASSETS.rumiPortrait && (c.id === 'harbor-standard' || c.id === 'storm-courier')) {
        const av = document.createElement('img');
        av.src = ART_ASSETS.rumiPortrait;
        av.alt = c.name;
        av.style.cssText = 'width:68px;height:68px;border-radius:14px;border:2.5px solid #facc15;object-fit:cover;margin:0 auto 4px;display:block';
        card.append(av);
      }
      card.append(b, role, sw, s2);
      card.addEventListener('click', () => {
        this.bus.emit('sfx', 'ui');
        if (owned) onSelect(c.id);
        else if (onBuy) onBuy(c.id);
      });
      grid.appendChild(card);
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
    revCard.innerHTML = `<b>⚡ Revive Token (Owned: ${profile.revives || 0})</b><small>Continue running right where you fell with brief invulnerability.</small>`;
    const revBtn = document.createElement('button');
    revBtn.className = 'btn btn-primary';
    revBtn.type = 'button';
    revBtn.style.minHeight = '40px';
    revBtn.style.fontSize = '13px';
    revBtn.textContent = 'Buy 1 Revive — 🪙 150';
    revBtn.disabled = (profile.coins || 0) < 150;
    revBtn.addEventListener('click', () => { this.bus.emit('sfx', 'ui'); onBuyRevive(); });
    revCard.appendChild(revBtn);
    grid.appendChild(revCard);

    // 7 Power-Up Upgrade cards (Lv 1 -> Lv 5)
    for (const id of POWERUP_IDS) {
      const def = POWERUPS[id];
      const lv = profile.upgrades?.[id] || 1;
      const cost = lv * 200;
      const card = document.createElement('div');
      card.className = 'shop-card';
      const art = id === 'rickshaw' && ART_ASSETS.rickshawPortrait ? `<img src="${ART_ASSETS.rickshawPortrait}" alt="Rickshaw" style="width:52px;height:52px;border-radius:10px;object-fit:cover;float:right;margin-left:8px;border:2px solid #facc15">` : '';
      card.innerHTML = `${art}<b>${def.glyph} ${def.name} (Lv ${lv}/5)</b><small>${def.blurb}</small>`;
      const btn = document.createElement('button');
      btn.className = lv >= 5 ? 'btn btn-quiet' : 'btn btn-primary';
      btn.type = 'button';
      btn.style.minHeight = '40px';
      btn.style.fontSize = '13px';
      btn.textContent = lv >= 5 ? 'MAX LEVEL ✓' : `Upgrade to Lv ${lv + 1} — 🪙 ${cost}`;
      btn.disabled = lv >= 5 || (profile.coins || 0) < cost;
      btn.addEventListener('click', () => { this.bus.emit('sfx', 'ui'); onUpgrade(id, cost); });
      card.appendChild(btn);
      grid.appendChild(card);
    }
  }

  // ------------------------------------------------------------- daily -----
  renderDaily(profile, onClaim) {
    const REWARDS = [
      { day: 1, label: '🪙 150 Coins', coins: 150 },
      { day: 2, label: '🪙 250 Coins', coins: 250 },
      { day: 3, label: '⚡ +1 Revive', revives: 1 },
      { day: 4, label: '🪙 400 Coins', coins: 400 },
      { day: 5, label: '🪙 500 Coins', coins: 500 },
      { day: 6, label: '⚡ +2 Revives', revives: 2 },
      { day: 7, label: '🪙 1,000 Coins', coins: 1000 }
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
        div.innerHTML = `<b>Day ${r.day}${isClaimed ? ' ✓' : ''}</b><small>${r.label}</small>`;
        grid.appendChild(div);
      }
    }
    const btn = $('btn-daily-claim');
    const sub = $('daily-sub');
    if (btn) {
      btn.disabled = claimedToday;
      btn.textContent = claimedToday ? 'Already Claimed Today ✓' : `Claim Day ${nextDay} Reward`;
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
        li.textContent = '—';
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
        val.textContent = g.done ? '✓' : `${Math.floor(g.progress).toLocaleString()}/${g.target.toLocaleString()}`;
        head.append(name, val);
        const small = document.createElement('small');
        small.textContent = `Reward: 🪙 +${g.reward} coins`;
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
          btn.textContent = `Claim 🪙 +${g.reward} Coins`;
          btn.addEventListener('click', () => { this.bus.emit('sfx', 'ui'); onClaim(g); });
          li.appendChild(btn);
        } else if (g.done && claimed.has(g.key)) {
          const tag = document.createElement('small');
          tag.style.color = '#4ade80';
          tag.textContent = 'Reward Claimed ✓';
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
