export const GAME = 'Pulse Runner';
export const STUDIO = 'SavageAhsan';

// Our own letters, drawn as thick strokes in a box 100 high: [width, path]
const LETTERS = {
  P: [58, 'M0 100V0H34Q58 0 58 28T34 56H0'],
  U: [58, 'M0 0V68Q0 100 29 100T58 68V0'],
  L: [46, 'M0 0V100H46'],
  S: [56, 'M54 0H26Q0 0 0 25T28 50T56 75T30 100H0'],
  E: [48, 'M48 0H0V100H48M0 50H40'],
  R: [58, 'M0 100V0H34Q58 0 58 28T34 56H0M28 56L58 100'],
  N: [56, 'M0 100V0L56 100V0']
};

function word(text, x, y, k, face) {
  let at = 0, d = '';
  for (const c of text) {
    const [w, path] = LETTERS[c];
    d += `<path d="${path}" transform="translate(${at} 0)"/>`;
    at += w + 38;
  }
  const layer = (stroke, width, dy = 0) => `<g transform="translate(0 ${dy})" stroke="${stroke}" stroke-width="${width}">${d}</g>`;
  return `<g transform="translate(${x} ${y}) skewX(-9) scale(${k})">${layer('#093236', 50, 13)}${layer('#093236', 50)}${layer('#fff3d6', 37)}${layer('#157580', 28, 3)}${layer(face, 25)}${layer('rgba(255,255,255,.55)', 4, -7)}</g>`;
}

export const kiteSvg = (size = 100) => `<g transform="scale(${size / 100})">
  <path d="M0-58L44 0L0 58L-44 0Z" fill="#093236" stroke="#093236" stroke-width="18" stroke-linejoin="round"/>
  <path d="M0-58L44 0L0 58L-44 0Z" fill="#fff3d6" stroke="#fff3d6" stroke-width="7" stroke-linejoin="round"/>
  <path d="M0-52L39 0H-39Z" fill="#ff662f"/><path d="M0 52L39 0H-39Z" fill="#12b5a6"/>
  <path d="M0-52L15 0L0 52L-15 0Z" fill="#ffc21f"/><circle r="8" fill="#fff3d6"/>
  <path d="M0 58l-13 23h26z" fill="#ff662f" stroke="#093236" stroke-width="5" stroke-linejoin="round"/></g>`;

/**
 * The studio card in halves: black on red and white on black, each showing its own side of one slanted cut.
 * Each half is a whole copy, so they can slide apart with the letters still on them.
 */
export function studioCard() {
  const S = '<svg class="sa-s" viewBox="-12.5 -12.5 95 125"><path d="M70 0H32Q0 0 0 25T32 50H38Q70 50 70 75T38 100H0"/></svg>';
  const A = '<svg class="sa-a" viewBox="-16 -12.5 118 125"><path d="M-6 122L41-6H45L92 122M16 76H70"/></svg>';
  const chips = Array.from({ length: 12 }, (_, i) => `<i style="--a:${i * 30 + 11}deg;--r:${90 + (i * 53) % 80}px;--z:${5 + (i * 7) % 9}px"></i>`).join('');
  const name = [...STUDIO].map((c, i) => `<span style="--i:${i}">${c}</span>`).join('');
  const side = `<div class="sa-ghost">${S}${A}</div><div class="sa-hit">${chips}</div><div class="sa-in"><div class="sa-mark">${S}${A}</div><b>${name}</b><em>STUDIO</em></div>`;
  return `<div class="sa-half paper whole" aria-hidden="true">${side}</div><div class="sa-half paper" role="img" aria-label="${STUDIO} Studio">${side}</div><div class="sa-half ink" aria-hidden="true">${side}</div><u class="sa-crack"></u>`;
}

/** The wordmark. The pulse runs under PULSE and climbs away as the string of a kite. */
export function logoSvg() {
  const beat = 'M-6 199H34l13-24l13 24H594L610 150l18 92l15-62l9 19Q668 176 656 122';
  return `<svg class="logo" viewBox="-34 -34 762 424" role="img" aria-label="${GAME}" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <defs>
    <linearGradient id="lgA" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse"><stop stop-color="#ffe65c"/><stop offset=".5" stop-color="#ffb01f"/><stop offset="1" stop-color="#ff6a1f"/></linearGradient>
    <linearGradient id="lgB" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse"><stop stop-color="#ff9d7a"/><stop offset=".5" stop-color="#f4512c"/><stop offset="1" stop-color="#b52a10"/></linearGradient>
  </defs>
  ${word('PULSE', 66, 22, 1.18, 'url(#lgA)')}
  <g class="logo-beat"><path d="${beat}" stroke="#093236" stroke-width="21"/><path d="${beat}" stroke="#2fe6d2" stroke-width="9"/><path class="logo-line" pathLength="100" d="${beat}" stroke="#fff" stroke-width="6"/></g>
  ${word('RUNNER', 38, 236, 1.0, 'url(#lgB)')}
  <g transform="translate(668 58) rotate(16)"><g class="logo-kite">${kiteSvg(84)}</g></g>
</svg>`;
}
