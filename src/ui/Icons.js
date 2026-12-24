/** Line icons for controls. Things you collect or buy are photographs of their 3D models (IconStudio.js). */
const ICONS = {
  lock: `<path d="M7.5 11V8a4.5 4.5 0 0 1 9 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/><rect x="5" y="10.5" width="14" height="10" rx="2.4" fill="currentColor"/>`,
  runner: `<circle cx="14.5" cy="4.5" r="2.2" fill="currentColor"/><path d="M9 9.5l3.8-1.5 3.2 2.5 2.5-.8M12.5 8.5l-2 4.8 3.5 2.7-1.2 4.5M10.5 13.3L6.5 16l-2-1.5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  restart: `<path d="M19 12a7 7 0 1 1-2.2-5.1M19.5 3.5v4.2h-4.2" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  help: `<path d="M8.4 8.6a3.7 3.7 0 1 1 5.6 3.2c-1.3.8-2 1.4-2 2.9" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round"/><circle cx="12" cy="19" r="1.8" fill="currentColor"/>`,
  gear: `<path d="M12 2.6l1.5 2.9 3.2-.7.7 3.2 2.9 1.5-1.6 2.5 1.6 2.5-2.9 1.5-.7 3.2-3.2-.7L12 21.4l-1.5-2.9-3.2.7-.7-3.2-2.9-1.5L5.300 12 3.700 9.500l2.900-1.500.7-3.200 3.200.7z" fill="currentColor" stroke="currentColor" stroke-width="1.400" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.300" fill="#136770"/>`,
  play: `<path d="M6.5 4.8l12 7.2-12 7.2V4.8z" fill="currentColor"/>`,
  pause: `<rect x="6" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/>`,
  close: `<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>`,
  horn: `<path d="M3 10h5l9-5v14l-9-5H3z" fill="currentColor"/><path d="M20 9.2a4 4 0 0 1 0 5.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  check: `<path d="M5 12.5l4.4 4.4L19 7.3" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  road: `<path d="M8 3h8l4 18H4L8 3z" fill="#334155" stroke="#94a3b8" stroke-width="1.4"/><path d="M12 5.5v3M12 11.5v3M12 17.5v2" stroke="#facc15" stroke-width="2" stroke-linecap="round"/>`,
  target: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="12" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="1.9" fill="#fbbf24"/>`,
  shop: `<path d="M4 9l1.8-5h12.4L20 9v2a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-6 0 2.5 2.5 0 0 1-5 0V9z" fill="#fb923c" stroke="#7c2d12" stroke-width="1.5"/><path d="M5.5 13v7h13v-7" fill="#fef3c7" stroke="#78350f" stroke-width="1.5"/>`,
  turnLeft: `<path d="M15 20v-7a3 3 0 0 0-3-3H6m0 0l4-4M6 10l4 4" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  turnRight: `<path d="M9 20v-7a3 3 0 0 1 3-3h6m0 0l-4-4m4 4l-4 4" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  arrowUp: `<path d="M12 19V5m0 0l-5.5 5.5M12 5l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  arrowDown: `<path d="M12 5v14m0 0l-5.5-5.5M12 19l5.5-5.5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  arrowLeft: `<path d="M19 12H5m0 0l5.5-5.5M5 12l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  arrowRight: `<path d="M5 12h14m0 0l-5.5-5.5M19 12l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  swap: `<path d="M7 8l-3 3 3 3M4 11h16M17 10l3 3-3 3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  diamond: `<polygon points="12,3 21,12 12,21 3,12" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>`,
  hex: `<polygon points="12,2.8 20,7.4 20,16.6 12,21.2 4,16.6 4,7.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>`
};

const PICTURES = new Set('coin magnet jetpack sneakers double star shield boost bolt rush patang hyper rickshaw cycle skip trophy map scroll cap chirag boxtruck boxroyal'.split(' '));

/** A picture of the model. They carry detail, so they are drawn a little larger than a line icon. */
export function picture(name, size, cls = 'ui-ico ui-pic') {
  return `<img class="${cls}" src="./images/icons/${name}.webp" width="${size}" height="${size}" alt="" draggable="false">`;
}

export function svgIcon(name, size = 18, cls = 'ui-ico') {
  if (!ICONS[name]) return picture(PICTURES.has(name) ? name : 'star', size > 40 ? size : Math.round(size * 1.3));
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
}
