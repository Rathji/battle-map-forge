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
const DOC_BODY = { settings: MAX_GROUP_BODY, journal: MAX_BODY, monsters: MAX_BODY };

function options(argv, env) {
  const o = { host: env.BMF_HOST || '127.0.0.1', port: Number(env.BMF_PORT) || 8777, data: env.BMF_DATA || path.join(ROOT, 'data'), password: env.BMF_PASSWORD || '', open: false, publicUrl: env.BMF_PUBLIC_URL || '',
    allow: (env.BMF_ALLOW_HOST || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean) };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--host') o.host = argv[++i];
    else if (a === '--port') o.port = Number(argv[++i]);
    else if (a === '--data') o.data = argv[++i];
    else if (a === '--no-password') o.open = true;
    else if (a === '--public-url') { o.publicUrl = String(argv[++i] || ''); if (!o.publicUrl) throw new Error('--public-url needs an address such as http://192.168.1.20:8777/'); }
    else if (a === '--allow-host') o.allow.push(String(argv[++i] || '').toLowerCase());
    else throw new Error('unknown option ' + a);
  }
  if (!Number.isInteger(o.port) || o.port < 0 || o.port > 65535) throw new Error('--port needs a number from 0 to 65535');
  if (!o.host) throw new Error('--host needs an address');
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
    if (parts[0] === 'display' && parts.length === 1 && m === 'PUT') {
      const msg = await readBody(req, MAX_BODY);
      const table = msg && typeof msg.table === 'string' ? msg.table : '';
      if (!msg || msg.bmf === 'idle') {
        /* A device that closes its table blanks the display only when the display is showing that table. */
        if (display && table && display.table !== table) return send(res, 200, { ok: true });
        display = null; broadcast({ bmf: 'idle' }); return send(res, 200, { ok: true });
      }
      if (msg.bmf !== 'state' || !msg.S || typeof msg.S !== 'object') return send(res, 400, { error: 'not a display message' });
      /* Images travel only when they change. The server asks for them again after a restart, and when another table takes over the display. */
      const whole = 'src' in msg && Array.isArray(msg.assets);
      if ((!display || display.table !== table) && !whole) return send(res, 200, { resend: true });
      display = { bmf: 'state', table, S: msg.S, measure: msg.measure || null, src: 'src' in msg ? msg.src : display.src, assets: Array.isArray(msg.assets) ? msg.assets : display.assets };
      broadcast(msg);
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'not found' });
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
    const run = url.pathname === '/api' || url.pathname.indexOf('/api/') === 0 ? api : file;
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
    console.log(local ? 'Only this computer can connect. See docs/server.md to open it to other devices.' : o.password ? 'Other devices need the password.' : 'No password is set. Anyone who can reach this address can read and change the tables.');
  })().catch(e => { console.error(e.message); process.exit(1); });
}
