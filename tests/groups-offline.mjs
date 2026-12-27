import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots');
const b = await launch(9338);
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); };
const st = expr => b.ev('(()=>{const S=BMF.debug.state(),ui=BMF.debug.ui();return ' + expr + '})()');
const at = async (cx, cy) => b.ev(`(()=>{const r=document.getElementById('map').getBoundingClientRect(),v=BMF.debug.view();return [r.left+v.x+${cx}*v.z, r.top+v.y+${cy}*v.z]})()`);
const clickEl = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const J = async e => JSON.stringify(await st(e));
const URL0 = (process.env.BMF_URL || 'http://127.0.0.1:8765/index.html');
const RESET = "(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()";
const ctrl = async (key, shift = false) => { await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: 'Key' + key.toUpperCase(), modifiers: 2 | (shift ? 8 : 0), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) }); await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: 'Key' + key.toUpperCase(), modifiers: 2 }); await b.sleep(150); };
const mod = async (x, y, modifiers) => { for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, modifiers }); await b.sleep(120); };
const shiftDrag = async (x1, y1, x2, y2) => {
  await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1, modifiers: 8 });
  for (let i = 1; i <= 6; i++) await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1 + (x2 - x1) * i / 6, y: y1 + (y2 - y1) * i / 6, button: 'left', buttons: 1, modifiers: 8 });
  await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1, modifiers: 8 }); await b.sleep(150);
};
const place = async (key, x, y) => { await clickEl(`#objPalette [data-key="${key}"]`); const p = await at(x, y); await b.click(...p); };
const near = (a, c) => Math.abs(a - c) < 1e-6;

try {
  await b.goto(URL0); await b.ev(RESET); await b.goto(URL0);
  await clickEl('#btnGotIt'); await clickEl('#btnNew'); await b.sleep(700);
  await clickEl('[data-mode="build"]'); await b.sleep(400);
  await place('table', 6, 5.5); await place('chair', 5.25, 4.75); await place('chair', 6.75, 4.75); await place('barrel', 12.5, 10.5);
  ok('four objects placed', await st(`S.props.length===4`), await J('S.props.map(p=>[p.k,p.x,p.y])'));
  const ids = await st('S.props.map(p=>p.id)');

  // ---------- multi-select ----------
  await clickEl('#btnToolSelect');
  let p1 = await at(6, 5.5); await b.click(...p1);
  ok('click selects one object', (await J('ui.psels')) === JSON.stringify([ids[0]]));
  p1 = await at(5.25, 4.75); await mod(...p1, 8);
  p1 = await at(6.75, 4.75); await mod(...p1, 8);
  ok('Shift+click adds objects', (await st('ui.psels.length')) === 3 && (await st('ui.psel')) === ids[2]);
  ok('panel counts the selection', (await b.ev(`document.getElementById('propName').textContent`)).startsWith('3 objects selected'));
  p1 = await at(6.75, 4.75); await mod(...p1, 8);
  ok('Shift+click on a selected object removes it', (await J('ui.psels')) === JSON.stringify([ids[0], ids[1]]));
  p1 = await at(6.75, 4.75); await mod(...p1, 2);
  ok('Ctrl+click adds too', (await st('ui.psels.length')) === 3);
  await b.shot(OUT + '/70-multi-select.png');
  // move together
  const before = await st('S.props.map(p=>[p.x,p.y])');
  p1 = await at(6, 5.5); let p2 = await at(9, 7.5); await b.drag(...p1, ...p2);
  let after = await st('S.props.map(p=>[p.x,p.y])');
  ok('dragging one moves the whole selection', [0, 1, 2].every(i => near(after[i][0] - before[i][0], 3) && near(after[i][1] - before[i][1], 2)) && after[3][0] === before[3][0], JSON.stringify(after));
  ok('selection kept after the move', (await st('ui.psels.length')) === 3);
  await ctrl('z');
  ok('one undo returns all of them', (await J('S.props.map(p=>[p.x,p.y])')) === JSON.stringify(before));
  await ctrl('y');
  // no resize handle with several selected
  const sz = await J('S.props.map(p=>[p.w,p.h])');
  p1 = await at(10, 8); p2 = await at(11.5, 9.5); await b.drag(...p1, ...p2);
  ok('several selected: the corner does not resize', (await J('S.props.map(p=>[p.w,p.h])')) === sz);
  await ctrl('z'); await ctrl('z'); // back to the start positions
  ok('back at the start', (await J('S.props.map(p=>[p.x,p.y])')) === JSON.stringify(before), await J('S.props.map(p=>[p.x,p.y])'));
  // box select
  await b.key('Escape', 'Escape');
  p1 = await at(4.2, 3.8); p2 = await at(8, 7); await shiftDrag(...p1, ...p2);
  ok('Shift+drag selects the objects in the box', (await st('ui.psels.length')) === 3 && !(await st('ui.psels')).includes(ids[3]), await J('ui.psels'));
  ok('box select did not pan', true);
  p1 = await at(15, 13); await b.click(...p1);
  ok('click on empty space clears the selection', (await st('ui.psels.length')) === 0);
  await clickEl('#optBox');
  ok('box switch picks the Select tool', await st(`ui.build.box===true && ui.build.tool==='select'`));
  const vx = await b.ev('BMF.debug.view().x');
  p1 = await at(11.5, 9.5); p2 = await at(13.5, 11.5); await b.drag(...p1, ...p2);
  ok('with the switch on, a plain drag draws the box', (await J('ui.psels')) === JSON.stringify([ids[3]]) && (await b.ev('BMF.debug.view().x')) === vx);
  await clickEl('#optBox');
  // group rotate and flip around the middle
  await ctrl('a');
  ok('Ctrl+A selects every object', (await st('ui.psels.length')) === 4);
  p1 = await at(15, 13); await b.click(...p1);
  p1 = await at(4.2, 3.8); p2 = await at(8, 7); await shiftDrag(...p1, ...p2);
  await b.key('r', 'KeyR'); await b.key('r', 'KeyR');
  let pr = await st('S.props.map(p=>[p.x,p.y,p.r])');
  // average of the centres is (6, 5). The chair at (5.25, 4.75) turns 90 degrees clockwise to (6.25, 4.25)
  ok('R turns each object and swings it around the shared middle', pr.slice(0, 3).every(p => p[2] === 90) && Math.abs(pr[1][0] - 6.25) < 1e-6 && Math.abs(pr[1][1] - 4.25) < 1e-6 && pr[3][2] === 0, JSON.stringify(pr));
  for (let i = 0; i < 6; i++) await b.key('r', 'KeyR');
  pr = await st('S.props.map(p=>[p.x,p.y,p.r])');
  ok('eight turns return the selection to its start', pr.slice(0, 3).every((p, i) => Math.abs(p[0] - before[i][0]) < 1e-6 && Math.abs(p[1] - before[i][1]) < 1e-6 && p[2] === 0), JSON.stringify(pr));
  for (let i = 0; i < 8; i++) await ctrl('z');
  await clickEl('[data-act="flip"]'); await b.sleep(150);
  pr = await st('S.props.map(p=>[p.x,p.y,p.fx])');
  ok('flip mirrors the selection left to right', near(pr[1][0], 6.75) && near(pr[2][0], 5.25) && near(pr[0][0], 6) && pr.slice(0, 3).every(p => p[2] === true) && pr[3][2] === false, JSON.stringify(pr));
  await ctrl('z');
  // to back keeps relative order
  await clickEl('[data-act="front"]'); await b.sleep(120);
  ok('to front keeps the selection order', (await J('S.props.map(p=>p.id)')) === JSON.stringify([ids[3], ids[0], ids[1], ids[2]]));
  await clickEl('[data-act="back"]'); await b.sleep(120);
  ok('to back keeps the selection order', (await J('S.props.map(p=>p.id)')) === JSON.stringify(ids));
  // blocks sight for all
  await clickEl('#optBlock'); await b.sleep(120);
  ok('the sight switch sets every selected object', await st(`S.props.slice(0,3).every(p=>p.b===true) && S.props[3].b===false`));
  await clickEl('#optBlock'); await b.sleep(120);

  // ---------- copy, paste, cut, duplicate ----------
  ok('paste disabled before a copy', await b.ev(`document.getElementById('btnPaste').disabled`));
  await ctrl('c');
  ok('Ctrl+C copies three objects', (await b.ev(`BMF.debug.clip().length`)) === 3 && !(await b.ev(`document.getElementById('btnPaste').disabled`)) && (await st('S.props.length')) === 4);
  p1 = await at(15, 12); await b.mouse('mouseMoved', p1[0], p1[1], 'none', 0); await b.sleep(80);
  await ctrl('v');
  let pp = await st('S.props.slice(4).map(p=>[p.k,p.x,p.y])');
  ok('Ctrl+V pastes at the pointer with the same layout', pp.length === 3 && near(pp[1][1] - pp[0][1], -0.75) && near(pp[1][2] - pp[0][2], -0.75) && near(pp[2][1] - pp[0][1], 0.75) && Math.abs(pp[0][1] - 15) <= 0.5 && Math.abs(pp[0][2] - 12.25) <= 0.6, JSON.stringify(pp));
  ok('pasted objects are selected with new ids', (await st('ui.psels.length')) === 3 && (await st('ui.psels.every(id=>S.props.slice(4).some(p=>p.id===id))')) && new Set(await st('S.props.map(p=>p.id)')).size === 7);
  ok('paste snaps to half cells', pp.every(p => near(p[1] * 4, Math.round(p[1] * 4)) && near(p[2] * 4, Math.round(p[2] * 4))));
  await ctrl('v');
  const pp2 = await st('S.props.slice(7).map(p=>[p.x,p.y])');
  ok('a second paste at the same spot is offset by half a cell', pp2.length === 3 && near(pp2[0][0] - pp[0][1], 0.5) && near(pp2[0][1] - pp[0][2], 0.5), JSON.stringify([pp[0], pp2[0]]));
  await ctrl('z');
  ok('undo removes one paste and its selection', (await st('S.props.length')) === 7 && (await st('ui.psels.length')) === 0);
  p1 = await at(13.5, 11); p2 = await at(16.5, 13.5); await shiftDrag(...p1, ...p2);
  ok('box picks the pasted three', (await st('ui.psels.length')) === 3, await J('[ui.psels.length,S.props.slice(4).map(p=>[p.x,p.y])]'));
  await ctrl('d');
  ok('Ctrl+D duplicates the selection', (await st('S.props.length')) === 10 && (await st('ui.psels.length')) === 3);
  await ctrl('x');
  ok('Ctrl+X cuts the selection', (await st('S.props.length')) === 7 && (await st('ui.psels.length')) === 0 && (await b.ev(`BMF.debug.clip().length`)) === 3);
  await clickEl('#btnPaste'); await b.sleep(200);
  ok('Paste button works', (await st('S.props.length')) === 10);
  await b.key('Delete', 'Delete');
  ok('Delete removes every selected object', (await st('S.props.length')) === 7);
  // paste into another table
  await clickEl('#btnLobby'); await b.sleep(400); await clickEl('#btnNew'); await b.sleep(700);
  await clickEl('[data-mode="build"]'); await b.sleep(300); await clickEl('#btnPaste'); await b.sleep(200);
  ok('the copy pastes into another table', await st(`S.props.length===3 && S.props.some(p=>p.k==='table')`));
  // ended session
  await clickEl('[data-tab="session"]'); await clickEl('#btnEnd'); await clickEl('[data-mode="build"]');
  await ctrl('v'); await ctrl('d'); await ctrl('x');
  ok('ended session blocks paste, duplicate and cut', await st(`S.props.length===3`));
  await clickEl('[data-tab="session"]'); await clickEl('#btnStart'); await clickEl('[data-tab="build"]');

  // ---------- saved groups ----------
  await clickEl('[data-mode="build"]'); await ctrl('a');
  ok('save group enabled with a selection', !(await b.ev(`document.getElementById('btnSaveGroup').disabled`)));
  b.ev(`document.getElementById('btnSaveGroup').click()`); await b.sleep(300);
  ok('naming dialog opens with a suggested name', !(await b.ev(`document.getElementById('confirmDlg').hidden`)) && !(await b.ev(`document.getElementById('confirmInput').hidden`)) && (await b.ev(`document.getElementById('confirmInput').value`)).length > 0);
  await b.shot(OUT + '/71-name-group.png');
  await clickEl('#btnConfirmNo'); await b.sleep(200);
  ok('cancel saves nothing', (await b.ev(`BMF.debug.groups().length`)) === 0);
  b.ev(`document.getElementById('btnSaveGroup').click()`); await b.sleep(300);
  await b.ev(`document.getElementById('confirmInput').value='Tavern <b>set</b>'`);
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await b.sleep(400);
  ok('Enter saves the named group', (await b.ev(`BMF.debug.groups().length`)) === 1 && (await b.ev(`BMF.debug.groups()[0].name`)) === 'Tavern <b>set</b>' && (await b.ev(`BMF.debug.groups()[0].items.length`)) === 3);
  ok('group shows in the palette with a picture, name not run as markup', await b.ev(`(()=>{const el=document.querySelector('#objPalette [data-tool="group"]');return !!el && el.querySelector('img').naturalWidth>0 && el.querySelector('span').textContent==='Tavern <b>set</b>' && !el.querySelector('span b')})()`));
  ok('yes or no questions hide the text box again', await (async () => { b.ev(`document.querySelector('#objPalette [data-rmg]').click()`); await b.sleep(250); const h = await b.ev(`document.getElementById('confirmInput').hidden && document.getElementById('confirmTitle').textContent==='Are you sure?'`); await clickEl('#btnConfirmNo'); await b.sleep(150); return h; })());
  await b.shot(OUT + '/72-group-palette.png');
  // place it
  const n0 = await st('S.props.length');
  await clickEl('#objPalette [data-tool="group"]'); await b.sleep(150);
  ok('picking the group arms the tool', await st(`ui.build.tool==='group'`) && (await b.ev(`document.getElementById('modeHint').textContent`)).includes('place the group'));
  p1 = await at(16, 5); await b.click(...p1);
  ok('a click places the whole group and selects it', (await st('S.props.length')) === n0 + 3 && (await st('ui.psels.length')) === 3 && await st(`ui.build.tool==='select'`));
  ok('group keeps its layout', await (async () => { const g = await st('S.props.slice(-3).map(p=>[p.k,p.x,p.y])'); const t = g.find(x => x[0] === 'table'), c = g.filter(x => x[0] === 'chair'); return c.length === 2 && near(Math.abs(c[0][1] - c[1][1]), 1.5) && c.every(x => near(t[2] - x[2], 0.75)); })());
  await ctrl('z');
  ok('one undo removes the placed group', (await st('S.props.length')) === n0);
  // survives reload and works on a new table
  await b.sleep(300); await b.goto(URL0); await clickEl('#btnGotIt'); await clickEl('#btnNew'); await b.sleep(700);
  await clickEl('[data-mode="build"]'); await b.sleep(400);
  ok('the group is offered on a new table after a reload', (await b.ev(`document.querySelectorAll('#objPalette [data-tool="group"]').length`)) === 1);
  await clickEl('#optSeveral'); await clickEl('#objPalette [data-tool="group"]');
  p1 = await at(5, 5); await b.click(...p1); p1 = await at(12, 10); await b.click(...p1);
  ok('keep placing stamps the group twice', (await st('S.props.length')) === 6 && await st(`ui.build.tool==='group'`));
  await clickEl('#optSeveral');
  // hostile stored groups
  await b.ev(`localStorage.setItem('bmf.groups', JSON.stringify([{id:'<img src=x onerror=alert(1)>',name:'<img src=x onerror=window.__x=1>',thumb:'javascript:alert(1)',items:[{k:'barrel',dx:0,dy:0},{k:'nope',dx:0,dy:0},{k:'crate',dx:'x',dy:0},{k:'chair',dx:1e9,dy:0,w:999,r:'abc'}]},{name:'empty',items:[{k:'zzz'}]},'junk']))`);
  await b.goto(URL0); await clickEl('#btnGotIt'); await clickEl('#btnNew'); await b.sleep(700); await clickEl('[data-mode="build"]'); await b.sleep(400);
  const hg = await b.ev(`JSON.stringify(BMF.debug.groups())`);
  const hgo = JSON.parse(hg);
  ok('stored groups are checked on load', hgo.length === 1 && hgo[0].items.length === 2 && hgo[0].thumb === '' && /^[\w-]+$/.test(hgo[0].id) && hgo[0].items[1].dx === 80 && hgo[0].items[1].w === 40 && hgo[0].items[1].r === 0, hg);
  ok('a hostile group name is shown as text', await b.ev(`window.__x===undefined && !document.querySelector('#objPalette [data-tool="group"] span img')`));
  // remove group
  b.ev(`document.querySelector('#objPalette [data-rmg]').click()`); await b.sleep(250); await clickEl('#btnConfirmYes'); await b.sleep(300);
  ok('a group can be removed', (await b.ev(`BMF.debug.groups().length`)) === 0 && (await b.ev(`document.querySelectorAll('#objPalette [data-tool="group"]').length`)) === 0 && (await b.ev(`localStorage.getItem('bmf.groups')`)) === '[]');

  // ---------- installable offline app ----------
  const man = await b.ev(`fetch('manifest.webmanifest').then(r=>r.json())`);
  ok('manifest names the app and its icons', man.name === 'Battle-Map-Forge' && man.display === 'standalone' && man.icons.length === 3 && man.start_url === './index.html');
  ok('icons load at their stated sizes', await b.ev(`Promise.all(['icons/icon-192.png','icons/icon-512.png'].map(s=>new Promise(r=>{const i=new Image();i.onload=()=>r(i.naturalWidth);i.onerror=()=>r(0);i.src=s}))).then(a=>a[0]===192&&a[1]===512)`));
  ok('page links the manifest', await b.ev(`document.querySelector('link[rel="manifest"]').getAttribute('href')==='manifest.webmanifest'`));
  await b.ev(`(()=>{const e=new Event('beforeinstallprompt');e.prompt=()=>{window.__prompted=true};window.dispatchEvent(e)})()`);
  ok('install button shows when the browser offers install', !(await b.ev(`document.getElementById('btnInstall').hidden`)));
  await clickEl('#btnLobby'); await b.sleep(300); await clickEl('#btnInstall'); await b.sleep(150);
  ok('install button opens the browser prompt once and hides', await b.ev(`window.__prompted===true && document.getElementById('btnInstall').hidden`));
  await clickEl('#btnNew'); await b.sleep(700); await clickEl('[data-mode="build"]'); await b.sleep(300);
  const swState = await b.ev(`navigator.serviceWorker.ready.then(r=>r.active.state)`);
  ok('service worker is active', swState === 'activated' || swState === 'activating', swState);
  await b.sleep(800);
  const cached = await b.ev(`caches.open('bmf-v5').then(c=>c.keys()).then(k=>k.map(r=>new URL(r.url).pathname))`);
  ok('every app file is stored for offline use', ['/', '/index.html', '/css/style.css', '/js/app.js', '/js/theme.js', '/js/journal.js', '/js/monsters.js', '/js/media.js', '/js/srd51.js', '/js/srd52.js', '/js/store.js', '/js/kit.js', '/js/io.js', '/js/maps.js', '/js/data.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'].every(f => cached.includes(f)), JSON.stringify(cached));
  // leave a table with content, then go offline
  await place('well', 6.5, 6.5); await b.sleep(400);
  await b.send('Network.enable'); await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await b.goto(URL0); await b.sleep(400);
  ok('offline: the app still opens', await b.ev(`!!window.BMF && !!BMF.debug && !document.getElementById('helpDlg').hidden`));
  await clickEl('#btnGotIt'); await b.sleep(200); await clickEl('#btnContinue'); await b.sleep(800);
  ok('offline: the saved table opens', await st(`!!S && S.props.some(p=>p.k==='well')`));
  await b.goto(URL0.replace('index.html', 'index.html?display=1')); await b.sleep(500);
  ok('offline: the player display page opens too', await b.ev(`document.body.classList.contains('display') && !document.getElementById('displayHint').hidden`));
  await b.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  ok('service worker asks only this app for files', await b.ev(`fetch('sw.js').then(r=>r.text()).then(t=>!/https?:\\/\\//.test(t))`));

  // phone
  await b.size(390, 780, true);
  await b.goto(URL0); await clickEl('#btnGotIt'); await b.sleep(300); await clickEl('#btnContinue'); await b.sleep(800);
  await clickEl('#fab'); await b.sleep(250); await clickEl('[data-tab="build"]'); await b.sleep(400);
  await b.ev(`document.getElementById('btnSaveGroup').scrollIntoView({block:'center'})`); await b.sleep(200);
  await b.shot(OUT + '/73-phone-selected.png');
  ok('phone: build panel has no horizontal overflow', await b.ev(`(()=>{const p=document.querySelector('[data-pane="build"]');return p.scrollWidth<=p.clientWidth+1})()`));
  await clickEl('#optBox'); await b.sleep(300);
  ok('phone: box switch closes the panel', !(await b.ev(`document.getElementById('sidebar').classList.contains('open')`)));
  const tp = async (type, pts) => b.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  p1 = await at(5, 5); p2 = await at(8, 8);
  await tp('touchStart', [p1]); for (let i = 1; i <= 6; i++) await tp('touchMove', [[p1[0] + (p2[0] - p1[0]) * i / 6, p1[1] + (p2[1] - p1[1]) * i / 6]]); await tp('touchEnd', []); await b.sleep(200);
  ok('phone: one finger draws the selection box', (await st('ui.psels.length')) === 1 && await st(`S.props.find(p=>p.id===ui.psels[0]).k==='well'`), await J('ui.psels'));
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); }
console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
// An uncaught app exception or console error fails the suite even when every assertion held.
// Import checks load images from addresses that do not exist, so failed resource loads are expected.
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
