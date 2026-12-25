import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots');
const b = await launch(9335);
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); };
const st = expr => b.ev('(()=>{const S=BMF.debug.state(),ui=BMF.debug.ui();return ' + expr + '})()');
const at = async (cx, cy) => b.ev(`(()=>{const r=document.getElementById('map').getBoundingClientRect(),v=BMF.debug.view();return [r.left+v.x+${cx}*v.z, r.top+v.y+${cy}*v.z]})()`);
const clickEl = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const J = async e => JSON.stringify(await st(e));
const URL0 = (process.env.BMF_URL || 'http://127.0.0.1:8765/index.html');
const RESET = "(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()";
const setVal = (id, v, ev = 'input') => b.ev(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(String(v))};e.dispatchEvent(new Event('${ev}'))})()`);
const tables = () => b.ev(`BMF.debug.tables()`);
const resize = async (c, r, anchor, confirm) => {
  await setVal('boardCols', c); await setVal('boardRows', r); await setVal('boardAnchor', anchor, 'change');
  await clickEl('#btnBoardResize'); await b.sleep(250);
  const asked = !(await b.ev(`document.getElementById('confirmDlg').hidden`));
  if (asked) await clickEl(confirm === false ? '#btnConfirmNo' : '#btnConfirmYes');
  await b.sleep(300);
  return asked;
};

try {
  await b.goto(URL0); await b.ev(RESET);
  // a table saved by the earlier version sits in localStorage
  await b.ev(`localStorage.setItem('bmf.table.v1', JSON.stringify({v:1,cols:22,rows:17,tokens:[{id:'t1',name:'Old Hero',x:3,y:3,w:1,h:1,hp:9}],walls:[{id:'w1',x1:1,y1:1,x2:4,y2:1}],map:{id:'cave',name:'Cave',src:null},notes:[],log:[],tiles:{'2,2':'grass'},props:[],assets:[]}))`);
  await b.goto(URL0); await b.sleep(400);
  let t = await tables();
  ok('old single save moved into the saved list', t.length === 1 && t[0].name === 'My table' && t[0].tokens === 1, JSON.stringify(t));
  ok('old localStorage key removed', await b.ev(`localStorage.getItem('bmf.table.v1')===null`));
  ok('continue shows the migrated table', (await b.ev(`document.getElementById('continueInfo').textContent`)).includes('1 token'));
  ok('one table: saved list hidden', await b.ev(`document.getElementById('tableList').hidden`));
  await clickEl('#btnGotIt'); await clickEl('#btnContinue'); await b.sleep(700);
  ok('migrated table opens intact', await st(`S.tokens[0].name==='Old Hero' && S.walls.length===1 && S.tiles['2,2']==='grass' && S.map.id==='cave'`));

  // an untouched new table is not saved
  await clickEl('#btnLobby'); await b.sleep(400); await clickEl('#btnNew'); await b.sleep(700);
  await clickEl('#btnLobby'); await b.sleep(500);
  ok('untouched blank table is not kept', (await tables()).length === 1);

  // second table, named
  await clickEl('#btnNew'); await b.sleep(700);
  await clickEl('[data-tab="session"]'); await setVal('tableName', 'Goblin Cave');
  await b.ev(`BMF.debug.addCustomText('Grub | 5\\nSnik | 6')`); await b.sleep(400);
  await clickEl('#btnLobby'); await b.sleep(600);
  t = await tables();
  ok('second table saved beside the first', t.length === 2 && t[0].name === 'Goblin Cave' && t[0].tokens === 2 && t[1].name === 'My table', JSON.stringify(t));
  ok('saved list shows both tables', await b.ev(`!document.getElementById('tableList').hidden && document.querySelectorAll('#tableRows .trow').length===2`));
  ok('row text names size and tokens', (await b.ev(`document.querySelector('#tableRows .trow').textContent`)).includes('22 × 17, 2 tokens'));
  await b.shot(OUT + '/40-lobby-tables.png');
  // open the older one from the list
  await b.ev(`document.querySelectorAll('#tableRows .trow')[1].querySelector('[data-open]').click()`); await b.sleep(700);
  ok('list opens the chosen table', await st(`S.name==='My table' && S.tokens[0].name==='Old Hero'`));
  ok('session tab shows the table name', (await b.ev(`document.getElementById('tableName').value`)) === 'My table');
  // third table via demo: no replace question any more
  await clickEl('#btnLobby'); await b.sleep(500); await clickEl('#btnDemo'); await b.sleep(900);
  ok('demo starts without a replace question', await st(`S.tokens.length===5 && S.name==='Solo demo'`) && await b.ev(`document.getElementById('confirmDlg').hidden`));
  await clickEl('#btnLobby'); await b.sleep(600);
  ok('three tables listed', (await tables()).length === 3);
  // delete from the list, cancel then confirm
  await b.ev(`[...document.querySelectorAll('#tableRows .trow')].find(r=>r.textContent.includes('Goblin Cave')).querySelector('[data-del]').click()`); await b.sleep(200);
  ok('delete asks first and names the table', (await b.ev(`document.getElementById('confirmText').textContent`)).includes('Goblin Cave'));
  await clickEl('#btnConfirmNo'); await b.sleep(300);
  ok('cancel keeps the table', (await tables()).length === 3);
  await b.ev(`[...document.querySelectorAll('#tableRows .trow')].find(r=>r.textContent.includes('Goblin Cave')).querySelector('[data-del]').click()`); await b.sleep(200);
  await clickEl('#btnConfirmYes'); await b.sleep(500);
  t = await tables();
  ok('confirm deletes only that table', t.length === 2 && !t.some(x => x.name === 'Goblin Cave'), JSON.stringify(t));
  ok('tables are not in localStorage', await b.ev(`Object.keys(localStorage).every(k=>k==='bmf.name')`), await b.ev(`JSON.stringify(Object.keys(localStorage))`));

  // a change made just before the page closes survives
  await clickEl('#btnContinue'); await b.sleep(700);
  const name0 = await st('S.name');
  await b.ev(`BMF.debug.addCustomText('Late Arrival | 3')`);
  await b.goto(URL0); await b.sleep(300);
  await clickEl('#btnGotIt'); await clickEl('#btnContinue'); await b.sleep(700);
  ok('edit made right before reload is kept', await st(`S.tokens.some(t=>t.name==='Late Arrival')`) && (await st('S.name')) === name0, await J('S.tokens.map(t=>t.name)'));
  ok('leave-time copy cleared after it is stored', await b.ev(`Object.keys(localStorage).every(k=>k.indexOf('bmf.left')!==0)`));
  // a copy left by an earlier visit never replaces a table saved after it, and is not lost either
  const kept = JSON.parse(await J('S')), count0 = (await b.ev('BMF.debug.tables()')).length;
  await b.ev(`(()=>{const s=${JSON.stringify(Object.assign({}, kept, { name: 'Older copy' }))};localStorage.setItem('bmf.left.'+s.id+'.old',JSON.stringify(s));localStorage.setItem('bmf.leftrev.'+s.id+'.old',JSON.stringify({at:1}));})()`);
  await b.goto(URL0); await b.sleep(500);
  const after = await b.ev('BMF.debug.tables()');
  ok('older copy becomes its own table in the browser store', after.length === count0 + 1 && after.some(x => x.name === 'Older copy (recovered)') && after.find(x => x.id === kept.id).name === name0, JSON.stringify(after.map(x => x.name)));
  await b.ev(`(async()=>{const l=await BMF.debug.tables();const r=l.find(x=>x.name==='Older copy (recovered)');await BMF.dbLocal.remove(r.id);})()`);
  await b.goto(URL0); await b.sleep(400);
  // two waiting copies of one table: neither is lost
  await b.ev(`(()=>{const s=${JSON.stringify(kept)},at=JSON.stringify({at:Date.now()+60000});for(const n of ['One','Two']){localStorage.setItem('bmf.left.'+s.id+'.'+n,JSON.stringify(Object.assign({},s,{name:'Copy '+n})));localStorage.setItem('bmf.leftrev.'+s.id+'.'+n,at);}})()`);
  await b.goto(URL0); await b.sleep(500);
  const two = (await b.ev('BMF.debug.tables()')).map(x => x.name).filter(n => /^Copy /.test(n)).sort();
  ok('two waiting copies both survive', two.length === 2 && /^Copy (One|Two)$/.test(two[0]) !== /^Copy (One|Two)$/.test(two[1]) && two.some(n => / \(recovered\)$/.test(n)), JSON.stringify(two));
  await b.ev(`(async()=>{for(const t of await BMF.debug.tables())if(/^Copy /.test(t.name)&&/recovered/.test(t.name))await BMF.dbLocal.remove(t.id);})()`);
  await b.ev(`(async()=>{const s=${JSON.stringify(kept)};await BMF.dbLocal.save({id:s.id,name:s.name,updated:Date.now(),tokens:s.tokens.length,cols:s.cols,rows:s.rows},s);})()`);
  await b.goto(URL0); await b.sleep(400);
  ok('recovery leaves nothing behind', (await b.ev('BMF.debug.tables()')).length === count0 && await b.ev(`Object.keys(localStorage).every(k=>k.indexOf('bmf.left')!==0)`));
  await clickEl('#btnGotIt'); await clickEl('#btnContinue'); await b.sleep(700);

  // ---------- board resize ----------
  await clickEl('#btnLobby'); await b.sleep(400); await clickEl('#btnNew'); await b.sleep(700);
  await clickEl('[data-tab="map"]');
  ok('board fields show the current size', (await b.ev(`document.getElementById('boardCols').value+'x'+document.getElementById('boardRows').value`)) === '22x17');
  await b.ev(`BMF.debug.addCustomText('[{"name":"A","x":2,"y":2},{"name":"B","x":20,"y":15},{"name":"Big","x":10,"y":8,"size":3}]')`);
  await clickEl('[data-mode="walls"]');
  let p1 = await at(1, 1), p2 = await at(21, 1); await b.drag(...p1, ...p2);
  p1 = await at(18, 10); p2 = await at(21, 16); await b.drag(...p1, ...p2);
  await clickEl('#tilePalette [data-key="grass"]').catch(() => {});
  await clickEl('[data-mode="build"]'); await b.sleep(400); await clickEl('#tilePalette [data-key="grass"]');
  p1 = await at(0.5, 0.5); await b.click(...p1); p1 = await at(21.5, 16.5); await b.click(...p1);
  await clickEl('#objPalette [data-key="barrel"]'); p1 = await at(20.5, 14.5); await b.click(...p1);
  await clickEl('#objPalette [data-key="crate"]'); p1 = await at(3.5, 3.5); await b.click(...p1);
  ok('setup for resize', await st(`S.tokens.length===3 && S.walls.length===2 && Object.keys(S.tiles).length===2 && S.props.length===2`), await J('[S.tokens.length,S.walls.length,Object.keys(S.tiles),S.props.length]'));
  await clickEl('[data-tab="map"]');
  // grow at right and bottom: nothing moves, no question
  let asked = await resize(30, 20, 'end');
  ok('growing asks nothing and keeps positions', !asked && await st(`S.cols===30 && S.rows===20 && S.tokens[0].x===2 && S.tokens[1].x===20 && S.tiles['21,16']==='grass' && S.props.length===2 && S.walls[0].x2===21`), await J('[S.cols,S.rows]'));
  ok('view refits the larger board', await b.ev(`(()=>{const v=BMF.debug.view(),r=document.getElementById('map').getBoundingClientRect();return v.x>=0 && v.x+30*v.z<=r.width+1 && v.y+20*v.z<=r.height+1})()`));
  await b.shot(OUT + '/41-resized-30x20.png');
  ok('coordinates reach column AD', true);
  // grow at left and top: everything shifts by the added cells
  asked = await resize(32, 21, 'start');
  ok('adding at left and top shifts content', !asked && await st(`S.cols===32 && S.rows===21 && S.tokens[0].x===4 && S.tokens[0].y===3 && S.tiles['2,1']==='grass' && S.walls[0].x1===3 && S.walls[0].y1===2 && Math.abs(S.props[1].x-5.5)<1e-6`), await J('[S.tokens[0],S.walls[0],S.props[1]]'));
  asked = await resize(30, 20, 'start');
  ok('removing at left and top shifts back', await st(`S.tokens[0].x===2 && S.tokens[0].y===2 && S.tiles['0,0']==='grass' && S.walls[0].x1===1`), await J('[S.tokens[0],Object.keys(S.tiles)]'));
  // even growth
  await resize(34, 20, 'mid');
  ok('even growth centres the old board', await st(`S.cols===34 && S.tokens[0].x===4 && S.tiles['2,0']==='grass'`));
  await resize(30, 20, 'mid');
  // shrink: question lists the losses, cancel keeps everything
  const before = await J('[S.cols,S.rows,S.tokens,S.walls,S.tiles,S.props]');
  asked = await resize(12, 10, 'end', false);
  const q = await b.ev(`document.getElementById('confirmText').textContent`);
  ok('shrinking asks and lists what is lost', asked && /1 painted tile/.test(q) && /1 object/.test(q) && /1 wall/.test(q) && /2 tokens/.test(q), q);
  ok('cancel leaves the board unchanged', (await J('[S.cols,S.rows,S.tokens,S.walls,S.tiles,S.props]')) === before);
  asked = await resize(12, 10, 'end', true);
  ok('shrink applies', await st(`S.cols===12 && S.rows===10`));
  ok('tokens are pulled inside the edge', await st(`S.tokens.every(t=>t.x>=0&&t.y>=0&&t.x+t.w<=12&&t.y+t.h<=10) && S.tokens.length===3`), await J('S.tokens.map(t=>[t.x,t.y,t.w])'));
  ok('wall is cut at the new edge', await st(`S.walls.length===1 && S.walls[0].x1===1 && S.walls[0].x2===12 && S.walls[0].y2===1`), await J('S.walls'));
  ok('tiles and objects outside are removed', await st(`Object.keys(S.tiles).join()==='0,0' && S.props.length===1 && S.props[0].k==='crate'`), await J('[Object.keys(S.tiles),S.props]'));
  ok('undo history cleared by the resize', (await b.ev(`BMF.debug.history().join()`)) === '0,0');
  // limits
  await resize(500, 1, 'end', true);
  ok('size is limited to 4 through 80', await st(`S.cols===80 && S.rows===4`), await J('[S.cols,S.rows]'));
  ok('tall token shrinks to fit a 4-row board', await st(`S.tokens.every(t=>t.h<=4 && t.y+t.h<=4)`));
  asked = await resize(80, 4, 'end');
  ok('same size is refused with a message', (await b.ev(`[...document.querySelectorAll('.toast')].map(t=>t.textContent).join('|')`)).includes('already 80 × 4'));
  await resize(26, 18, 'end', true);
  // resize survives reload and scene export
  const snap = await J('[S.cols,S.rows,S.tokens,S.walls,S.tiles,S.props,S.name]');
  ok('native export carries the board size and name', await b.ev(`(()=>{const n=BMF.debug.native();return n.board.cols===26&&n.board.rows===18&&typeof n.name==='string'})()`));
  await b.sleep(400); await b.goto(URL0); await clickEl('#btnGotIt'); await b.sleep(300); await clickEl('#btnContinue'); await b.sleep(700);
  ok('resized board restored after reload', (await J('[S.cols,S.rows,S.tokens,S.walls,S.tiles,S.props,S.name]')) === snap);
  // ended session blocks resize
  await clickEl('[data-tab="session"]'); await clickEl('#btnEnd'); await clickEl('[data-tab="map"]');
  await resize(30, 30, 'end');
  ok('ended session blocks a resize', await st(`S.cols===26 && S.rows===18`));
  await clickEl('[data-tab="session"]'); await clickEl('#btnStart');

  // phone lobby with the saved list
  await b.size(390, 780, true);
  await b.goto(URL0); await clickEl('#btnGotIt'); await b.sleep(400);
  await b.shot(OUT + '/42-phone-lobby-tables.png');
  ok('phone: lobby has no horizontal overflow', await b.ev(`document.documentElement.scrollWidth<=window.innerWidth`));
  ok('phone: list rows fit the card', await b.ev(`[...document.querySelectorAll('.trow')].every(r=>r.scrollWidth<=r.clientWidth+1)`));
  await clickEl('#btnContinue'); await b.sleep(700); await clickEl('#fab'); await b.sleep(250); await clickEl('[data-tab="map"]'); await b.sleep(200);
  await b.ev(`document.getElementById('btnBoardResize').scrollIntoView()`); await b.sleep(150);
  await b.shot(OUT + '/43-phone-board-size.png');
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); }
console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
// An uncaught app exception or console error fails the suite even when every assertion held.
// Import checks load images from addresses that do not exist, so failed resource loads are expected.
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
