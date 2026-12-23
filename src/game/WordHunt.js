const WORDS = ['KITE', 'CHAI', 'BASANT', 'LAHORE', 'SHAHI', 'GUDDA', 'HAVELI', 'PATANG', 'ANARKALI', 'BAZAAR', 'MINAR', 'KULFI', 'SAMOSA', 'JALEBI', 'TANGA', 'MELA', 'DHOL', 'RAVI', 'MUGHAL', 'NIHARI', 'CHOWK', 'RANG', 'DOSTI', 'LASSI', 'GULBERG', 'CANAL', 'PARATHA', 'CRICKET', 'TRUCK', 'FALOODA'];

/** A fresh hunt: a random word that is not the last one. */
export function newHunt(last = '', random = Math.random) {
  const pool = WORDS.filter((w) => w !== last), word = pool[Math.floor(random() * pool.length)];
  return { word, got: Array(word.length).fill(false) };
}

export const lettersLeft = (h) => [...h.word].filter((_, i) => !h.got[i]);

/** Fill one slot with a found letter: false if none needed it. Doubled letters each need finding. */
export function takeLetter(h, letter) {
  const i = [...h.word].findIndex((c, j) => c === letter && !h.got[j]);
  if (i < 0) return false;
  h.got[i] = true;
  return true;
}
