import { finishMission, missionView } from './Missions.js';
import { dayKey } from './Goals.js';

/** Things used up in a run. `start` ones are offered as buttons when a run begins. */
export const BOOSTS = {
  ride: { name: 'Ride Pass', icon: 'cycle', price: 300, color: '#f43f5e', text: 'Tap the ride button at any time in a run. If you crash, the ride breaks instead of you.' },
  score: { name: 'Score Booster', icon: 'star', price: 800, color: '#f59e0b', start: true, text: 'Adds 5 to your score multiplier for one whole run.' },
  head: { name: 'Flying Carpet Start', icon: 'jetpack', price: 500, color: '#c026d3', start: true, text: 'Fly over the first stretch and scoop up the sky coins.' },
  shield: { name: 'Shield Start', icon: 'shield', price: 350, color: '#3b82f6', start: true, text: 'Start with a shield that takes one crash for you.' },
  trap: { name: 'Kite Trap Start', icon: 'patang', price: 300, color: '#0f9b8e', start: true, text: 'Start with a kite ready to carry off the first Chacha who blocks the road.' },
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
/** Truck-art paint for both rides. Every bought one lights up the road under it. */
export const PAINTS = {
  asli: { name: 'Factory Paint', price: 0, body: null },
  firozi: { name: 'Firozi Phool', price: 1200, body: '#0fa3a3', trim: '#ff7a3c', glow: '#2fe6d2', tint: 'hue-rotate(45deg)' },
  gulabi: { name: 'Gulabi Dulhan', price: 1800, body: '#e11d74', trim: '#ffd23f', glow: '#ff5fa8', tint: 'hue-rotate(185deg) saturate(1.5)' },
  jugnu: { name: 'Raat Ka Jugnu', price: 3000, body: '#1b1f4b', trim: '#8b5cf6', glow: '#7cf5ff', tint: 'hue-rotate(110deg) brightness(.6)' },
  badshah: { name: 'Badshahi Gold', price: 6000, body: '#e0a010', trim: '#b91c1c', glow: '#ffd95a', tint: 'hue-rotate(-95deg) saturate(1.5) brightness(1.15)' },
  // Won on the street of the same id in Streets.js, never sold
  challan: { name: 'VIP Protocol', body: '#f1f5f9', trim: '#1d4ed8', glow: '#ff4d4d', tint: 'grayscale(1) brightness(1.6)' },
  food: { name: 'Chatkhara', body: '#c2410c', trim: '#fde047', glow: '#ff8a3c', tint: 'hue-rotate(-115deg) saturate(1.6)' },
  bazaar: { name: 'Bazaar Bargain', body: '#7e22ce', trim: '#fbbf24', glow: '#e879f9', tint: 'hue-rotate(140deg) saturate(1.3)' },
  cricket: { name: 'Chhakka Green', body: '#065f46', trim: '#f8fafc', glow: '#4ade80', tint: 'hue-rotate(15deg) brightness(.65)' },
  canal: { name: 'Nehar Blue', body: '#0369a1', trim: '#a5f3fc', glow: '#38bdf8', tint: 'hue-rotate(75deg) saturate(1.4)' }
};
export const HORNS = {
  asli: { name: 'Plain Horn', price: 0 },
  truck: { name: 'Truck Tune', price: 900 },
  baraat: { name: 'Baraat Band', price: 1500 },
  bulbul: { name: 'Bulbul', price: 1500 }
};
export const RIDES = {
  cycle: { name: 'Lahore Cycle', icon: 'cycle', price: 0, color: '#f43f5e', text: 'Jumps higher and hops over low obstacles.' },
  rickshaw: { name: 'Auto-Rickshaw', icon: 'rickshaw', price: 6000, color: '#16a34a', text: 'The fastest ride on the road.' }
};

// `odds` are percentages and are shown to the player
export const BOXES = {
  truck: { name: 'Truck-Art Box', price: 500, color: '#e1511d', prizes: [
    { odds: 45, coins: [200, 700], text: '200 to 700 coins' }, { odds: 15, give: { revive: 1 }, text: '1 Revive' }, { odds: 14, give: { ride: 2 }, text: '2 Ride Passes' },
    { odds: 12, give: { trap: 2 }, text: '2 Kite Trap Starts' }, { odds: 11, give: { head: 1 }, text: '1 Flying Carpet Start' }, { odds: 3, coins: [3000, 3000], text: '3,000 coins' }] },
  royal: { name: 'Royal Box', price: 1800, color: '#7c3aed', prizes: [
    { odds: 40, coins: [1000, 2400], text: '1,000 to 2,400 coins' }, { odds: 17, give: { ride: 5 }, text: '5 Ride Passes' }, { odds: 15, give: { score: 3 }, text: '3 Score Boosters' },
    { odds: 12, give: { head: 3 }, text: '3 Flying Carpet Starts' }, { odds: 8, give: { revive: 5 }, text: '5 Revives' }, { odds: 8, kite: true, text: 'A new kite, or 5,000 coins if you have them all' }] }
};

/** What the genie may bring. `power` starts at once, `give` is kept for later runs. */
export const GIFTS = [
  { odds: 24, coins: 500, icon: 'coin', name: '500 Coins' }, { odds: 5, coins: 2500, icon: 'coin', name: '2,500 Coins' },
  { odds: 14, power: 'jetpack', icon: 'jetpack', name: 'Flying Carpet' }, { odds: 12, power: 'double', icon: 'double', name: '2x Score' },
  { odds: 10, power: 'shield', icon: 'shield', name: 'Shield' }, { odds: 9, power: 'patang', icon: 'patang', name: 'Kite Trap' },
  { odds: 10, give: { revive: 1 }, icon: 'bolt', name: 'Revive' }, { odds: 9, give: { ride: 1 }, icon: 'cycle', name: 'Ride Pass' }, { odds: 7, give: { score: 1 }, icon: 'star', name: 'Score Booster' }
];
/** @param {(id:string) => boolean} adds would this power-up be of any use now? */
export function genieGift(adds, rnd = Math.random) {
  const open = GIFTS.filter((g) => !g.power || adds(g.power));
  let roll = rnd() * open.reduce((s, g) => s + g.odds, 0);
  return open.find((g) => (roll -= g.odds) < 0) || open[0];
}

/** One boost is 40% off each day, for one purchase. Null once it is used. */
export function dealOf(profile, now = new Date()) {
  const key = dayKey(now), ids = Object.keys(BOOSTS);
  return profile.dealDay === key ? null : ids[Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) % ids.length];
}

export function boostPrice(profile, id, n = 1, now) {
  const full = BOOSTS[id].price * (n === PACK ? PACK_PAYS : n);
  return n === 1 && dealOf(profile, now) === id ? Math.round(full * 0.6 / 10) * 10 : full;
}

export const skipPrice = (profile) => Math.min(9000, 1500 + 80 * profile.stats.missions);
/** The mission a skip would finish: the one furthest from done. */
export function skippable(profile) {
  const open = missionView(profile).map((m, i) => ({ ...m, i })).filter((m) => !m.done);
  return open.sort((a, b) => a.have / a.target - b.have / b.target)[0] || null;
}

export function stock(profile, give) {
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
  stock(profile, { [id]: n });
  return true;
}

/** Buys a kite, ride, paint or horn if needed, then puts it on. */
export function pick(profile, kind, id) {
  const item = { kites: KITES, rides: RIDES, paints: PAINTS, horns: HORNS }[kind]?.[id], mine = profile[kind];
  if (!item) return false;
  if (!mine.owned.includes(id)) {
    if (item.price == null || !pay(profile, item.price)) return false;
    mine.owned.push(id);
  }
  mine.selected = id;
  return true;
}

export function buySkip(profile) {
  const m = skippable(profile);
  if (!m || !pay(profile, skipPrice(profile))) return null;
  return finishMission(profile, m.i);
}

/** Opens one chest caught in a run. Null when there is none left. */
export function openChest(profile, rnd = Math.random) {
  if (!(profile.chests > 0)) return null;
  profile.chests--;
  const roll = rnd();
  if (roll < 0.6) {
    const coins = 100 + Math.floor(rnd() * 151);
    profile.coins += coins;
    return { icon: 'coin', text: `${coins} coins`, coins };
  }
  const id = roll < 0.88 ? ['ride', 'shield', 'trap', 'score', 'head'][Math.floor(rnd() * 5)] : 'revive';
  stock(profile, { [id]: 1 });
  return { icon: BOOSTS[id].icon, text: BOOSTS[id].name };
}

/** Pays for a box and hands over what was in it. Null when it cannot be bought. */
export function openBox(profile, kind, rnd = Math.random) {
  const box = BOXES[kind];
  if (!box || !pay(profile, box.price)) return null;
  let roll = rnd() * 100;
  const prize = box.prizes.find((p) => (roll -= p.odds) < 0) || box.prizes[0];
  if (prize.give) {
    stock(profile, prize.give);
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
