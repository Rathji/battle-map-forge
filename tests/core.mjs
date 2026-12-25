import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots');
const b = await launch();
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); };
const st = expr => b.ev('(()=>{const S=BMF.debug.state();return ' + expr + '})()');
// screen position of a board point given in cells
const at = async (cx, cy) => b.ev(`(()=>{const r=document.getElementById('map').getBoundingClientRect(),v=BMF.debug.view();return [r.left+v.x+${cx}*v.z, r.top+v.y+${cy}*v.z]})()`);
const clickEl = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const toastText = () => b.ev(`[...document.querySelectorAll('.toast')].map(t=>t.textContent).join(' | ')`);

try {
  await b.goto((process.env.BMF_URL || 'http://127.0.0.1:8765/index.html'));
  await b.ev("(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()");
  await b.goto((process.env.BMF_URL || 'http://127.0.0.1:8765/index.html'));
  ok('help opens on arrival', await b.ev(`!document.getElementById('helpDlg').hidden`));
  ok('continue hidden without save', await b.ev(`document.getElementById('continueRow').hidden`));
  await clickEl('#btnGotIt');
  ok('help closes', await b.ev(`document.getElementById('modalBack').hidden`));
  await b.shot(OUT + '/01-lobby.png');

  await clickEl('#btnDemo'); await b.sleep(900);
  ok('demo has 5 heroes on meadow', await st(`S.tokens.length===5 && S.map.id==='meadow' && S.cols===22 && S.rows===17`));
  await b.shot(OUT + '/02-demo.png');

  // drag Aldric (4,9) to (7,10)
  let p1 = await at(4.5, 9.5), p2 = await at(7.5, 10.5);
  await b.drag(...p1, ...p2);
  ok('drag moves and snaps', await st(`S.tokens[0].x===7 && S.tokens[0].y===10`), JSON.stringify(await st('[S.tokens[0].x,S.tokens[0].y]')));
  // drag off board clamps
  p1 = await at(7.5, 10.5); p2 = await at(30, 30);
  await b.drag(...p1, ...p2);
  ok('drag clamps inside map', await st(`S.tokens[0].x===21 && S.tokens[0].y===16`), JSON.stringify(await st('[S.tokens[0].x,S.tokens[0].y]')));
  p1 = await at(21.5, 16.5); p2 = await at(4.5, 9.5);
  await b.drag(...p1, ...p2);
  // resize via handle: token at 4,9 selected. handle at (5,10)
  p1 = await at(4.95, 9.95); p2 = await at(7.1, 12.1);
  await b.drag(...p1, ...p2);
  ok('resize to 3x3', await st(`S.tokens[0].w===3 && S.tokens[0].h===3`), JSON.stringify(await st('[S.tokens[0].w,S.tokens[0].h,S.tokens[0].x]')));
  p1 = await at(6.95, 11.95); p2 = await at(20, 20);
  await b.drag(...p1, ...p2);
  ok('resize caps at 8', await st(`S.tokens[0].w===8 && S.tokens[0].h===8`), JSON.stringify(await st('[S.tokens[0].w,S.tokens[0].h]')));
  p1 = await at(11.95, 16.95); p2 = await at(5.1, 10.1);
  await b.drag(...p1, ...p2);
  ok('resize back to 1x1', await st(`S.tokens[0].w===1 && S.tokens[0].h===1`));
  // click empty deselects; pan by dragging empty space
  const v0 = await b.ev('({...BMF.debug.view()})');
  p1 = await at(1.5, 1.5);
  await b.drag(p1[0], p1[1], p1[0] + 40, p1[1] + 30);
  const v1 = await b.ev('({...BMF.debug.view()})');
  ok('pan by dragging empty space', Math.abs(v1.x - v0.x - 40) < 2 && Math.abs(v1.y - v0.y - 30) < 2);
  await b.key('f', 'KeyF');
  const v2 = await b.ev('({...BMF.debug.view()})');
  ok('F fits', Math.abs(v2.x - v0.x) < 1);
  await b.key('+', 'Equal');
  ok('+ zooms in', (await b.ev('BMF.debug.view().z')) > v2.z);
  await b.key('f', 'KeyF');
  // wheel zoom
  p1 = await at(11, 8);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p1[0], y: p1[1], deltaX: 0, deltaY: -200 });
  await b.sleep(100);
  ok('wheel zooms', (await b.ev('BMF.debug.view().z')) > v2.z);
  await b.shot(OUT + '/03-zoomed.png');
  await clickEl('#btnFit');
  // right drag pans
  p1 = await at(8.5, 4.5);
  await b.drag(p1[0], p1[1], p1[0] + 25, p1[1], 'right');
  ok('right-drag pans, token unmoved', Math.abs((await b.ev('BMF.debug.view().x')) - v0.x - 25) < 2 && await st(`S.tokens[1].x===8`));
  await clickEl('#btnFit');

  // delete hovered token
  p1 = await at(17.5, 11.5);
  await b.mouse('mouseMoved', p1[0], p1[1], 'none', 0);
  await b.key('Delete');
  ok('Delete removes hovered token', await st(`S.tokens.length===4 && !S.tokens.some(t=>t.name==='Pip')`));

  // walls
  await clickEl('[data-mode="walls"]');
  p1 = await at(10.1, 2.1); p2 = await at(9.9, 15.2);
  await b.drag(...p1, ...p2);
  ok('wall drawn on snapped corners', await st(`S.walls.length===1 && S.walls[0].x1===10 && S.walls[0].y1===2 && S.walls[0].x2===10 && S.walls[0].y2===15`), JSON.stringify(await st('S.walls')));
  await clickEl('[data-mode="erase"]');
  p1 = await at(10.05, 6);
  await b.click(...p1);
  ok('erase removes wall', await st(`S.walls.length===0`));
  await clickEl('[data-mode="walls"]');
  p1 = await at(10, 0); p2 = await at(10, 17);
  await b.drag(...p1, ...p2);
  await clickEl('[data-mode="move"]');
  await b.shot(OUT + '/04-wall.png');

  // fog. tokens: Aldric(4,9) Sylva(8,4) left of wall; Borin(11,8) Ugga(15,5) right.
  await clickEl('#fogToggle');
  ok('fog flag set', await st('S.fog===true'));
  await clickEl('#btnPV'); await b.sleep(300);
  await b.shot(OUT + '/05-fog-party.png');
  p1 = await at(4.5, 9.5);
  await b.click(...p1); await b.sleep(300);
  const vis = await b.ev(`(()=>{const v=BMF.debug.visible(),S=BMF.debug.state();const c=(x,y)=>v[y*S.cols+x];return {own:c(4,9),near:c(6,9),beyondWall:c(12,9),far:c(21,0),left:c(0,9)}})()`);
  ok('fog: selected token sees near cells, wall blocks beyond', vis.own === 1 && vis.near === 1 && vis.beyondWall === 0 && vis.left === 1, JSON.stringify(vis));
  await b.shot(OUT + '/06-fog-single.png');
  // token blocks sight: Sylva at (8,4): from Aldric(4.5,9.5)... place check with dedicated layout below
  p1 = await at(1.5, 15.5); await b.click(...p1);
  await clickEl('#btnPV');
  await clickEl('#fogToggle');

  // initiative
  await clickEl('[data-tab="init"]');
  await clickEl('#btnInitAdd'); await clickEl('#btnInitAdd'); await clickEl('#btnInitAdd');
  ok('3 in tracker, first is current', await st(`S.tokens.filter(t=>t.inInit).length===3 && !!S.initCurrent`));
  await b.ev(`(()=>{const i=document.querySelectorAll('#initList input');[20,10,5].forEach((v,k)=>{const el=document.querySelectorAll('#initList input')[k];});})()`);
  // set rolls deterministically
  await b.ev(`(()=>{const S=BMF.debug.state();const t=S.tokens.filter(t=>t.inInit);t[0].init=5;t[1].init=20;t[2].init=10;})()`);
  await b.ev(`(()=>{const el=document.querySelector('#initList input');el.value=5;el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const names = async () => b.ev(`[...document.querySelectorAll('#initList .nm')].map(e=>e.firstChild.textContent)`);
  const ord = await names();
  const rolls = await b.ev(`[...document.querySelectorAll('#initList input')].map(e=>+e.value)`);
  ok('sorted high first', rolls[0] >= rolls[1] && rolls[1] >= rolls[2], JSON.stringify(rolls));
  await b.ev(`document.querySelectorAll('#initList .init-row')[2].querySelector('.nm').click()`);
  ok('row click jumps turn', (await b.ev(`document.getElementById('nowText').textContent`)) === 'Now: ' + ord[2]);
  await clickEl('#btnNext');
  ok('Next wraps to first', (await b.ev(`document.getElementById('nowText').textContent`)) === 'Now: ' + ord[0], await b.ev(`document.getElementById('nowText').textContent`));
  await clickEl('#initAsc');
  const rolls2 = await b.ev(`[...document.querySelectorAll('#initList input')].map(e=>+e.value)`);
  ok('low-first toggle', rolls2[0] <= rolls2[1] && rolls2[1] <= rolls2[2]);
  await clickEl('#initAsc');
  await b.ev(`document.querySelector('#initList .rm').click()`);
  ok('remove from tracker', await st(`S.tokens.filter(t=>t.inInit).length===2`));
  await b.shot(OUT + '/07-init.png');

  // library + custom import
  await clickEl('[data-tab="import"]');
  await clickEl('.card[data-key="dragon"]');
  ok('library adds dragon 3x3 hp200', await st(`(t=>t&&t.w===3&&t.hp===200)(S.tokens.find(t=>t.name==='Dragon'))`));
  ok('toast confirms', (await toastText()).includes('Dragon placed'));
  ok('no token overlap', await st(`(()=>{const o=new Set();for(const t of S.tokens)for(let y=t.y;y<t.y+t.h;y++)for(let x=t.x;x<t.x+t.w;x++){const k=x+','+y;if(o.has(k))return false;o.add(k);}return true})()`));
  const n0 = await st('S.tokens.length');
  await b.ev(`BMF.debug.addCustomText('Mira the Bold | 32 | 12 | red\\nOld Tom | 9\\nShade | 18 | 16 | #7a4fd0 | https://example.invalid/shade.png')`);
  ok('custom text adds 3', (await st('S.tokens.length')) === n0 + 3 && await st(`(t=>t.hp===9&&t.vision===12&&t.color==='#4a8fe0'&&t.w===1)(S.tokens.find(t=>t.name==='Old Tom'))`));
  ok('custom box cleared', (await b.ev(`document.getElementById('customBox').value`)) === '');
  await b.ev(`BMF.debug.addCustomText('[{"name":"Json Guy","hp":5,"size":2,"colour":"green"}]')`);
  ok('structured list adds', await st(`(t=>t&&t.w===2&&t.h===2&&t.color==='#4caf6a')(S.tokens.find(t=>t.name==='Json Guy'))`));
  const n1 = await st('S.tokens.length');
  await b.ev(`BMF.debug.addCustomText('Bad | abc')`);
  ok('invalid custom gives error, no change', (await st('S.tokens.length')) === n1 && !(await b.ev(`document.getElementById('customErr').hidden`)), await b.ev(`document.getElementById('customErr').textContent`));
  await b.shot(OUT + '/08-import.png');

  // map
  await clickEl('[data-tab="map"]');
  await clickEl('.map-opt[data-map="avernus"]'); await b.sleep(700);
  ok('map switches', await st(`S.map.id==='avernus'`) && await b.ev(`document.querySelector('.map-opt[data-map="avernus"]').classList.contains('on')`));
  await b.shot(OUT + '/09-avernus.png');
  for (const m of ['caves', 'grass', 'dungeon']) { await clickEl(`.map-opt[data-map="${m}"]`); await b.sleep(600); await b.shot(OUT + '/10-' + m + '.png'); }
  // upload
  await b.ev(`(async()=>{const cv=document.createElement('canvas');cv.width=900;cv.height=300;const c=cv.getContext('2d');c.fillStyle='#246';c.fillRect(0,0,900,300);c.fillStyle='#fa0';c.fillRect(300,50,300,200);const blob=await new Promise(r=>cv.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'mine.png',{type:'image/png'}));const i=document.getElementById('fileMap');i.files=dt.files;i.dispatchEvent(new Event('change'));})()`);
  await b.sleep(600);
  ok('upload applies custom map cropped to board ratio', await st(`S.map.id==='custom' && S.map.src.startsWith('data:image/jpeg')`));
  const ratio = await b.ev(`(async()=>{const i=new Image();i.src=BMF.debug.state().map.src;await i.decode();return i.naturalWidth/i.naturalHeight})()`);
  ok('crop ratio 22:17', Math.abs(ratio - 22 / 17) < 0.02, String(ratio));
  await b.shot(OUT + '/11-upload.png');

  // notes + session
  await clickEl('[data-tab="notes"]');
  await b.ev(`(()=>{const i=document.getElementById('noteInput');i.value='Remember the trap';document.getElementById('noteForm').requestSubmit();})()`);
  ok('note saved', await st(`S.notes.length===1 && S.notes[0].text==='Remember the trap'`));
  await clickEl('[data-tab="session"]');
  await b.ev(`(()=>{const i=document.getElementById('nameInput');i.value='Elowen';i.dispatchEvent(new Event('input'));})()`);
  ok('name updates top bar', (await b.ev(`document.getElementById('whoName').textContent`)) === 'Elowen');
  await clickEl('#btnEnd');
  ok('ended: pill + banner', (await b.ev(`document.getElementById('statusPill').textContent`)) === 'Table ended' && !(await b.ev(`document.getElementById('banner').hidden`)));
  const tx = await st('S.tokens[1].x');
  p1 = await at(8.5, 4.5); p2 = await at(9.5, 6.5);
  await b.drag(...p1, ...p2);
  ok('ended blocks move with toast', (await st('S.tokens[1].x')) === tx && (await toastText()).includes('session has ended'));
  await b.shot(OUT + '/12-ended.png');
  await clickEl('#btnStart');
  await b.drag(...p1, ...p2);
  ok('new session reopens editing, table kept', (await st('S.tokens[1].x')) === 9 && await st('S.walls.length===1'));

  // save + reload + continue
  const snap = await b.ev(`JSON.stringify((({log,...r})=>r)(BMF.debug.state()))`);
  await b.goto((process.env.BMF_URL || 'http://127.0.0.1:8765/index.html'));
  ok('continue shown with token count', !(await b.ev(`document.getElementById('continueRow').hidden`)) && (await b.ev(`document.getElementById('continueInfo').textContent`)).includes(String(JSON.parse(snap).tokens.length)), await b.ev(`document.getElementById('continueInfo').textContent`));
  await clickEl('#btnGotIt'); await clickEl('#btnContinue'); await b.sleep(600);
  ok('reload restores identical table incl. uploaded map', (await b.ev(`JSON.stringify((({log,...r})=>r)(BMF.debug.state()))`)) === snap);
  ok('name kept', (await b.ev(`document.getElementById('whoName').textContent`)) === 'Elowen');
  await b.shot(OUT + '/13-continued.png');

  // exports: capture downloads
  await b.ev(`window.__dl=[];const oc=URL.createObjectURL;URL.createObjectURL=b=>{window.__dl.push(b);return oc.call(URL,b)};HTMLAnchorElement.prototype.click=function(){window.__names=(window.__names||[]).concat(this.download)};0`);
  await clickEl('[data-tab="map"]');
  const exp = async fmt => { await b.ev(`document.getElementById('exportFmt').value='${fmt}'`); await clickEl('#btnExport'); await b.sleep(400); return b.ev(`window.__dl[window.__dl.length-1].text()`); };
  const nat = await exp('native');
  const uv = await exp('uvtt');
  const fo = await exp('foundry');
  await clickEl('#btnPng'); await b.sleep(600);
  const png = await b.ev(`(b=>({type:b.type,size:b.size}))(window.__dl[window.__dl.length-1])`);
  ok('png snapshot produced', png.type === 'image/png' && png.size > 20000, JSON.stringify(png));
  ok('filenames', JSON.stringify(await b.ev('window.__names')) === JSON.stringify(['battle-map-forge-scene.json', 'battle-map-forge-scene.uvtt', 'battle-map-forge-scene-foundry.json', 'battle-map-forge-snapshot.png']), JSON.stringify(await b.ev('window.__names')));
  const U = JSON.parse(uv), F = JSON.parse(fo), N = JSON.parse(nat);
  const s0 = JSON.parse(snap);
  ok('uvtt units', U.resolution.map_size.x === 22 && U.resolution.map_size.y === 17 && U.resolution.pixels_per_grid === 70 && U.line_of_sight.length === 1 && U.line_of_sight[0][0].x === 10 && U.line_of_sight[0][1].y === 17 && U.image.length > 1000);
  const ft = F.tokens.find(t => t.name === 'Dragon'), st0 = s0.tokens.find(t => t.name === 'Dragon');
  ok('foundry units', F.width === 2200 && F.height === 1700 && F.grid.size === 100 && F.padding === 0 && F.walls[0].c.join() === '1000,0,1000,1700' && ft.x === st0.x * 100 && ft.y === st0.y * 100 && ft.width === 3 && F.background.src === null, JSON.stringify(F.walls[0]));

  // malformed imports leave table unchanged
  const before = await b.ev(`JSON.stringify((({log,...r})=>r)(BMF.debug.state()))`);
  for (const bad of ['not json at all', '{"hello":1}', '[1,2,3]', '{"format":"battle-map-forge","board":{}}', '{"resolution":{"map_size":{"x":"a"}}}']) {
    await b.ev(`BMF.debug.importText(${JSON.stringify(bad)})`); await b.sleep(150);
    ok('bad file rejected: ' + bad.slice(0, 24), (await b.ev(`JSON.stringify((({log,...r})=>r)(BMF.debug.state()))`)) === before && (await b.ev(`document.getElementById('ioMsg').classList.contains('err')`)) && await b.ev(`document.getElementById('confirmDlg').hidden`), await b.ev(`document.getElementById('ioMsg').textContent`));
  }
  // import asks confirmation; cancel keeps table
  b.ev(`BMF.debug.importText(${JSON.stringify(nat)})`); await b.sleep(300);
  ok('import warns before replacing', !(await b.ev(`document.getElementById('confirmDlg').hidden`)), '');
  await b.shot(OUT + '/14-confirm.png');
  await clickEl('#btnConfirmNo'); await b.sleep(200);
  ok('cancel keeps table', (await b.ev(`JSON.stringify((({log,...r})=>r)(BMF.debug.state()))`)) === before);

  // native round trip into a fresh table
  await clickEl('#btnLobby'); await b.sleep(400); await clickEl('#btnNew'); await b.sleep(700);
  ok('fresh table is blank 22x17', await st(`S.tokens.length===0&&S.cols===22&&S.rows===17&&S.map.id==='dungeon'`));
  await b.ev(`BMF.debug.importText(${JSON.stringify(nat)})`); await b.sleep(900);
  const after = await b.ev(`JSON.stringify((({log,...r})=>r)(BMF.debug.state()))`);
  const norm = s => { const o = JSON.parse(s); delete o.id; o.walls.forEach(w => delete w.id); return JSON.stringify(o); };
  ok('native round trip identical', norm(after) === norm(snap), '\n' + norm(after).slice(0, 600) + '\n' + norm(snap).slice(0, 600));
  await b.goto((process.env.BMF_URL || 'http://127.0.0.1:8765/index.html')); await clickEl('#btnGotIt'); await clickEl('#btnContinue'); await b.sleep(500);
  ok('imported scene saved for Continue', norm(await b.ev(`JSON.stringify((({log,...r})=>r)(BMF.debug.state()))`)) === norm(snap));

  // uvtt import (own export) : tokens, walls, image
  const imp = async (text, confirm = true) => { b.ev(`BMF.debug.importText(${JSON.stringify(text)})`); await b.sleep(400); if (confirm && !(await b.ev(`document.getElementById('confirmDlg').hidden`))) await clickEl('#btnConfirmYes'); await b.sleep(1200); };
  await imp(uv);
  ok('uvtt import: walls, tokens, image', await st(`S.walls.length===1&&S.walls[0].x1===10&&S.tokens.length===${s0.tokens.length}&&S.map.id==='custom'&&S.cols===22`) && await st(`(t=>t.x===${st0.x}&&t.y===${st0.y}&&t.w===3&&t.hp===200)(S.tokens.find(t=>t.name==='Dragon'))`), await b.ev(`document.getElementById('ioMsg').textContent`));
  ok('uvtt import keeps tracker', await st(`S.tokens.filter(t=>t.inInit).length===2 && !!S.initCurrent`));
  // third-party style uvtt: polyline, portal, light, odd size, no image
  await imp(JSON.stringify({ format: 0.2, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 30, y: 12 }, pixels_per_grid: 140 }, line_of_sight: [[{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4.5 }]], portals: [{ position: { x: 3, y: 6 }, bounds: [{ x: 2.5, y: 6 }, { x: 3.5, y: 6 }], closed: true }], lights: [{ position: { x: 1, y: 1 }, range: 5 }], image: '' }));
  ok('third-party uvtt: 30x12, 2 walls + door wall, plain grid', await st(`S.cols===30&&S.rows===12&&S.walls.length===3&&S.map.id==='dungeon'&&S.tokens.length===0`), await b.ev(`document.getElementById('ioMsg').textContent`));
  console.log('   msg: ' + await b.ev(`document.getElementById('ioMsg').textContent`));
  await b.shot(OUT + '/15-uvtt-30x12.png');
  // foundry own export
  await imp(fo);
  ok('foundry import: walls, tokens, hp, vision, plain grid', await st(`S.cols===22&&S.rows===17&&S.walls.length===1&&S.walls[0].x1===10&&S.walls[0].y2===17&&S.tokens.length===${s0.tokens.length}`) && await st(`(t=>t.x===${st0.x}&&t.y===${st0.y}&&t.w===3&&t.hp===200&&t.vision===12&&t.img==='lib:dragon')(S.tokens.find(t=>t.name==='Dragon'))`), await b.ev(`document.getElementById('ioMsg').textContent`));
  // real-world style foundry v9 scene with padding, door, lights, missing image, absurd size
  await imp(JSON.stringify({ name: 'Crypt', width: 3000, height: 2000, grid: 50, gridDistance: 5, padding: 0.25, img: 'worlds/x/crypt.webp', walls: [{ c: [750, 500, 950, 500], door: 0 }, { c: [950, 500, 950, 600], door: 1 }], lights: [{ x: 1, y: 2 }], tokens: [{ name: 'Lich', x: 1000, y: 750, width: 2, height: 2, img: 'x.png', dimSight: 60, actorData: { data: { attributes: { hp: { value: 135 } } } } }] }));
  ok('foundry v9: padding offset, door wall, hp, vision, failed image → plain grid', await st(`S.cols===60&&S.rows===40&&S.walls.length===2&&S.walls[0].x1===0&&S.walls[0].y1===0&&S.walls[0].x2===4&&S.map.id==='dungeon'`) && await st(`(t=>t.x===5&&t.y===5&&t.w===2&&t.hp===135&&t.vision===12)(S.tokens[0])`), JSON.stringify(await st('[S.cols,S.rows,S.walls,S.tokens[0]]')) );
  console.log('   msg: ' + await b.ev(`document.getElementById('ioMsg').textContent`));
  await imp(JSON.stringify({ width: 999999, height: 100, grid: { size: 100 }, walls: [], tokens: [] }));
  ok('absurd size clamped', await st(`S.cols===80&&S.rows===4`), JSON.stringify(await st('[S.cols,S.rows]')));
  await b.shot(OUT + '/16-clamped.png');

  // token sight blocking + perf with many tokens
  await imp(nat);
  await clickEl('[data-tab="session"]'); await clickEl('#btnClear'); await b.sleep(150); await clickEl('#btnConfirmYes'); await b.sleep(200);
  ok('clear map removes tokens and walls', await st('S.tokens.length===0&&S.walls.length===0&&S.initCurrent===null'));
  await b.ev(`BMF.debug.addCustomText('[{"name":"Eye","x":2,"y":8},{"name":"Blocker","x":5,"y":8},{"name":"Other","x":20,"y":2,"vision":1}]')`);
  await clickEl('#fogToggle'); await clickEl('#btnPV');
  p1 = await at(2.5, 8.5); await b.click(...p1); await b.sleep(200);
  const tv = await b.ev(`(()=>{const v=BMF.debug.visible(),S=BMF.debug.state();const c=(x,y)=>v[y*S.cols+x];return {blocker:c(5,8),behind:c(8,8),side:c(8,3),outOfRange:c(16,8)}})()`);
  ok('token blocks sight beyond it; radius limits', tv.blocker === 1 && tv.behind === 0 && tv.side === 1 && tv.outOfRange === 0, JSON.stringify(tv));
  await b.shot(OUT + '/17-fog-token.png');
  await clickEl('#btnPV'); await clickEl('#fogToggle');
  const many = Array.from({ length: 300 }, (_, i) => 'Mob ' + i + ' | ' + (i % 30)).join('\\n');
  await b.ev(`BMF.debug.addCustomText('${many}')`);
  ok('300 tokens added', await st('S.tokens.length===303'));
  const fps = await b.ev(`new Promise(r=>{let n=0;const t0=performance.now();const v=BMF.debug.view();function f(){n++;v.x+=(n%2?1:-1);document.getElementById('btnZoomIn').click();document.getElementById('btnZoomOut').click();if(performance.now()-t0<1000)requestAnimationFrame(f);else r(n)}requestAnimationFrame(f)})`);
  ok('303 tokens render ≥ 30 fps', fps >= 30, 'fps ' + fps);
  console.log('   fps with 303 tokens: ' + fps);
  await b.shot(OUT + '/18-many.png');
  await clickEl('#fogToggle'); await clickEl('#btnPV'); await b.sleep(200);
  const tf = await b.ev(`(()=>{const t=performance.now();BMF.debug.visible();return performance.now()-t})()`);
  console.log('   fog compute ms with 303 tokens: ' + tf.toFixed(1));
  await clickEl('#btnPV'); await clickEl('#fogToggle');

  // full screen + escape
  await clickEl('#btnFull'); await b.sleep(200);
  ok('full screen on', await b.ev(`document.getElementById('mapWrap').classList.contains('full') && !document.getElementById('btnExitFull').hidden`));
  await b.shot(OUT + '/19-full.png');
  await b.key('Escape');
  ok('Escape exits full screen', !(await b.ev(`document.getElementById('mapWrap').classList.contains('full')`)));
  // restart
  await clickEl('#btnRestart'); await b.sleep(150); await clickEl('#btnConfirmYes'); await b.sleep(200);
  ok('restart clears', await st('S.tokens.length===0'));
  // delete save
  await clickEl('#btnLobby'); await b.sleep(500); await clickEl('#btnDeleteSave'); await b.sleep(150); await clickEl('#btnConfirmYes'); await b.sleep(500);
  ok('delete save removes the latest table', (await b.ev(`BMF.debug.tables().then(t=>t.length)`)) === 1);

  // phone
  await b.size(390, 780, true);
  await b.goto((process.env.BMF_URL || 'http://127.0.0.1:8765/index.html'));
  await b.shot(OUT + '/20-phone-help.png');
  await clickEl('#btnGotIt'); await b.shot(OUT + '/21-phone-lobby.png');
  await clickEl('#btnDemo'); await b.sleep(900);
  await b.shot(OUT + '/22-phone-table.png');
  ok('phone: fab visible, sidebar closed', await b.ev(`getComputedStyle(document.getElementById('fab')).display!=='none' && !document.getElementById('sidebar').classList.contains('open')`));
  ok('phone: no horizontal overflow', await b.ev(`document.documentElement.scrollWidth<=window.innerWidth`));
  await clickEl('#fab'); await b.sleep(300);
  await clickEl('[data-tab="import"]'); await b.sleep(200);
  ok('phone: other tab switches, panel stays', await b.ev(`document.getElementById('sidebar').classList.contains('open')`));
  await b.shot(OUT + '/23-phone-panel.png');
  await clickEl('[data-tab="import"]'); await b.sleep(250);
  ok('phone: active tab closes panel', !(await b.ev(`document.getElementById('sidebar').classList.contains('open')`)));
  await clickEl('#fab'); await clickEl('#sideBack');
  ok('phone: backdrop closes panel', !(await b.ev(`document.getElementById('sidebar').classList.contains('open')`)));
  // touch drag + pinch
  const tp = async (type, pts) => b.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  p1 = await at(4.5, 9.5); p2 = await at(6.5, 9.5);
  await tp('touchStart', [p1]); for (let i = 1; i <= 5; i++) await tp('touchMove', [[p1[0] + (p2[0] - p1[0]) * i / 5, p1[1]]]); await tp('touchEnd', []); await b.sleep(150);
  ok('phone: touch drag moves token', await st('S.tokens[0].x===6'), JSON.stringify(await st('S.tokens[0].x')));
  const z0 = await b.ev('BMF.debug.view().z');
  await tp('touchStart', [[150, 300], [240, 300]]); for (let i = 1; i <= 5; i++) await tp('touchMove', [[150 - 12 * i, 300], [240 + 12 * i, 300]]); await tp('touchEnd', []); await b.sleep(150);
  ok('phone: pinch zooms', (await b.ev('BMF.debug.view().z')) > z0 * 1.5, z0 + ' -> ' + await b.ev('BMF.debug.view().z'));
  await b.shot(OUT + '/24-phone-pinch.png');
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); }
console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
// An uncaught app exception or console error fails the suite even when every assertion held.
// Import checks load images from addresses that do not exist, so failed resource loads are expected.
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
