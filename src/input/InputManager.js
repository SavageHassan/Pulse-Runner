import { CONFIG } from '../core/Config.js';
import { log } from '../core/Log.js';

export const ACTIONS = { LEFT: 'left', RIGHT: 'right', JUMP: 'jump', SLIDE: 'slide', PAUSE: 'pause', DASH: 'dash' };

/**
 * Unified input: touch swipes (or tap zones), keyboard, gamepad.
 *
 * Fairness rules implemented here:
 *  - A gesture produces exactly one action (no double lane changes from one swipe).
 *  - Actions go into a short buffer so an early input still fires when it becomes
 *    legal (e.g. pressing jump 100 ms before landing).
 *  - Simultaneous/conflicting inputs in one frame resolve to the strongest axis.
 */
export class InputManager {
  constructor(element, settings) {
    this.el = element;
    this.settings = settings;
    this.queue = [];
    this.enabled = false;
    this.lastActionAt = new Map();
    this.touch = null;
    this.hasTouch = false;
    this.hasGamepad = false;
    this.gamepadPrev = {};
    this.heldJump = false;
    this._bound = [];
    this._attach();
  }

  setSettings(s) { this.settings = s; }
  setEnabled(v) { this.enabled = v; if (!v) { this.queue.length = 0; this.touch = null; } }

  get swipeMinPx() {
    // sensitivity 10 (twitchy) .. 90 (deliberate) maps to pixel threshold
    const s = this.settings?.sensitivity ?? CONFIG.input.swipeMinPx;
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    return Math.max(12, s * (dpr > 1.5 ? 1.0 : 0.85));
  }

  _on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    this._bound.push(() => target.removeEventListener(type, fn, opts));
  }

  _attach() {
    const el = this.el;
    // ---- Pointer events cover touch, pen and mouse with one path. -----------
    if (globalThis.PointerEvent) {
      this._on(el, 'pointerdown', (e) => this._down(e.pointerId, e.clientX, e.clientY, e.pointerType), { passive: true });
      this._on(el, 'pointermove', (e) => this._move(e.pointerId, e.clientX, e.clientY), { passive: true });
      this._on(el, 'pointerup', (e) => this._up(e.pointerId, e.clientX, e.clientY), { passive: true });
      this._on(el, 'pointercancel', () => { this.touch = null; }, { passive: true });
    } else {
      // Fallback for very old webviews.
      this._on(el, 'touchstart', (e) => { const t = e.changedTouches[0]; this._down(t.identifier, t.clientX, t.clientY, 'touch'); }, { passive: true });
      this._on(el, 'touchmove', (e) => { const t = e.changedTouches[0]; this._move(t.identifier, t.clientX, t.clientY); }, { passive: true });
      this._on(el, 'touchend', (e) => { const t = e.changedTouches[0]; this._up(t.identifier, t.clientX, t.clientY); }, { passive: true });
      this._on(el, 'touchcancel', () => { this.touch = null; }, { passive: true });
    }
    // Chrome/Safari page gestures must not steal a swipe.
    this._on(el, 'contextmenu', (e) => e.preventDefault());
    this._on(el, 'gesturestart', (e) => e.preventDefault());

    // ---- Keyboard (desktop + editor testing + accessibility) ---------------
    this._on(globalThis, 'keydown', (e) => {
      if (e.repeat) return;
      const a = KEYMAP[e.code] || KEYMAP[e.key];
      if (!a) return;
      if (a === ACTIONS.JUMP) this.heldJump = true;
      this.push(a, 'key');
      if (['ArrowUp', 'ArrowDown', 'Space', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    this._on(globalThis, 'keyup', (e) => {
      const a = KEYMAP[e.code] || KEYMAP[e.key];
      if (a === ACTIONS.JUMP) this.heldJump = false;
    });

    this._on(globalThis, 'gamepadconnected', () => { this.hasGamepad = true; log.info('gamepad connected'); });
    this._on(globalThis, 'gamepaddisconnected', () => { this.hasGamepad = false; });
    this._on(globalThis, 'blur', () => { this.heldJump = false; this.touch = null; });
  }

  dispose() { for (const off of this._bound) off(); this._bound.length = 0; }

  _down(id, x, y, type) {
    if (type === 'touch') this.hasTouch = true;
    // Only the first active pointer drives the runner; extra fingers are ignored
    // so a two-finger grab cannot produce two lane changes.
    if (this.touch) return;
    this.heldJump = false;
    this.touch = { id, x0: x, y0: y, x, y, t0: performance.now() / 1000, fired: false };
  }
  _move(id, x, y) {
    const t = this.touch;
    if (!t || t.id !== id) return;
    t.x = x; t.y = y;
    if (t.fired || this.settings?.tapZones) return;
    const dx = x - t.x0, dy = y - t.y0;
    const min = this.swipeMinPx;
    if (Math.abs(dx) < min && Math.abs(dy) < min) return;
    // Resolve the dominant axis once, then lock the gesture.
    if (Math.abs(dx) > Math.abs(dy)) this.push(dx > 0 ? ACTIONS.RIGHT : ACTIONS.LEFT, 'swipe');
    else this.push(dy < 0 ? ACTIONS.JUMP : ACTIONS.SLIDE, 'swipe');
    t.fired = true;
  }
  _up(id, x, y) {
    const t = this.touch;
    if (!t || t.id !== id) { return; }
    this.touch = null;
    const dt = performance.now() / 1000 - t.t0;
    if (t.fired) return;
    const dx = x - t.x0, dy = y - t.y0;
    const dist = Math.hypot(dx, dy);
    if (this.settings?.tapZones) {
      // Accessibility alternative: screen quadrants. Bottom band = slide,
      // top band = jump, left/right halves = lane change.
      const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
      const ny = y / h, nx = x / w;
      if (ny > 0.72) this.push(ACTIONS.SLIDE, 'tap');
      else if (ny < 0.33) this.push(ACTIONS.JUMP, 'tap');
      else this.push(nx < 0.5 ? ACTIONS.LEFT : ACTIONS.RIGHT, 'tap');
      return;
    }
    if (dist >= this.swipeMinPx * 0.7 && dt <= CONFIG.input.swipeMaxTime) {
      if (Math.abs(dx) > Math.abs(dy)) this.push(dx > 0 ? ACTIONS.RIGHT : ACTIONS.LEFT, 'swipe');
      else this.push(dy < 0 ? ACTIONS.JUMP : ACTIONS.SLIDE, 'swipe');
    } else if (dist < 10 && dt < 0.3) {
      // A clean tap is a jump: discoverable and useful one-thumb.
      this.push(ACTIONS.JUMP, 'tap');
    }
  }

  /** Poll gamepad each frame; edge-detect buttons/axes into the same queue. */
  pollGamepad() {
    const pads = navigator.getGamepads?.() || [];
    for (const p of pads) {
      if (!p) continue;
      this.hasGamepad = true;
      const dz = CONFIG.input.deadzone;
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
      const state = {
        left: ax < -dz || p.buttons[14]?.pressed,
        right: ax > dz || p.buttons[15]?.pressed,
        jump: ay < -dz || p.buttons[0]?.pressed || p.buttons[12]?.pressed,
        slide: ay > dz || p.buttons[1]?.pressed || p.buttons[13]?.pressed,
        dash: p.buttons[2]?.pressed || p.buttons[7]?.pressed,
        pause: p.buttons[9]?.pressed
      };
      for (const k of Object.keys(state)) {
        if (state[k] && !this.gamepadPrev[k]) this.push(k, 'pad');
      }
      this.heldJump = !!state.jump;
      this.gamepadPrev = state;
      break; // one pad is enough
    }
  }

  push(action, source = 'code') {
    if (!this.enabled && action !== ACTIONS.PAUSE) return;
    const now = performance.now() / 1000;
    const last = this.lastActionAt.get(action) || -1;
    // Duplicate-gesture guard: the same action twice inside the lockout window
    // (two fingers, synthetic + real event, key echo) counts once.
    if (now - last < CONFIG.input.repeatLockout) return;
    this.lastActionAt.set(action, now);
    // A swipe has no key to hold, so it gets the full-height jump; without this
    // touch players always got the clipped short hop.
    if (action === ACTIONS.JUMP && (source === 'swipe' || source === 'tap')) this.heldJump = true;
    this.queue.push({ action, at: now, source });
    if (this.queue.length > 8) this.queue.splice(0, this.queue.length - 8);
  }

  /** Consume the oldest action still inside the buffer window. */
  take(filter) {
    const now = performance.now() / 1000;
    for (let i = 0; i < this.queue.length; i++) {
      const q = this.queue[i];
      if (now - q.at > CONFIG.input.bufferWindow) { this.queue.splice(i, 1); i--; continue; }
      if (!filter || filter(q.action)) { this.queue.splice(i, 1); return q.action; }
    }
    return null;
  }
  /** Look without consuming (used by the tutorial prompts). */
  peek() { return this.queue[0]?.action ?? null; }
  clear() { this.queue.length = 0; }
}

const KEYMAP = {
  ArrowLeft: ACTIONS.LEFT, KeyA: ACTIONS.LEFT,
  ArrowRight: ACTIONS.RIGHT, KeyD: ACTIONS.RIGHT,
  ArrowUp: ACTIONS.JUMP, KeyW: ACTIONS.JUMP, Space: ACTIONS.JUMP,
  ArrowDown: ACTIONS.SLIDE, KeyS: ACTIONS.SLIDE, ShiftLeft: ACTIONS.SLIDE,
  KeyE: ACTIONS.DASH, KeyQ: ACTIONS.DASH, KeyF: ACTIONS.DASH,
  KeyP: ACTIONS.PAUSE, Escape: ACTIONS.PAUSE,
  // Lowercase `key` fallbacks: the lookup tries e.code first (physical key,
  // layout-independent) and falls back to e.key for environments that only
  // populate that.
  e: ACTIONS.DASH, q: ACTIONS.DASH, f: ACTIONS.DASH,
  a: ACTIONS.LEFT, d: ACTIONS.RIGHT, w: ACTIONS.JUMP, s: ACTIONS.SLIDE, p: ACTIONS.PAUSE
};
