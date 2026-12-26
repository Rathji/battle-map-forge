// Appearance: preset themes, custom colours, heading lettering, the campaign title and the banner image.
import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots');
const b = await launch(9339);
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); };
const URL0 = (process.env.BMF_URL || 'http://127.0.0.1:8765/index.html');
const RESET = "(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()";
const click = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const css = name => b.ev(`getComputedStyle(document.documentElement).getPropertyValue('${name}').trim()`);
const setVal = (id, v, ev = 'input') => b.ev(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(String(v))};e.dispatchEvent(new Event('${ev}'))})()`);
const prefs = () => b.ev(`JSON.parse(localStorage.getItem('bmf.prefs')||'null')`);
/* Puts a generated picture into the banner file input, as a file chosen from the device would arrive. */
const pick = (w, h, type = 'image/png') => b.ev(`(async()=>{const c=document.createElement('canvas');c.width=${w};c.height=${h};const x=c.getContext('2d');x.fillStyle='#226644';x.fillRect(0,0,${w},${h});x.fillStyle='#cc9933';x.fillRect(10,10,${w}/2,${h}/2);
  const blob=await new Promise(r=>c.toBlob(r,'${type}'));const dt=new DataTransfer();dt.items.add(new File([blob],'banner.png',{type:'${type}'}));const i=document.getElementById('thFile');i.files=dt.files;i.dispatchEvent(new Event('change'));})()`);

try {
  await b.goto(URL0); await b.ev(RESET); await b.goto(URL0); await b.sleep(300);
  ok('default look is Arcane', (await css('--gold')) === '#d4af37' && (await css('--bg')) === '#0d0a14');
  ok('start screen shows the app name', (await b.ev(`document.getElementById('lobbyTitle').textContent`)) === 'Battle-Map-Forge');
  ok('appearance dialog starts closed', await b.ev(`document.getElementById('themeBack').hidden`));
  await click('#btnTheme'); await b.sleep(150);
  ok('appearance dialog opens from the start screen', !(await b.ev(`document.getElementById('themeBack').hidden`)));
  ok('eight themes are offered', (await b.ev(`document.getElementById('themeGrid').children.length`)) === 8);
  ok('current theme is marked', (await b.ev(`document.querySelector('.theme-opt.on').dataset.id`)) === 'arcane');

  await click('.theme-opt[data-id="ember"]'); await b.sleep(150);
  ok('picking a theme changes the colours', (await css('--gold')) === '#e2703a' && (await css('--panel')) === '#1f1110');
  ok('colour inputs follow the theme', (await b.ev(`document.getElementById('thAccent').value`)) === '#e2703a');
  ok('theme is kept in this browser', (await prefs()).preset === 'ember');
  const btn = await b.ev(`getComputedStyle(document.getElementById('btnNew')).backgroundImage`);
  ok('gold buttons take the accent colour', /^linear-gradient\(color\(srgb 0\.90\d* 0\.51/.test(btn), btn);

  await click('.theme-opt[data-id="parchment"]'); await b.sleep(150);
  const body = await b.ev(`getComputedStyle(document.querySelector('.lobby-card')).color`);
  ok('light theme uses dark text', body === 'rgb(44, 36, 22)', body);
  ok('light accent text stays readable', (await css('--on-acc')) === '#ffffff');
  await b.shot(OUT + '/theme-parchment.png');

  await setVal('thAccent', '#ff00aa'); await b.sleep(150);
  ok('a custom colour applies', (await css('--gold')) === '#ff00aa');
  ok('a custom colour marks the theme as custom', (await prefs()).preset === 'custom' && !(await b.ev(`!!document.querySelector('.theme-opt.on')`)));
  await setVal('thFont', 'mono', 'change'); await b.sleep(100);
  ok('heading lettering changes', /monospace/.test(await css('--display')));

  await setVal('thTitle', 'Curse of the Red Keep'); await b.sleep(100);
  ok('campaign title shows on the start screen', (await b.ev(`document.getElementById('lobbyTitle').textContent`)) === 'Curse of the Red Keep');
  ok('app name moves to the line below', /^Battle-Map-Forge/.test(await b.ev(`document.getElementById('lobbyTag').textContent`)));
  ok('page markup in a title stays text', await b.ev(`(()=>{BMF.theme.set({title:'<img src=x onerror=window.__x=1>'});return document.getElementById('lobbyTitle').children.length===0&&!window.__x})()`));
  await setVal('thTitle', 'Curse of the Red Keep'); await b.sleep(100);

  await pick(3200, 900); await b.sleep(900);
  let p = await prefs();
  ok('banner image is stored', /^data:image\/jpeg;base64,/.test(p.banner), String(p.banner).slice(0, 40));
  const size = await b.ev(`new Promise(r=>{const i=new Image();i.onload=()=>r([i.naturalWidth,i.naturalHeight]);i.src=BMF.theme.get().banner})`);
  ok('banner is scaled to 1600 wide', size[0] === 1600 && size[1] === 450, JSON.stringify(size));
  ok('start screen shows the banner', await b.ev(`document.getElementById('hero').classList.contains('has-img') && /^url\\("data:image/.test(document.getElementById('hero').style.backgroundImage)`));
  ok('remove button appears', !(await b.ev(`document.getElementById('thDrop').hidden`)));
  await b.shot(OUT + '/theme-banner.png');

  await b.ev(`(()=>{const dt=new DataTransfer();dt.items.add(new File(['not a picture'],'notes.txt',{type:'text/plain'}));const i=document.getElementById('thFile');i.files=dt.files;i.dispatchEvent(new Event('change'));})()`); await b.sleep(500);
  ok('a file that is not an image is refused with a message', /not an image/.test(await b.ev(`document.getElementById('thNote').textContent`)) && /^data:image\/jpeg/.test((await prefs()).banner));

  /* A browser with no room stores neither the new look nor a note to send it later. */
  await b.ev(`(()=>{const real=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='bmf.prefs')throw new DOMException('full','QuotaExceededError');return real.call(this,k,v)};BMF.theme.set({accent:'#00ff88'});Storage.prototype.setItem=real})()`); await b.sleep(100);
  ok('a full browser store shows a message', /no room left/.test(await b.ev(`document.getElementById('thNote').textContent`)));
  ok('a change that was not stored is not queued for a later send', !/accent/.test(String(await b.ev(`localStorage.getItem('bmf.prefs.unsent')`))) && (await prefs()).accent === '#ff00aa');
  await setVal('thAccent', '#ff00aa'); await b.sleep(100);

  await b.ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await b.sleep(100);
  ok('Escape closes the dialog', await b.ev(`document.getElementById('themeBack').hidden`));

  /* The look survives a reload and reaches the table screen. */
  await b.goto(URL0); await b.sleep(300);
  ok('look survives a reload', (await css('--gold')) === '#ff00aa' && (await b.ev(`document.getElementById('lobbyTitle').textContent`)) === 'Curse of the Red Keep' && await b.ev(`document.getElementById('hero').classList.contains('has-img')`));
  await click('#btnDemo'); await b.sleep(900);
  if (!(await b.ev(`document.getElementById('modalBack').hidden`))) { await click('#btnGotIt'); await b.sleep(150); }
  ok('bar above the map shows the title', (await b.ev(`document.getElementById('brand').textContent`)) === 'Curse of the Red Keep');
  ok('bar above the map shows the banner', /url\("data:image/.test(await b.ev(`document.querySelector('.topbar').style.backgroundImage`)));
  await click('[data-tab="session"]'); await b.sleep(100); await click('#btnTheme2'); await b.sleep(150);
  ok('appearance opens from the Session tab', !(await b.ev(`document.getElementById('themeBack').hidden`)));
  const before = await b.ev(`BMF.debug.view().z`);
  await b.ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'+',bubbles:true}))`); await b.sleep(150);
  ok('map shortcuts wait while the dialog is open', (await b.ev(`BMF.debug.view().z`)) === before);
  await click('#thDone'); await b.sleep(100);
  await b.ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'+',bubbles:true}))`); await b.sleep(150);
  ok('the same shortcut works once the dialog is closed', (await b.ev(`BMF.debug.view().z`)) > before);
  await click('#btnTheme2'); await b.sleep(150);
  await b.shot(OUT + '/theme-table.png');

  await click('#thDrop'); await b.sleep(150);
  ok('banner can be removed', (await prefs()).banner === '' && (await b.ev(`document.querySelector('.topbar').style.backgroundImage`)) === '');
  await click('#thReset'); await b.sleep(150);
  p = await prefs();
  ok('reset returns to the default look', p.preset === 'arcane' && p.title === '' && (await css('--gold')) === '#d4af37' && (await b.ev(`document.getElementById('brand').textContent`)) === 'Battle-Map-Forge');
  await click('#thDone'); await b.sleep(100);
  ok('Done closes the dialog', await b.ev(`document.getElementById('themeBack').hidden`));

  /* Stored values are checked before they reach the page. */
  await b.ev(`localStorage.setItem('bmf.prefs', JSON.stringify({ preset: 'nope', accent: 'red; background: url(//x)', bg: '#12345', font: 'comic', title: 5, banner: 'javascript:alert(1)' }))`);
  await b.goto(URL0); await b.sleep(300);
  p = await b.ev(`BMF.theme.get()`);
  await b.ev(`localStorage.setItem('bmf.prefs', JSON.stringify({ accent: ['#aabbcc'], font: 'constructor', bg: '#101010' }))`);
  await b.goto(URL0); await b.sleep(300);
  const odd = await b.ev(`BMF.theme.get()`);
  ok('odd stored types fall back one setting at a time', odd.accent === '#d4af37' && odd.font === 'serif' && odd.bg === '#101010' && /Cinzel/.test(await css('--display')), JSON.stringify(odd));
  ok('bad stored values fall back to the default', p.preset === 'arcane' && p.accent === '#d4af37' && p.bg === '#0d0a14' && p.font === 'serif' && p.title === '' && p.banner === '', JSON.stringify(p));
  await b.ev(`localStorage.setItem('bmf.prefs', '{not json')`);
  await b.goto(URL0); await b.sleep(300);
  ok('unreadable stored look falls back to the default', (await css('--gold')) === '#d4af37');
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); }
console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
