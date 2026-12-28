/**
 * What each street of Lahore is known for. Doing it there (`did`) pays `coins` and counts towards a ride paint
 * that no money can buy. The Mall, Jail Road, Ferozepur Road and Main Boulevard really do have a 60 km/h limit.
 */
export const LIMIT = 60;
export const STREETS = {
  challan: { roads: ['mall', 'lowermall', 'charing', 'jail', 'ferozepur', 'gulberg'], did: 'speeding', need: 5, unit: 'challans', icon: 'rickshaw.webp', coins: -50,
    known: 'Speed cameras', greet: 'SPEED CAMERAS! LIMIT 60', how: 'Get 5 challans for speeding in a rickshaw on Mall Road.' },
  food: { roads: ['foodstreet', 'bhati', 'mmalam'], did: 'snack', need: 15, unit: 'plates', icon: 'shop.svg', coins: 15,
    known: 'Food', pop: 'EXTRA PLATE! +15', greet: 'FOOD STREET: SNACKS PAY MORE', how: 'Snatch 15 snacks on Food Street, at Bhati Gate or on MM Alam Road.' },
  bazaar: { roads: ['anarkali', 'liberty', 'delhi'], did: 'chest', need: 5, unit: 'bargains', icon: 'boxtruck.webp', coins: 0,
    known: 'Shopping', pop: 'BARGAIN! 2 FOR 1', greet: 'BAZAAR: CHESTS ARE 2 FOR 1', how: 'Catch 5 chests in Anarkali, Liberty or at Delhi Gate.' },
  cricket: { roads: ['gaddafi'], did: 'over', need: 30, unit: 'sixes', icon: 'trophy.webp', coins: 6,
    known: 'Cricket', pop: 'CHHAKKA! +6', greet: 'STADIUM: EVERY JUMP IS A SIX', how: 'Hit 30 sixes: jump over things at Gaddafi Stadium.' },
  canal: { roads: ['canal', 'kalma'], did: 'under', need: 25, unit: 'tunnels', icon: 'sneakers.webp', coins: 5,
    known: 'Underpasses', pop: 'UNDERPASS! +5', greet: 'UNDERPASSES: ROLL FOR COINS', how: 'Roll under 25 barriers on Canal Road or at Kalma Chowk.' }
};

/** What the road at this chowk is known for: `[id, street]`, or null. */
export const streetOf = (node) => Object.entries(STREETS).find(([, s]) => s.roads.includes(node)) || null;

/** One more on this street. @returns {boolean} true the moment its paint is won. */
export function countStreet(profile, id) {
  const n = profile.streets[id] = Math.min(9999, profile.streets[id] + 1);
  if (n < STREETS[id].need || profile.paints.owned.includes(id)) return false;
  profile.paints.owned.push(id);
  return true;
}
