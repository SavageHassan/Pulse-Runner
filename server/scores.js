/**
 * Online score table. No dependencies: one JSON file, kept in memory while running.
 *   node server/scores.js     serves the built game (dist/) and the table together
 * `npm run dev` mounts the same handler, so phones on the same Wi-Fi share a table.
 *
 * shortcut: scores come from the player's own browser, so only impossible ones
 * are refused; replay runs on the server if prizes ever depend on the table.
 */
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOP = 50;
const RUNNERS = /^[a-z][a-z0-9-]{1,30}$/;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };

/** Monday 00:00 UTC, as a day number: one table week for everyone. */
export const weekOf = (ms) => { const day = Math.floor(ms / 86400000); return day - (day + 3) % 7; };
/** The daily run changes at 00:00 UTC, the same moment for everyone. */
const dayOf = (ms) => Math.floor(ms / 86400000);
const keyOf = (id) => createHash('sha256').update(id).digest('hex');
const foldName = (n) => n.normalize('NFKC').toLowerCase();

/** The entry a client sent, cleaned; or a string saying what is wrong with it. */
export function checkEntry(b) {
  if (!b || typeof b !== 'object' || !/^[0-9a-f]{32}$/.test(b.id)) return 'bad id';
  const name = typeof b.name === 'string' ? b.name.normalize('NFKC').replace(/\s+/g, ' ').trim() : '';
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.-]{1,15}$/u.test(name)) return 'Use 2 to 16 letters or numbers';
  const { score, distance } = b;
  if (!Number.isSafeInteger(score) || score < 0 || !Number.isFinite(distance) || distance < 0 || distance > 200000) return 'bad score';
  // Every multiplier at once is ×280; far above that no run can go
  if (score > 20000 + distance * 1500) return 'impossible score';
  return { id: b.id, name, score, distance: Math.floor(distance), runner: RUNNERS.test(b.runner) ? b.runner : 'harbor-standard', career: b.career === true, daily: b.daily === true };
}

export function createScores(file, now = Date.now) {
  let rows = null, writing = Promise.resolve();
  const hits = new Map();

  async function load() {
    if (rows) return;
    let saved = [];
    try { saved = JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    rows ??= new Map(saved);
  }
  function save() {
    const run = async () => {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify([...rows]));
      await rename(`${file}.tmp`, file);
    };
    writing = writing.then(run, run);
    return writing;
  }
  // shortcut: counts by address and sorts every row per request, move to a database past ~20,000 players
  function tooMany(ip) {
    const t = now();
    if (hits.size > 5000) hits.clear();
    const list = (hits.get(ip) || []).filter((x) => t - x < 60000);
    list.push(t);
    hits.set(ip, list);
    return list.length > 60;
  }
  function table(period, key) {
    const week = weekOf(now()), day = dayOf(now()), pick = period === 'day' ? (r) => (r.day === day ? r.dayBest : null) : period === 'week' ? (r) => (r.week === week ? r.weekBest : null) : (r) => r.best;
    const all = [...rows].map(([k, r]) => ({ k, name: r.name, ...pick(r) })).filter((r) => r.score > 0).sort((a, b) => b.score - a.score || a.at - b.at);
    const show = ({ k, at, ...r }, i) => ({ rank: i + 1, me: k === key, ...r }), mine = all.findIndex((r) => r.k === key);
    return { players: all.length, rows: all.slice(0, TOP).map(show), me: mine < 0 ? null : show(all[mine], mine) };
  }

  return async function handle(req, res) {
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
    try {
      await load();
      if (tooMany(req.socket.remoteAddress)) return send(429, { error: 'Too many tries. Wait a minute' });
      if (req.method === 'GET') {
        const id = String(req.headers['x-player'] || '');
        return send(200, table(new URL(req.url, 'http://x').searchParams.get('period'), id && keyOf(id)));
      }
      if (req.method !== 'POST' && req.method !== 'DELETE') return send(405, { error: 'no' });
      let text = '';
      for await (const part of req) { text += part; if (text.length > 1000) { send(413, { error: 'too long' }); return req.destroy(); } }
      let body = null;
      try { body = JSON.parse(text); } catch { return send(400, { error: 'bad request' }); }
      if (req.method === 'DELETE') {
        if (typeof body?.id !== 'string') return send(400, { error: 'bad id' });
        if (rows.delete(keyOf(body.id))) await save();
        return send(200, { ok: true });
      }
      const e = checkEntry(body);
      if (typeof e === 'string') return send(400, { error: e });
      const key = keyOf(e.id);
      for (const [k, r] of rows) if (k !== key && foldName(r.name) === foldName(e.name)) return send(409, { error: 'That name is taken' });
      const week = weekOf(now()), row = rows.get(key) || {}, run = { score: e.score, distance: e.distance, runner: e.runner, at: now() };
      row.name = e.name;
      if (!(row.best?.score >= e.score)) row.best = run;
      if (row.week !== week) { row.week = week; row.weekBest = null; }
      // A career best sent on joining was not necessarily run this week
      if (!e.career && !(row.weekBest?.score >= e.score)) row.weekBest = run;
      if (e.daily) {
        if (row.day !== dayOf(now())) { row.day = dayOf(now()); row.dayBest = null; }
        if (!(row.dayBest?.score >= e.score)) row.dayBest = run;
      }
      rows.set(key, row);
      await save();
      send(200, { week: table('week', key).me?.rank ?? null, all: table('all', key).me?.rank ?? null, ...(e.daily && { day: table('day', key).me?.rank ?? null }) });
    } catch (err) {
      console.error('[scores]', err);
      if (!res.headersSent) send(500, { error: 'The score table had a problem' });
    }
  };
}

const here = dirname(fileURLToPath(import.meta.url));
export const SCORES_FILE = process.env.SCORES_FILE || join(here, 'data', 'scores.json');

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const scores = createScores(SCORES_FILE), dist = join(here, '..', 'dist');
  createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path === '/api/scores') return await scores(req, res);
      const file = join(dist, path.endsWith('/') ? `${path}index.html` : path);
      if (!file.startsWith(dist + sep)) throw new Error('outside');
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch { res.writeHead(404); res.end('Not found'); }
  }).listen(process.env.PORT || 8080, () => console.log(`Lahore Runner on http://localhost:${process.env.PORT || 8080}`));
}
