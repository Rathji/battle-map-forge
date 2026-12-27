#!/usr/bin/env node
/* Battle-Map-Forge server: serves the app, keeps saved tables as files, and relays the player display to other devices.
   No dependencies. Start it with `node server/server.js`. See docs/server.md. */
'use strict';
const http = require('node:http'), fs = require('node:fs'), fsp = fs.promises, path = require('node:path'), crypto = require('node:crypto'), os = require('node:os');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const STATIC_FILES = ['index.html', 'sw.js', 'manifest.webmanifest'], STATIC_DIRS = ['css', 'js', 'icons'];
const MAX_BODY = 64 * 1024 * 1024, MAX_GROUP_BODY = 8 * 1024 * 1024, MAX_TABLES = 200, MAX_DISPLAYS = 20;
const LOGIN_TRIES = 10, LOGIN_WINDOW = 5 * 60 * 1000;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const LOOPBACK = ['127.0.0.1', '::1', 'localhost'];
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
/* Whole-server documents and the shape each must have. */
const entries = max => v => plain(v) && Array.isArray(v.entries) && v.entries.length <= max && v.entries.every(plain);
const DOCS = { settings: plain, journal: entries(600), monsters: entries(4000) };
/* The journal may hold 600 notes of 16000 characters, and one character can take 4 bytes. */
/* Party photos, video and scene pictures, kept as files. A browser plays only these types, and each is served under its own stored type. */
const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'], ALBUMS = ['party', 'scene', 'boss'];
const MEDIA_CHUNK = 4 * 1024 * 1024, MAX_MEDIA = 5000, MAX_UPLOADS = 8, UPLOAD_IDLE = 60 * 60 * 1000;
const THUMB = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const DOC_BODY = { settings: MAX_GROUP_BODY, journal: MAX_BODY, monsters: MAX_BODY };

function options(argv, env) {
  const o = { host: env.BMF_HOST || '127.0.0.1', port: Number(env.BMF_PORT) || 8777, data: env.BMF_DATA || path.join(ROOT, 'data'), password: env.BMF_PASSWORD || '', open: false, publicUrl: env.BMF_PUBLIC_URL || '',
    mediaFileMb: env.BMF_MEDIA_FILE_MB === undefined || env.BMF_MEDIA_FILE_MB === '' ? 500 : Number(env.BMF_MEDIA_FILE_MB), mediaTotalGb: env.BMF_MEDIA_TOTAL_GB === undefined || env.BMF_MEDIA_TOTAL_GB === '' ? 20 : Number(env.BMF_MEDIA_TOTAL_GB),
    allow: (env.BMF_ALLOW_HOST || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean) };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--host') o.host = argv[++i];
    else if (a === '--port') o.port = Number(argv[++i]);
    else if (a === '--data') o.data = argv[++i];
    else if (a === '--no-password') o.open = true;
    else if (a === '--public-url') { o.publicUrl = String(argv[++i] || ''); if (!o.publicUrl) throw new Error('--public-url needs an address such as http://192.168.1.20:8777/'); }
    else if (a === '--media-file-mb') o.mediaFileMb = Number(argv[++i]);
    else if (a === '--media-total-gb') o.mediaTotalGb = Number(argv[++i]);
    else if (a === '--allow-host') o.allow.push(String(argv[++i] || '').toLowerCase());
    else throw new Error('unknown option ' + a);
  }
  if (!Number.isInteger(o.port) || o.port < 0 || o.port > 65535) throw new Error('--port needs a number from 0 to 65535');
  if (!o.host) throw new Error('--host needs an address');
  if (!(o.mediaFileMb >= 1 && o.mediaFileMb <= 100000)) throw new Error('--media-file-mb needs a number of megabytes from 1 to 100000');
  if (!(o.mediaTotalGb >= 1 && o.mediaTotalGb <= 100000)) throw new Error('--media-total-gb needs a number of gigabytes from 1 to 100000');
  if (o.allow.some(h => !/^[a-z0-9.-]{1,253}$/.test(h))) throw new Error('--allow-host needs a plain host name, such as map.example.org');
  if (o.publicUrl) {
    /* The address other devices use, when the server cannot see it: inside a container, behind a tunnel or on a remapped port. */
    let u = null;
    try { u = new URL(o.publicUrl); } catch (e) { /* refused below */ }
    if (!u || !/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) throw new Error('--public-url needs an address such as http://192.168.1.20:8777/');
    o.publicUrl = u.origin + u.pathname.replace(/\/index\.html$/, '/').replace(/\/*$/, '/');
    /* A server that listens only on this computer must answer to that name too, and the password rule for extra host names then applies. */
    const name = u.hostname.replace(/^\[|\]$/g, '');
    if (LOOPBACK.indexOf(name) < 0 && o.allow.indexOf(name) < 0) o.allow.push(name);
  }
  o.data = path.resolve(o.data);
  return o;
}

const sha = s => crypto.createHash('sha256').update(s).digest();
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

/* Builds the server. Resolves once the data folder is read. Call listen() on the result. */
async function create(o) {
  const local = LOOPBACK.indexOf(o.host) >= 0;
  if (!local && !o.password && !o.open) throw new Error('Refusing to listen on ' + o.host + ' with no password. Set BMF_PASSWORD, or pass --no-password on a network you trust.');
  /* An extra host name means a proxy passes other machines through, so the same rule applies. */
  if (o.allow.length && !o.password && !o.open) throw new Error('Refusing --allow-host or --public-url with no password. Set BMF_PASSWORD, or pass --no-password on a network you trust.');
  const tablesDir = path.join(o.data, 'tables');
  await fsp.mkdir(tablesDir, { recursive: true });

  /* A random value kept beside the data. Sign-in tokens and the display key come from it, so both survive a restart. */
  const secretFile = path.join(o.data, 'secret');
  let secret = await fsp.readFile(secretFile, 'utf8').catch(() => '');
  if (!/^[0-9a-f]{64}$/.test(secret)) { secret = crypto.randomBytes(32).toString('hex'); await fsp.writeFile(secretFile, secret, { mode: 0o600 }); }
  const sign = label => crypto.createHmac('sha256', secret).update(label).digest('hex');
  const token = o.password ? sign('token:' + sha(o.password).toString('hex')) : '';
  const displayKey = o.password ? sign('display:' + sha(o.password).toString('hex')).slice(0, 24) : ''; // a new password ends the old display addresses

  /* Summaries of every table, read once at start and kept current by each write. */
  const index = new Map();
  for (const f of await fsp.readdir(tablesDir)) {
    if (!f.endsWith('.json') || !ID.test(f.slice(0, -5))) continue;
    try { const t = JSON.parse(await fsp.readFile(path.join(tablesDir, f), 'utf8')); if (t && t.meta && t.meta.id === f.slice(0, -5)) index.set(t.meta.id, t.meta); }
    catch (e) { console.error('skipped unreadable table file ' + f); }
  }

  /* Writes run one after another. Each lands in a temporary file first, so a crash never leaves half a table. */
  let chain = Promise.resolve();
  const queue = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  async function writeFile(file, text) { const tmp = file + '.' + process.pid + '.tmp'; await fsp.writeFile(tmp, text); await fsp.rename(tmp, file); }

  /* The media library: one file per picture or video, and one list that describes them. An upload arrives in pieces into a .part file. */
  const mediaDir = path.join(o.data, 'media'), mediaList = path.join(mediaDir, 'index.json');
  const fileMax = Math.round(o.mediaFileMb * 1024 * 1024), totalMax = Math.round(o.mediaTotalGb * 1024 * 1024 * 1024);
  await fsp.mkdir(mediaDir, { recursive: true });
  const describe = (src, old) => ({
    name: String(src.name === undefined ? (old ? old.name : '') : src.name).replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled',
    album: ALBUMS.indexOf(src.album) >= 0 ? src.album : old ? old.album : 'party',
    caption: typeof src.caption === 'string' ? src.caption.slice(0, 200) : old ? old.caption : ''
  });
  let media = [];
  try {
    const stored = JSON.parse(await fsp.readFile(mediaList, 'utf8'));
    for (const e of Array.isArray(stored) ? stored : []) {
      if (!plain(e) || typeof e.id !== 'string' || !ID.test(e.id) || MEDIA_TYPES.indexOf(e.type) < 0 || media.some(x => x.id === e.id)) continue;
      const st = await fsp.stat(path.join(mediaDir, e.id)).catch(() => null);
      if (st && st.isFile()) media.push(Object.assign({ id: e.id, type: e.type, size: st.size, added: Number.isFinite(e.added) ? e.added : 0, thumb: typeof e.thumb === 'string' && e.thumb.length <= 100000 && THUMB.test(e.thumb) ? e.thumb : '' }, describe(e)));
    }
  } catch (e) {
    if (e.code !== 'ENOENT') { console.error('The media list was unreadable. A copy is kept as index.damaged.json and the files are listed again by their content.'); await fsp.copyFile(mediaList, path.join(mediaDir, 'index.damaged.json')).catch(() => { /* nothing to copy */ }); }
  }
  /* A file with no entry is listed again when its first bytes name a type the library keeps. Any other file still counts toward the room used. */
  let strayBytes = 0;
  for (const f of await fsp.readdir(mediaDir)) {
    const full = path.join(mediaDir, f);
    if (f.endsWith('.part')) { await fsp.rm(full, { force: true }); continue; } // uploads cut short by a restart
    if (!ID.test(f) || media.some(x => x.id === f)) continue;
    const st = await fsp.stat(full).catch(() => null);
    if (!st || !st.isFile()) continue;
    const b = Buffer.alloc(12);
    try { const fh = await fsp.open(full, 'r'); try { await fh.read(b, 0, 12, 0); } finally { await fh.close(); } } catch (e) { strayBytes += st.size; continue; } // a file that cannot be opened still takes room
    const hex = b.toString('hex'), tag = b.toString('latin1');
    const type = hex.startsWith('89504e470d0a1a0a') ? 'image/png' : hex.startsWith('ffd8ff') ? 'image/jpeg' : tag.startsWith('GIF8') ? 'image/gif' : tag.startsWith('RIFF') && tag.slice(8) === 'WEBP' ? 'image/webp' : tag.slice(4, 8) === 'ftyp' ? 'video/mp4' : hex.startsWith('1a45dfa3') ? 'video/webm' : '';
    if (type && st.size && media.length < MAX_MEDIA) media.push({ id: f, type, size: st.size, added: Math.round(st.mtimeMs), thumb: '', name: 'Recovered file', album: 'party', caption: '' });
    else strayBytes += st.size;
  }
  media.sort((a, b) => b.added - a.added);
  const uploads = new Map();
  const mediaUsed = () => strayBytes + media.reduce((n, e) => n + e.size, 0) + [...uploads.values()].reduce((n, u) => n + u.meta.size, 0);
  const saveMedia = () => writeFile(mediaList, JSON.stringify(media));
  /* A piece may be on its way while its upload is dropped. The mark tells that piece to remove what it wrote. */
  async function dropUpload(id) { const u = uploads.get(id); if (u) u.dropped = true; uploads.delete(id); await fsp.rm(path.join(mediaDir, id + '.part'), { force: true }); }
  function readRaw(req, limit) {
    return new Promise((res, rej) => {
      if (!/^application\/octet-stream\b/i.test(req.headers['content-type'] || '')) return rej(Object.assign(new Error('send the bytes as application/octet-stream'), { code: 415 }));
      /* Bytes past the limit are read and dropped, so the sender gets an answer. Far past it, the connection is cut. */
      const parts = []; let size = 0;
      req.on('data', c => { size += c.length; if (size <= limit) parts.push(c); else { parts.length = 0; if (size > limit + 4 * MEDIA_CHUNK) req.destroy(); } });
      req.on('end', () => (size > limit ? rej(Object.assign(new Error('too large'), { code: 413 })) : res(Buffer.concat(parts))));
      req.on('error', rej);
    });
  }

  const fails = new Map();
  function blocked(ip) { const f = fails.get(ip); if (f && Date.now() - f.at > LOGIN_WINDOW) fails.delete(ip); return (fails.get(ip) || { n: 0 }).n >= LOGIN_TRIES; }
  function failed(ip) { const f = fails.get(ip) || { n: 0, at: Date.now() }; f.n++; fails.set(ip, f); if (fails.size > 5000) fails.clear(); }

  let display = null; // the last full picture the dungeon master sent, or null when no table is open
  const viewers = new Set();
  const event = msg => 'data: ' + JSON.stringify(msg) + '\n\n';
  function broadcast(msg) { const text = event(msg); for (const v of viewers) v.write(text); }
  const beat = setInterval(() => { for (const v of viewers) v.write(': keep\n\n'); }, 25000);
  beat.unref();

  function send(res, code, body, headers) {
    const text = body === undefined ? '' : JSON.stringify(body);
    res.writeHead(code, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }, headers));
    res.end(text);
  }
  function readBody(req, limit) {
    return new Promise((res, rej) => {
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return rej(Object.assign(new Error('send JSON'), { code: 415 }));
      const parts = []; let size = 0;
      req.on('data', c => { size += c.length; if (size > limit) { rej(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); } else parts.push(c); });
      req.on('end', () => { try { res(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (e) { rej(Object.assign(new Error('not JSON'), { code: 400 })); } });
      req.on('error', rej);
    });
  }
  const mb = n => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1048576)) + ' MB');
  const authed = req => !o.password || same(sha((req.headers.authorization || '').replace(/^Bearer /, '')), sha(token));
  const lanAddresses = () => Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a.address);
  const int = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d);

  async function api(req, res, url) {
    const parts = url.pathname.split('/').slice(2), m = req.method, ip = req.socket.remoteAddress || '';
    if (parts[0] === 'info' && m === 'GET') {
      const ok = authed(req);
      return send(res, 200, Object.assign({ app: 'bmf', api: 1, password: !!o.password, authed: ok }, ok ? { displayKey, local, proxy: o.allow.length > 0, publicUrl: o.publicUrl || '', addresses: lanAddresses(), port: server.address().port } : {}));
    }
    if (parts[0] === 'login' && m === 'POST') {
      if (blocked(ip)) return send(res, 429, { error: 'Too many wrong passwords. Wait 5 minutes.' });
      /* A page on another site can post plain text here without asking first. That is refused before it counts, so it cannot lock anyone out. */
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'send JSON' });
      failed(ip); // counted before the body is read, so guesses sent side by side cannot slip past the limit
      const body = await readBody(req, 4096);
      if (!o.password || !same(sha(String(body && body.password || '')), sha(o.password))) return send(res, 401, { error: 'Wrong password.' });
      const f = fails.get(ip);
      if (f && --f.n <= 0) fails.delete(ip); // a right password does not count against the address
      return send(res, 200, { token });
    }
    if (parts[0] === 'display' && parts[1] === 'events' && m === 'GET') {
      if (o.password && !same(sha(url.searchParams.get('k') || ''), sha(displayKey))) return send(res, 401, { error: 'This display link is not valid.' });
      if (viewers.size >= MAX_DISPLAYS) return send(res, 503, { error: 'Too many displays are connected.' });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff' });
      res.write(event(display || { bmf: 'idle' }));
      viewers.add(res);
      req.on('close', () => viewers.delete(res));
      return;
    }
    if (!authed(req)) return send(res, 401, { error: 'Password needed.' });

    if (parts[0] === 'tables' && parts.length === 1 && m === 'GET') return send(res, 200, [...index.values()]);
    if (parts[0] === 'tables' && parts.length === 2) {
      const id = parts[1], file = path.join(tablesDir, id + '.json');
      if (!ID.test(id)) return send(res, 400, { error: 'bad table id' });
      if (m === 'GET') {
        if (!index.has(id)) return send(res, 404, { error: 'no such table' });
        return send(res, 200, JSON.parse(await fsp.readFile(file, 'utf8')));
      }
      if (m === 'PUT') {
        const body = await readBody(req, MAX_BODY);
        if (!body || typeof body.data !== 'object' || !body.data || body.data.id !== id) return send(res, 400, { error: 'the table and its id do not match' });
        return queue(async () => {
          const old = index.get(id);
          /* base is the revision this device last read. A different one on disk means another device saved since. */
          if (old && (body.create || (old.rev !== body.base && !body.force))) return send(res, 409, { error: body.create ? 'the server already holds this table' : 'changed on another device', rev: old.rev });
          if (!old && index.size >= MAX_TABLES) return send(res, 507, { error: 'the server holds ' + MAX_TABLES + ' tables, which is its limit' });
          const src = body.meta || {};
          const meta = { id, name: String(src.name || 'Untitled table').slice(0, 80), updated: int(src.updated, 0, 8.64e15, Date.now()), tokens: int(src.tokens, 0, 100000, 0),
            cols: int(src.cols, 1, 1000, 22), rows: int(src.rows, 1, 1000, 17), map: typeof src.map === 'string' && /^[a-z0-9_-]{1,20}$/.test(src.map) ? src.map : '', rev: (old ? old.rev : 0) + 1 };
          await writeFile(file, JSON.stringify({ meta, data: body.data }));
          index.set(id, meta);
          send(res, 200, { rev: meta.rev });
        });
      }
      if (m === 'DELETE') return queue(async () => {
        const old = index.get(id);
        /* Deleting follows the same rule as saving: a device that holds an older revision is refused. */
        if (old && String(old.rev) !== url.searchParams.get('base') && url.searchParams.get('force') !== '1') return send(res, 409, { error: 'changed on another device', rev: old.rev });
        index.delete(id); await fsp.rm(file, { force: true }); send(res, 200, { ok: true });
      });
    }
    if (parts[0] === 'groups' && parts.length === 1) {
      const file = path.join(o.data, 'groups.json');
      /* The revision is a digest of the stored list. A save names the revision it started from. */
      const read = async () => { const text = await fsp.readFile(file, 'utf8').catch(e => { if (e.code === 'ENOENT') return '[]'; throw e; }); return { text, rev: sha(text).toString('hex').slice(0, 16) }; };
      if (m === 'GET') { const g = await read(); return send(res, 200, { rev: g.rev, groups: JSON.parse(g.text) }); }
      if (m === 'PUT') {
        const body = await readBody(req, MAX_GROUP_BODY);
        if (!body || !Array.isArray(body.groups) || body.groups.length > 40) return send(res, 400, { error: 'send a list of at most 40 groups' });
        return queue(async () => {
          const g = await read();
          if (g.rev !== body.base) return send(res, 409, { error: 'groups changed on another device', rev: g.rev });
          const text = JSON.stringify(body.groups);
          await writeFile(file, text);
          send(res, 200, { rev: sha(text).toString('hex').slice(0, 16) });
        });
      }
    }
    if (parts.length === 1 && Object.prototype.hasOwnProperty.call(DOCS, parts[0])) {
      /* One object each for the whole server: the appearance, the session notes, and the user's own stat blocks and monster pictures. A save names the revision it started from. */
      const name = parts[0], file = path.join(o.data, name + '.json');
      const read = async () => { const text = await fsp.readFile(file, 'utf8').catch(e => { if (e.code === 'ENOENT') return 'null'; throw e; }); return { text, rev: sha(text).toString('hex').slice(0, 16) }; };
      if (m === 'GET') { const s = await read(); return send(res, 200, { rev: s.rev, [name]: JSON.parse(s.text) }); }
      if (m === 'PUT') {
        const body = await readBody(req, DOC_BODY[name]);
        if (!body || !DOCS[name](body[name])) return send(res, 400, { error: 'send a ' + name + ' object' });
        return queue(async () => {
          const s = await read();
          if (s.rev !== body.base) return send(res, 409, { error: name + ' changed on another device', rev: s.rev });
          const text = JSON.stringify(body[name]);
          await writeFile(file, text);
          send(res, 200, { rev: sha(text).toString('hex').slice(0, 16) });
        });
      }
    }
    if (parts[0] === 'media' && parts.length === 1 && m === 'GET') return send(res, 200, { items: media, used: mediaUsed(), fileMax, totalMax, chunk: MEDIA_CHUNK });
    if (parts[0] === 'media' && parts.length === 1 && m === 'POST') {
      const body = await readBody(req, 256 * 1024);
      if (!plain(body) || MEDIA_TYPES.indexOf(body.type) < 0) return send(res, 415, { error: 'The server keeps PNG, JPEG, WebP and GIF pictures, and MP4 and WebM video.' });
      if (!Number.isInteger(body.size) || body.size < 1) return send(res, 400, { error: 'The file is empty.' });
      if (body.size > fileMax) return send(res, 413, { error: 'The file is ' + mb(body.size) + '. The server takes files up to ' + mb(fileMax) + '.' });
      for (const [id, u] of uploads) if (Date.now() - u.at > UPLOAD_IDLE) await dropUpload(id); // an upload nobody finished
      if (mediaUsed() + body.size > totalMax) return send(res, 413, { error: 'The file does not fit. The library holds ' + mb(mediaUsed()) + ' of ' + mb(totalMax) + '.' });
      if (media.length + uploads.size >= MAX_MEDIA) return send(res, 507, { error: 'The library holds ' + MAX_MEDIA + ' files, which is its limit.' });
      if (uploads.size >= MAX_UPLOADS) return send(res, 429, { error: 'Too many files are arriving at once. Try again in a minute.' });
      const id = crypto.randomBytes(12).toString('hex');
      const meta = Object.assign({ id, type: body.type, size: body.size, added: Date.now(), thumb: typeof body.thumb === 'string' && body.thumb.length <= 100000 && THUMB.test(body.thumb) ? body.thumb : '' }, describe(body));
      uploads.set(id, { meta, have: 0, at: Date.now(), busy: false });
      await fsp.writeFile(path.join(mediaDir, id + '.part'), '');
      return send(res, 200, { id, chunk: MEDIA_CHUNK });
    }
    if (parts[0] === 'media' && parts.length === 3 && parts[2] === 'data' && m === 'PUT') {
      const id = parts[1], u = uploads.get(id);
      if (!u) return send(res, 404, { error: 'This upload is not open. Start the file again.' });
      /* Each piece names where it starts. A piece that arrives twice, out of turn or beside another is refused, and the answer says how much the server holds. */
      if (u.busy || Number(url.searchParams.get('offset')) !== u.have) return send(res, 409, { error: 'out of step', have: u.have });
      u.busy = true;
      try {
        const data = await readRaw(req, Math.min(MEDIA_CHUNK, u.meta.size - u.have));
        if (!data.length) return send(res, 400, { error: 'an empty piece' });
        const gone = async () => { await fsp.rm(path.join(mediaDir, id + '.part'), { force: true }); send(res, 404, { error: 'This upload is not open. Start the file again.' }); };
        if (u.dropped) return await gone();
        await fsp.appendFile(path.join(mediaDir, id + '.part'), data);
        if (u.dropped) return await gone();
        u.have += data.length; u.at = Date.now();
        if (u.have < u.meta.size) return send(res, 200, { have: u.have });
        return await queue(async () => {
          if (u.dropped) return gone();
          await fsp.rename(path.join(mediaDir, id + '.part'), path.join(mediaDir, id));
          uploads.delete(id); media.unshift(u.meta);
          await saveMedia();
          send(res, 200, { have: u.have, done: true });
        });
      } finally { u.busy = false; }
    }
    if (parts[0] === 'media' && parts.length === 2) {
      const id = parts[1];
      if (!ID.test(id)) return send(res, 400, { error: 'bad media id' });
      if (m === 'PUT') {
        const body = await readBody(req, 64 * 1024);
        return queue(async () => {
          const e = media.find(x => x.id === id);
          if (!e || !plain(body)) return send(res, e ? 400 : 404, { error: e ? 'send a name, a caption or an album' : 'no such file' });
          Object.assign(e, describe(body, e));
          await saveMedia();
          send(res, 200, { ok: true });
        });
      }
      if (m === 'DELETE') return queue(async () => {
        if (uploads.has(id)) await dropUpload(id);
        if (media.some(x => x.id === id)) { media = media.filter(x => x.id !== id); await fsp.rm(path.join(mediaDir, id), { force: true }); await saveMedia(); } // the file goes first, so a stop in between cannot bring it back as a recovered file
        if (display && display.reveal && display.reveal.id === id) { display.reveal = null; broadcast({ bmf: 'state', table: display.table, S: display.S, measure: display.measure, reveal: null }); } // a deleted picture leaves the players' screen
        send(res, 200, { ok: true });
      });
    }
    if (parts[0] === 'display' && parts.length === 1 && m === 'PUT') {
      const msg = await readBody(req, MAX_BODY);
      const table = msg && typeof msg.table === 'string' ? msg.table : '';
      if (!msg || msg.bmf === 'idle') {
        /* A device that closes its table blanks the display only when the display is showing that table. */
        if (display && table && display.table !== table) return send(res, 200, { ok: true });
        display = null; broadcast({ bmf: 'idle' }); return send(res, 200, { ok: true });
      }
      if (msg.bmf !== 'state' || !msg.S || typeof msg.S !== 'object') return send(res, 400, { error: 'not a display message' });
      /* The picture shown over the map travels as the id of a file in the library. It stays until a message changes it. */
      if ('reveal' in msg && !(msg.reveal === null || (plain(msg.reveal) && typeof msg.reveal.id === 'string' && ID.test(msg.reveal.id)))) return send(res, 400, { error: 'not a display message' });
      /* Images travel only when they change. The server asks for them again after a restart, and when another table takes over the display. */
      const whole = 'src' in msg && Array.isArray(msg.assets);
      if ((!display || display.table !== table) && !whole) return send(res, 200, { resend: true });
      const reveal = 'reveal' in msg ? (msg.reveal && media.some(x => x.id === msg.reveal.id) ? { id: msg.reveal.id, kind: msg.reveal.kind === 'video' ? 'video' : 'image', caption: typeof msg.reveal.caption === 'string' ? msg.reveal.caption.slice(0, 200) : '' } : null) : display && display.table === table ? display.reveal || null : null;
      display = { bmf: 'state', table, S: msg.S, measure: msg.measure || null, src: 'src' in msg ? msg.src : display.src, assets: Array.isArray(msg.assets) ? msg.assets : display.assets, reveal };
      if ('reveal' in msg) msg.reveal = reveal;
      broadcast(msg);
      return send(res, 200, { ok: true, reveal: reveal ? reveal.id : null }); // the sender learns when another device deleted the picture on show
    }
    send(res, 404, { error: 'not found' });
  }

  /* One library file, by its id. The display key in the address opens it, so a television needs no password. A range request lets a video seek. */
  async function mediaFile(req, res, url, id) {
    const key = url.searchParams.get('k') || '';
    if (o.password && !authed(req) && !same(sha(key), sha(displayKey))) return send(res, 401, { error: 'This address is not valid.' });
    const e = ID.test(id) ? media.find(x => x.id === id) : null;
    if (!e || (req.method !== 'GET' && req.method !== 'HEAD')) return send(res, 404, { error: 'not found' });
    const head = { 'content-type': e.type, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; sandbox" };
    if (!e.size) { res.writeHead(200, Object.assign(head, { 'content-length': 0 })); return res.end(); } // an emptied file has no range to read
    let start = 0, end = e.size - 1, code = 200;
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2])) {
      if (r[1]) { start = Number(r[1]); if (r[2]) end = Math.min(end, Number(r[2])); } else start = Math.max(0, e.size - Number(r[2]));
      if (!(start <= end) || start >= e.size) { res.writeHead(416, Object.assign(head, { 'content-range': 'bytes */' + e.size })); return res.end(); }
      code = 206; head['content-range'] = 'bytes ' + start + '-' + end + '/' + e.size;
    }
    head['content-length'] = end - start + 1;
    res.writeHead(code, head);
    if (req.method === 'HEAD') return res.end();
    const s = fs.createReadStream(path.join(mediaDir, id), { start, end });
    s.on('error', () => res.destroy());
    res.on('close', () => s.destroy());
    s.pipe(res);
  }

  async function file(req, res, url) {
    let rel;
    try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'; } catch (e) { return send(res, 400, { error: 'bad address' }); }
    const seg = rel.split('/');
    const allowed = STATIC_FILES.indexOf(rel) >= 0 || (seg.length === 2 && STATIC_DIRS.indexOf(seg[0]) >= 0 && /^[\w.-]+$/.test(seg[1]) && seg[1][0] !== '.');
    if (!allowed || (req.method !== 'GET' && req.method !== 'HEAD')) return send(res, 404, { error: 'not found' });
    let data;
    try { data = await fsp.readFile(path.join(ROOT, rel)); } catch (e) { return send(res, 404, { error: 'not found' }); }
    /* The page learns that a server is behind it from this tag, so the same files still run with no server. */
    if (rel === 'index.html') data = Buffer.from(data.toString('utf8').replace('<head>', '<head>\n<meta name="bmf-server" content="1">'));
    res.writeHead(200, { 'content-type': TYPES[path.extname(rel)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch (e) { return send(res, 400, { error: 'bad address' }); }
    /* A page on another site can aim a browser at a local address under its own name. A local-only server answers to local names alone. */
    const name = String(req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    if (local && LOOPBACK.indexOf(name) < 0 && o.allow.indexOf(name.toLowerCase()) < 0) return send(res, 403, { error: 'wrong host name' });
    const mid = /^\/media\/([^/]+)$/.exec(url.pathname);
    const run = mid ? (rq, rs, u) => mediaFile(rq, rs, u, mid[1]) : url.pathname === '/api' || url.pathname.indexOf('/api/') === 0 ? api : file;
    run(req, res, url).catch(e => { if (!res.headersSent) send(res, e.code >= 400 && e.code < 500 ? e.code : 500, { error: e.code >= 400 && e.code < 500 ? e.message : 'server error' }); else res.end(); if (!(e.code >= 400 && e.code < 500)) console.error(e); });
  });
  server.on('close', () => { clearInterval(beat); for (const v of viewers) v.end(); });
  return { server, displayKey, listen: () => new Promise((res, rej) => { server.once('error', rej); server.listen(o.port, o.host, () => res(server.address().port)); }) };
}

module.exports = { create, options };

if (require.main === module) {
  (async () => {
    const o = options(process.argv.slice(2), process.env);
    const s = await create(o), port = await s.listen();
    const local = LOOPBACK.indexOf(o.host) >= 0;
    console.log('Battle-Map-Forge is at http://' + (local ? 'localhost' : o.host === '0.0.0.0' ? 'this-computer' : o.host) + ':' + port + '/');
    if (o.publicUrl) console.log('Other devices use ' + o.publicUrl);
    console.log('Tables are kept in ' + o.data);
    console.log('The media library takes files up to ' + o.mediaFileMb + ' MB and ' + o.mediaTotalGb + ' GB in all.');
    console.log(local ? 'Only this computer can connect. See docs/server.md to open it to other devices.' : o.password ? 'Other devices need the password.' : 'No password is set. Anyone who can reach this address can read and change the tables.');
  })().catch(e => { console.error(e.message); process.exit(1); });
}
