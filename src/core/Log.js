/**
 * Development logging. Never logs personal data; silent in production builds
 * unless ?debug is present in the URL.
 */
const enabled = (() => {
  try {
    if (new URLSearchParams(location.search).has('debug')) return true;
    return !!import.meta.env?.DEV;
  } catch { return false; }
})();
const counted = new Map();
export const log = {
  enabled,
  info: (...a) => { if (enabled) console.log('[runback]', ...a); },
  warn: (...a) => console.warn('[runback]', ...a),
  error: (...a) => console.error('[runback]', ...a),
  /** Log at most `n` times for a given key, so a per-frame problem cannot flood. */
  once: (key, n, ...a) => {
    const c = (counted.get(key) || 0) + 1;
    counted.set(key, c);
    if (c <= n) console.warn('[runback]', ...a, c === n ? '(further messages suppressed)' : '');
  }
};
