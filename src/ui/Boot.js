import { DefaultLoadingManager } from 'three';
import { kiteSvg, logoSvg, studioCard, STUDIO_LOGO } from './Brand.js';

const TIPS = [
  'A Chacha ahead? Throw a Kite Trap at him and keep running.',
  'Every fifth mission makes all your scores bigger for good.',
  'Grab a samosa off a cart. The owner will come after you!',
  'Spell the word at the top for a Kite Trap and double score.',
  'Tap twice to fire a Dash and shake off Chacha Rasheed.',
  'New runners are unlocked with missions, not coins.',
  'Roll under the signs, jump the barriers, never look back.'
];
const BEST = 'runback.kites';
const kite = (size = 46) => `<svg viewBox="-42 -52 84 104">${kiteSvg(size * 1.55)}</svg>`;

/** Rooftops of the old city: the mosque with its minarets, houses, water tanks. */
function city() {
  const dome = (x, y, r) => `M${x - r} ${y}q${-r * 0.25} ${-r * 1.1} ${r} ${-r * 1.75}q${r * 1.25} ${r * 0.65} ${r} ${r * 1.75}z`;
  const minaret = (x, y) => `M${x - 9} 300V${y + 34}h-5v-9h5V${y + 12}h-3v-6h3q0-14 9-24q9 10 9 24h3v6h-3v13h5v9h-5V300z`;
  const back = `${minaret(108, 60)}${minaret(292, 60)}M130 300V190h140V300z${dome(200, 190, 34)}${dome(151, 190, 18)}${dome(249, 190, 18)}`;
  const roofs = [[0, 232, 46], [44, 212, 40], [84, 244, 52], [136, 226, 38], [172, 250, 60], [232, 230, 42], [272, 246, 48], [318, 214, 40], [356, 236, 48]]
    .map(([x, y, w]) => `M${x} 300V${y}h${w}V300zM${x + 6} ${y}v-9h${w * 0.32}v9z`).join('');
  return `<svg class="city" viewBox="0 0 400 300" preserveAspectRatio="xMidYMax meet"><path d="${back}" fill="#148f8c"/><g id="roofs"><path d="${roofs}" fill="#0b5f66"/><g fill="#ffd976">${[[12, 252], [60, 232], [104, 264], [190, 268], [246, 250], [292, 264], [334, 236], [374, 256]].map(([x, y]) => `<path d="M${x} ${y + 16}v-10q5-8 10 0v10z"/>`).join('')}</g></g>${[-1200, -800, -400, 400, 800, 1200].map((x) => `<use href="#roofs" x="${x}"/>`).join('')}</svg>`;
}

const sun = () => {
  const at = (deg) => `${(100 * Math.cos(deg * Math.PI / 180)).toFixed(2)} ${(100 * Math.sin(deg * Math.PI / 180)).toFixed(2)}`;
  return `<svg class="boot-sun" viewBox="-100 -100 200 200"><path d="${Array.from({ length: 24 }, (_, i) => `M0 0L${at(i * 15)}L${at(i * 15 + 7.5)}z`).join('')}" fill="#fff6d0" fill-opacity=".34"/><circle r="12.400" fill="#fff6d0"/></svg>`;
};

/** A string of paper flags across the top, as on the street. */
const flags = () => {
  const y = (x) => 6 + 26 * (1 - ((x - 200) / 200) ** 2), c = ['#e1511d', '#ffd23f', '#7c3aed', '#fff6df', '#ff6a2b'];
  return `<svg class="flags" viewBox="0 0 400 64" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6Q200 58 400 6" fill="none" stroke="#0f3f44" stroke-width="2"/>${Array.from({ length: 13 }, (_, i) => { const x = 14 + i * 31; return `<path d="M${x - 11} ${y(x - 11)}L${x + 11} ${y(x + 11)}L${x} ${y(x) + 25}z" fill="${c[i % 5]}"/>`; }).join('')}</svg>`;
};

/**
 * Studio card, then a loading screen you can play with. Shown at once; the game
 * is handed over with `follow` when it exists, and appears after the last tap.
 */
export function runBoot() {
  const $ = (id) => document.getElementById(id), root = $('boot');
  // The card is timed from when it appears, so it waits for its picture
  const logo = new Image();
  logo.src = STUDIO_LOGO;
  logo.decode().catch(() => {}).then(() => { $('boot-studio').innerHTML = studioCard(); });
  $('boot-logo').innerHTML = logoSvg();
  $('boot-kite').innerHTML = '<img src="./images/icons/rickshaw.webp" alt="">';
  const sky = $('boot-sky');
  sky.innerHTML = `${sun()}${city()}${flags()}`;

  // Real progress: files fetched against files known about. It never runs backwards.
  let shown = 0, ready = false, game = null, done = false;
  const show = (p) => {
    shown = Math.max(shown, Math.min(100, p));
    $('boot-bar').style.setProperty('--p', `${shown}%`);
    $('boot-bar').setAttribute('aria-valuenow', Math.round(shown));
    $('boot-pct').textContent = `${Math.round(shown)}%`;
  };
  DefaultLoadingManager.onProgress = (_url, loaded, total) => show(12 + 80 * (loaded / Math.max(total, 24)));
  show(4);

  let tip = Math.floor(Math.random() * TIPS.length);
  let slow = false;
  const nextTip = () => { $('boot-tip').textContent = slow ? 'Slow internet. Everyone is still on the way...' : TIPS[tip++ % TIPS.length]; };
  nextTip();

  // Kites drift over the rooftops; tap one to cut it
  let cut = 0, best = 0;
  try { best = +localStorage.getItem(BEST) || 0; } catch { /* private mode */ }
  const fly = () => {
    if (document.hidden || sky.querySelectorAll('.boot-kite').length > 5) return;
    const k = document.createElement('button'), y = 6 + Math.random() * 52;
    k.type = 'button'; k.tabIndex = -1; k.className = 'boot-kite';
    k.style.cssText = `--y0:${y}vh;--y1:${Math.max(2, y + Math.random() * 24 - 14)}vh;--d:${(4.2 + Math.random() * 3.4).toFixed(1)}s`;
    k.innerHTML = kite(40 + Math.random() * 14);
    k.addEventListener('animationend', (e) => { if (e.target === k || k.classList.contains('cut')) k.remove(); });
    sky.append(k);
  };
  const timers = [setInterval(nextTip, 4200), setInterval(fly, 750)];

  const leave = () => {
    if (done) return;
    done = true;
    timers.forEach(clearInterval);
    DefaultLoadingManager.onProgress = undefined;
    game.welcome();
    root.classList.add('out');
    setTimeout(() => root.remove(), 500);
  };
  let onKite = false;   // a cut kite stops taking taps, so the click that follows lands on the screen behind it
  root.addEventListener('pointerdown', (e) => {
    const k = e.target.closest('.boot-kite');
    onKite = !!k;
    if (k) {
      k.classList.add('cut');
      cut++;
      const record = cut > best;
      if (record) { best = cut; try { localStorage.setItem(BEST, best); } catch { /* private mode */ } }
      $('boot-score').textContent = `${cut} ${cut === 1 ? 'kite' : 'kites'} cut!${record && cut > 1 ? ' New best!' : best > cut ? ` Best: ${best}` : ''}`;
      navigator.vibrate?.(12);
      return;
    }
    root.classList.add('skip');   // a tap also hurries the studio card along
  });
  // `click`, not pointerdown: browsers only let sound start on a finished tap
  root.addEventListener('click', () => { if (ready && !onKite) leave(); });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    root.classList.add('skip');
    if (ready) leave();
  });
  root.focus();

  return {
    async follow(g) {
      game = g;
      show(12);
      const late = setTimeout(() => { slow = true; nextTip(); }, 25000);
      await g.ready;   // never sooner: anyone still missing would be drawn as blocks
      clearTimeout(late); slow = false;
      show(100);
      ready = true;
      $('boot-go').classList.add('on');
      root.setAttribute('aria-label', 'Tap to start');
      if (new URLSearchParams(location.search).has('autopilot')) leave();
    }
  };
}
