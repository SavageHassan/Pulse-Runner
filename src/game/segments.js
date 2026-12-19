/**
 * Authored segment templates for the Harborline district.
 *
 * A template is a grid of ROWS_PER_SEGMENT rows x 3 lanes. One character per
 * lane, read left lane -> right lane. Rows are spaced CONFIG ROW_SPACING apart
 * along +Z (row 0 is the entry edge of the segment).
 *
 *   '.'  empty, run straight through
 *   '*'  capsule spark (collectible, safe)
 *   '#'  lane blocker        -> change lane
 *   '_'  low barrier         -> jump
 *   '='  overhead bar        -> slide
 *   '~'  deck gap            -> jump (edge is marked)
 *   'T'  tram / moving hazard lane -> treated as blocked while occupied
 *
 * Authoring contract (enforced by validator.js, not by trust):
 *   - row 0 and row 1 always offer at least one action-free lane, so a player
 *     who just landed, changed route, or came through a camera effect is safe.
 *   - every template must be solvable at the slowest AND fastest speed of the
 *     bands it is tagged for.
 */
export const CHARS = { EMPTY: '.', COIN: '*', BLOCK: '#', LOW: '_', OVER: '=', GAP: '~', TRAM: 'T' };

/** What a lane cell demands of the player. */
export function cellRequirement(ch) {
  switch (ch) {
    case CHARS.BLOCK: return 'blocked';
    case CHARS.TRAM: return 'blocked';
    case CHARS.LOW: return 'air';
    case CHARS.GAP: return 'air';
    case CHARS.OVER: return 'slide';
    default: return 'free';
  }
}

const T = (id, beats, bands, rows, extra = {}) => ({
  id, beats, bands, rows, weight: 1, teaches: [], reward: 1, ...extra
});

export const TEMPLATES = [
  // ------------------------------------------------------- band 0: teaching --
  T('m-open-a', ['market', 'flooded'], [0, 1], [
    '.*.', '...', '.*.', '...', '*..', '...', '..*', '...'
  ], { weight: 0.45, teaches: ['run'], tags: ['calm'] }),

  T('m-open-b', ['market', 'flooded', 'seawall'], [0, 1, 2], [
    '...', '.*.', '.*.', '...', '...', '*.*', '...', '...'
  ], { weight: 0.45, tags: ['calm'] }),

  T('m-block-intro', ['market'], [0, 1], [
    '...', '...', '#..', '.*.', '...', '..#', '.*.', '...'
  ], { teaches: ['blocker'], weight: 2 }),

  T('m-block-pair', ['market', 'flooded'], [0, 1, 2], [
    '...', '.*.', '#..', '...', '..#', '.*.', '#..', '...'
  ], { teaches: ['blocker'] }),

  T('m-low-intro', ['market'], [0, 1], [
    '...', '...', '._.', '.*.', '...', '_._', '...', '...'
  ], { teaches: ['jump'], weight: 2 }),

  T('m-over-intro', ['market'], [0, 1], [
    '...', '...', '.=.', '...', '...', '=.=', '.*.', '...'
  ], { teaches: ['slide'], weight: 2 }),

  // ------------------------------------------- oncoming Pakistani cars (band 0+) --
  T('m-car-center', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', '.*.', '...', '.T.', '...', '*.*', '...'
  ], { weight: 1.55, teaches: ['tram'], tags: ['moving'], reward: 1.15 }),

  T('m-car-left', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', '.*.', '..#', 'T..', '...', '.*.', '...'
  ], { weight: 1.45, tags: ['moving'], reward: 1.15 }),

  T('m-car-right', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', '*..', '#..', '..T', '...', '.*.', '...'
  ], { weight: 1.45, tags: ['moving'], reward: 1.15 }),

  T('m-car-stagger-a', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', 'T..', '.*.', '...', '..T', '...', '.*.'
  ], { weight: 1.5, tags: ['moving'], reward: 1.18 }),

  T('m-car-stagger-b', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '.*.', '.T.', '...', '._.', '...', 'T..', '...'
  ], { weight: 1.35, tags: ['moving'], reward: 1.18 }),

  T('m-car-solo-bar', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '.*.', '...', '..T', '...', '.=.', '*..', '...'
  ], { weight: 1.45, tags: ['moving'], reward: 1.15 }),

  T('m-car-pair', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', '.*.', 'T.T', '...', '.*.', '...', '...'
  ], { weight: 0.9, tags: ['moving'], reward: 1.2 }),

  T('m-car-double-left', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', '..*', 'TT.', '...', '.*.', '.TT', '...'
  ], { weight: 0.85, tags: ['moving'], reward: 1.25 }),

  T('m-car-double-right', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', '*..', '.TT', '...', '.*.', 'T..', '...'
  ], { weight: 0.85, tags: ['moving'], reward: 1.25 }),

  T('ss-convoy-slalom', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', 'T.T', '.*.', 'TT.', '...', '.TT', '...'
  ], { weight: 0.8, tags: ['moving'], reward: 1.3 }),

  // ------------------------------------------- band 1: two ideas at a time --
  T('m-weave', ['market', 'flooded'], [1, 2], [
    '...', '.*.', '#.#', '...', '.#.', '*.*', '#..', '...'
  ], { teaches: ['blocker'], weight: 1.25, reward: 1.1 }),

  T('m-low-then-block', ['market', 'flooded'], [1, 2], [
    '...', '...', '._.', '.*.', '#..', '...', '..#', '...'
  ], { weight: 1.2 }),

  T('m-over-then-block', ['market', 'viaduct'], [1, 2], [
    '...', '...', '.=.', '...', '..#', '.*.', '#..', '...'
  ], { weight: 1.2 }),

  T('f-car-weave', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [1, 2, 3, 4], [
    '...', '...', '.T.', '...', 'T..', '.*.', '..T', '...'
  ], { weight: 1.35, tags: ['moving'], reward: 1.25 }),

  T('f-stall-run', ['flooded'], [1, 2], [
    '...', '.*.', '=..', '...', '..=', '.*.', '.=.', '...'
  ], { teaches: ['slide'] }),

  // ------------------------------------------------- band 2: gaps and lines --
  T('f-gap-intro', ['flooded'], [2], [
    '...', '...', '.~.', '.*.', '...', '~.~', '...', '...'
  ], { teaches: ['gap'], weight: 2 }),

  T('f-gap-line', ['flooded', 'seawall'], [2, 3], [
    '...', '.*.', '~~~', '.*.', '...', '.#.', '*.*', '...'
  ], { teaches: ['gap'], reward: 1.2 }),

  T('f-full-jump', ['flooded', 'seawall'], [2, 3], [
    '...', '...', '___', '.*.', '...', '..#', '.*.', '...'
  ], { reward: 1.2 }),

  T('f-full-slide', ['flooded', 'viaduct'], [2, 3], [
    '...', '...', '===', '.*.', '#..', '...', '...', '...'
  ], { reward: 1.2 }),

  T('f-zigzag', ['flooded', 'market'], [2, 3], [
    '...', '.*.', '#.#', '.*.', '.#.', '...', '#.#', '...'
  ]),

  // ------------------------------------------- band 3: viaduct, trams, mixes --
  T('v-columns', ['viaduct'], [2, 3], [
    '...', '.*.', '#..', '..#', '...', '#..', '.*.', '...'
  ], { tags: ['viaduct'] }),

  T('v-tram-left', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [1, 2, 3, 4], [
    '...', '...', 'T..', '...', 'T..', '.*.', '...', '...'
  ], { tags: ['moving'], teaches: ['tram'], weight: 2.0, reward: 1.3 }),

  T('v-tram-right', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [1, 2, 3, 4], [
    '...', '...', '..T', '...', '..T', '.*.', '...', '...'
  ], { tags: ['moving'], weight: 2.0, reward: 1.3 }),

  T('v-mix-a', ['viaduct', 'seawall'], [3, 4], [
    '...', '...', '.=.', '...', '#.#', '.*.', '._.', '...'
  ], { reward: 1.25 }),

  T('v-mix-b', ['viaduct', 'seawall'], [3, 4], [
    '...', '.*.', '_._', '...', '..=', '...', '#..', '...'
  ], { reward: 1.25 }),

  // --------------------------------------- band 4: seawall and surge pressure --
  T('s-climb-a', ['seawall'], [3, 4], [
    '...', '...', '#..', '.*.', '.~.', '...', '..#', '...'
  ], { tags: ['seawall'] }),

  T('s-climb-b', ['seawall', 'surge'], [4], [
    '...', '...', '===', '...', '.#.', '*.*', '___', '...'
  ], { reward: 1.4 }),

  T('s-spray', ['seawall', 'surge'], [3, 4], [
    '...', '.*.', '#.#', '...', '.=.', '...', '~..', '...'
  ], { reward: 1.3 }),

  T('x-surge-run', ['surge'], [4], [
    '...', '...', '~~~', '...', '...', '===', '.*.', '...'
  ], { tags: ['setpiece'], reward: 1.5 }),

  T('x-surge-escape', ['surge'], [4], [
    '...', '.*.', '#..', '...', '..#', '...', '._.', '...'
  ], { tags: ['setpiece'], reward: 1.4 }),

  // ------------------------------------------- Subway Surfers intense patterns --
  T('ss-slalom-early', ['market', 'flooded'], [0, 1, 2], [
    '...', '.*.', '#.#', '...', '=_=', '...', '.#.', '...'
  ], { weight: 1.25, reward: 1.25 }),

  T('ss-traffic-squeeze', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '.*.', 'T.#', '...', '.T.', '.*.', '#.T', '...'
  ], { weight: 1.15, tags: ['moving'], reward: 1.3 }),

  T('ss-traffic-waves', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
    '...', '...', '.*.', 'T..', '...', '._.', '..T', '...'
  ], { weight: 1.4, tags: ['moving'], reward: 1.22 }),

  T('ss-jump-slide-split', ['market', 'flooded', 'viaduct'], [1, 2, 3], [
    '...', '...', '_#_', '.*.', '#==', '...', '..#', '...'
  ], { weight: 1.2, reward: 1.3 }),

  T('ss-double-convoy', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [1, 2, 3, 4], [
    '...', '...', 'TT.', '.*.', '.TT', '...', 'T.T', '...'
  ], { weight: 0.78, tags: ['moving'], reward: 1.35 }),

  T('ss-bazaar-gauntlet', ['market', 'flooded', 'seawall'], [1, 2, 3, 4], [
    '...', '.*.', '#=.', '...', '.=#', '.*.', '_#_', '...'
  ], { weight: 1.2, reward: 1.35 }),

  T('ss-hurdle-weave', ['market', 'flooded', 'viaduct', 'seawall'], [2, 3, 4], [
    '...', '...', '___', '...', '#.#', '.*.', '===', '...'
  ], { weight: 1.15, reward: 1.35 }),

  T('ss-canal-crush', ['viaduct', 'seawall', 'surge'], [2, 3, 4], [
    '...', '.*.', 'T_T', '...', '#=.', '...', '.T#', '...'
  ], { weight: 1.0, tags: ['moving'], reward: 1.4 }),

  T('ss-metro-rush', ['seawall', 'surge', 'viaduct'], [2, 3, 4], [
    '...', '...', '.TT', '.*.', '#_.', '...', 'T.=', '...'
  ], { weight: 1.0, tags: ['moving'], reward: 1.4 }),

  T('ss-triple-check', ['flooded', 'viaduct', 'seawall', 'surge'], [3, 4], [
    '...', '.*.', '~#_', '...', '=T#', '...', '.=.', '...'
  ], { weight: 1.1, tags: ['moving'], reward: 1.45 }),

  T('ss-night-chaos', ['seawall', 'surge'], [3, 4], [
    '...', '...', 'TT.', '...', '_=#', '.*.', '.T~', '...'
  ], { weight: 0.85, tags: ['moving'], reward: 1.5 })
];

/**
 * Risk-route variants: denser patterns with visibly bigger payouts. They are
 * only offered when the player steers into the risk side of a fork.
 */
export const RISK_TEMPLATES = [
  T('r-market-dense', ['market', 'flooded'], [0, 1, 2, 3, 4], [
    '...', '.*.', '#.#', '*.*', '.#.', '*.*', '#.#', '...'
  ], { reward: 2.0, tags: ['risk'] }),
  T('r-gap-ladder', ['flooded', 'seawall', 'surge'], [1, 2, 3, 4], [
    '...', '.*.', '~.~', '.*.', '.~.', '*.*', '~.~', '...'
  ], { reward: 2.2, tags: ['risk'] }),
  T('r-low-ladder', ['market', 'flooded', 'viaduct'], [1, 2, 3, 4], [
    '...', '.*.', '_._', '*.*', '._.', '*.*', '_._', '...'
  ], { reward: 2.1, tags: ['risk'] }),
  T('r-over-ladder', ['viaduct', 'seawall'], [1, 2, 3, 4], [
    '...', '.*.', '=.=', '*.*', '.=.', '*.*', '=.=', '...'
  ], { reward: 2.1, tags: ['risk'] }),
  T('r-tram-dash', ['viaduct', 'surge'], [2, 3, 4], [
    '...', '.*.', 'T.T', '*.*', '...', 'T.T', '*.*', '...'
  ], { reward: 2.4, tags: ['risk', 'moving'] })
];

/**
 * The guaranteed-safe fallback. Selected whenever generation or validation
 * cannot produce a usable pattern. It is deliberately dull: no obstacle at all.
 */
export const FALLBACK_TEMPLATE = T('safe-fallback', ['market', 'flooded', 'viaduct', 'seawall', 'surge'], [0, 1, 2, 3, 4], [
  '...', '.*.', '...', '.*.', '...', '.*.', '...', '...'
], { tags: ['fallback'], weight: 0 });

export function allTemplates() { return [...TEMPLATES, ...RISK_TEMPLATES, FALLBACK_TEMPLATE]; }
