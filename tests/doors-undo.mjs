import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots');
const b = await launch(9337);
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); };
const st = expr => b.ev('(()=>{const S=BMF.debug.state(),ui=BMF.debug.ui();return ' + expr + '})()');
const at = async (cx, cy) => b.ev(`(()=>{const r=document.getElementById('map').getBoundingClientRect(),v=BMF.debug.view();return [r.left+v.x+${cx}*v.z, r.top+v.y+${cy}*v.z]})()`);
const clickEl = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const J = async e => JSON.stringify(await st(e));
const URL0 = (process.env.BMF_URL || 'http://127.0.0.1:8765/index.html');
const RESET = "(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()";
const hist = () => b.ev(`BMF.debug.history().join()`);
const vis = (x, y) => b.ev(`BMF.debug.visible()[${y}*BMF.debug.state().cols+${x}]`);
const ctrl = async (key, shift = false) => { await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: 'Key' + key.toUpperCase(), modifiers: 2 | (shift ? 8 : 0), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) }); await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: 'Key' + key.toUpperCase(), modifiers: 2 }); await b.sleep(150); };
const drawLine = async (x1, y1, x2, y2) => { const p1 = await at(x1, y1), p2 = await at(x2, y2); await b.drag(...p1, ...p2); };
const imp = async text => { b.ev(`BMF.debug.importText(${JSON.stringify(text)})`); await b.sleep(400); if (!(await b.ev(`document.getElementById('confirmDlg').hidden`))) await clickEl('#btnConfirmYes'); await b.sleep(1000); };

try {
  await b.goto(URL0); await b.ev(RESET); await b.goto(URL0);
  await clickEl('#btnGotIt'); await clickEl('#btnNew'); await b.sleep(700);

  // ---------- doors ----------
  ok('wall bar hidden outside walls mode', await b.ev(`document.getElementById('wallBar').hidden`));
  await clickEl('[data-mode="walls"]');
  ok('walls mode offers Wall and Door', !(await b.ev(`document.getElementById('wallBar').hidden`)) && await st(`ui.wallKind==='wall'`));
  // a room: walls on three sides of x 8..12, y 4..8 and a door in the west wall
  await drawLine(8, 4, 12, 4); await drawLine(12, 4, 12, 8); await drawLine(8, 8, 12, 8);
  await drawLine(8, 4, 8, 5); await drawLine(8, 7, 8, 8);
  await clickEl('[data-kind="door"]');
  await drawLine(8, 5, 8, 7);
  ok('door drawn as a closed door', await st(`S.walls.length===6 && S.walls[5].door===true && S.walls[5].open===false && S.walls.slice(0,5).every(w=>!('door' in w))`), await J('S.walls[5]'));
  ok('log names the door', (await b.ev(`document.getElementById('log').textContent`)).includes('You drew a door'));
  await clickEl('[data-kind="wall"]'); await clickEl('[data-mode="move"]');
  await b.ev(`BMF.debug.addCustomText('[{"name":"Scout","x":4,"y":6,"vision":12},{"name":"Prisoner","x":10,"y":6,"vision":3}]')`);
  await clickEl('[data-tab="session"]'); await clickEl('#fogToggle'); await clickEl('#btnPV');
  let p1 = await at(4.5, 6.5); await b.click(...p1); await b.sleep(200);
  ok('closed door blocks sight into the room', (await vis(10, 6)) === 0 && (await vis(9, 5)) === 0 && (await vis(6, 6)) === 1);
  await b.shot(OUT + '/60-door-closed.png');
  // open it: click the door in move mode
  p1 = await at(8, 6.4); await b.click(...p1); await b.sleep(250);
  ok('a click in Move mode opens the door', await st(`S.walls[5].open===true`));
  ok('clicking the door keeps the token selection out of the way', await st(`S.tokens.length===2`));
  p1 = await at(4.5, 6.5); await b.click(...p1); await b.sleep(200);
  ok('open door lets sight through', (await vis(10, 6)) === 1 && (await vis(9, 6)) === 1 && (await vis(9, 5)) === 1);
  ok('walls beside the open door still block', (await vis(10, 4)) === 0 || (await vis(11, 7)) === 0, [await vis(10, 4), await vis(11, 7)].join());
  await b.shot(OUT + '/61-door-open.png');
  ok('log records opening', (await b.ev(`document.getElementById('log').textContent`)).includes('You opened a door'));
  // dragging across a door pans and does not toggle it
  const v0 = await b.ev('BMF.debug.view().x');
  p1 = await at(8, 6.2); await b.drag(p1[0], p1[1], p1[0] + 40, p1[1] + 10);
  ok('dragging from a door pans without toggling', await st(`S.walls[5].open===true`) && Math.abs((await b.ev('BMF.debug.view().x')) - v0 - 40) < 2);
  await clickEl('#btnFit');
  p1 = await at(8, 6.4); await b.click(...p1); await b.sleep(200);
  ok('a second click closes it', await st(`S.walls[5].open===false`));
  // a plain wall does not toggle
  p1 = await at(10, 4); await b.click(...p1); await b.sleep(150);
  ok('clicking a plain wall changes nothing', await st(`S.walls.every(w=>!w.open)`));
  // ended session: door stays
  await clickEl('#btnEnd'); p1 = await at(8, 6.4); await b.click(...p1); await b.sleep(200);
  ok('ended session blocks door changes', await st(`S.walls[5].open===false`));
  await clickEl('#btnStart');
  // exports
  p1 = await at(8, 6.4); await b.click(...p1); await b.sleep(200); // open for export
  const nat = await b.ev(`JSON.stringify(BMF.debug.native())`);
  ok('native file carries the door and its state', JSON.parse(nat).walls.filter(w => w.door && w.open === true).length === 1 && JSON.parse(nat).walls.filter(w => 'door' in w).length === 1);
  const uv = await b.ev(`JSON.stringify(BMF.io.exportUVTT(BMF.debug.state(),'',50))`);
  const uvo = JSON.parse(uv);
  ok('Universal VTT lists the door as a portal', uvo.portals.length === 1 && uvo.portals[0].closed === false && uvo.line_of_sight.length === 5 && uvo.portals[0].bounds[0].x === 8 && uvo.portals[0].position.y === 6, JSON.stringify(uvo.portals));
  const fo = JSON.parse(await b.ev(`JSON.stringify(BMF.io.exportFoundry(BMF.debug.state()))`));
  ok('Foundry scene marks the door wall', fo.walls.filter(w => w.door === 1 && w.ds === 1).length === 1 && fo.walls.filter(w => w.door === 0).length === 5);
  // imports
  const wallsBefore = await J('S.walls.map(w=>[w.x1,w.y1,w.x2,w.y2,!!w.door,!!w.open])');
  await imp(nat);
  ok('native round trip keeps the door', (await J('S.walls.map(w=>[w.x1,w.y1,w.x2,w.y2,!!w.door,!!w.open])')) === wallsBefore);
  await imp(uv);
  ok('Universal VTT import brings the portal back as an open door', await st(`S.walls.length===6 && S.walls.filter(w=>w.door&&w.open).length===1`), await J('S.walls'));
  ok('import note explains doors', (await b.ev(`document.getElementById('ioMsg').textContent`)).includes('Click a door in Move mode'));
  await imp(JSON.stringify(fo));
  ok('Foundry import brings the door back', await st(`S.walls.length===6 && S.walls.filter(w=>w.door&&w.open).length===1`), await J('S.walls'));
  await imp(JSON.stringify({ width: 1000, height: 1000, grid: 100, walls: [{ c: [0, 0, 500, 0], door: 1, ds: 0 }, { c: [0, 100, 500, 100], door: 2, ds: 2 }], tokens: [] }));
  ok('Foundry closed and locked doors import closed', await st(`S.walls.length===2 && S.walls.every(w=>w.door&&!w.open)`), await J('S.walls'));
  // erase and resize handle doors
  await imp(nat);
  await clickEl('[data-tab="map"]');
  await b.ev(`(()=>{document.getElementById('boardCols').value='24';document.getElementById('boardRows').value='18';document.getElementById('boardAnchor').value='start'})()`); await clickEl('#btnBoardResize'); await b.sleep(400);
  ok('board resize keeps the door flags', await st(`S.walls.filter(w=>w.door&&w.open).length===1 && S.walls.find(w=>w.door).x1===10 && S.walls.filter(w=>'door' in w).length===1`), await J('S.walls'));
  await clickEl('[data-mode="erase"]'); p1 = await at(10, 7); await b.click(...p1); await b.sleep(200);
  ok('erase removes a door', await st(`S.walls.length===5 && !S.walls.some(w=>w.door)`) && (await b.ev(`document.getElementById('log').textContent`)).includes('You erased a door'));

  // ---------- undo for tokens and walls ----------
  await clickEl('#btnLobby'); await b.sleep(400); await clickEl('#btnNew'); await b.sleep(700);
  ok('new table starts with empty history and disabled buttons', (await hist()) === '0,0' && await b.ev(`document.getElementById('btnUndoTop').disabled && document.getElementById('btnRedoTop').disabled`));
  await b.ev(`BMF.debug.addCustomText('Aria | 20\\nBren | 30')`); await b.sleep(200);
  ok('adding tokens is one undo step', (await hist()) === '1,0' && !(await b.ev(`document.getElementById('btnUndoTop').disabled`)));
  const pos0 = await J('S.tokens.map(t=>[t.x,t.y,t.w])');
  const a = await st('[S.tokens[0].x,S.tokens[0].y]');
  p1 = await at(a[0] + 0.5, a[1] + 0.5); let p2 = await at(2.5, 2.5); await b.drag(...p1, ...p2);
  ok('token moved', await st(`S.tokens[0].x===2 && S.tokens[0].y===2`));
  await ctrl('z');
  ok('Ctrl+Z puts the token back', (await J('S.tokens.map(t=>[t.x,t.y,t.w])')) === pos0 && (await hist()) === '1,1');
  await ctrl('y');
  ok('Ctrl+Y moves it again', await st(`S.tokens[0].x===2 && S.tokens[0].y===2`));
  // resize
  p1 = await at(2.95, 2.95); p2 = await at(5.1, 5.1); await b.drag(...p1, ...p2);
  ok('token resized to 3', await st(`S.tokens[0].w===3`));
  await clickEl('#btnUndoTop'); await b.sleep(150);
  ok('undo button restores the size, position kept', await st(`S.tokens[0].w===1 && S.tokens[0].h===1 && S.tokens[0].x===2`));
  await clickEl('#btnRedoTop'); await b.sleep(150);
  ok('redo button resizes again', await st(`S.tokens[0].w===3`));
  await clickEl('#btnUndoTop'); await b.sleep(150);
  // a click on the handle without a resize adds no step
  const h0 = await hist();
  p1 = await at(2.95, 2.95); await b.click(...p1);
  ok('handle click without a resize adds no step', (await hist()) === h0, await hist());
  // walls
  await clickEl('[data-mode="walls"]'); await drawLine(5, 5, 9, 5); await drawLine(9, 5, 9, 9);
  await ctrl('z');
  ok('undo removes the last wall only', await st(`S.walls.length===1 && S.walls[0].x2===9 && S.walls[0].y2===5`));
  await clickEl('[data-mode="erase"]'); p1 = await at(7, 5); await b.click(...p1); await b.sleep(150);
  ok('wall erased', await st(`S.walls.length===0`));
  await ctrl('z');
  ok('undo restores an erased wall', await st(`S.walls.length===1`));
  // delete token, with initiative
  await clickEl('[data-mode="move"]'); await clickEl('[data-tab="init"]'); await clickEl('#btnInitAdd'); await b.sleep(150);
  const cur = await st('S.initCurrent');
  p1 = await at(2.5, 2.5); await b.click(...p1); await b.key('Delete', 'Delete'); await b.sleep(150);
  ok('token deleted and dropped from initiative', await st(`S.tokens.length===1 && S.initCurrent===null`), await J('[S.tokens.length,S.initCurrent]'));
  await ctrl('z');
  ok('undo restores the token and its turn', await st(`S.tokens.length===2`) && (await st('S.initCurrent')) === cur && (await b.ev(`document.querySelectorAll('#initList .init-row').length`)) === 1);
  // restart is undoable
  await clickEl('#btnRestart'); await b.sleep(150); await clickEl('#btnConfirmYes'); await b.sleep(250);
  ok('restart clears tokens and walls', await st(`S.tokens.length===0 && S.walls.length===0`));
  await ctrl('z');
  ok('undo brings the table back after a restart', await st(`S.tokens.length===2 && S.walls.length===1`));
  ok('undo toast shown', (await b.ev(`[...document.querySelectorAll('.toast')].map(t=>t.textContent).join('|')`)).includes('Undone'));
  // a new change drops the redo steps
  await ctrl('y'); await ctrl('z');
  ok('redo available before a new change', (await hist()).split(',')[1] === '1', await hist());
  await b.ev(`BMF.debug.addCustomText('Cole | 5')`); await b.sleep(150);
  ok('a new change clears redo', (await hist()).split(',')[1] === '0' && await b.ev(`document.getElementById('btnRedoTop').disabled`));
  // mixed with build edits in order
  await clickEl('[data-mode="build"]'); await b.sleep(300); await clickEl('#tilePalette [data-key="water"]');
  p1 = await at(15.5, 10.5); await b.click(...p1);
  await clickEl('[data-mode="walls"]'); await drawLine(14, 12, 18, 12);
  await ctrl('z'); ok('undo order: wall first', await st(`S.walls.length===1 && S.tiles['15,10']==='water'`));
  await ctrl('z'); ok('undo order: then the tile', await st(`!('15,10' in S.tiles) && S.tokens.length===3`));
  await ctrl('z'); ok('undo order: then the added token', await st(`S.tokens.length===2`));
  // ended session
  await clickEl('[data-tab="session"]'); await clickEl('#btnEnd');
  const frozen = await J('[S.tokens,S.walls]'); await ctrl('z');
  ok('ended session blocks undo', (await J('[S.tokens,S.walls]')) === frozen);
  await clickEl('#btnStart');
  // undo is saved state: reload keeps the result and starts a fresh history
  await b.sleep(400); await b.goto(URL0); await clickEl('#btnGotIt'); await b.sleep(300); await clickEl('#btnContinue'); await b.sleep(700);
  ok('reload keeps the undone state with empty history', await st(`S.tokens.length===2 && S.walls.length===1`) && (await hist()) === '0,0');

  // ---------- objects that block sight ----------
  await clickEl('#btnRestart'); await b.sleep(150); await clickEl('#btnConfirmYes'); await b.sleep(250);
  await b.ev(`BMF.debug.addCustomText('[{"name":"Eye","x":3,"y":8,"vision":14}]')`);
  await clickEl('[data-mode="build"]'); await b.sleep(300);
  await clickEl('#objPalette [data-key="pillar"]'); p1 = await at(7.5, 8.5); await b.click(...p1);
  ok('a pillar blocks sight when placed', await st(`S.props[0].k==='pillar' && S.props[0].b===true`));
  ok('panel shows the switch on and names it', await b.ev(`document.getElementById('optBlock').checked && !document.getElementById('optBlock').disabled && document.getElementById('propName').textContent.includes('blocks sight')`));
  await clickEl('#objPalette [data-key="table"]'); p1 = await at(8, 12.5); await b.click(...p1);
  ok('a table does not block sight when placed', await st(`S.props[1].k==='table' && S.props[1].b===false`) && !(await b.ev(`document.getElementById('optBlock').checked`)));
  await clickEl('[data-mode="move"]'); await clickEl('[data-tab="session"]');
  if (!(await st('S.fog'))) await clickEl('#fogToggle');
  if (!(await st('ui.pv'))) await clickEl('#btnPV');
  p1 = await at(3.5, 8.5); await b.click(...p1); await b.sleep(200);
  ok('pillar hides the cells behind it', (await vis(9, 8)) === 0 && (await vis(12, 8)) === 0, [await vis(9, 8), await vis(12, 8)].join());
  ok('the pillar cell itself stays visible', (await vis(7, 8)) === 1);
  ok('cells beside the shadow stay visible', (await vis(9, 5)) === 1 && (await vis(9, 11)) === 1 && (await vis(6, 8)) === 1);
  ok('the table hides nothing', (await vis(10, 14)) === 1);
  await b.shot(OUT + '/62-pillar-shadow.png');
  // switch off, then on for the table
  await clickEl('[data-mode="build"]'); await b.sleep(200); await clickEl('#btnToolSelect');
  p1 = await at(7.5, 8.5); await b.click(...p1); await b.sleep(150);
  await clickEl('#optBlock'); await b.sleep(150);
  ok('switch turns blocking off', await st(`S.props[0].b===false`));
  await ctrl('z'); ok('the switch is an undo step', await st(`S.props[0].b===true`));
  await clickEl('#optBlock'); await b.sleep(150);
  await clickEl('[data-mode="move"]'); p1 = await at(3.5, 8.5); await b.click(...p1); await b.sleep(200);
  ok('with blocking off the cells behind are seen', (await vis(9, 8)) === 1 && (await vis(12, 8)) === 1);
  // rotated wide blocker
  await clickEl('[data-mode="build"]'); await b.sleep(200); await clickEl('#btnToolSelect');
  p1 = await at(8, 12.5); await b.click(...p1); await b.sleep(150); await b.key('r', 'KeyR'); await b.key('r', 'KeyR'); await clickEl('#optBlock'); await b.sleep(150);
  ok('table turned 90 degrees and set to block', await st(`S.props[1].r===90 && S.props[1].b===true`));
  await clickEl('[data-mode="move"]'); p1 = await at(3.5, 8.5); await b.click(...p1); await b.sleep(200);
  ok('a turned blocker shadows along its new shape', (await vis(12, 16)) === 0 && (await vis(10, 14)) === 0 && (await vis(8, 16)) === 1, [await vis(11, 16), await vis(12, 16), await vis(10, 14)].join());
  // persistence and files
  const props = await J('S.props');
  const nat2 = await b.ev(`JSON.stringify(BMF.debug.native())`);
  ok('native file carries the blocking flag', JSON.parse(nat2).props.some(p => p.b === true) && JSON.parse(nat2).props.some(p => p.b === false));
  await imp(nat2);
  ok('round trip keeps blocking flags', (await J('S.props')) === props);
  await imp(nat2.replace(/"b":(true|false),?/g, '').replace(/,}/g, '}'));
  ok('a file without the flag loads as not blocking', await st(`S.props.length===2 && S.props.every(p=>p.b===false)`), await J('S.props'));

  // phone: undo buttons and toolbar fit
  await b.size(390, 780, true);
  await b.goto(URL0); await clickEl('#btnGotIt'); await b.sleep(300); await clickEl('#btnContinue'); await b.sleep(800);
  await clickEl('[data-mode="walls"]'); await b.sleep(200);
  ok('phone: toolbar with undo and wall bar fits', await b.ev(`document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('.toolbar > *')].every(s=>s.getBoundingClientRect().right<=innerWidth+1)`));
  await b.shot(OUT + '/63-phone-walls.png');
  const tp = async (type, pts) => b.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  await clickEl('[data-kind="door"]');
  p1 = await at(4, 3); p2 = await at(4, 5);
  await tp('touchStart', [p1]); for (let i = 1; i <= 6; i++) await tp('touchMove', [[p1[0], p1[1] + (p2[1] - p1[1]) * i / 6]]); await tp('touchEnd', []); await b.sleep(200);
  ok('phone: a finger draws a door', await st(`S.walls.some(w=>w.door && w.x1===4 && w.y2===5)`), await J('S.walls'));
  await clickEl('[data-mode="move"]'); p1 = await at(4, 4);
  await tp('touchStart', [p1]); await tp('touchEnd', []); await b.sleep(250);
  ok('phone: a tap opens the door', await st(`S.walls.find(w=>w.door).open===true`));
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); }
console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
// An uncaught app exception or console error fails the suite even when every assertion held.
// Import checks load images from addresses that do not exist, so failed resource loads are expected.
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
