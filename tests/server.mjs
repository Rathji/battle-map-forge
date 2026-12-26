// Server mode: the API on its own, then two browsers standing in for two devices and a display on a third.
import { launch } from './cdp.mjs';
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import http from 'node:http';

const { create, options } = createRequire(import.meta.url)('../server/server.js');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browsers = [], servers = [];

async function serve(extra) {
  const data = mkdtempSync(join(tmpdir(), 'bmf-data-'));
  const s = await create(options(['--port', '0', '--data', data], Object.assign({}, extra)));
  const port = await s.listen();
  servers.push(s.server);
  return { url: 'http://127.0.0.1:' + port + '/', data, port, key: s.displayKey };
}
const call = async (base, path, opt = {}) => {
  const headers = Object.assign({}, opt.headers);
  if (opt.token) headers.authorization = 'Bearer ' + opt.token;
  if (opt.body !== undefined) headers['content-type'] = opt.type || 'application/json';
  const res = await fetch(base + path, { method: opt.method || 'GET', headers, body: opt.body === undefined ? undefined : typeof opt.body === 'string' ? opt.body : JSON.stringify(opt.body) });
  return { status: res.status, body: await res.json().catch(() => null), type: res.headers.get('content-type') };
};
/* A raw request, for a Host header that fetch refuses to set. */
const rawGet = (port, path, host) => new Promise((res, rej) => {
  http.get({ host: '127.0.0.1', port, path, headers: { host } }, r => { r.resume(); res(r.statusCode); }).on('error', rej);
});

try {
  /* ---------- No password: this computer only ---------- */
  const open = await serve({});
  let r = await call(open.url, 'api/info');
  ok('info answers without a password', r.status === 200 && r.body.app === 'bmf' && r.body.password === false && r.body.authed === true && r.body.local === true, r.body);
  ok('a foreign host name is refused', (await rawGet(open.port, '/api/info', 'evil.example')) === 403);
  ok('localhost by name is accepted', (await rawGet(open.port, '/api/info', 'localhost:' + open.port)) === 200);
  const page = await (await fetch(open.url)).text();
  ok('served page carries the server tag', page.includes('<meta name="bmf-server" content="1">'));
  for (const p of ['server/server.js', 'data/secret', '.git/config', 'tests/run.mjs', 'README.md', 'js/../server/server.js', 'js/..%2Fserver%2Fserver.js', '%2e%2e/x', 'js/.hidden', '%'])
    ok('not served: ' + p, [400, 404].includes((await call(open.url, p)).status));
  ok('app script is served', (await call(open.url, 'js/app.js')).status === 200);

  const T = { id: 'tab1', name: 'First', tokens: [], walls: [] };
  r = await call(open.url, 'api/tables/tab1', { method: 'PUT', body: { meta: { id: 'tab1', name: 'First', tokens: 3, cols: 30, rows: 20, updated: 5 }, data: T } });
  ok('first save gets revision 1', r.status === 200 && r.body.rev === 1, r);
  r = await call(open.url, 'api/tables');
  ok('list holds the table', r.body.length === 1 && r.body[0].name === 'First' && r.body[0].tokens === 3 && r.body[0].cols === 30 && r.body[0].rev === 1, r.body);
  r = await call(open.url, 'api/tables/tab1');
  ok('load returns the data', r.status === 200 && r.body.data.name === 'First' && r.body.meta.rev === 1);
  r = await call(open.url, 'api/tables/tab1', { method: 'PUT', body: { meta: { name: 'Second' }, data: T, base: 1 } });
  ok('save from the current revision is accepted', r.status === 200 && r.body.rev === 2, r);
  r = await call(open.url, 'api/tables/tab1', { method: 'PUT', body: { meta: { name: 'Old' }, data: T, base: 1 } });
  ok('save from an older revision is refused', r.status === 409 && r.body.rev === 2, r);
  r = await call(open.url, 'api/tables/tab1', { method: 'PUT', body: { meta: { name: 'Blind' }, data: T } });
  ok('save with no revision over an existing table is refused', r.status === 409);
  r = await call(open.url, 'api/tables/tab1', { method: 'PUT', body: { meta: { name: 'Forced' }, data: T, base: 1, force: true } });
  ok('a forced save replaces it', r.status === 200 && r.body.rev === 3 && (await call(open.url, 'api/tables')).body[0].name === 'Forced');
  ok('mismatched id is refused', (await call(open.url, 'api/tables/other', { method: 'PUT', body: { meta: {}, data: T } })).status === 400);
  ok('bad id is refused', (await call(open.url, 'api/tables/a.b', { method: 'PUT', body: { meta: {}, data: { id: 'a.b' } } })).status === 400);
  ok('a form post is refused', (await call(open.url, 'api/tables/tab1', { method: 'PUT', body: 'x=1', type: 'text/plain' })).status === 415);
  ok('broken JSON is refused', (await call(open.url, 'api/tables/tab1', { method: 'PUT', body: '{' })).status === 400);
  ok('missing table is 404', (await call(open.url, 'api/tables/nope')).status === 404);
  ok('table file is on disk', readdirSync(join(open.data, 'tables')).join() === 'tab1.json');
  r = await call(open.url, 'api/tables/tab1', { method: 'PUT', body: { meta: { name: 'Again' }, data: T, create: true } });
  ok('create is refused when the table exists', r.status === 409 && (await call(open.url, 'api/tables')).body[0].name === 'Forced');
  ok('create stores a new table', (await call(open.url, 'api/tables/tab2', { method: 'PUT', body: { meta: { name: 'New' }, data: { id: 'tab2' }, create: true } })).body.rev === 1);
  let g = (await call(open.url, 'api/groups')).body;
  ok('groups start empty with a revision', g.groups.length === 0 && /^[0-9a-f]{16}$/.test(g.rev), g);
  r = await call(open.url, 'api/groups', { method: 'PUT', body: { base: g.rev, groups: [{ id: 'g1', name: 'Camp', items: [] }] } });
  ok('groups save from the current revision', r.status === 200 && r.body.rev !== g.rev && (await call(open.url, 'api/groups')).body.groups[0].name === 'Camp');
  ok('groups save from an older revision is refused', (await call(open.url, 'api/groups', { method: 'PUT', body: { base: g.rev, groups: [] } })).status === 409 && (await call(open.url, 'api/groups')).body.groups.length === 1);
  let s = (await call(open.url, 'api/settings')).body;
  ok('settings start empty', s.settings === null && typeof s.rev === 'string', s);
  r = await call(open.url, 'api/settings', { method: 'PUT', body: { base: s.rev, settings: { preset: 'ember', title: 'Camp' } } });
  ok('settings save from the current revision', r.status === 200 && (await call(open.url, 'api/settings')).body.settings.title === 'Camp');
  ok('settings save from an older revision is refused', (await call(open.url, 'api/settings', { method: 'PUT', body: { base: s.rev, settings: { title: 'Late' } } })).status === 409);
  ok('settings must be an object', (await call(open.url, 'api/settings', { method: 'PUT', body: { base: r.body.rev, settings: [1] } })).status === 400);
  let j = (await call(open.url, 'api/journal')).body;
  ok('journal starts empty', j.journal === null && typeof j.rev === 'string', j);
  r = await call(open.url, 'api/journal', { method: 'PUT', body: { base: j.rev, journal: { entries: [{ id: 'n1', title: 'Night one', date: '2026-01-01', text: 'x', updated: 1 }] } } });
  ok('journal saves from the current revision', r.status === 200 && (await call(open.url, 'api/journal')).body.journal.entries[0].title === 'Night one');
  ok('journal save from an older revision is refused', (await call(open.url, 'api/journal', { method: 'PUT', body: { base: j.rev, journal: { entries: [] } } })).status === 409);
  let mo = (await call(open.url, 'api/monsters')).body;
  ok('the monster library starts empty', mo.monsters === null && typeof mo.rev === 'string', mo);
  const mr = await call(open.url, 'api/monsters', { method: 'PUT', body: { base: mo.rev, monsters: { entries: [{ id: 'm1', kind: 'block', n: 'Tin Soldier', ac: 15, hp: 19, updated: 1 }] } } });
  ok('the monster library saves from the current revision and refuses an older one', mr.status === 200 && (await call(open.url, 'api/monsters')).body.monsters.entries[0].n === 'Tin Soldier' && (await call(open.url, 'api/monsters', { method: 'PUT', body: { base: mo.rev, monsters: { entries: [] } } })).status === 409);
  ok('the monster library must hold a list of at most 4000 entries', (await call(open.url, 'api/monsters', { method: 'PUT', body: { base: mr.body.rev, monsters: { entries: 'x' } } })).status === 400 && (await call(open.url, 'api/monsters', { method: 'PUT', body: { base: mr.body.rev, monsters: { entries: Array.from({ length: 4001 }, (x, i) => ({ id: 'e' + i })) } } })).status === 400);
  r = (await call(open.url, 'api/journal')).body; r = { body: r };
  ok('journal must hold a list of notes', (await call(open.url, 'api/journal', { method: 'PUT', body: { base: r.body.rev, journal: { entries: 'x' } } })).status === 400 && (await call(open.url, 'api/journal', { method: 'PUT', body: { base: r.body.rev, journal: { entries: [1] } } })).status === 400);
  ok('an unknown document name is not found', (await call(open.url, 'api/constructor')).status === 404 && (await call(open.url, 'api/secret')).status === 404);
  r = await call(open.url, 'api/tables/tabm', { method: 'PUT', body: { meta: { id: 'tabm', name: 'Mapped', map: 'meadow' }, data: { id: 'tabm' } } });
  const metas = (await call(open.url, 'api/tables')).body;
  ok('a table summary keeps its map name', metas.find(t => t.id === 'tabm').map === 'meadow');
  await call(open.url, 'api/tables/tabn', { method: 'PUT', body: { meta: { id: 'tabn', name: 'Odd', map: '../x<script>' }, data: { id: 'tabn' } } });
  ok('an odd map name is dropped', (await call(open.url, 'api/tables')).body.find(t => t.id === 'tabn').map === '');
  for (const id of ['tabm', 'tabn']) await call(open.url, 'api/tables/' + id + '?force=1', { method: 'DELETE' });
  ok('groups must be a list', (await call(open.url, 'api/groups', { method: 'PUT', body: { base: r.body.rev, groups: { a: 1 } } })).status === 400);
  ok('delete from an older revision is refused', (await call(open.url, 'api/tables/tab1?base=1', { method: 'DELETE' })).status === 409 && (await call(open.url, 'api/tables')).body.length === 2);
  ok('delete with no revision is refused', (await call(open.url, 'api/tables/tab1', { method: 'DELETE' })).status === 409);
  await call(open.url, 'api/tables/tab2?base=1', { method: 'DELETE' });
  ok('delete works', (await call(open.url, 'api/tables/tab1?base=3', { method: 'DELETE' })).status === 200 && (await call(open.url, 'api/tables')).body.length === 0 && readdirSync(join(open.data, 'tables')).length === 0);

  /* The display belongs to one table at a time. */
  const pic = (table, extra) => ({ method: 'PUT', body: Object.assign({ bmf: 'state', table, S: { tokens: [] }, measure: null }, extra) });
  ok('first picture must carry its images', (await call(open.url, 'api/display', pic('t1'))).body.resend === true);
  ok('whole picture is accepted', (await call(open.url, 'api/display', pic('t1', { src: 'data:a', assets: [{ id: 'x' }] }))).body.ok === true);
  ok('later picture may leave images out', (await call(open.url, 'api/display', pic('t1'))).body.ok === true);
  ok('another table must send its own images', (await call(open.url, 'api/display', pic('t2'))).body.resend === true);
  await call(open.url, 'api/display', pic('t2', { src: null, assets: [] }));
  await call(open.url, 'api/display', { method: 'PUT', body: { bmf: 'idle', table: 't1' } });
  ok('closing another table leaves the display alone', (await call(open.url, 'api/display', pic('t2'))).body.ok === true);
  await call(open.url, 'api/display', { method: 'PUT', body: { bmf: 'idle', table: 't2' } });
  ok('closing the shown table blanks it', (await call(open.url, 'api/display', pic('t2'))).body.resend === true);
  ok('unknown route is 404', (await call(open.url, 'api/nothing')).status === 404);

  /* ---------- Start-up rules ---------- */
  let refused = '';
  try { await create(options(['--host', '0.0.0.0', '--port', '0', '--data', open.data], {})); } catch (e) { refused = e.message; }
  ok('refuses the network with no password', /no password/.test(refused), refused);
  refused = '';
  try { await create(options(['--allow-host', 'map.example.org', '--port', '0', '--data', open.data], {})); } catch (e) { refused = e.message; }
  ok('refuses an extra host name with no password', /no password/.test(refused), refused);
  refused = '';
  try { options(['--allow-host', 'bad/name'], {}); } catch (e) { refused = e.message; }
  ok('refuses a malformed host name', /plain host name/.test(refused), refused);
  refused = '';
  for (const bad of ['map.example.org', 'ftp://map.example.org/', 'http://map.example.org/?a=1', 'http://u:p@map.example.org/']) { try { options(['--public-url', bad], {}); refused += 'accepted ' + bad + ' '; } catch (e) { if (!/--public-url/.test(e.message)) refused += e.message; } }
  ok('refuses a malformed public address', refused === '', refused);
  refused = '';
  try { options(['--public-url'], { BMF_PUBLIC_URL: 'http://192.168.1.20:9000/' }); } catch (e) { refused = e.message; }
  ok('refuses a public address option with no value', /--public-url needs/.test(refused), refused);
  ok('public address drops index.html', options(['--public-url', 'http://192.168.1.20:9000/map/index.html'], {}).publicUrl === 'http://192.168.1.20:9000/map/' && options(['--public-url', 'http://192.168.1.20:9000/myindex.html'], {}).publicUrl === 'http://192.168.1.20:9000/myindex.html/');
  ok('public address host is answered to', options(['--public-url', 'https://Map.Example.org/'], {}).allow.join() === 'map.example.org' && options(['--public-url', 'http://localhost:8777/'], {}).allow.length === 0 && options(['--public-url', 'http://map.example.org/', '--allow-host', 'map.example.org'], {}).allow.length === 1);
  refused = '';
  try { await create(options(['--public-url', 'http://map.example.org/', '--port', '0', '--data', open.data], {})); } catch (e) { refused = e.message; }
  ok('refuses a public address with no password', /no password/.test(refused), refused);
  ok('public address gets a closing slash', options(['--public-url', 'http://192.168.1.20:9000'], {}).publicUrl === 'http://192.168.1.20:9000/' && options([], { BMF_PUBLIC_URL: 'https://map.example.org/table' }).publicUrl === 'https://map.example.org/table/');

  /* ---------- With a password ---------- */
  const secret = randomUUID();
  const locked = await serve({ BMF_PASSWORD: secret });
  r = await call(locked.url, 'api/info');
  ok('info hides details before sign-in', r.body.password === true && r.body.authed === false && !('displayKey' in r.body) && !('addresses' in r.body), r.body);
  ok('tables need the password', (await call(locked.url, 'api/tables')).status === 401);
  ok('saving needs the password', (await call(locked.url, 'api/tables/tab1', { method: 'PUT', body: { meta: {}, data: T } })).status === 401);
  ok('display push needs the password', (await call(locked.url, 'api/display', { method: 'PUT', body: { bmf: 'idle' } })).status === 401);
  ok('wrong password is refused', (await call(locked.url, 'api/login', { method: 'POST', body: { password: 'nope' } })).status === 401);
  r = await call(locked.url, 'api/login', { method: 'POST', body: { password: secret } });
  let token = r.body && r.body.token;
  ok('right password gives a token', r.status === 200 && /^[0-9a-f]{64}$/.test(token || ''));
  ok('token is not the password', token !== secret);
  r = await call(locked.url, 'api/info', { token });
  ok('token signs in', r.body.authed === true && r.body.displayKey === locked.key && locked.key.length === 24);
  ok('a wrong token is refused', (await call(locked.url, 'api/tables', { token: token.replace(/.$/, token.endsWith('0') ? '1' : '0') })).status === 401);
  ok('display feed needs the key', (await call(locked.url, 'api/display/events')).status === 401 && (await call(locked.url, 'api/display/events?k=wrong')).status === 401);
  ok('a right password does not use up tries', (await Promise.all(Array.from({ length: 15 }, () => call(locked.url, 'api/login', { method: 'POST', body: { password: secret } })))).filter(x => x.status === 200).length >= 10);
  const burst = await Promise.all(Array.from({ length: 60 }, (_, i) => call(locked.url, 'api/login', { method: 'POST', body: { password: 'x' + i } })));
  ok('guesses sent side by side still hit the limit', burst.filter(x => x.status === 401).length <= 10 && burst.filter(x => x.status === 429).length >= 50, burst.map(x => x.status).join());
  ok('ten wrong passwords lock sign-in', (await call(locked.url, 'api/login', { method: 'POST', body: { password: secret } })).status === 429);

  /* A proxy passes its own host name through. A new password ends the old display addresses. */
  const proxied = await serve({ BMF_PASSWORD: secret, BMF_ALLOW_HOST: 'map.example.org' });
  const named = await serve({ BMF_PASSWORD: secret, BMF_PUBLIC_URL: 'http://tv.example.org:9000/' });
  ok('a local server answers to its public address', (await rawGet(named.port, '/api/info', 'tv.example.org:9000')) === 200 && (await rawGet(named.port, '/api/info', 'other.example.org')) === 403);
  ok('an allowed host name is accepted', (await rawGet(proxied.port, '/api/info', 'map.example.org')) === 200 && (await rawGet(proxied.port, '/api/info', 'other.example.org')) === 403);
  for (let i = 0; i < 15; i++) await call(proxied.url, 'api/login', { method: 'POST', body: 'password=x', type: 'text/plain' });
  r = await call(proxied.url, 'api/login', { method: 'POST', body: { password: secret } });
  ok('plain-text posts do not use up tries', r.status === 200);
  ok('a proxied server offers the display address', (await call(proxied.url, 'api/info', { token: r.body.token })).body.proxy === true && (await call(open.url, 'api/info')).body.proxy === false);
  const changed = await create(options(['--port', '0', '--data', proxied.data], { BMF_PASSWORD: secret + 'x' }));
  ok('display key changes with the password', changed.displayKey.length === 24 && changed.displayKey !== proxied.key);

  /* ---------- Two browsers on one server ---------- */
  const site = await serve({ BMF_PASSWORD: secret, BMF_PUBLIC_URL: 'http://192.168.1.20:9000' });
  token = (await call(site.url, 'api/login', { method: 'POST', body: { password: secret } })).body.token; // each data folder signs its own tokens
  const a = await launch(9340); browsers.push(a);
  await a.goto(site.url); await a.sleep(600);
  ok('sign-in box shows', await a.ev(`!document.getElementById('loginBox').hidden && document.querySelector('.lobby-actions').hidden`));
  await a.ev(`(()=>{document.getElementById('loginPass').value='wrong';document.getElementById('loginBox').requestSubmit();})()`); await a.sleep(500);
  ok('wrong password shows a message', await a.ev(`!document.getElementById('loginErr').hidden && !document.getElementById('loginBox').hidden`));
  await a.ev(`(()=>{document.getElementById('loginPass').value=${JSON.stringify(secret)};document.getElementById('loginBox').requestSubmit();})()`); await a.sleep(900);
  ok('signed in', await a.ev(`document.getElementById('loginBox').hidden && !document.querySelector('.lobby-actions').hidden`));
  ok('start screen names the server', /saved on the server at 127\.0\.0\.1/.test(await a.ev(`document.getElementById('storeNote').textContent`)));
  await a.ev(`document.getElementById('btnGotIt').click()`); await a.ev(`document.getElementById('btnDemo').click()`); await a.sleep(900);
  const id = await a.ev(`BMF.debug.state().id`);
  ok('demo table reached the server', (await call(site.url, 'api/tables', { token })).body.some(t => t.id === id && t.tokens === 5));
  ok('nothing kept in this browser', (await a.ev(`BMF.dbLocal.list().then(l=>l.length)`)) === 0);
  ok('display address carries the key', (await a.ev(`document.getElementById('netDisplayUrl').value`)).endsWith('?display=1&k=' + site.key) && !(await a.ev(`document.getElementById('netDisplay').hidden`)));
  ok('display address uses the public address', (await a.ev(`document.getElementById('netDisplayUrl').value`)) === 'http://192.168.1.20:9000/?display=1&k=' + site.key && !(await a.ev(`document.getElementById('netDisplayUrl').hidden`)));
  ok('public address stays hidden before sign-in', !('publicUrl' in (await call(site.url, 'api/info')).body) && (await call(site.url, 'api/info', { token })).body.publicUrl === 'http://192.168.1.20:9000/');

  /* The display on a third device: no opener, fed by the server. */
  const d = await launch(9342); browsers.push(d);
  await d.goto(site.url + '?display=1&k=' + site.key); await d.sleep(1200);
  ok('display shows the table', (await d.ev(`BMF.debug.state() && BMF.debug.state().tokens.length`)) === 5);
  ok('display gets no hit points, notes or log', await d.ev(`(()=>{const s=BMF.debug.state();return s.tokens.every(t=>t.hp===0)&&!s.notes.length&&!s.log.length;})()`));
  await a.ev(`(()=>{const i=document.getElementById('tableName');i.value='Shared';i.dispatchEvent(new Event('input'));})()`);
  await a.ev(`BMF.debug.addCustomText('Ogre | 40')`); await a.sleep(1200);
  ok('display follows a change', (await d.ev(`BMF.debug.state().tokens.length`)) === 6);
  const bad = await launch(9343); browsers.push(bad);
  await bad.goto(site.url + '?display=1&k=wrong'); await bad.sleep(1200);
  ok('display with a wrong key gets nothing', (await bad.ev(`BMF.debug.state()`)) === null && /refused/.test(await bad.ev(`document.getElementById('displayHint').textContent`)));
  bad.errors.length = 0; // the refused feed logs a 401 on purpose

  /* The look chosen on one device reaches the server and the next device. */
  await a.ev(`BMF.theme.set({ preset: 'frost', accent: '#6fc3df', bg: '#070d14', panel: '#0f1a26', text: '#e2edf6', title: 'Frost Camp' })`); await a.sleep(1100);
  ok('appearance reaches the server', (await call(site.url, 'api/settings', { token })).body.settings.title === 'Frost Camp');
  ok('appearance needs the password', (await call(site.url, 'api/settings')).status === 401);

  /* A change that never reached the server is sent at the next start, and leaves the other settings alone. */
  await a.ev(`(()=>{const p=JSON.parse(localStorage.getItem('bmf.prefs'));p.accent='#123456';localStorage.setItem('bmf.prefs',JSON.stringify(p));localStorage.setItem('bmf.prefs.unsent','["accent"]');})()`);
  let st = (await call(site.url, 'api/settings', { token })).body;
  await call(site.url, 'api/settings', { method: 'PUT', token, body: { base: st.rev, settings: Object.assign({}, st.settings, { title: 'Set elsewhere' }) } });
  await a.goto(site.url); await a.sleep(1500);
  st = (await call(site.url, 'api/settings', { token })).body.settings;
  ok('an unsent change is sent at the next start', st.accent === '#123456', st.accent);
  ok('a setting changed on another device survives it', st.title === 'Set elsewhere' && (await a.ev(`document.getElementById('lobbyTitle').textContent`)) === 'Set elsewhere', st.title);
  ok('nothing is left unsent', (await a.ev(`localStorage.getItem('bmf.prefs.unsent')`)) === null);
  /* Two devices change different settings from the same revision. */
  st = (await call(site.url, 'api/settings', { token })).body;
  await call(site.url, 'api/settings', { method: 'PUT', token, body: { base: st.rev, settings: Object.assign({}, st.settings, { title: 'Frost Camp' }) } });
  await a.ev(`BMF.theme.set({ accent: '#6fc3df' })`); await a.sleep(1500);
  st = (await call(site.url, 'api/settings', { token })).body.settings;
  ok('a save from an older revision keeps both changes', st.accent === '#6fc3df' && st.title === 'Frost Camp', JSON.stringify([st.accent, st.title]));
  await a.ev(`document.getElementById('btnContinue').click()`); await a.sleep(900);

  /* Session notes written on one device reach the server and the next device. */
  ok('journal needs the password', (await call(site.url, 'api/journal')).status === 401);
  await a.ev(`(()=>{BMF.journal.add();document.getElementById('jTitle').value='Camp at the ford';document.getElementById('jText').value='Wolves at dusk.';document.getElementById('jText').dispatchEvent(new Event('input'));document.getElementById('jDone').click()})()`); await a.sleep(1300);
  let notes = (await call(site.url, 'api/journal', { token })).body;
  ok('a session note reaches the server', notes.journal.entries.length === 1 && notes.journal.entries[0].title === 'Camp at the ford');
  /* Another device adds a note from the same revision; this device then edits its own. Both must survive. */
  await call(site.url, 'api/journal', { method: 'PUT', token, body: { base: notes.rev, journal: { entries: notes.journal.entries.concat([{ id: 'other1', title: 'From the tablet', date: '2026-02-02', text: 'Hi', updated: Date.now() }]) } } });
  await a.ev(`(()=>{BMF.journal.open();document.querySelector('#jList .jrow').click();document.getElementById('jText').value='Wolves at dusk. Two fled.';document.getElementById('jText').dispatchEvent(new Event('input'));document.getElementById('jDone').click()})()`); await a.sleep(1600);
  notes = (await call(site.url, 'api/journal', { token })).body.journal.entries;
  ok('a note save from an older revision keeps both devices\' notes', notes.length === 2 && notes.some(n => n.title === 'From the tablet') && notes.some(n => /Two fled/.test(n.text)), JSON.stringify(notes.map(n => n.title)));
  ok('the other device\'s note shows here', (await a.ev(`BMF.journal.entries().length`)) === 2);
  /* The user's own stat blocks reach the server, and two devices' additions both survive. */
  ok('the monster library needs the password', (await call(site.url, 'api/monsters')).status === 401);
  await a.ev(`(()=>{BMF.mon.open();document.getElementById('monNew').click();document.getElementById('meName').value='Brass Sentinel';document.getElementById('meSave').click()})()`); await a.sleep(1400);
  let lib = (await call(site.url, 'api/monsters', { token })).body;
  ok('a stat block reaches the server', lib.monsters.entries.length === 1 && lib.monsters.entries[0].n === 'Brass Sentinel' && (await a.ev(`document.getElementById('monNote').textContent`)) === 'Saved on the server.', await a.ev(`document.getElementById('monNote').textContent`));
  await call(site.url, 'api/monsters', { method: 'PUT', token, body: { base: lib.rev, monsters: { entries: lib.monsters.entries.concat([{ id: 'tablet1', kind: 'block', n: 'From the tablet', ac: 11, hp: 5, updated: Date.now() }]) } } });
  await a.ev(`(()=>{document.getElementById('monBackBtn').click();document.getElementById('monNew').click();document.getElementById('meName').value='Clay Ox';document.getElementById('meSave').click()})()`); await a.sleep(1700);
  lib = (await call(site.url, 'api/monsters', { token })).body.monsters.entries;
  ok('a library save from an older revision keeps both devices\' stat blocks', lib.length === 3 && ['Brass Sentinel', 'From the tablet', 'Clay Ox'].every(n => lib.some(e => e.n === n)) && (await a.ev(`BMF.mon.entries().length`)) === 3, lib.map(e => e.n));
  ok('the data folder holds the library as its own file', readdirSync(site.data).includes('monsters.json'));
  await a.ev(`BMF.mon.close()`);

  /* A second device opens the same table. */
  const b = await launch(9341); browsers.push(b);
  await b.goto(site.url); await b.sleep(600);
  await b.ev(`(()=>{document.getElementById('loginPass').value=${JSON.stringify(secret)};document.getElementById('loginBox').requestSubmit();})()`); await b.sleep(900);
  await b.ev(`document.getElementById('btnGotIt').click()`);
  ok('second device takes the appearance from the server', (await b.ev(`getComputedStyle(document.documentElement).getPropertyValue('--gold').trim()`)) === '#6fc3df' && (await b.ev(`document.getElementById('lobbyTitle').textContent`)) === 'Frost Camp');
  ok('second device takes the session notes from the server', (await b.ev(`BMF.journal.entries().length`)) === 2 && (await b.ev(`document.querySelectorAll('#dashNotes .jrow').length`)) === 2);
  ok('second device lists the table', /Shared/.test(await b.ev(`document.getElementById('continueInfo').textContent`)), await b.ev(`document.getElementById('continueInfo').textContent`));
  await b.ev(`document.getElementById('btnContinue').click()`); await b.sleep(900);
  ok('second device opens it', (await b.ev(`BMF.debug.state().id`)) === id && (await b.ev(`BMF.debug.state().tokens.length`)) === 6);
  await b.ev(`(()=>{const i=document.getElementById('tableName');i.value='From B';i.dispatchEvent(new Event('input'));})()`); await b.sleep(900);
  ok('second device saves', (await call(site.url, 'api/tables', { token })).body.find(t => t.id === id).name === 'From B');
  /* The first device still holds the older revision. Its next save is refused and it asks. */
  await a.ev(`(()=>{const i=document.getElementById('tableName');i.value='From A';i.dispatchEvent(new Event('input'));})()`); await a.sleep(900);
  ok('older copy is not written', (await call(site.url, 'api/tables', { token })).body.find(t => t.id === id).name === 'From B');
  ok('first device asks which copy to keep', /another device/.test(await a.ev(`document.getElementById('confirmDlg').hidden ? '' : document.getElementById('confirmText').textContent`)));
  await a.ev(`document.getElementById('btnConfirmYes').click()`); await a.sleep(900);
  ok('keeping this copy replaces the other', (await call(site.url, 'api/tables', { token })).body.find(t => t.id === id).name === 'From A');
  await a.ev(`(()=>{const i=document.getElementById('tableName');i.value='From A again';i.dispatchEvent(new Event('input'));})()`); await a.sleep(900);
  ok('saves carry on after that', (await call(site.url, 'api/tables', { token })).body.find(t => t.id === id).name === 'From A again');

  /* Leaving the table blanks the display. */
  await a.ev(`BMF.dbLocal.save({id:'loc1',name:'Old local',updated:1,tokens:6,cols:22,rows:17},Object.assign(JSON.parse(JSON.stringify(BMF.debug.state())),{id:'loc1',name:'Old local'}))`);
  await a.ev(`document.getElementById('btnLobby').click()`); await a.sleep(1200);
  ok('display blanks when the table closes', (await d.ev(`BMF.debug.state()`)) === null);

  /* Edits caught by a closing page come back as a table of their own when the server has moved on. */
  const cur = (await call(site.url, 'api/tables/' + id, { token })).body;
  await a.ev(`(()=>{const s=${JSON.stringify(Object.assign({}, cur.data, { name: 'Late edit' }))};localStorage.setItem('bmf.left.'+s.id+'.old',JSON.stringify(s));localStorage.setItem('bmf.leftrev.'+s.id+'.old',JSON.stringify({rev:1,at:1}));})()`);
  await a.goto(site.url); await a.sleep(900);
  let all = (await call(site.url, 'api/tables', { token })).body;
  ok('older leave-time copy becomes its own table', all.some(t => t.name === 'Late edit (recovered)') && all.find(t => t.id === id).name === 'From A again', all.map(t => t.name));
  ok('leave-time copy is cleared', await a.ev(`Object.keys(localStorage).every(k=>k.indexOf('bmf.left')!==0)`));
  await a.ev(`(()=>{localStorage.setItem('bmf.left.'+${JSON.stringify(id)}+'.old',${JSON.stringify(JSON.stringify(cur.data))});localStorage.setItem('bmf.leftrev.'+${JSON.stringify(id)}+'.old',JSON.stringify({rev:1,at:1}));})()`);
  await a.goto(site.url); await a.sleep(900);
  ok('a copy the server already holds adds nothing', (await call(site.url, 'api/tables', { token })).body.length === all.length && await a.ev(`Object.keys(localStorage).every(k=>k.indexOf('bmf.left')!==0)`));
  /* Copies are kept per table, and one that cannot be stored yet does not block the others. */
  await a.ev(`(()=>{localStorage.setItem('bmf.left.bad','{not json');localStorage.setItem('bmf.pending',JSON.stringify(Object.assign(${JSON.stringify(cur.data)},{id:'legacy1',name:'Legacy copy'})));})()`);
  await a.goto(site.url); await a.sleep(900);
  ok('a legacy single copy is still stored', (await call(site.url, 'api/tables', { token })).body.some(t => t.id === 'legacy1' && t.name === 'Legacy copy'));
  all = (await call(site.url, 'api/tables', { token })).body;

  /* A copy in the browser never replaces a table the server holds. */
  await a.ev(`BMF.dbLocal.save({id:${JSON.stringify(id)},name:'Stale local',updated:1,tokens:6,cols:22,rows:17},Object.assign(${JSON.stringify(cur.data)},{name:'Stale local'}))`);

  /* Tables kept in a browser can be copied up. */
  await a.goto(site.url); await a.sleep(900);
  ok('upload button offers the local tables', /Copy 2 tables from this browser/.test(await a.ev(`document.getElementById('btnUpload').hidden ? '' : document.getElementById('btnUpload').textContent`)));
  await a.ev(`document.getElementById('btnGotIt').click()`); await a.ev(`document.getElementById('btnUpload').click()`); await a.sleep(900);
  ok('local table copied to the server', (await call(site.url, 'api/tables', { token })).body.some(t => t.id === 'loc1' && t.name === 'Old local'));
  ok('browser keeps its own copies', (await a.ev(`BMF.dbLocal.list().then(l=>l.length)`)) === 2);
  ok('browser copy did not replace the server table', (await call(site.url, 'api/tables', { token })).body.find(t => t.id === id).name === 'From A again');

  /* Saved groups: a list that failed to load is never written over, and a stale list is refused. */
  await a.ev(`document.getElementById('btnContinue').click()`); await a.sleep(700);
  g = (await call(site.url, 'api/groups', { token })).body;
  await call(site.url, 'api/groups', { method: 'PUT', token, body: { base: g.rev, groups: [{ id: 'far', name: 'From afar', items: [{ k: 'crate', dx: 0, dy: 0, w: 1, h: 1 }] }] } });
  const before = await a.ev(`BMF.debug.groups().length`);
  await a.ev(`BMF.debug.storeGroups()`); await a.sleep(800);
  ok('stale group list is refused and reloaded', before === 0 && (await a.ev(`BMF.debug.groups().length`)) === 1 && (await call(site.url, 'api/groups', { token })).body.groups.length === 1, [before, await a.ev(`BMF.debug.groups().length`)]);
  for (const x of [a, b, d]) if (x.errors.some(e => !e.startsWith('LOG Failed to load resource'))) { fail++; console.log(x.errors.join('\n')); }
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); for (const x of browsers) if (x.errors.length) console.log(x.errors.join('\n')); }
for (const x of browsers) x.close();
for (const s of servers) s.close();
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
