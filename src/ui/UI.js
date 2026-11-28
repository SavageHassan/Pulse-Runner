import { t, applyStaticStrings } from './i18n.js';
import { COSMETICS, cosmeticById, unlockProgress } from '../game/Cosmetics.js';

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
      cosmetics: $('screen-cosmetics'), goals: $('screen-goals'), story: $('screen-story')
    };
    this.hud = $('hud');
    this.el = {
      distance: $('hud-distance'), score: $('hud-score'), best: $('hud-best'),
      caps: $('hud-caps'), beat: $('hud-beat'), ghost: $('hud-ghost'), ghostText: $('hud-ghost-text'),
      toasts: $('toasts'), fork: $('fork-prompt'), fps: $('fps'),
      surgeRail: $('surge-rail'), surgeFill: $('surge-fill'), surgeGap: $('surge-gap'),
      surgeEdge: $('surge-edge'), puRow: $('pu-row'),
      dashBtn: $('btn-dash'), dashCount: $('dash-count'), dashRing: $('dash-ring'),
      homeBest: $('home-best'), homeFar: $('home-far'), homeRuns: $('home-runs'), homeNotice: $('home-notice')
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
  setForkPrompt(on) { this.el.fork.hidden = !on; }

  /**
   * Chase meter. `meter` is remaining cushion (1 = safe), `threat` rises as
   * the Surge closes and also drives the dark water creeping up the screen,
   * which is what sells the chase before the wall itself is in frame.
   */
  setSurge(state) {
    if (!state) { this.el.surgeRail.hidden = true; this.el.surgeEdge.style.opacity = '0'; return; }
    this.el.surgeRail.hidden = false;
    this.el.surgeFill.style.width = `${Math.round(state.meter * 100)}%`;
    this.el.surgeGap.textContent = `${Math.round(state.gap)}m`;
    this.el.surgeRail.classList.toggle('near', state.threat > 0.45);
    this.el.surgeEdge.style.opacity = String(Math.min(0.72, state.threat * 0.85));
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

  // --------------------------------------------------------- cosmetics -----
  renderCosmetics(profile, onSelect) {
    const grid = $('cosmetic-grid');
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
      b.textContent = c.name;
      const s = document.createElement('small');
      if (owned) s.textContent = c.blurb;
      else {
        const p = unlockProgress(c, profile.stats);
        s.textContent = `${c.unlock.label} — ${Math.floor(p.have).toLocaleString()} / ${p.need.toLocaleString()}`;
      }
      card.append(b, sw, s);
      card.setAttribute('aria-label', `${c.name}${owned ? '' : ' (locked)'}`);
      if (owned) card.addEventListener('click', () => { this.bus.emit('sfx', 'ui'); onSelect(c.id); });
      grid.appendChild(card);
    }
  }

  // ------------------------------------------------------------- goals -----
  renderGoals(goals) {
    const draw = (listEl, items) => {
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
        small.textContent = `+${g.reward} score bonus`;
        const bar = document.createElement('div');
        bar.className = 'bar';
        const fill = document.createElement('i');
        fill.style.width = `${Math.min(100, (g.progress / g.target) * 100)}%`;
        bar.appendChild(fill);
        li.append(head, small, bar);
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
