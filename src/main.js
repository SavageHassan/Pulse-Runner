import { Game } from './game/Game.js';
import { log } from './core/Log.js';

/**
 * Bootstrap. Everything that can fail on a strange device is caught here so the
 * player always reaches either the game or a readable message — never a blank
 * canvas.
 */
function fail(message, err) {
  log.error(message, err);
  const box = document.getElementById('boot-error');
  const text = document.getElementById('boot-error-text');
  if (box && text) {
    text.textContent = `${message}${err?.message ? ` (${err.message})` : ''}`;
    box.hidden = false;
  }
}

/**
 * Capability probe that cleans up after itself.
 *
 * Browsers cap the number of live WebGL contexts per page/process (Chrome
 * drops the oldest past ~16). A probe that creates a context and walks away
 * leaks one on every load, so on a device already near the limit the probe
 * itself can be what pushes the real renderer over the edge. Release it.
 */
function hasWebGL() {
  let c = null;
  try {
    c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  } finally {
    if (c) { c.width = c.height = 1; }
  }
}

function start() {
  const canvas = document.getElementById('stage');
  if (!canvas) return fail('The game canvas is missing from the page.');
  if (!hasWebGL()) {
    return fail('This device or browser does not support WebGL, which RUNBACK needs to draw the city.');
  }

  let game;
  try {
    game = new Game(canvas);
  } catch (err) {
    return fail('RUNBACK could not start.', err);
  }
  globalThis.__runback = game;   // development handle only

  let raf = 0;
  let errorCount = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    try {
      game.tick();
    } catch (err) {
      errorCount++;
      log.once('tick', 3, 'frame error', err);
      if (errorCount > 120) {
        cancelAnimationFrame(raf);
        fail('RUNBACK hit repeated errors while running and stopped to avoid a broken run.', err);
      }
    }
  };
  raf = requestAnimationFrame(loop);

  // QA soak driver, loaded on demand only.
  const params = new URLSearchParams(location.search);
  if (params.has('autopilot')) {
    import('./dev/Autopilot.js')
      .then(({ Autopilot }) => {
        globalThis.__autopilot = new Autopilot(game, { minutes: Number(params.get('minutes')) || 5 });
        log.info('autopilot engaged');
      })
      .catch((err) => log.warn('autopilot unavailable', err));
  }

  globalThis.addEventListener('error', (e) => log.once('window', 3, 'uncaught', e.message));
  globalThis.addEventListener('unhandledrejection', (e) => log.once('rejection', 3, 'unhandled rejection', e.reason));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
