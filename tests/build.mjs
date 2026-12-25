import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots');
const b = await launch(9334);
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); };
const st = expr => b.ev('(()=>{const S=BMF.debug.state(),ui=BMF.debug.ui();return ' + expr + '})()');
const at = async (cx, cy) => b.ev(`(()=>{const r=document.getElementById('map').getBoundingClientRect(),v=BMF.debug.view();return [r.left+v.x+${cx}*v.z, r.top+v.y+${cy}*v.z]})()`);
const clickEl = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const J = async e => JSON.stringify(await st(e));
const URL0 = (process.env.BMF_URL || 'http://127.0.0.1:8765/index.html');

try {
  await b.goto(URL0); await b.ev("(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()"); await b.goto(URL0);
  await clickEl('#btnGotIt'); await clickEl('#btnNew'); await b.sleep(700);
  ok('blank table has empty design', await st(`S.props.length===0 && Object.keys(S.tiles).length===0 && S.assets.length===0`));

  // Build mode opens the Build tab and its palettes
  await clickEl('[data-mode="build"]'); await b.sleep(500);
  ok('build mode shows build tab', await b.ev(`document.querySelector('[data-pane="build"]').classList.contains('on')`));
  const counts = await b.ev(`[document.querySelectorAll('#tilePalette .pal-item').length, document.querySelectorAll('#objPalette .pal-item').length]`);
  ok('palettes list 13 tiles and 40+ objects', counts[0] === 13 && counts[1] >= 40, JSON.stringify(counts));
  ok('every palette picture loaded', await b.ev(`[...document.querySelectorAll('.pal-item img')].every(i=>i.complete && i.naturalWidth>0)`));

  // paint grass by dragging
  await clickEl('#tilePalette [data-key="grass"]');
  let p1 = await at(2.5, 2.5), p2 = await at(8.5, 2.5);
  await b.drag(...p1, ...p2);
  ok('drag paints a row of tiles', await st(`[2,3,4,5,6,7,8].every(x=>S.tiles[x+',2']==='grass') && Object.keys(S.tiles).length===7`), await J('Object.keys(S.tiles)'));
  ok('view did not pan while painting', Math.abs((await at(0, 0))[0] - (p1[0] - 2.5 * await b.ev('BMF.debug.view().z'))) < 1);
  // brush 3
  await b.ev(`(()=>{const s=document.getElementById('brushSize');s.value='3';s.dispatchEvent(new Event('change'))})()`);
  await clickEl('#tilePalette [data-key="road"]');
  p1 = await at(5.5, 8.5); await b.click(...p1);
  ok('3x3 brush paints 9 cells', await st(`Object.keys(S.tiles).filter(k=>S.tiles[k]==='road').length===9 && S.tiles['4,7']==='road' && S.tiles['6,9']==='road'`));
  // erase tool
  await b.ev(`(()=>{const s=document.getElementById('brushSize');s.value='1';s.dispatchEvent(new Event('change'))})()`);
  await clickEl('#btnToolErase');
  p1 = await at(2.5, 2.5); p2 = await at(4.5, 2.5); await b.drag(...p1, ...p2);
  ok('erase removes tiles', await st(`!('2,2' in S.tiles) && !('4,2' in S.tiles) && S.tiles['5,2']==='grass'`));
  // undo / redo
  ok('undo enabled', await b.ev(`!document.getElementById('btnUndo').disabled`));
  await clickEl('#btnUndo'); await b.sleep(100);
  ok('undo restores erased tiles', await st(`S.tiles['2,2']==='grass'`));
  await clickEl('#btnRedo'); await b.sleep(100);
  ok('redo erases again', await st(`!('2,2' in S.tiles)`));
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', modifiers: 2, windowsVirtualKeyCode: 90 });
  await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', modifiers: 2 }); await b.sleep(100);
  ok('Ctrl+Z undoes', await st(`S.tiles['2,2']==='grass'`));

  // place a table, then food on it
  await clickEl('#objPalette [data-key="table"]');
  p1 = await at(12.2, 5.3); await b.click(...p1); await b.sleep(250);
  ok('table placed, snapped to cells, selected', await st(`S.props.length===1 && S.props[0].k==='table' && S.props[0].x===12 && S.props[0].y===5.5 && ui.psel===S.props[0].id && ui.build.tool==='select'`), await J('S.props'));
  await clickEl('#objPalette [data-key="roast"]');
  p1 = await at(11.8, 5.4); await b.click(...p1); await b.sleep(200);
  ok('food placed on top of the table', await st(`S.props.length===2 && S.props[1].k==='roast' && Math.abs(S.props[1].x-11.75)<1e-9 && Math.abs(S.props[1].y-5.25)<1e-9 && S.props[1].w===0.5`), await J('S.props[1]'));
  // cart on the road
  await clickEl('#objPalette [data-key="cart"]');
  p1 = await at(5.4, 8.9); await b.click(...p1); await b.sleep(200);
  ok('cart placed on the road', await st(`S.props[2].k==='cart' && S.props[2].x===5.5 && S.props[2].y===9 && S.props[2].w===1 && S.props[2].h===2`), await J('S.props[2]'));
  await b.sleep(400);
  await b.shot(OUT + '/30-build.png');

  // select tool: click picks the top object, drag moves it
  p1 = await at(11.75, 5.25); p2 = await at(12.75, 5.25);
  await b.drag(...p1, ...p2);
  ok('drag moves the food only', await st(`Math.abs(S.props[1].x-12.75)<1e-9 && S.props[0].x===12 && ui.psel===S.props[1].id`), await J('[S.props[0].x,S.props[1].x]'));
  // rotate with R, flip, order
  p1 = await at(5.5, 9); await b.click(...p1);
  ok('click selects the cart', await st(`ui.psel===S.props[2].id`));
  await b.key('r', 'KeyR'); await b.key('r', 'KeyR');
  ok('R twice turns 90 degrees', await st(`S.props[2].r===90`));
  await clickEl('[data-act="flip"]');
  ok('flip toggles', await st(`S.props[2].fx===true`));
  await clickEl('[data-act="back"]');
  ok('send to back reorders', await st(`S.props[0].k==='cart'`));
  await clickEl('[data-act="front"]');
  ok('bring to front reorders', await st(`S.props[2].k==='cart'`));
  // resize: cart is turned 90, so its handle sits at local (+w/2,+h/2) -> world (x - h/2, y + w/2) = (4.5, 9.5)
  p1 = await at(4.5, 9.5); p2 = await at(4.5, 10.5);
  await b.drag(...p1, ...p2);
  ok('corner handle resizes and keeps proportions', await st(`S.props[2].w===2 && S.props[2].h===4`), await J('S.props[2]'));
  await clickEl('#btnUndo'); await b.sleep(100);
  ok('undo reverts the resize', await st(`S.props[2].w===1 && S.props[2].h===2`));
  // duplicate and delete
  await clickEl('[data-act="dup"]');
  ok('duplicate adds a copy', await st(`S.props.length===4 && S.props[3].k==='cart' && S.props[3].x===6`));
  await b.key('Delete');
  ok('Delete removes the selected object', await st(`S.props.length===3 && ui.psel===null`));
  // tokens are untouched in build mode
  await clickEl('[data-tab="import"]'); await clickEl('#library .card'); await b.sleep(200);
  await clickEl('[data-mode="build"]'); await b.sleep(150);
  const t0 = await J('[S.tokens[0].x,S.tokens[0].y]');
  const tp0 = await st('[S.tokens[0].x+0.5,S.tokens[0].y+0.5]');
  p1 = await at(tp0[0], tp0[1]); await b.drag(p1[0], p1[1], p1[0] + 5, p1[1] + 5); await b.key('Delete');
  ok('build mode leaves tokens alone', await st('S.tokens.length===1') && t0 === await J('[S.tokens[0].x,S.tokens[0].y]'));
  await clickEl('[data-mode="move"]');
  p1 = await at(12, 5.5); await b.drag(p1[0], p1[1], p1[0] + 60, p1[1]);
  ok('move mode leaves objects alone', await st(`S.props[0].x===12`));
  await clickEl('#btnFit');

  // keep placing
  await clickEl('#optSeveral');
  await clickEl('#objPalette [data-key="tree"]');
  for (const c of [[16, 3], [18, 12], [3, 13]]) { p1 = await at(...c); await b.click(...p1); }
  ok('keep placing stamps three trees', await st(`S.props.filter(p=>p.k==='tree').length===3 && ui.build.tool==='object'`));
  await clickEl('#optSeveral');

  // imported tile and object images
  await b.ev(`(async()=>{const mk=(w,h,fill,type)=>new Promise(r=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=fill;x.beginPath();x.arc(w/2,h/2,Math.min(w,h)/2,0,7);x.fill();c.toBlob(b=>r(new File([b],fill==='#c33'?'Red moss.png':'Wagon wheel.png',{type})),type)});
    await BMF.debug.importAssets([await mk(300,200,'#c33','image/png')],'tile');
    await BMF.debug.importAssets([await mk(400,200,'#36c','image/png'), new File(['x'],'notes.txt',{type:'text/plain'})],'object');})()`);
  await b.sleep(300);
  ok('two images imported, text file refused', await st(`S.assets.length===2 && S.assets[0].kind==='tile' && S.assets[0].name==='Red moss' && S.assets[1].kind==='object' && S.assets[1].w===1 && S.assets[1].h===0.5`), await J('S.assets.map(a=>[a.kind,a.name,a.w,a.h,a.src.slice(0,30)])'));
  ok('imported items appear in the palettes', await b.ev(`document.querySelectorAll('#tilePalette .pal-item').length===14 && !!document.querySelector('#objPalette .rm')`));
  const aid = await st('S.assets.map(a=>a.id)');
  await clickEl(`#tilePalette [data-key="a:${aid[0]}"]`);
  p1 = await at(15.5, 14.5); p2 = await at(17.5, 14.5); await b.drag(...p1, ...p2);
  ok('imported tile paints', await st(`S.tiles['16,14']==='a:${aid[0]}'`));
  await clickEl(`#objPalette [data-key="a:${aid[1]}"]`);
  p1 = await at(9.5, 12.25); await b.click(...p1);
  ok('imported object places at its own shape', await st(`S.props[S.props.length-1].k==='a:${aid[1]}' && S.props[S.props.length-1].h===0.5`));
  await b.sleep(400);
  await b.shot(OUT + '/31-build-imported.png');

  // fog still works over a built map; pixel check that a tile is drawn
  const px = await b.ev(`(()=>{const c=document.getElementById('map'),v=BMF.debug.view(),d=window.devicePixelRatio||1;const g=c.getContext('2d').getImageData(Math.round((v.x+6.5*v.z)*d),Math.round((v.y+2.5*v.z)*d),1,1).data;return [g[0],g[1],g[2]]})()`);
  ok('grass tile is drawn green on the canvas', px[1] > px[0] && px[1] > px[2], JSON.stringify(px));

  // native export round trip and reload
  const before = await st(`JSON.stringify([S.tiles,S.props,S.assets])`);
  const file = await b.ev(`JSON.stringify(BMF.debug.native())`);
  await b.sleep(400);
  await b.goto(URL0); await clickEl('#btnGotIt');
  ok('continue offered after reload', !(await b.ev(`document.getElementById('continueRow').hidden`)));
  await clickEl('#btnContinue'); await b.sleep(900);
  ok('reload restores tiles, objects and imported images', before === await st(`JSON.stringify([S.tiles,S.props,S.assets])`));
  await b.shot(OUT + '/32-build-reload.png');
  // clear, then import the exported file
  await clickEl('#btnClearProps'); await b.sleep(120); await clickEl('#btnConfirmYes'); await b.sleep(120);
  await clickEl('#btnClearTiles'); await b.sleep(120); await clickEl('#btnConfirmYes'); await b.sleep(120);
  ok('clear buttons empty the design', await st(`S.props.length===0 && Object.keys(S.tiles).length===0`));
  await clickEl('#btnUndo'); await b.sleep(100);
  ok('undo brings the tiles back', await st(`Object.keys(S.tiles).length>0`));
  b.ev(`BMF.debug.importText(${JSON.stringify(file)})`); await b.sleep(300);
  ok('import asks before replacing a designed map', !(await b.ev(`document.getElementById('confirmDlg').hidden`)));
  await clickEl('#btnConfirmYes'); await b.sleep(600);
  ok('native file round-trips the design', before === await st(`JSON.stringify([S.tiles,S.props,S.assets])`));
  ok('history resets after import', JSON.stringify(await b.ev('BMF.debug.history()')) === '[0,0]');

  // hostile design data is dropped
  const evil = { format: 'battle-map-forge', version: 1, board: { cols: 10, rows: 10 }, tokens: [], walls: [],
    tiles: { '1,1': 'grass', '99,1': 'grass', '2,2': 'nope', 'x': 'grass', '3,3': 'a:ghost', '__proto__': 'grass' },
    props: [{ k: 'cart', x: 5, y: 5, w: 999, h: -4, r: 725, id: '"><img src=x onerror=alert(1)>' }, { k: 'evil', x: 1, y: 1 }, { k: 'tree', x: 'a', y: 1 }, null, { k: 'a:bad', x: 1, y: 1 }],
    assets: [{ id: 'bad', kind: 'object', src: 'javascript:alert(1)' }, { id: 'q"q', kind: 'tile', src: 'data:image/png;base64,AAAA' }, { id: 'svg1', kind: 'object', src: 'data:image/svg+xml;base64,AAAA' }] };
  b.ev(`BMF.debug.importText(${JSON.stringify(JSON.stringify(evil))})`); await b.sleep(300);
  await clickEl('#btnConfirmYes'); await b.sleep(600);
  ok('bad design entries are dropped, good ones clamped', await st(`S.cols===10 && JSON.stringify(S.tiles)==='{"1,1":"grass"}' && S.props.length===1 && S.props[0].w===40 && S.props[0].h===0.25 && S.props[0].r===5 && /^[\\w-]+$/.test(S.props[0].id) && S.assets.length===0`), await J('[S.tiles,S.props,S.assets]'));
  await clickEl('[data-mode="build"]'); await b.sleep(300);
  ok('no injected markup in the page', await b.ev(`!document.querySelector('img[src="x"]')`));

  // exports
  await b.ev(`window.__dl=[];const oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download){window.__dl.push(this.download);return}oc.call(this)}`);
  await clickEl('#btnArt'); await b.sleep(500);
  ok('map art PNG downloads', (await b.ev('window.__dl.join()')) === 'battle-map-forge-map.png');
  await b.ev(`document.getElementById('exportFmt').value='foundry'`); await clickEl('#btnExport'); await b.sleep(200);
  ok('Foundry export explains the map art step', (await b.ev(`document.getElementById('ioMsg').textContent`)).includes('Export map art'));
  await b.ev(`document.getElementById('exportFmt').value='uvtt'`); await clickEl('#btnExport'); await b.sleep(300);
  ok('UVTT export no longer warns of a blank background', !(await b.ev(`document.getElementById('ioMsg').textContent`)).includes('blank background'));

  // fill board, performance with a full board and many objects
  await clickEl('[data-tab="build"]'); await clickEl('#tilePalette [data-key="flagstone"]'); await clickEl('#btnFill'); await b.sleep(150);
  if (!(await b.ev(`document.getElementById('confirmDlg').hidden`))) { await clickEl('#btnConfirmYes'); await b.sleep(150); }
  ok('fill covers every cell', await st(`Object.keys(S.tiles).length===S.cols*S.rows`));
  await clickEl('#optSeveral'); await clickEl('#objPalette [data-key="barrel"]');
  await b.ev(`(()=>{const S=BMF.debug.state();for(let i=0;i<400;i++)S.props.push({id:'p'+i,k:['barrel','tree','crate','rock'][i%4],x:Math.random()*10,y:Math.random()*10,w:1,h:1,r:(i*45)%360,fx:false})})()`);
  await b.sleep(400);
  const fps = await b.ev(`new Promise(r=>{let n=0;const t0=performance.now();function f(){n++;document.getElementById('btnZoomIn').click();document.getElementById('btnZoomOut').click();if(performance.now()-t0<1000)requestAnimationFrame(f);else r(n)}requestAnimationFrame(f)})`);
  ok('401 objects on a full tile board render at 30 fps or more', fps >= 30, 'fps ' + fps);
  console.log('   fps: ' + fps);
  await b.shot(OUT + '/33-build-many.png');

  // ended session blocks building
  await clickEl('#optSeveral');
  await clickEl('[data-tab="session"]'); await clickEl('#btnEnd'); await b.sleep(100);
  const n0 = await st('S.props.length');
  await clickEl('[data-mode="build"]');
  p1 = await at(5.5, 5.5); await b.click(...p1);
  ok('ended session blocks placing', n0 === await st('S.props.length'));
  await clickEl('[data-tab="session"]'); await clickEl('#btnStart');

  // phone
  await b.size(390, 780, true);
  await b.goto(URL0); await clickEl('#btnGotIt'); await clickEl('#btnNew'); await b.sleep(200);
  if (!(await b.ev(`document.getElementById('confirmDlg').hidden`))) { await clickEl('#btnConfirmYes'); }
  await b.sleep(800);
  await clickEl('#fab'); await b.sleep(250); await clickEl('[data-tab="build"]'); await b.sleep(500);
  await b.shot(OUT + '/34-phone-build-panel.png');
  ok('phone: tabs fit the panel', await b.ev(`(()=>{const t=document.querySelector('.tabs');return t.scrollWidth<=t.clientWidth+1})()`));
  await clickEl('#tilePalette [data-key="water"]'); await b.sleep(300);
  ok('phone: picking a tile closes the panel and enters build mode', await st(`ui.mode==='build' && ui.build.key==='water'`) && !(await b.ev(`document.getElementById('sidebar').classList.contains('open')`)));
  const tp = async (type, pts) => b.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  p1 = await at(3.5, 4.5); p2 = await at(9.5, 4.5);
  await tp('touchStart', [p1]); for (let i = 1; i <= 6; i++) await tp('touchMove', [[p1[0] + (p2[0] - p1[0]) * i / 6, p1[1]]]); await tp('touchEnd', []); await b.sleep(200);
  ok('phone: one finger paints', await st(`[3,4,5,6,7,8,9].every(x=>S.tiles[x+',4']==='water')`), await J('Object.keys(S.tiles)'));
  await clickEl('#fab'); await b.sleep(200); await clickEl('#objPalette [data-key="boat"]'); await b.sleep(250);
  p1 = await at(6.5, 4.5);
  await tp('touchStart', [p1]); await tp('touchEnd', []); await b.sleep(250);
  ok('phone: a tap places an object', await st(`S.props.length===1 && S.props[0].k==='boat'`));
  ok('phone: no horizontal overflow', await b.ev(`document.documentElement.scrollWidth<=window.innerWidth`));
  await b.shot(OUT + '/35-phone-build.png');
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); }
console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
// An uncaught app exception or console error fails the suite even when every assertion held.
// Import checks load images from addresses that do not exist, so failed resource loads are expected.
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
