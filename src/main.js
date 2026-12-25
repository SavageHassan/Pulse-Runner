import { log } from './core/Log.js';
import { runBoot } from './ui/Boot.js';

/**
 * Bootstrap. Everything that can fail on a strange device is caught here so the
 * player always reaches either the game or a readable message — never a blank
 * canvas.
 */
function fail(message, err) {
  log.error(message, err);
  const box = document.getElementById('boot-error');
  const text = document.getElementById('boot-error-text');
  document.getElementById('boot')?.remove();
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

async function start() {
  const canvas = document.getElementById('stage');
  if (!canvas) return fail('The game canvas is missing from the page.');
  if (!hasWebGL()) {
    return fail('This device or browser does not support WebGL, which Pulse Runner needs to draw the city.');
  }

  const boot = runBoot();   // on screen before the game's own code has even arrived
  let game;
  try {
    const { Game } = await import('./game/Game.js');
    game = new Game(canvas);
  } catch (err) {
    return fail('Pulse Runner could not start.', err);
  }
  globalThis.__runback = game;   // development handle only
  boot.follow(game);

  let raf = 0;
  let timer = 0;
  let stopped = false;
  let errorCount = 0;
  const gl = game.renderer?.getContext?.();

  const afterDraw = (cb) => {
    const isWebGL2 = gl && typeof gl.fenceSync === 'function';
    if (!isWebGL2) {
      timer = setTimeout(() => { raf = requestAnimationFrame(cb); }, 50);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (stopped) { try { gl.deleteSync(sync); } catch {} return; }
      const st = gl.clientWaitSync(sync, 0, 0);
      if (st === gl.TIMEOUT_EXPIRED) { timer = setTimeout(poll, 16); return; }
      gl.deleteSync(sync);
      timer = setTimeout(() => { raf = requestAnimationFrame(cb); }, 60);
    };
    timer = setTimeout(poll, 16);
  };

  const loop = (now) => {
    if (stopped) return;
    if (!game.isSoftwareGl) raf = requestAnimationFrame(loop);
    try {
      game.tick(now);
    } catch (err) {
      errorCount++;
      log.once('tick', 3, 'frame error', err);
      if (errorCount > 120) {
        stopped = true;
        cancelAnimationFrame(raf);
        clearTimeout(timer);
        fail('Pulse Runner hit repeated errors while running and stopped to avoid a broken run.', err);
        return;
      }
    }
    if (game.isSoftwareGl) afterDraw(loop);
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
