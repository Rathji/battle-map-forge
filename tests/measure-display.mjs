import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots'), PORT = 9336;
const b = await launch(PORT);
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); };
const st = expr => b.ev('(()=>{const S=BMF.debug.state(),ui=BMF.debug.ui();return ' + expr + '})()');
const at = async (cx, cy) => b.ev(`(()=>{const r=document.getElementById('map').getBoundingClientRect(),v=BMF.debug.view();return [r.left+v.x+${cx}*v.z, r.top+v.y+${cy}*v.z]})()`);
const clickEl = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const URL0 = (process.env.BMF_URL || 'http://127.0.0.1:8765/index.html');
const RESET = "(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()";
const M = () => b.ev(`BMF.debug.measure()`);
const cellsOf = m => { const s = new Set(); for (let i = 0; i < m.info.cells.length; i += 2) s.add(m.info.cells[i] + ',' + m.info.cells[i + 1]); return s; };
// second window helper
async function attachDisplay() {
  for (let i = 0; i < 30; i++) {
    const list = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json();
    const t = list.find(x => x.type === 'page' && x.url.includes('display=1'));
    if (t) {
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r));
      let id = 0; const pending = new Map(), errors = [];
      ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
      const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
      await send('Runtime.enable'); await send('Page.enable');
      return { errors, send, async ev(expr) { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('display eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; },
        async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); (await import('node:fs')).writeFileSync(file, Buffer.from(r.data, 'base64')); }, close() { try { ws.close(); } catch (e) {} } };
    }
    await b.sleep(200);
  }
  return null;
}
const gesture = expr => b.send('Runtime.evaluate', { expression: expr, userGesture: true, awaitPromise: true });

try {
  await b.goto(URL0); await b.ev(RESET); await b.goto(URL0);
  await clickEl('#btnGotIt'); await clickEl('#btnDemo'); await b.sleep(900);

  // ---------- measure ----------
  ok('measure bar hidden outside measure mode', await b.ev(`document.getElementById('measureBar').hidden`));
  await clickEl('[data-mode="measure"]');
  ok('measure mode shows the shape bar and hint', !(await b.ev(`document.getElementById('measureBar').hidden`)) && (await b.ev(`document.getElementById('modeHint').textContent`)).includes('5 feet'));
  const tok0 = await st('JSON.stringify(S.tokens)'), v0 = await b.ev('JSON.stringify(BMF.debug.view())');
  let p1 = await at(4.3, 9.6), p2 = await at(10.7, 9.2);
  await b.drag(...p1, ...p2);
  let m = await M();
  ok('ruler runs between cell centres', m && m.shape === 'ruler' && m.x1 === 4.5 && m.y1 === 9.5 && m.x2 === 10.5 && m.y2 === 9.5, JSON.stringify(m));
  ok('ruler reads 30 ft for 6 cells', m.info.label === '30 ft · 6 cells', m.info.label);
  ok('measuring moves no token and does not pan', (await st('JSON.stringify(S.tokens)')) === tok0 && (await b.ev('JSON.stringify(BMF.debug.view())')) === v0);
  p1 = await at(2.5, 2.5); p2 = await at(6.5, 5.5); await b.drag(...p1, ...p2);
  m = await M();
  ok('a diagonal step counts as one cell', m.info.label === '20 ft · 4 cells', m.info.label);
  await b.shot(OUT + '/50-ruler.png');
  ok('clear button enabled with a measurement', !(await b.ev(`document.getElementById('btnMeasureClear').disabled`)));
  // click clears
  p1 = await at(12.5, 12.5); await b.click(...p1);
  ok('a click clears the measurement', (await M()) === null && await b.ev(`document.getElementById('btnMeasureClear').disabled`));
  // circle
  await clickEl('[data-shape="circle"]');
  p1 = await at(10.1, 8.1); p2 = await at(13.9, 8.2); await b.drag(...p1, ...p2);
  m = await M(); let cs = cellsOf(m);
  ok('circle starts on a grid corner with a whole-cell radius', m.x1 === 10 && m.y1 === 8 && m.info.r === 4 && m.info.label === '20 ft radius', JSON.stringify([m.x1, m.y1, m.info.r, m.info.label]));
  ok('circle covers the cells whose centres lie inside', cs.has('9,7') && cs.has('13,8') && cs.has('6,7') && !cs.has('13,11') && !cs.has('14,8') && cs.size === 52, String(cs.size));
  await b.shot(OUT + '/51-circle.png');
  // cone
  await clickEl('[data-shape="cone"]');
  p1 = await at(5, 5); p2 = await at(11, 5); await b.drag(...p1, ...p2);
  m = await M(); cs = cellsOf(m);
  ok('cone: 30 ft long, as wide as its length at the end', m.info.label === '30 ft cone' && Math.abs(m.info.poly[1][1] - 8) < 1e-3 && Math.abs(m.info.poly[2][1] - 2) < 1e-3 && Math.abs(m.info.poly[1][0] - 11) < 1e-3, JSON.stringify(m.info.poly));
  ok('cone covers a widening wedge', cs.has('10,5') && cs.has('10,2') && cs.has('10,7') && !cs.has('6,2') && !cs.has('11,5') && cs.has('5,4') === false, [...cs].join(' '));
  await b.shot(OUT + '/52-cone.png');
  // line
  await clickEl('[data-shape="line"]');
  p1 = await at(3.4, 12.1); p2 = await at(3.5, 4); await b.drag(...p1, ...p2);
  m = await M(); cs = cellsOf(m);
  ok('line starts on a half cell: 40 ft long, one cell wide', m.x1 === 3.5 && m.y1 === 12 && m.info.label === '40 ft line' && cs.size === 8 && cs.has('3,4') && cs.has('3,11') && !cs.has('2,8') && !cs.has('4,8') && !cs.has('3,12'), m.info.label + ' ' + [...cs].join(' '));
  // cube
  await clickEl('[data-shape="cube"]');
  p1 = await at(14, 10); p2 = await at(11.2, 7.8); await b.drag(...p1, ...p2);
  m = await M(); cs = cellsOf(m);
  ok('cube grows toward the drag: 15 ft', m.info.label === '15 ft cube' && cs.size === 9 && cs.has('11,7') && cs.has('13,9') && !cs.has('14,10'), m.info.label + ' ' + [...cs].join(' '));
  await b.shot(OUT + '/53-cube.png');
  // template near the edge only covers board cells
  p1 = await at(21, 16); p2 = await at(25, 20); await b.drag(...p1, ...p2);
  m = await M(); cs = cellsOf(m);
  ok('cells outside the board are not counted', [...cs].every(k => { const [x, y] = k.split(',').map(Number); return x < 22 && y < 17; }) && cs.size === 1, [...cs].join(' '));
  // measurement stays in other modes, Escape clears
  await clickEl('[data-mode="move"]');
  ok('measurement stays when the mode changes', (await M()) !== null);
  await b.key('Escape', 'Escape');
  ok('Escape clears the measurement', (await M()) === null);
  // measuring works on an ended table and is not saved
  await clickEl('[data-tab="session"]'); await clickEl('#btnEnd'); await clickEl('[data-mode="measure"]'); await clickEl('[data-shape="ruler"]');
  p1 = await at(1.5, 1.5); p2 = await at(4.5, 1.5); await b.drag(...p1, ...p2);
  ok('measuring works after the session ended', (await M())?.info.label === '15 ft · 3 cells');
  ok('measurement is not part of the saved table', await st(`!('measure' in S)`) && !JSON.stringify(await b.ev('BMF.debug.native()')).includes('ruler'));
  await clickEl('#btnStart'); await b.key('Escape', 'Escape');

  // ---------- player display ----------
  await clickEl('[data-mode="move"]');
  await b.ev(`BMF.debug.addCustomText('Sneak | 77 | 6')`);
  await clickEl('[data-tab="notes"]');
  await b.ev(`(()=>{document.getElementById('noteInput').value='SECRET the duke is the villain';document.getElementById('noteForm').requestSubmit()})()`);
  await gesture(`document.getElementById('btnDisplay').click()`); await b.sleep(600);
  const d = await attachDisplay();
  ok('display window opens', !!d && await b.ev(`document.getElementById('btnDisplay').getAttribute('aria-pressed')==='true'`));
  await b.sleep(1200);
  const ds = e => d.ev('(()=>{const S=BMF.debug.state(),ui=BMF.debug.ui();return ' + e + '})()');
  ok('display receives the table', await ds(`!!S && S.tokens.length===6 && S.cols===22 && S.map.id==='meadow'`), await d.ev(`JSON.stringify(BMF.debug.state()&&BMF.debug.state().tokens.length)`));
  ok('display hides the DM interface', await d.ev(`['.topbar','.toolbar','.sidebar','.below','.mapctl'].every(s=>getComputedStyle(document.querySelector(s)).display==='none') && document.getElementById('lobby').hidden && document.getElementById('modalBack').hidden`));
  ok('display map fills its window', await d.ev(`(()=>{const r=document.getElementById('mapWrap').getBoundingClientRect();return Math.abs(r.width-innerWidth)<2&&Math.abs(r.height-innerHeight)<2})()`));
  ok('hit points, notes and log are not sent', await ds(`S.tokens.every(t=>t.hp===0) && S.notes.length===0 && S.log.length===0`) && !(await d.ev(`JSON.stringify(BMF.debug.state())`)).includes('SECRET'));
  ok('display is in player view', await ds(`ui.pv===true && ui.sel===null`));
  await d.shot(OUT + '/54-display.png');
  // token move follows
  p1 = await at(4.5, 9.5); p2 = await at(6.5, 12.5); await b.drag(...p1, ...p2); await b.sleep(400);
  ok('a token move reaches the display', await ds(`S.tokens[0].x===6 && S.tokens[0].y===12`));
  // fog follows and hides tokens out of sight
  await clickEl('[data-mode="walls"]');
  p1 = await at(18, 12); p2 = await at(22, 12); await b.drag(...p1, ...p2);
  p1 = await at(18, 12); p2 = await at(18, 17); await b.drag(...p1, ...p2);
  await clickEl('[data-mode="move"]'); await clickEl('[data-tab="session"]'); await clickEl('#fogToggle'); await b.sleep(400);
  ok('fog and walls reach the display', await ds(`S.fog===true && S.walls.length===2`));
  ok('DM window stays out of player view', await st(`ui.pv===false`));
  const fogPix = await d.ev(`(()=>{const c=document.getElementById('map'),v=BMF.debug.view(),x=c.getContext('2d'),dp=c.width/c.getBoundingClientRect().width;const px=(cx,cy)=>[...x.getImageData(Math.round((v.x+cx*v.z)*dp),Math.round((v.y+cy*v.z)*dp),1,1).data];return [px(20.5,14.5),px(10.5,14.5)]})()`);
  ok('display draws fog over unseen cells', fogPix[0][0] + fogPix[0][1] + fogPix[0][2] < fogPix[1][0] + fogPix[1][1] + fogPix[1][2] - 80, JSON.stringify(fogPix));
  await d.shot(OUT + '/55-display-fog.png');
  // measurement follows
  await clickEl('[data-mode="measure"]'); await clickEl('[data-shape="circle"]');
  p1 = await at(10, 12); p2 = await at(13, 12); await b.drag(...p1, ...p2); await b.sleep(300);
  ok('a template reaches the display', await d.ev(`(()=>{const m=BMF.debug.measure();return !!m && m.shape==='circle' && m.info.r===3})()`));
  await d.shot(OUT + '/56-display-template.png');
  await b.key('Escape', 'Escape'); await b.sleep(250);
  ok('clearing the template clears it on the display', (await d.ev(`BMF.debug.measure()`)) === null);
  // map and build changes follow
  await clickEl('[data-mode="move"]'); await clickEl('[data-tab="map"]'); await clickEl('[data-map="caves"]'); await b.sleep(300);
  ok('a map change reaches the display', await ds(`S.map.id==='caves'`));
  await clickEl('[data-mode="build"]'); await b.sleep(300); await clickEl('#objPalette [data-key="cart"]'); p1 = await at(8.5, 13.5); await b.click(...p1); await b.sleep(300);
  ok('a placed object reaches the display', await ds(`S.props.length===1 && S.props[0].k==='cart'`));
  // resize follows and refits
  await clickEl('[data-tab="map"]');
  await b.ev(`(()=>{document.getElementById('boardCols').value='30';document.getElementById('boardRows').value='20'})()`); await clickEl('#btnBoardResize'); await b.sleep(500);
  ok('a board resize reaches the display and refits', await ds(`S.cols===30 && S.rows===20`) && await d.ev(`(()=>{const v=BMF.debug.view();return v.x>=0 && v.x+30*v.z<=innerWidth+1 && v.y+20*v.z<=innerHeight+1})()`));
  // display cannot edit
  const dtok = await ds('JSON.stringify(S.tokens)');
  await d.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 400, y: 400, button: 'left', buttons: 1, clickCount: 1 });
  await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 460, y: 430, button: 'left', buttons: 1 });
  await d.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 460, y: 430, button: 'left', buttons: 0, clickCount: 1 });
  await d.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
  await b.sleep(200);
  ok('display input only pans: no token changes there or here', (await ds('JSON.stringify(S.tokens)')) === dtok && await st(`S.tokens.length===6`));
  ok('display saves nothing of its own', (await b.ev(`BMF.debug.tables().then(t=>t.length)`)) === 1);
  // back to lobby: display waits
  await clickEl('#btnLobby'); await b.sleep(500);
  ok('display waits when the DM returns to the lobby', await d.ev(`BMF.debug.state()===null && !document.getElementById('displayHint').hidden && document.getElementById('displayHint').textContent.includes('Waiting')`));
  await clickEl('#btnContinue'); await b.sleep(900);
  ok('display fills again when a table opens', await ds(`!!S && S.cols===30`));
  // DM reload: the display finds its table again
  await b.goto(URL0); await clickEl('#btnGotIt'); await b.sleep(300); await clickEl('#btnContinue'); await b.sleep(3200);
  ok('a reloaded DM window adopts the open display', await b.ev(`document.getElementById('btnDisplay').getAttribute('aria-pressed')==='true'`) && await ds(`!!S && S.cols===30 && S.props.length===1`));
  // close from the DM window
  await clickEl('#btnDisplay'); await b.sleep(1800);
  const left = (await (await fetch('http://127.0.0.1:' + PORT + '/json')).json()).filter(x => x.type === 'page' && x.url.includes('display=1')).length;
  ok('the button closes the display', left === 0 && await b.ev(`document.getElementById('btnDisplay').getAttribute('aria-pressed')==='false'`), String(left));
  ok('display raised no script errors', d.errors.length === 0, d.errors.join(' | '));
  d.close();

  // phone: five modes fit
  await b.size(390, 780, true);
  await b.goto(URL0); await clickEl('#btnGotIt'); await b.sleep(300); await clickEl('#btnContinue'); await b.sleep(800);
  await clickEl('[data-mode="measure"]'); await b.sleep(200);
  ok('phone: toolbar and shape bar fit', await b.ev(`document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('.toolbar .seg')].every(s=>s.getBoundingClientRect().right<=innerWidth+1)`));
  const tp = async (type, pts) => b.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  p1 = await at(3.5, 3.5); p2 = await at(9.5, 3.5);
  await tp('touchStart', [p1]); for (let i = 1; i <= 6; i++) await tp('touchMove', [[p1[0] + (p2[0] - p1[0]) * i / 6, p1[1]]]); await tp('touchEnd', []); await b.sleep(200);
  ok('phone: one finger measures', (await M())?.info.label === '30 ft · 6 cells', JSON.stringify(await M()));
  await b.shot(OUT + '/57-phone-measure.png');
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); }
console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
// An uncaught app exception or console error fails the suite even when every assertion held.
// Import checks load images from addresses that do not exist, so failed resource loads are expected.
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
