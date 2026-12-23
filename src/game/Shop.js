import { missionView } from './Missions.js';
import { dayKey } from './Goals.js';

/** Things used up in a run. `start` ones are offered as buttons when a run begins. */
export const BOOSTS = {
  ride: { name: 'Ride Pass', icon: 'cycle', price: 300, color: '#f43f5e', text: 'Tap the ride button at any time in a run. If you crash, the ride breaks instead of you.' },
  score: { name: 'Score Booster', icon: 'star', price: 800, color: '#f59e0b', start: true, text: 'Adds 5 to your score multiplier for one whole run.' },
  head: { name: 'Carpet Start', icon: 'jetpack', price: 500, color: '#c026d3', start: true, text: 'Fly over the first stretch and scoop up the sky coins.' },
  shield: { name: 'Shield Start', icon: 'shield', price: 350, color: '#3b82f6', start: true, text: 'Start with a shield that takes one crash for you.' },
  trap: { name: 'Kite Trap Start', icon: 'patang', price: 300, color: '#0f9b8e', start: true, text: 'Start with a kite ready to carry off the first officer who blocks the road.' },
  revive: { name: 'Revive', icon: 'bolt', price: 150, color: '#16a34a', text: 'Carry on from where you were caught.' }
};
export const PACK = 5, PACK_PAYS = 4;   // five for the price of four

export const KITES = {
  shahi: { name: 'Shahi Gudda', price: 0 },
  rani: { name: 'Rani Pink', price: 1500 },
  firoza: { name: 'Firoza Blue', price: 1500 },
  sabz: { name: 'Sabz Green', price: 1500 },
  raat: { name: 'Lahore Nights', price: 4000 },
  azaadi: { name: 'Azaadi Moon', price: 4000 },
  sher: { name: 'Sher Stripes', price: 7500 },
  sona: { name: 'Royal Gold', price: 15000 }
};
export const RIDES = {
  cycle: { name: 'Lahore Cycle', icon: 'cycle', price: 0, color: '#f43f5e', text: 'Jumps higher and hops over low obstacles.' },
  rickshaw: { name: 'Auto-Rickshaw', icon: 'rickshaw', price: 6000, color: '#16a34a', text: 'The fastest ride on the road.' }
};

// `odds` are percentages and are shown to the player
export const BOXES = {
  truck: { name: 'Truck-Art Box', price: 500, color: '#e11d74', prizes: [
    { odds: 45, coins: [200, 700], text: '200 to 700 coins' }, { odds: 15, give: { revive: 1 }, text: '1 Revive' }, { odds: 14, give: { ride: 2 }, text: '2 Ride Passes' },
    { odds: 12, give: { trap: 2 }, text: '2 Kite Trap Starts' }, { odds: 11, give: { head: 1 }, text: '1 Carpet Start' }, { odds: 3, coins: [3000, 3000], text: '3,000 coins' }] },
  royal: { name: 'Royal Box', price: 1800, color: '#7c3aed', prizes: [
    { odds: 40, coins: [1000, 2400], text: '1,000 to 2,400 coins' }, { odds: 17, give: { ride: 5 }, text: '5 Ride Passes' }, { odds: 15, give: { score: 3 }, text: '3 Score Boosters' },
    { odds: 12, give: { head: 3 }, text: '3 Carpet Starts' }, { odds: 8, give: { revive: 5 }, text: '5 Revives' }, { odds: 8, kite: true, text: 'A new kite, or 5,000 coins if you have them all' }] }
};

/** One boost is 40% off each day, for one purchase. Null once it is used. */
export function dealOf(profile, now = new Date()) {
  const key = dayKey(now), ids = Object.keys(BOOSTS);
  return profile.dealDay === key ? null : ids[Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) % ids.length];
}

export function boostPrice(profile, id, n = 1, now) {
  const full = BOOSTS[id].price * (n === PACK ? PACK_PAYS : n);
  return n === 1 && dealOf(profile, now) === id ? Math.round(full * 0.6 / 10) * 10 : full;
}

export const skipPrice = (profile) => Math.min(6000, 1000 + 250 * profile.stats.sets);
/** The mission a skip would finish: the one furthest from done. */
export function skippable(profile) {
  const open = missionView(profile).map((m, i) => ({ ...m, i })).filter((m) => !m.done);
  return open.sort((a, b) => a.have / a.target - b.have / b.target)[0] || null;
}

function add(profile, give) {
  for (const [id, n] of Object.entries(give)) {
    if (id === 'revive') profile.revives = Math.min(99, profile.revives + n);
    else profile.bag[id] = Math.min(99, profile.bag[id] + n);
  }
}
const pay = (profile, price) => profile.coins >= price && ((profile.coins -= price), true);

/** @returns {boolean} false, with nothing changed, when it cannot be bought. */
export function buyBoost(profile, id, n = 1, now = new Date()) {
  if (!BOOSTS[id] || (n !== 1 && n !== PACK)) return false;
  if ((id === 'revive' ? profile.revives : profile.bag[id]) + n > 99) return false;
  const deal = n === 1 && dealOf(profile, now) === id;
  if (!pay(profile, boostPrice(profile, id, n, now))) return false;
  if (deal) profile.dealDay = dayKey(now);
  add(profile, { [id]: n });
  return true;
}

/** Buys a kite or a ride if needed, then puts it on. */
export function pick(profile, kind, id) {
  const item = { kites: KITES, rides: RIDES }[kind]?.[id], mine = profile[kind];
  if (!item) return false;
  if (!mine.owned.includes(id)) {
    if (!pay(profile, item.price)) return false;
    mine.owned.push(id);
  }
  mine.selected = id;
  return true;
}

export function buySkip(profile) {
  const m = skippable(profile);
  if (!m || !pay(profile, skipPrice(profile))) return null;
  profile.missions[m.i] = m.target;
  const set = missionView(profile).every((x) => x.done);
  if (set) { profile.missions = [0, 0, 0]; profile.stats.sets++; }
  return { text: m.text, set };
}

/** Pays for a box and hands over what was in it. Null when it cannot be bought. */
export function openBox(profile, kind, rnd = Math.random) {
  const box = BOXES[kind];
  if (!box || !pay(profile, box.price)) return null;
  let roll = rnd() * 100;
  const prize = box.prizes.find((p) => (roll -= p.odds) < 0) || box.prizes[0];
  if (prize.give) {
    add(profile, prize.give);
    const id = Object.keys(prize.give)[0];
    return { icon: BOOSTS[id].icon, text: prize.text };
  }
  if (prize.kite) {
    const left = Object.keys(KITES).filter((k) => !profile.kites.owned.includes(k));
    if (left.length) {
      const id = left[Math.floor(rnd() * left.length)];
      profile.kites.owned.push(id);
      profile.kites.selected = id;
      return { kite: id, text: `${KITES[id].name} kite` };
    }
  }
  const [lo, hi] = prize.coins || [5000, 5000], coins = Math.round((lo + rnd() * (hi - lo)) / 10) * 10;
  profile.coins += coins;
  return { icon: 'coin', text: `${coins.toLocaleString()} coins` };
}
