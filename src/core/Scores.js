const URL_SCORES = './api/scores';

async function call(path, options = {}) {
  const res = await fetch(URL_SCORES + path, { ...options, signal: AbortSignal.timeout(6000) });
  // A static host answers with its own page: that is "no table here", not a table
  if (!res.headers.get('content-type')?.includes('json')) throw new Error('offline');
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(body.error), { said: body.error });
  return body;
}
const send = (method, body) => call('', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Unguessable, because it is all that proves a row is yours. randomUUID needs https, this does not. */
export const newPlayerId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const loadBoard = (period, id) => call(`?period=${period}`, { headers: id ? { 'x-player': id } : {} });

/** `career` marks a best from before joining, which must not count for this week. */
export const submitScore = (profile, { score, distance, career = false, daily = false }, player = profile.player) =>
  send('POST', { ...player, score: Math.floor(score), distance, runner: profile.cosmetics.selected, career, daily });

export const leaveBoard = (id) => send('DELETE', { id });
