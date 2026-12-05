/**
 * Complete 21-Road Geographic Lahore City Street Network.
 * North (top): Badshahi Mosque, Minar-e-Pakistan, Fort Rd Food Street, Bhati Gate, Delhi Gate.
 * Center: Lahore Junction, Anarkali, Lower Mall, Mall Road GPO, Charing Cross, Canal Bank Rd.
 * South-East: Jail Road, Main Blvd Gulberg, Liberty Chowk, MM Alam Rd, Gaddafi Stadium, Kalma Chowk, Ferozepur Rd.
 */
export const LAHORE_NODES = {
  badshahi:   { id: 'badshahi',   name: 'Badshahi Mosque',     short: 'Badshahi',   beat: 'surge',   x: 34, y: 10, left: 'minar',      right: 'foodstreet' },
  minar:      { id: 'minar',      name: 'Minar-e-Pakistan',    short: 'Minar-e-Pk', beat: 'viaduct', x: 54, y: 8,  left: 'azadi',      right: 'badshahi' },
  azadi:      { id: 'azadi',      name: 'Azadi Chowk',         short: 'Azadi Chk',  beat: 'seawall', x: 70, y: 16, left: 'junction',   right: 'data' },
  foodstreet: { id: 'foodstreet', name: 'Fort Rd Food Street', short: 'Food St',    beat: 'surge',   x: 20, y: 20, left: 'badshahi',   right: 'bhati' },
  bhati:      { id: 'bhati',      name: 'Bhati Gate',          short: 'Bhati Gate', beat: 'flooded', x: 16, y: 33, left: 'foodstreet', right: 'data' },
  delhi:      { id: 'delhi',      name: 'Delhi Gate',          short: 'Delhi Gate', beat: 'market',  x: 42, y: 24, left: 'foodstreet', right: 'junction' },
  data:       { id: 'data',       name: 'Data Darbar',         short: 'Data Drbr',  beat: 'flooded', x: 26, y: 42, left: 'lowermall',  right: 'anarkali' },
  circular:   { id: 'circular',   name: 'Circular Road',       short: 'Circular',   beat: 'market',  x: 52, y: 31, left: 'delhi',      right: 'anarkali' },
  junction:   { id: 'junction',   name: 'Lahore Junction',     short: 'Junction',   beat: 'market',  x: 78, y: 27, left: 'circular',   right: 'mall' },
  lowermall:  { id: 'lowermall',  name: 'Lower Mall',          short: 'Lower Mall', beat: 'flooded', x: 18, y: 54, left: 'anarkali',   right: 'mall' },
  anarkali:   { id: 'anarkali',   name: 'Anarkali Bazaar',     short: 'Anarkali',   beat: 'flooded', x: 40, y: 47, left: 'charing',    right: 'canal' },
  mall:       { id: 'mall',       name: 'Mall Road GPO',       short: 'Mall Rd',    beat: 'market',  x: 64, y: 42, left: 'charing',    right: 'jail' },
  charing:    { id: 'charing',    name: 'Charing Cross',       short: 'Charing X',  beat: 'seawall', x: 54, y: 55, left: 'canal',      right: 'jail' },
  canal:      { id: 'canal',      name: 'Canal Bank Road',     short: 'Canal Rd',   beat: 'viaduct', x: 42, y: 66, left: 'gulberg',    right: 'ferozepur' },
  jail:       { id: 'jail',       name: 'Jail Road',           short: 'Jail Rd',    beat: 'seawall', x: 78, y: 56, left: 'gulberg',    right: 'canal' },
  gulberg:    { id: 'gulberg',    name: 'Main Blvd Gulberg',   short: 'Gulberg',    beat: 'seawall', x: 68, y: 69, left: 'liberty',    right: 'mmalam' },
  liberty:    { id: 'liberty',    name: 'Liberty Chowk',       short: 'Liberty',    beat: 'surge',   x: 82, y: 78, left: 'mmalam',     right: 'gaddafi' },
  mmalam:     { id: 'mmalam',     name: 'MM Alam Road',        short: 'MM Alam',    beat: 'surge',   x: 62, y: 84, left: 'kalma',      right: 'liberty' },
  gaddafi:    { id: 'gaddafi',    name: 'Gaddafi Stadium',     short: 'Gaddafi',    beat: 'viaduct', x: 42, y: 82, left: 'kalma',      right: 'ferozepur' },
  kalma:      { id: 'kalma',      name: 'Kalma Chowk',         short: 'Kalma Chk',  beat: 'seawall', x: 52, y: 92, left: 'ferozepur',  right: 'canal' },
  ferozepur:  { id: 'ferozepur',  name: 'Ferozepur Road',      short: 'Ferozepur',  beat: 'viaduct', x: 22, y: 76, left: 'canal',      right: 'lowermall' }
};

export const LAHORE_NODE_LIST = Object.values(LAHORE_NODES);

// Unique undirected road edges for drawing the Lahore street network
export const LAHORE_EDGES = (() => {
  const seen = new Set();
  const out = [];
  for (const n of LAHORE_NODE_LIST) {
    for (const to of [n.left, n.right]) {
      const key = [n.id, to].sort().join(':');
      if (!seen.has(key) && LAHORE_NODES[to]) { seen.add(key); out.push([n.id, to]); }
    }
  }
  return out;
})();

const CANAL_PATH = 'M 6 88 Q 28 74 42 66 T 74 46 T 96 28';

export function renderLahoreMiniMap(currentId, visitedSet, heading = 0) {
  const cur = LAHORE_NODES[currentId] || LAHORE_NODES.junction;
  const lines = LAHORE_EDGES.map(([a, b]) => {
    const na = LAHORE_NODES[a], nb = LAHORE_NODES[b];
    const isNext = (a === cur.id && (b === cur.left || b === cur.right))
                || (b === cur.id && (a === cur.left || a === cur.right));
    const isDone = visitedSet?.has(a) && visitedSet?.has(b);
    const stroke = isNext ? '#ffe04a' : isDone ? '#38bdf8' : 'rgba(255,255,255,0.22)';
    const w = isNext ? 2.1 : isDone ? 1.5 : 1.0;
    const dash = isNext ? 'stroke-dasharray="2.5 1.8"' : '';
    return `<line x1="${na.x}" y1="${na.y}" x2="${nb.x}" y2="${nb.y}" stroke="${stroke}" stroke-width="${w}" ${dash} stroke-linecap="round"/>`;
  }).join('');

  const dots = LAHORE_NODE_LIST.map((n) => {
    const isCur = n.id === cur.id;
    const isOpt = n.id === cur.left || n.id === cur.right;
    const isVis = visitedSet?.has(n.id);
    const r = isCur ? 4.2 : isOpt ? 2.8 : 1.7;
    const fill = isCur ? '#ffe04a' : isOpt ? '#54ff9d' : isVis ? '#38bdf8' : '#64748b';
    const label = (isCur || isOpt)
      ? `<text x="${n.x}" y="${Math.max(8, n.y - 5)}" text-anchor="middle" font-size="5.6" font-weight="800" fill="${isCur ? '#ffe04a' : '#fff'}" stroke="#0b1320" stroke-width="1.3" paint-order="stroke">${n.short}</text>`
      : '';
    if (isCur) {
      const deg = [0, -90, 180, 90][heading & 3] || 0;
      return `<g transform="translate(${n.x} ${n.y}) rotate(${deg})"><polygon points="0,-5.4 3.8,3.8 0,1.6 -3.8,3.8" fill="#ffe04a" stroke="#0b1320" stroke-width="1"/></g>${label}`;
    }
    return `<circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${fill}" stroke="#0b1320" stroke-width="1"/>${label}`;
  }).join('');

  return `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
    <rect x="0" y="0" width="100" height="100" rx="11" fill="rgba(11,19,32,0.82)" stroke="rgba(255,224,74,0.7)" stroke-width="1.6"/>
    <path d="${CANAL_PATH}" fill="none" stroke="rgba(56,189,248,0.28)" stroke-width="4.2" stroke-linecap="round"/>
    ${lines}${dots}
  </svg>`;
}

export function renderFullLahoreMap(selectedId, discoveredSet) {
  const sel = LAHORE_NODES[selectedId] || LAHORE_NODES.junction;
  const lines = LAHORE_EDGES.map(([a, b]) => {
    const na = LAHORE_NODES[a], nb = LAHORE_NODES[b];
    const isAdj = (a === sel.id && (b === sel.left || b === sel.right))
               || (b === sel.id && (a === sel.left || a === sel.right));
    const isVis = discoveredSet?.has(a) && discoveredSet?.has(b);
    const stroke = isAdj ? '#ffe04a' : isVis ? '#38bdf8' : 'rgba(255,255,255,0.26)';
    const w = isAdj ? 1.8 : isVis ? 1.3 : 0.9;
    return `<line x1="${na.x}" y1="${na.y}" x2="${nb.x}" y2="${nb.y}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"/>`;
  }).join('');

  const nodes = LAHORE_NODE_LIST.map((n) => {
    const isSel = n.id === sel.id;
    const isVis = discoveredSet?.has(n.id);
    const fill = isSel ? '#ffe04a' : isVis ? '#38bdf8' : '#334155';
    const r = isSel ? 3.8 : 2.6;
    return `<g class="map-node" data-node="${n.id}" style="cursor:pointer">
      <circle cx="${n.x}" cy="${n.y}" r="${r + 2.8}" fill="transparent"/>
      <circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${fill}" stroke="#fff" stroke-width="${isSel ? 1.3 : 0.8}"/>
      <text x="${n.x}" y="${n.y - 4.4}" text-anchor="middle" font-size="3.4" font-weight="800" fill="${isSel ? '#ffe04a' : '#f8fafc'}" stroke="#0b1320" stroke-width="0.9" paint-order="stroke">${n.short}</text>
    </g>`;
  }).join('');

  return `<svg viewBox="0 0 100 100" class="full-map-svg">
    <defs>
      <radialGradient id="lhrBg" cx="50%" cy="45%" r="65%">
        <stop offset="0%" stop-color="#172a4a"/>
        <stop offset="100%" stop-color="#0b1320"/>
      </radialGradient>
    </defs>
    <rect x="0" y="0" width="100" height="100" rx="6" fill="url(#lhrBg)" stroke="rgba(255,224,74,0.55)" stroke-width="0.8"/>
    <path d="${CANAL_PATH}" fill="none" stroke="rgba(56,189,248,0.34)" stroke-width="3.6" stroke-linecap="round"/>
    <text x="84" y="34" font-size="2.7" font-weight="700" fill="rgba(125,211,252,0.75)" transform="rotate(-30 84 34)">LAHORE CANAL</text>
    ${lines}${nodes}
  </svg>`;
}
