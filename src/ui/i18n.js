/**
 * Localisation-ready string table. Every player-facing string in the UI is
 * either in index.html with a data-i18n key or looked up here, so translating
 * the game is a matter of adding one dictionary — no code changes.
 */
const EN = {
  'common.back': 'Back',
  'home.tagline': 'The City Remembers',
  'story.hook': 'The seawall failed at dawn.',
  'story.hookSub': "You carry the last copy of Harborline's memory. A Reclaimer is on your heels. Read the brief \u2192",
  'story.title': 'Harborline is going under',
  'story.p1': 'The seawall failed at dawn. The water is taking the district street by street — the market first, then the tram works, then everything behind the climb.',
  'story.p2': 'You are a courier unit. In your pack is a memory capsule: who lived in Harborline, who is owed what, where everyone went. The archive tower flooded an hour ago. This is the only copy left.',
  'story.p3': 'Behind you, a Reclaimer is running the same streets. It is a salvage unit and its orders are simple — recover city property before the water does. The capsule is city property. It does not tire, and it does not stop at the water.',
  'story.p4': 'Run the capsule out of Harborline.',
  'story.k1t': 'The capsule',
  'story.k1d': 'Memory shards are scattered through the district. Every one you collect buys you ground on the Surge.',
  'story.k2t': 'The Reclaimer',
  'story.k2d': 'It rides the flood. The SURGE meter is how far back it is. Stumble and it gains; collect, take risks and dash to push it away.',
  'story.k3t': 'Your ghost',
  'story.k3d': 'The city remembers your best route and runs it beside you. It cannot touch you — it is only you, from before.',
  'story.run': 'Run',
  'home.play': 'RUN', 'home.goals': 'Goals', 'home.cosmetics': 'Courier', 'home.settings': 'Settings',
  'home.tutorial': 'Replay tutorial', 'home.best': 'BEST SCORE', 'home.far': 'FARTHEST', 'home.runs': 'RUNS',
  'hud.distance': 'DISTANCE', 'hud.score': 'SCORE', 'hud.surge': 'SURGE', 'hud.dash': 'DASH',
  'fork.safe': 'SAFE', 'fork.safeSub': 'fewer rewards', 'fork.risk': 'RISK', 'fork.riskSub': 'bigger payout',
  'tut.title': 'How to run',
  'tut.laneT': 'Swipe left / right', 'tut.laneB': 'Change lane. Lane blockers are solid — go around them.',
  'tut.jumpT': 'Swipe up', 'tut.jumpB': 'Jump a low barrier or a marked gap in the deck.',
  'tut.slideT': 'Swipe down', 'tut.slideB': 'Slide under an overhead bar. Amber lamps warn you early.',
  'tut.capT': 'Capsule sparks', 'tut.capB': 'Collect them for score. Risk routes carry more.',
  'tut.ghostT': 'Your ghost', 'tut.ghostB': 'Your best run returns as a translucent courier. It cannot touch you.',
  'tut.keys': 'Desktop: arrow keys / WASD, or a gamepad. P pauses.', 'tut.start': 'Start the run',
  'pause.title': 'Paused', 'pause.resume': 'Resume', 'pause.quit': 'End run',
  'res.title': 'Run over', 'res.caps': 'CAPSULES', 'res.retry': 'Run again', 'res.home': 'Home',
  'res.pb': 'NEW PERSONAL BEST — the city will remember this route.',
  'set.title': 'Settings', 'set.audio': 'Audio', 'set.music': 'Music', 'set.sfx': 'Effects', 'set.mute': 'Mute all',
  'set.controls': 'Controls', 'set.sens': 'Swipe sensitivity', 'set.tapzones': 'Tap zones instead of swipes', 'set.haptics': 'Haptics',
  'set.access': 'Accessibility & comfort', 'set.shake': 'Reduced camera shake', 'set.hicon': 'High-contrast hazards',
  'set.ghost': 'Show ghost', 'set.quality': 'Graphics', 'set.qAuto': 'Auto', 'set.qHigh': 'High', 'set.qMed': 'Medium', 'set.qLow': 'Low (battery saver)',
  'set.fps': 'Show performance meter', 'set.data': 'Saved data',
  'set.dataNote': 'Everything is stored on this device only. No account, no network.',
  'set.clearGhost': 'Delete saved ghost', 'set.wipe': 'Erase all progress',
  'cos.title': 'Courier', 'cos.note': 'Appearance only. No run advantages, ever.',
  'goals.title': 'Goals', 'goals.daily': 'Today', 'goals.weekly': 'This week',
  // runtime strings
  'toast.capsule': '+{v}', 'toast.nearMiss': 'NEAR MISS +{v}', 'toast.risk': 'RISK ROUTE', 'toast.safe': 'SAFE ROUTE',
  'toast.ghostAhead': 'AHEAD OF GHOST', 'toast.ghostBehind': 'GHOST AHEAD', 'toast.stumble': 'STUMBLE',
  'toast.goal': 'GOAL COMPLETE', 'toast.unlock': 'COSMETIC UNLOCKED', 'toast.surge': 'SURGE INCOMING',
  'toast.surgeNear': 'THE SURGE IS ON YOU', 'toast.shield': 'SHIELD HELD',
  'toast.magnet': 'CAPSULE MAGNET', 'toast.boost': 'COURIER DASH', 'toast.double': 'DOUBLE CAPSULE',
  'toast.shieldGot': 'STORM SHIELD',
  'toast.dashBanked': 'DASH BANKED — FIRE IT WHEN YOU CHOOSE',
  'toast.dashFired': 'COURIER DASH',
  'toast.dashEmpty': 'NO DASH BANKED',
  'notice.newProfile': 'Fresh profile created on this device.',
  'notice.profileCorrupt': 'Saved data could not be read, so progress was reset. A copy of the old file was kept.',
  'notice.profileMigrated': 'Saved data from an older version was upgraded.',
  'notice.profileFuture': 'Saved data comes from a newer version of the game, so it is being left untouched and defaults are used this session.',
  'notice.storageReadonly': 'This device is not allowing saves, so progress will not persist.',
  'notice.ghostInvalid': 'The saved ghost could not be used and was removed.',
  'notice.noGhost': 'No ghost yet — finish a run to record one.',
  'notice.offline': 'Running fully offline. Nothing is uploaded.',
  'res.ghostLead': 'Finished {v} m ahead of your ghost.',
  'res.ghostBehind': 'Your ghost finished {v} m ahead.',
  'res.noGhostRun': 'No ghost this run — this one will be recorded if it is your best.',
  'res.beat': 'Furthest district reached: {v}.',
  'res.caught': 'Crashed into: {v}.',
  'crash.blocker': 'a lane blocker', 'crash.tram': 'a tram', 'crash.fall': 'a gap in the deck',
  'crash.surge': 'the Reclaimer, riding the Surge',
  'res.surgeClosest': 'Closest the Surge came: {v} m.',
  'res.powerups': 'Power-ups collected: {v}.',
  'res.dashes': 'Dashes fired: {v}.',
  'tut.surgeT': 'The Surge', 'tut.surgeB': 'A storm front is behind you the whole run. Capsules, near misses and risk routes push it back; a stumble lets it gain.',
  'tut.puT': 'Power-ups', 'tut.puB': 'Ring = magnet, shell = shield, cluster = double score. The arrow is a Dash — it banks, and you fire it with the button when you want it.',
  'tut.dashT': 'The Dash button', 'tut.dashB': 'Bottom right. Save it for a dense stretch or when the Reclaimer is on you. Desktop: E.',
  'crash.barrier': 'a low barrier', 'crash.overhead': 'an overhead bar'
};

const DICTS = { en: EN };
let current = 'en';

export function setLocale(code) { current = DICTS[code] ? code : 'en'; }
export function t(key, vars) {
  let s = DICTS[current][key] ?? DICTS.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
/** Fill every [data-i18n] element in the document. */
export function applyStaticStrings(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    const key = el.getAttribute('data-i18n');
    const s = t(key);
    if (s && s !== key) el.textContent = s;
  }
}
