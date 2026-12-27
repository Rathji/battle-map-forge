// The media library: the server's file store on its own, then the library and the picture shown to the players in two browsers, then the browser-only library.
import { launch } from './cdp.mjs';
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

const { create, options } = createRequire(import.meta.url)('../server/server.js');
const OUT = process.argv[2] || '.shots';
const URL0 = process.env.BMF_URL || 'http://127.0.0.1:8765/index.html';
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); } };
const browsers = [], servers = [];
async function serve(extra, data) {
  data = data || mkdtempSync(join(tmpdir(), 'bmf-media-'));
  const s = await create(options(['--port', '0', '--data', data], Object.assign({}, extra)));
  const port = await s.listen();
  servers.push(s.server);
  return { url: 'http://127.0.0.1:' + port + '/', data, key: s.displayKey, server: s.server };
}
const call = async (base, path, opt = {}) => {
  const headers = Object.assign({}, opt.headers);
  if (opt.token) headers.authorization = 'Bearer ' + opt.token;
  if (opt.raw) headers['content-type'] = opt.type || 'application/octet-stream'; else if (opt.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + path, { method: opt.method || 'GET', headers, body: opt.raw || (opt.body === undefined ? undefined : JSON.stringify(opt.body)) });
  const buf = Buffer.from(await res.arrayBuffer());
  let body = null; try { body = JSON.parse(buf.toString('utf8')); } catch (e) { /* a file */ }
  return { status: res.status, body, buf, head: res.headers };
};
/* A small real PNG, built here so the file holds no long literal. */
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body) >>> 0, body.length + 4); return out; };
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', Buffer.from([0, 0, 0, 4, 0, 0, 0, 4, 8, 2, 0, 0, 0])), chunk('IDAT', deflateSync(Buffer.alloc(4 * 13, 120))), chunk('IEND', Buffer.alloc(0))]);
const MAKE = (name, type, album, w) => `(async()=>{const c=document.createElement('canvas');c.width=${w || 640};c.height=360;const x=c.getContext('2d');x.fillStyle='#a33';x.fillRect(0,0,c.width,360);x.fillStyle='#fc6';x.fillRect(40,40,200,120);const bl=await new Promise(r=>c.toBlob(r,'image/png'));await BMF.media.add([new File([bl],${JSON.stringify(name)},{type:${JSON.stringify(type)}})],${JSON.stringify(album)});return BMF.media.items().map(i=>({id:i.id,name:i.name,album:i.album,type:i.type,thumb:!!i.thumb,src:typeof i.src}))})()`;

try {
  /* ---------- The file store ---------- */
  const open = await serve();
  let r = await call(open.url, 'api/media');
  ok('an empty library reports its limits', r.status === 200 && r.body.items.length === 0 && r.body.used === 0 && r.body.fileMax === 500 * 1048576 && r.body.totalMax === 20 * 1073741824 && r.body.chunk === 4 * 1048576, r.body);
  ok('a type the browser cannot show is refused', (await call(open.url, 'api/media', { method: 'POST', body: { name: 'x', type: 'text/html', size: 10 } })).status === 415 && (await call(open.url, 'api/media', { method: 'POST', body: { name: 'x', type: 'image/svg+xml', size: 10 } })).status === 415);
  ok('an empty file is refused', (await call(open.url, 'api/media', { method: 'POST', body: { name: 'x', type: 'image/png', size: 0 } })).status === 400);
  r = await call(open.url, 'api/media', { method: 'POST', body: { name: '  Red   dragon ', type: 'image/png', size: PNG.length, album: 'boss', caption: 'It wakes.', thumb: 'javascript:alert(1)' } });
  const pid = r.body && r.body.id;
  ok('an upload opens with an id', r.status === 200 && /^[0-9a-f]{24}$/.test(pid), r.body);
  ok('an unfinished file is not listed or served', (await call(open.url, 'api/media')).body.items.length === 0 && (await call(open.url, 'media/' + pid)).status === 404);
  r = await call(open.url, 'api/media/' + pid + '/data?offset=5', { method: 'PUT', raw: PNG });
  ok('a piece out of step is refused and told where to resume', r.status === 409 && r.body.have === 0, r.body);
  ok('a piece must be sent as bytes', (await call(open.url, 'api/media/' + pid + '/data?offset=0', { method: 'PUT', raw: PNG, type: 'application/json' })).status === 415);
  ok('more bytes than announced are refused', (await call(open.url, 'api/media/' + pid + '/data?offset=0', { method: 'PUT', raw: Buffer.concat([PNG, PNG]) })).status === 413);
  r = await call(open.url, 'api/media/' + pid + '/data?offset=0', { method: 'PUT', raw: PNG.subarray(0, 30) });
  ok('a first piece is kept', r.status === 200 && r.body.have === 30 && !r.body.done, r.body);
  ok('the unfinished copy is on disk and is not served', existsSync(join(open.data, 'media', pid + '.part')) && (await call(open.url, 'media/' + pid + '.part')).status === 404);
  r = await call(open.url, 'api/media/' + pid + '/data?offset=0', { method: 'PUT', raw: PNG.subarray(0, 30) });
  ok('a piece sent twice is refused', r.status === 409 && r.body.have === 30, r.body);
  r = await call(open.url, 'api/media/' + pid + '/data?offset=30', { method: 'PUT', raw: PNG.subarray(30) });
  ok('the last piece completes the file', r.status === 200 && r.body.done === true && r.body.have === PNG.length, r.body);
  r = await call(open.url, 'api/media');
  const it = r.body.items[0] || {};
  ok('the file is listed with a tidy name, album and caption', r.body.items.length === 1 && it.id === pid && it.name === 'Red dragon' && it.album === 'boss' && it.caption === 'It wakes.' && it.size === PNG.length && r.body.used === PNG.length, it);
  ok('a thumbnail that is no picture is dropped', it.thumb === '');
  r = await call(open.url, 'media/' + pid);
  ok('the file comes back whole under its own type', r.status === 200 && r.buf.equals(PNG) && r.head.get('content-type') === 'image/png' && r.head.get('x-content-type-options') === 'nosniff' && r.head.get('accept-ranges') === 'bytes', [r.status, r.head.get('content-type')]);
  r = await call(open.url, 'media/' + pid, { headers: { range: 'bytes=10-19' } });
  ok('a range request returns that part', r.status === 206 && r.buf.equals(PNG.subarray(10, 20)) && r.head.get('content-range') === 'bytes 10-19/' + PNG.length, [r.status, r.head.get('content-range')]);
  r = await call(open.url, 'media/' + pid, { headers: { range: 'bytes=-5' } });
  ok('a range from the end returns the tail', r.status === 206 && r.buf.equals(PNG.subarray(PNG.length - 5)));
  ok('a range past the end is refused', (await call(open.url, 'media/' + pid, { headers: { range: 'bytes=9999-' } })).status === 416);
  ok('only library ids are served', (await call(open.url, 'media/index.json')).status === 404 && (await call(open.url, 'media/..%2Fsecret')).status === 404);
  ok('a new name, caption and album are kept', (await call(open.url, 'api/media/' + pid, { method: 'PUT', body: { name: 'Old red', caption: 'x'.repeat(300), album: 'nowhere' } })).status === 200);
  r = (await call(open.url, 'api/media')).body.items[0];
  ok('the caption is cut to length and an unknown album is ignored', r.name === 'Old red' && r.caption.length === 200 && r.album === 'boss', r);
  ok('the list is on disk beside the file', existsSync(join(open.data, 'media', 'index.json')) && existsSync(join(open.data, 'media', pid)) && !readdirSync(join(open.data, 'media')).some(f => f.endsWith('.part')));
  /* A restart keeps finished files and drops unfinished ones. */
  const half = (await call(open.url, 'api/media', { method: 'POST', body: { name: 'Half', type: 'image/png', size: PNG.length } })).body.id;
  await call(open.url, 'api/media/' + half + '/data?offset=0', { method: 'PUT', raw: PNG.subarray(0, 10) });
  await new Promise(res => open.server.close(res));
  const again = await serve({}, open.data);
  r = await call(again.url, 'api/media');
  ok('a restart keeps finished files and drops unfinished ones', r.body.items.length === 1 && r.body.items[0].name === 'Old red' && r.body.used === PNG.length && !readdirSync(join(again.data, 'media')).some(f => f.endsWith('.part')), r.body);
  ok('deleting removes the file', (await call(again.url, 'api/media/' + pid, { method: 'DELETE' })).status === 200 && (await call(again.url, 'media/' + pid)).status === 404 && (await call(again.url, 'api/media')).body.items.length === 0 && !existsSync(join(again.data, 'media', pid)));

  /* ---------- Limits ---------- */
  const small = await serve({ BMF_MEDIA_FILE_MB: '1', BMF_MEDIA_TOTAL_GB: '1' });
  r = await call(small.url, 'api/media', { method: 'POST', body: { name: 'Big', type: 'video/mp4', size: 1048577 } });
  ok('a file over the limit is refused with both sizes', r.status === 413 && /up to 1 MB/.test(r.body.error), r.body);
  const roomy = await serve({ BMF_MEDIA_FILE_MB: '5000', BMF_MEDIA_TOTAL_GB: '1' });
  r = await call(roomy.url, 'api/media', { method: 'POST', body: { name: 'Huge', type: 'video/mp4', size: 2 * 1073741824 } });
  ok('a file under the file limit that passes the total is refused', r.status === 413 && /does not fit\. The library holds/.test(r.body.error), r.body);
  /* An open upload holds its room, so two that together pass the total are not both accepted. */
  const first = await call(roomy.url, 'api/media', { method: 'POST', body: { name: 'A', type: 'video/mp4', size: 700 * 1048576 } });
  ok('room held by an open upload counts', first.status === 200 && (await call(roomy.url, 'api/media', { method: 'POST', body: { name: 'B', type: 'video/mp4', size: 700 * 1048576 } })).status === 413);
  /* Deleting an upload while a piece is arriving: the piece must not bring the file back. */
  const racer = (await call(roomy.url, 'api/media', { method: 'POST', body: { name: 'Racer', type: 'image/png', size: PNG.length } })).body.id;
  /* Half of the piece is sent, the delete runs, then the rest arrives. */
  const u = new URL(roomy.url + 'api/media/' + racer + '/data?offset=0');
  let del = { status: 0 };
  const piece = await new Promise((res, rej) => {
    const q = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'content-length': PNG.length } }, a => { a.resume(); a.on('end', () => res({ status: a.statusCode })); });
    q.on('error', rej);
    q.write(PNG.subarray(0, 20), async () => { await new Promise(r => setTimeout(r, 150)); del = await call(roomy.url, 'api/media/' + racer, { method: 'DELETE' }); q.end(PNG.subarray(20)); });
  });
  await new Promise(res => setTimeout(res, 200));
  const left = readdirSync(join(roomy.data, 'media')).filter(f => f.startsWith(racer));
  const listed = (await call(roomy.url, 'api/media')).body.items.some(x => x.id === racer);
  ok('a piece that crosses a delete leaves nothing half made', del.status === 200 && piece.status === 404 && !listed && left.length === 0, [piece.status, listed, left]);
  /* A damaged list: finished files are listed again from their content, and a copy of the list is kept. */
  const hurt = await serve();
  const hid = (await call(hurt.url, 'api/media', { method: 'POST', body: { name: 'Keeper', type: 'image/png', size: PNG.length } })).body.id;
  await call(hurt.url, 'api/media/' + hid + '/data?offset=0', { method: 'PUT', raw: PNG });
  await new Promise(res => hurt.server.close(res));
  writeFileSync(join(hurt.data, 'media', 'index.json'), '[{"id":"' + hid + '","ty');
  writeFileSync(join(hurt.data, 'media', 'stray1'), 'not a picture at all');
  const healed = await serve({}, hurt.data);
  r = (await call(healed.url, 'api/media')).body;
  ok('a damaged list is kept aside and its files are listed again', r.items.length === 1 && r.items[0].id === hid && r.items[0].type === 'image/png' && r.items[0].name === 'Recovered file' && existsSync(join(hurt.data, 'media', 'index.damaged.json')), r.items);
  ok('a file of no known kind is not served and still counts as room used', r.used === PNG.length + 20 && (await call(healed.url, 'media/stray1')).status === 404, r.used);
  let threw = 0;
  for (const bad of [['--media-file-mb', '0'], ['--media-total-gb', 'lots']]) try { options(['--data', small.data].concat(bad), {}); } catch (e) { threw++; }
  ok('limits that are no numbers stop the start', threw === 2);
  ok('limits can be set on the command line', options(['--media-file-mb', '50', '--media-total-gb', '2'], {}).mediaFileMb === 50 && options(['--media-total-gb', '2'], {}).mediaTotalGb === 2);

  /* ---------- With a password ---------- */
  const pw = randomUUID(); // a throwaway value for this run
  const site = await serve({ BMF_PASSWORD: pw });
  ok('the library needs the password', (await call(site.url, 'api/media')).status === 401 && (await call(site.url, 'api/media', { method: 'POST', body: { name: 'x', type: 'image/png', size: 5 } })).status === 401);
  const token = (await call(site.url, 'api/login', { method: 'POST', body: { password: pw } })).body.token;
  const lid = (await call(site.url, 'api/media', { method: 'POST', token, body: { name: 'Locked', type: 'image/png', size: PNG.length } })).body.id;
  ok('pieces need the password', (await call(site.url, 'api/media/' + lid + '/data?offset=0', { method: 'PUT', raw: PNG })).status === 401);
  await call(site.url, 'api/media/' + lid + '/data?offset=0', { method: 'PUT', token, raw: PNG });
  ok('a file needs the password or the display key', (await call(site.url, 'media/' + lid)).status === 401 && (await call(site.url, 'media/' + lid + '?k=wrong')).status === 401 && (await call(site.url, 'media/' + lid + '?k=' + site.key)).status === 200 && (await call(site.url, 'media/' + lid, { token })).status === 200);
  await call(site.url, 'api/media/' + lid, { method: 'DELETE', token });

  /* ---------- The library in a browser, and the players' screen ---------- */
  const a = await launch(9346); browsers.push(a);
  await a.goto(site.url); await a.sleep(600);
  await a.ev(`(()=>{document.getElementById('loginPass').value=${JSON.stringify(pw)};document.getElementById('loginBox').requestSubmit();})()`); await a.sleep(900);
  await a.ev(`document.getElementById('btnGotIt').click()`);
  await a.ev(`document.getElementById('btnMedia').click()`); await a.sleep(400);
  ok('the library opens empty and names the limits', (await a.ev(`!document.getElementById('mediaBack').hidden && document.querySelector('#mdGrid .empty').textContent`)).startsWith('No pictures yet') && /0 files, .* of 20\.0 GB used\. One file may be up to 500 MB\./.test(await a.ev(`document.getElementById('mdUsage').textContent`)), await a.ev(`document.getElementById('mdUsage').textContent`));
  let list = await a.ev(MAKE('Dragon lair.png', 'image/png', 'scene'));
  ok('a picture is sent to the server with a thumbnail', list.length === 1 && list[0].name === 'Dragon lair' && list[0].album === 'scene' && list[0].thumb && list[0].src === 'undefined', list);
  ok('the note counts the file', /^1 file added\./.test(await a.ev(`document.getElementById('mdNote').textContent`)), await a.ev(`document.getElementById('mdNote').textContent`));
  /* A file larger than one piece, sent in two. It is no real video, so it gets no frame for its tile. */
  const big = 5 * 1048576 + 123;
  list = await a.ev(`(async()=>{const u=new Uint8Array(${big});for(let i=0;i<u.length;i+=65536)crypto.getRandomValues(u.subarray(i,Math.min(u.length,i+65536)));window.sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',u))).join();await BMF.media.add([new File([u],'March of the dead.mp4',{type:'video/mp4'})],'party');return BMF.media.items().map(i=>({id:i.id,name:i.name,type:i.type,size:i.size,album:i.album}))})()`);
  const vid = list.find(x => x.type === 'video/mp4') || {};
  ok('a file of two pieces arrives whole', list.length === 2 && vid.size === big && vid.name === 'March of the dead', list);
  r = await call(site.url, 'media/' + vid.id + '?k=' + site.key);
  const sum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', r.buf))).join();
  ok('the stored bytes match what was sent', r.buf.length === big && sum === (await a.ev(`window.sum`)) && r.head.get('content-type') === 'video/mp4');
  ok('a file of another kind is refused with a reason', /notes\.txt is not a PNG/.test(await a.ev(`BMF.media.add([new File(['hello'],'notes.txt',{type:'text/plain'})],'party').then(()=>document.getElementById('mdNote').textContent)`)));
  ok('the grid shows both, the video marked', (await a.ev(`[...document.querySelectorAll('#mdGrid .mtile')].map(t=>t.querySelector('em')?'v':'p').join('')`)) === 'vp');
  await a.ev(`document.querySelector('#mdAlbums [data-album="scene"]').click()`);
  ok('an album tab filters the grid', (await a.ev(`[...document.querySelectorAll('#mdGrid .mtile span')].map(s=>s.textContent).join()`)) === 'Dragon lair');
  const pic = list.find(x => x.type === 'image/png').id;
  await a.ev(`document.querySelector('#mdGrid .mtile[data-id="${pic}"]').click()`); await a.sleep(300);
  ok('a tile opens the picture from the server', await a.ev(`!document.getElementById('mdV_item').hidden && document.getElementById('mdImg').getAttribute('src')==='media/${pic}?k=${site.key}' && document.getElementById('mdImg').naturalWidth===640`), await a.ev(`document.getElementById('mdImg').getAttribute('src')`));
  ok('with no table open, Show is replaced by a line of advice', await a.ev(`document.getElementById('mdShow').hidden && !document.getElementById('mdNoTable').hidden`));
  await a.ev(`BMF.media.close()`);
  await a.ev(`document.getElementById('btnDemo').click()`); await a.sleep(900);
  const d = await launch(9347); browsers.push(d);
  await d.goto(site.url + '?display=1&k=' + site.key); await d.sleep(1200);
  ok('the display starts with no picture over the map', await d.ev(`document.getElementById('reveal').hidden && BMF.debug.state().tokens.length===5`));
  await a.ev(`document.getElementById('btnMedia2').click()`); await a.sleep(300);
  await a.ev(`document.querySelector('#mdGrid .mtile[data-id="${pic}"]').click()`); await a.sleep(200);
  await a.ev(`(()=>{const e=document.getElementById('mdCaption');e.value='The lair of Vharax';e.dispatchEvent(new Event('input'))})()`); await a.sleep(800);
  ok('the caption is saved on the server', (await call(site.url, 'api/media', { token })).body.items.find(x => x.id === pic).caption === 'The lair of Vharax');
  await a.ev(`document.getElementById('mdShow').click()`); await a.sleep(1500);
  ok('Show to players marks the picture and offers Hide', await a.ev(`document.getElementById('mdShow').hidden && !document.getElementById('mdHide').hidden && !document.getElementById('revealChip').hidden && document.getElementById('revealChipText').textContent==='Players see: Dragon lair'`));
  ok('the display fades the picture in over the map with its caption', await d.ev(`(()=>{const b=document.getElementById('reveal'),i=document.getElementById('revealImg');return !b.hidden&&b.classList.contains('on')&&i.getAttribute('src')==='media/${pic}?k=${site.key}'&&i.naturalWidth===640&&document.getElementById('revealCap').textContent==='The lair of Vharax'&&!!BMF.debug.state()})()`), await d.ev(`document.getElementById('revealImg').getAttribute('src')`));
  await a.shot(join(OUT, 'media-item.png')); await d.shot(join(OUT, 'media-reveal.png'));
  ok('the dungeon master\'s own screen is not covered', await a.ev(`document.getElementById('reveal').hidden`));
  await a.ev(`(()=>{const e=document.getElementById('mdCaption');e.value='It has seen you';e.dispatchEvent(new Event('input'))})()`); await a.sleep(1500);
  ok('a new caption reaches the display', (await d.ev(`document.getElementById('revealCap').textContent`)) === 'It has seen you');
  /* A display that connects late still gets the picture. */
  await d.goto(site.url + '?display=1&k=' + site.key); await d.sleep(1300);
  ok('a display that joins late shows the picture', await d.ev(`!document.getElementById('reveal').hidden && document.getElementById('revealCap').textContent==='It has seen you'`));
  await a.ev(`BMF.media.close()`);
  await a.ev(`BMF.debug.addCustomText('Ogre | 40')`); await a.sleep(1300);
  ok('the picture stays while the map changes underneath', await d.ev(`!document.getElementById('reveal').hidden && BMF.debug.state().tokens.length===6`));
  await a.ev(`document.getElementById('revealChipHide').click()`); await a.sleep(2000);
  ok('Hide takes the picture off the display', await d.ev(`document.getElementById('reveal').hidden`) && await a.ev(`document.getElementById('revealChip').hidden`));
  /* The video, muted. */
  await a.ev(`BMF.media.show('${vid.id}')`); await a.sleep(1500);
  ok('a video is shown muted and looping', await d.ev(`(()=>{const v=document.getElementById('revealVid');return !v.hidden&&v.muted&&v.loop&&v.getAttribute('src')==='media/${vid.id}?k=${site.key}'&&document.getElementById('revealImg').hidden})()`));
  /* Deleting what is on screen removes it from the display. */
  await a.ev(`document.getElementById('btnMedia2').click()`); await a.sleep(300);
  await a.ev(`document.querySelector('#mdAlbums [data-album="all"]').click()`);
  await a.ev(`document.querySelector('#mdGrid .mtile[data-id="${vid.id}"]').click()`); await a.sleep(200);
  await a.ev(`document.getElementById('mdDelete').click()`);
  ok('Delete asks for a second press', (await a.ev(`document.getElementById('mdDelete').textContent`)) === 'Press again to delete' && (await call(site.url, 'api/media', { token })).body.items.length === 2);
  await a.ev(`document.getElementById('mdDelete').click()`); await a.sleep(2000);
  ok('deleting the shown file removes it everywhere', (await call(site.url, 'api/media', { token })).body.items.length === 1 && await d.ev(`document.getElementById('reveal').hidden`) && await a.ev(`document.getElementById('revealChip').hidden`) && (await call(site.url, 'media/' + vid.id + '?k=' + site.key)).status === 404);
  await a.ev(`BMF.media.close()`);
  /* Another device deletes the shown picture: the server tells the display. */
  await a.ev(`BMF.media.show('${pic}')`); await a.sleep(1500);
  const shownNow = await d.ev(`!document.getElementById('reveal').hidden`);
  await call(site.url, 'api/media/' + pic, { method: 'DELETE', token }); await a.sleep(1500);
  ok('a picture deleted from another device leaves the display', shownNow && await d.ev(`document.getElementById('reveal').hidden`));
  ok('the dungeon master is told at the next change', await (async () => { await a.ev(`BMF.debug.addCustomText('Wolf | 11')`); await a.sleep(1800); return a.ev(`BMF.media.shown()===null && document.getElementById('revealChip').hidden`); })());
  /* Two files edited one after the other within the save delay: both changes must reach the server. */
  list = await a.ev(MAKE('One.png', 'image/png', 'scene')); list = await a.ev(MAKE('Two.png', 'image/png', 'scene'));
  const one = list.find(x => x.name === 'One').id, two = list.find(x => x.name === 'Two').id;
  await a.ev(`(()=>{const set=(id,v)=>{document.querySelector('#mdGrid .mtile[data-id="'+id+'"]').click();const e=document.getElementById('mdCaption');e.value=v;e.dispatchEvent(new Event('input'));document.getElementById('mdBack').click()};BMF.media.open({album:'all'});set('${one}','first');set('${two}','second');BMF.media.close()})()`); await a.sleep(1200);
  r = (await call(site.url, 'api/media', { token })).body.items;
  ok('quick edits to two files are both saved', r.find(x => x.id === one).caption === 'first' && r.find(x => x.id === two).caption === 'second', r.map(x => [x.name, x.caption]));
  /* Leaving the table ends the reveal. */
  list = await a.ev(MAKE('Camp.png', 'image/png', 'party'));
  await a.ev(`BMF.media.show('${list[0].id}')`); await a.sleep(1300);
  const onBefore = await d.ev(`!document.getElementById('reveal').hidden`);
  await a.ev(`document.getElementById('btnLobby').click()`); await a.sleep(1800);
  ok('leaving the table ends the picture', onBefore && await d.ev(`document.getElementById('reveal').hidden`) && await a.ev(`BMF.media.shown()===null && document.getElementById('revealChip').hidden`));
  ok('the start screen shows the party album', (await a.ev(`[...document.querySelectorAll('#dashAlbum .mtile span')].map(s=>s.textContent).join()`)) === 'Camp');
  /* The display accepts a picture only from this server or from inside the message. */
  await d.ev(`BMF.media.present({id:'x1',kind:'image',src:'https://example.com/a.png',caption:'no'})`); await d.sleep(200);
  ok('the display refuses an address from elsewhere', await d.ev(`document.getElementById('reveal').hidden && !document.getElementById('revealImg').getAttribute('src')`));
  await d.ev(`BMF.media.present({id:'../../api/info',kind:'image',caption:'no'})`); await d.sleep(200);
  ok('the display refuses an id that is a path', await d.ev(`document.getElementById('reveal').hidden`));
  r = await call(site.url, 'api/display', { method: 'PUT', token, body: { bmf: 'state', table: 't1', S: {}, reveal: { id: '../x' } } });
  ok('the server refuses a reveal that is no library id', r.status === 400, r.status);
  for (const x of [a, d]) if (x.errors.some(e => !e.startsWith('LOG Failed to load resource'))) { fail++; console.log(x.errors.join('\n')); }

  /* ---------- No server: pictures kept in this browser ---------- */
  const b = await launch(9348); browsers.push(b);
  await b.goto(URL0); await b.ev("(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()"); await b.goto(URL0); await b.sleep(400);
  await b.ev(`document.getElementById('btnMedia').click()`); await b.sleep(300);
  ok('with no server the library says what this browser keeps', /^0 of 40 pictures kept in this browser\. Video/.test(await b.ev(`document.getElementById('mdUsage').textContent`)) && (await b.ev(`document.getElementById('mdFile').accept`)) === 'image/*');
  list = await b.ev(MAKE('Tavern.png', 'image/png', 'scene', 2400));
  ok('a picture is kept in this browser, scaled down', list.length === 1 && list[0].src === 'string' && list[0].thumb, list);
  const kept = await b.ev(`BMF.dbLocal.getDoc('media').then(d=>new Promise(r=>{const i=new Image();i.onload=()=>r([d.items.length,i.naturalWidth]);i.src=d.items[0].src}))`);
  ok('the stored picture is at most 1920 wide', kept[0] === 1 && kept[1] === 1920, kept);
  ok('video is refused with the reason', /clip\.mp4 is a video\. Video needs the Battle-Map-Forge server\./.test(await b.ev(`BMF.media.add([new File(['abc'],'clip.mp4',{type:'video/mp4'})],'party').then(()=>document.getElementById('mdNote').textContent)`)));
  await b.ev(`BMF.media.close()`); await b.ev(`document.getElementById('btnDemo').click()`); await b.sleep(900);
  if (!(await b.ev(`document.getElementById('modalBack').hidden`))) await b.ev(`document.getElementById('btnGotIt').click()`);
  await b.ev(`BMF.media.show('${list[0].id}')`); await b.sleep(300);
  const msg = await b.ev(`(()=>{const m=BMF.debug.picture();return m.reveal?{id:m.reveal.id,kind:m.reveal.kind,src:m.reveal.src.slice(0,16)}:null})()`);
  ok('the display message carries the picture itself', msg && msg.id === list[0].id && msg.kind === 'image' && /^data:image\/(webp|jpeg)/.test(msg.src), msg);
  await b.ev(`BMF.media.present(BMF.debug.picture().reveal)`); await b.sleep(400);
  ok('a display shows a picture carried in the message', await b.ev(`!document.getElementById('reveal').hidden && document.getElementById('revealImg').src.startsWith('data:image/')`));
  await b.ev(`BMF.media.present(null)`); await b.sleep(900);
  ok('and hides it again', await b.ev(`document.getElementById('reveal').hidden`));
  await b.goto(URL0); await b.sleep(500);
  ok('the picture is still there after a reload', (await b.ev(`BMF.media.items().length`)) === 1 && (await b.ev(`[...document.querySelectorAll('#dashAlbum .mtile')].length`)) === 0);
  if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) { fail++; console.log(b.errors.join('\n')); }
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); for (const x of browsers) if (x.errors.length) console.log(x.errors.join('\n')); }
for (const x of browsers) x.close();
for (const s of servers) try { s.close(); } catch (e) { /* already closed */ }
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
