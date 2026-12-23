/**
 * Crisp inline SVG arcade icon kit: zero Unicode emojis anywhere in the UI.
 */
const ICONS = {
  coin: `<circle cx="12" cy="12" r="10" fill="#fbbf24" stroke="#78350f" stroke-width="1.8"/><circle cx="12" cy="12" r="6.8" fill="#fde047"/><path d="M12 7.2l1.45 2.95 3.25.47-2.35 2.29.56 3.24L12 14.6l-2.91 1.55.56-3.24-2.35-2.29 3.25-.47z" fill="#d97706"/>`,
  bolt: `<path d="M13.5 2L4.5 13.8h6.2L9.4 22l10.1-12h-6.2L13.5 2z" fill="#fde047" stroke="#78350f" stroke-width="1.7" stroke-linejoin="round"/>`,
  flame: `<path d="M12.5 2.2c.6 3.2-1.8 5.1-1.8 5.1s2.8-.6 4.4 2.2c1.2 2.1.4 5.5-1.3 7.6 1.9-.6 3.4-2.3 3.7-4.5 1.8 1.5 2.5 4.4 1.2 6.8-1.4 2.6-4.1 3.6-6.7 3.6-3.8 0-6.8-2.7-6.8-6.6 0-3.3 2.1-5.8 3.9-7.9 1.6-1.9 2.7-3.8 3.4-6.3z" fill="#fb923c" stroke="#7c2d12" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 12.2c-1.5 1.6-2.4 3.2-2.4 5 0 1.8 1.2 3.1 2.7 3.1s2.6-1.2 2.6-3c0-1.9-1.2-3.3-2.9-5.1z" fill="#fef08a"/>`,
  rush: `<path d="M12.5 2.2c.6 3.2-1.8 5.1-1.8 5.1s2.8-.6 4.4 2.2c1.2 2.1.4 5.5-1.3 7.6 1.9-.6 3.4-2.3 3.7-4.5 1.8 1.5 2.5 4.4 1.2 6.8-1.4 2.6-4.1 3.6-6.7 3.6-3.8 0-6.8-2.7-6.8-6.6 0-3.3 2.1-5.8 3.9-7.9 1.6-1.9 2.7-3.8 3.4-6.3z" fill="#fb923c" stroke="#7c2d12" stroke-width="1.5" stroke-linejoin="round"/>`,
  magnet: `<path d="M6 4v8a6 6 0 0 0 12 0V4h-3.5v8a2.5 2.5 0 0 1-5 0V4H6z" fill="#ef4444" stroke="#1e293b" stroke-width="1.6" stroke-linejoin="round"/><rect x="6" y="4" width="3.5" height="3.2" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.2"/><rect x="14.5" y="4" width="3.5" height="3.2" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.2"/>`,
  jetpack: `<path d="M4 15l4-7h10l2 3.5-4 7H6L4 15z" fill="#c026d3" stroke="#fef08a" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.5 10.5h7l-2.2 4.2h-7l2.2-4.2z" fill="#facc15"/><path d="M3 16.5l2.5-1.5M20 7.5l1.5-2.5" stroke="#fde047" stroke-width="2" stroke-linecap="round"/>`,
  sneakers: `<path d="M3 15.5c0-1.2.8-2 2-2h3.5l2.5-5 4 2 2.5 2.5c1.8.3 3.5 1.1 3.5 3v1.5H3v-2z" fill="#a3e635" stroke="#14532d" stroke-width="1.6" stroke-linejoin="round"/><path d="M3 17.5h18v2H3z" fill="#f8fafc" stroke="#14532d" stroke-width="1.3"/><path d="M6.5 9.5l-3-2M7.5 11.5l-3.5-.5" stroke="#fef08a" stroke-width="1.8" stroke-linecap="round"/>`,
  double: `<circle cx="12" cy="12" r="9.5" fill="#facc15" stroke="#78350f" stroke-width="1.8"/><path d="M7.6 9.5l1.8 2.5-1.8 2.5M10.4 9.5l-1.8 2.5 1.8 2.5" stroke="#78350f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M13 10a2 2 0 1 1 3.5 1.3L13 15h4" stroke="#78350f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  shield: `<path d="M12 2.5L4.5 5.8v5.7c0 4.9 3.2 9.1 7.5 10.3 4.3-1.2 7.5-5.4 7.5-10.3V5.8L12 2.5z" fill="#3b82f6" stroke="#e0f2fe" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 5.4l4.8 2.1v4c0 3.3-2 6.3-4.8 7.3-2.8-1-4.8-4-4.8-7.3v-4L12 5.4z" fill="#60a5fa"/>`,
  boost: `<path d="M13.5 2L4.5 13.8h6.2L9.4 22l10.1-12h-6.2L13.5 2z" fill="#fb923c" stroke="#fff7ed" stroke-width="1.6" stroke-linejoin="round"/>`,
  rickshaw: `<path d="M5 10c0-3.2 2.8-5.5 7-5.5s6.5 2.1 7 5.5l1 5.5H4L5 10z" fill="#22c55e" stroke="#facc15" stroke-width="1.6" stroke-linejoin="round"/><rect x="7" y="7.2" width="5.5" height="4" rx="1" fill="#bae6fd" stroke="#0f172a" stroke-width="1.2"/><circle cx="7" cy="17.5" r="2.4" fill="#1e293b" stroke="#facc15" stroke-width="1.4"/><circle cx="17" cy="17.5" r="2.4" fill="#1e293b" stroke="#facc15" stroke-width="1.4"/>`,
  cycle: `<circle cx="6.5" cy="16" r="3.6" fill="none" stroke="#f43f5e" stroke-width="2.2"/><circle cx="17.5" cy="16" r="3.6" fill="none" stroke="#f43f5e" stroke-width="2.2"/><path d="M6.5 16l4-6.5h4.8l2.2 6.5M10.5 9.5L13 16h-6.5M15.5 7.5h2.5" fill="none" stroke="#fef08a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  patang: `<path d="M12 1.5l8 9-8 9-8-9z" fill="#e11d74" stroke="#fbd13d" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 1.5v18M4.5 10.5q7.5-5 15 0" fill="none" stroke="#fff3cf" stroke-width="1.3"/><path d="M12 19.5l-2.2 3h4.4z" fill="#1d4ed8"/>`,
  lock: `<path d="M7.5 11V8a4.5 4.5 0 0 1 9 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/><rect x="5" y="10.5" width="14" height="10" rx="2.4" fill="currentColor"/>`,
  hyper: `<polygon points="12,2 16,8.5 22,12 16,15.5 12,22 8,15.5 2,12 8,8.5" fill="#a855f7" stroke="#fde047" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.2" fill="#38bdf8"/>`,
  scroll: `<path d="M6 4h11a2 2 0 0 1 2 2v11a3 3 0 0 1-3 3H5a2 2 0 0 1-2-2v-1h10V6a2 2 0 0 0-2-2H6z" fill="#fde68a" stroke="#78350f" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 8.5h6M8 11.5h6M8 14.5h4" stroke="#92400e" stroke-width="1.7" stroke-linecap="round"/>`,
  map: `<path d="M3 6.2l6-2.4 6 2.4 6-2.4v14l-6 2.4-6-2.4-6 2.4v-14z" fill="#86efac" stroke="#14532d" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 3.8v14M15 6.2v14" stroke="#15803d" stroke-width="1.5"/><circle cx="12" cy="11" r="2.2" fill="#ef4444" stroke="#fff" stroke-width="1"/>`,
  runner: `<circle cx="14.5" cy="4.5" r="2.2" fill="currentColor"/><path d="M9 9.5l3.8-1.5 3.2 2.5 2.5-.8M12.5 8.5l-2 4.8 3.5 2.7-1.2 4.5M10.5 13.3L6.5 16l-2-1.5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  skip: `<path d="M4.5 6.5l7 5.5-7 5.5V6.5zM12 6.5l7 5.5-7 5.5V6.5z" fill="currentColor"/><rect x="19.2" y="6.5" width="2" height="11" rx="0.8" fill="currentColor"/>`,
  play: `<path d="M6.5 4.8l12 7.2-12 7.2V4.8z" fill="currentColor"/>`,
  pause: `<rect x="6" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/>`,
  close: `<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>`,
  check: `<path d="M5 12.5l4.4 4.4L19 7.3" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  trophy: `<path d="M6 4h12v5a6 6 0 0 1-12 0V4z" fill="#fbbf24" stroke="#78350f" stroke-width="1.6"/><path d="M6 6H3.5v2a2.5 2.5 0 0 0 2.5 2.5M18 6h2.5v2A2.5 2.5 0 0 1 18 10.5M12 15v4M8 19h8" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>`,
  star: `<path d="M12 2.8l2.8 5.8 6.4.9-4.6 4.5 1.1 6.4L12 17.4l-5.7 3 1.1-6.4L2.8 9.5l6.4-.9z" fill="#fde047" stroke="#92400e" stroke-width="1.5" stroke-linejoin="round"/>`,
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

export function svgIcon(name, size = 18, cls = 'ui-ico') {
  const body = ICONS[name] || ICONS.star;
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
}
