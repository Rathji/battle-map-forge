// The dashboard start screen and the session notes journal.
import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots');
const b = await launch(9344);
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); };
const URL0 = (process.env.BMF_URL || 'http://127.0.0.1:8765/index.html');
const RESET = "(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()";
const click = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const hidden = id => b.ev(`document.getElementById('${id}').hidden`);
const text = sel => b.ev(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent`);
const setVal = (id, v) => b.ev(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(String(v))};e.dispatchEvent(new Event('input'))})()`);
const stored = () => b.ev(`JSON.parse(localStorage.getItem('bmf.journal')||'{"entries":[]}').entries`);
const closeHelp = async () => { if (!(await hidden('modalBack'))) { await click('#btnGotIt'); await b.sleep(150); } };

try {
  await b.goto(URL0); await b.ev(RESET); await b.goto(URL0); await b.sleep(300);
  /* ---------- Dashboard ---------- */
  ok('dashboard shows the empty state', (await text('#dashStats')) === 'No saved tables yet.' && (await text('#dashNotes .empty')) === 'No session notes yet.');
  const cols = await b.ev(`getComputedStyle(document.querySelector('.lobby-actions')).gridTemplateColumns.split(' ').length`);
  ok('dashboard has two columns on a wide screen', cols === 2, String(cols));
  await click('#btnDemo'); await b.sleep(900); await closeHelp();
  await click('#btnLobby'); await b.sleep(700);
  ok('dashboard counts the saved table', /^1 saved table\. Last played /.test(await text('#dashStats')), await text('#dashStats'));
  await click('#btnNew'); await b.sleep(700); await click('#btnLobby'); await b.sleep(300);
  if (!(await hidden('confirmDlg'))) { await click('#btnConfirmYes'); await b.sleep(300); }
  await b.ev(`BMF.debug.tables().then(t=>t.length)`);
  await click('#btnDemo'); await b.sleep(900); await click('#btnLobby'); await b.sleep(700);
  const rows = await b.ev(`[...document.querySelectorAll('#tableRows .trow')].map(r=>({img:!!r.querySelector('img.tthumb'),ph:!!r.querySelector('span.tthumb')}))`);
  ok('saved tables are listed with a picture slot each', rows.length >= 2 && rows.every(r => r.img || r.ph), JSON.stringify(rows));
  ok('a table on a built-in map shows that map', rows.some(r => r.img) && /^data:image\/png/.test(await b.ev(`document.querySelector('#tableRows img.tthumb').src`)));
  await b.shot(OUT + '/dashboard.png');

  /* ---------- Session notes ---------- */
  await click('#btnNoteNew'); await b.sleep(200);
  ok('New note opens the editor', !(await hidden('journalBack')) && !(await hidden('jEdit')) && (await hidden('jListView')));
  ok('a new note is named and dated today', (await b.ev(`document.getElementById('jTitle').value`)) === 'Session 1' && /^\d{4}-\d{2}-\d{2}$/.test(await b.ev(`document.getElementById('jDate').value`)));
  await setVal('jTitle', 'The Red Keep falls'); await setVal('jText', 'The party <b>stormed</b> the gate.\nBram owes the ferryman 20 gold.'); await setVal('jDate', '2026-11-03'); await b.sleep(150);
  let e = await stored();
  ok('typing saves the note in this browser', e.length === 1 && e[0].title === 'The Red Keep falls' && e[0].date === '2026-11-03' && /ferryman/.test(e[0].text));
  ok('the editor says where it saved', /Saved in this browser/.test(await text('#jSaved')), await text('#jSaved'));
  ok('the character count follows', /^66 of 16000 characters/.test(await text('#jCount')), await text('#jCount'));
  await click('#jDone'); await b.sleep(150);
  ok('Done closes the dialog', await hidden('journalBack'));
  ok('the dashboard lists the note', (await text('#dashNotes .jrow b')) === 'The Red Keep falls' && /3 Nov 2026|Nov 3, 2026/.test(await text('#dashNotes .jrow span')), await text('#dashNotes .jrow span'));
  ok('note text is shown as text', (await b.ev(`document.querySelectorAll('#dashNotes .jrow b').length`)) === 1 && /<b>stormed<\/b>/.test(await text('#dashNotes .jrow small')));
  ok('the dashboard counts the notes', (await text('#dashNoteCount')) === '1');

  await click('#btnNoteNew'); await b.sleep(150); await setVal('jText', 'Second night.'); await click('#jDone'); await b.sleep(150);
  ok('a second note is numbered', (await b.ev(`BMF.journal.entries().map(n=>n.title).sort().join('|')`)) === 'Session 2|The Red Keep falls');
  ok('newest date comes first', (await text('#dashNotes .jrow b')) === 'Session 2');

  await click('#dashNotes .jrow:nth-child(2)'); await b.sleep(150);
  ok('a note opens from the dashboard', (await b.ev(`document.getElementById('jTitle').value`)) === 'The Red Keep falls');
  await click('#jBack'); await b.sleep(150);
  ok('All notes shows the list', !(await hidden('jListView')) && (await b.ev(`document.querySelectorAll('#jList .jrow').length`)) === 2);
  await click('#jList .jrow'); await b.sleep(150);
  await click('#jDelete'); await b.sleep(100);
  ok('delete asks for a second press', (await text('#jDelete')) === 'Press again to delete' && (await b.ev(`BMF.journal.entries().length`)) === 2);
  await click('#jDelete'); await b.sleep(150);
  ok('second press deletes the note', (await b.ev(`BMF.journal.entries().map(n=>n.title).join()`)) === 'The Red Keep falls' && !(await hidden('jListView')));
  e = await stored();
  ok('a removal marker is kept for other devices', e.length === 2 && e.filter(x => x.deleted).length === 1);
  await b.ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await b.sleep(100);
  ok('Escape closes the dialog', await hidden('journalBack'));

  /* The notes survive a reload and open from a table. */
  await b.goto(URL0); await b.sleep(300);
  ok('notes survive a reload', (await text('#dashNotes .jrow b')) === 'The Red Keep falls' && (await text('#dashNoteCount')) === '1');
  await click('#btnContinue'); await b.sleep(900);
  await click('[data-tab="notes"]'); await b.sleep(100); await click('#btnJournal'); await b.sleep(150);
  ok('session notes open from the Notes tab', !(await hidden('journalBack')) && !(await hidden('jListView')) && (await b.ev(`document.querySelectorAll('#jList .jrow').length`)) === 1);
  const z = await b.ev(`BMF.debug.view().z`);
  await b.ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'+',bubbles:true}))`); await b.sleep(150);
  ok('map shortcuts wait while the notes are open', (await b.ev(`BMF.debug.view().z`)) === z);
  await click('#jList .jrow'); await b.sleep(150); await b.shot(OUT + '/journal-editor.png');
  ok('table notes are a separate notebook', (await b.ev(`BMF.debug.state().notes.length`)) === 0);
  await click('#jDone'); await b.sleep(100);

  /* ---------- Merging two copies ---------- */
  const m = await b.ev(`BMF.journal.merge(
    [{id:'a',title:'old A',date:'2026-01-01',text:'',updated:1},{id:'b',title:'B',date:'2026-01-02',text:'',updated:5},{id:'c',title:'C',date:'2026-01-03',text:'',updated:2}],
    [{id:'a',title:'new A',date:'2026-01-01',text:'',updated:9},{id:'b',deleted:true,updated:3},{id:'c',deleted:true,updated:8},{id:'d',title:'D',date:'2026-01-04',text:'',updated:4}])`);
  const by = Object.fromEntries(m.map(x => [x.id, x]));
  ok('merge keeps the copy changed last', by.a.title === 'new A' && by.d.title === 'D');
  ok('a note edited after its removal elsewhere stays', by.b.title === 'B' && !by.b.deleted);
  ok('a note removed after its last edit stays removed', by.c.deleted === true);
  const c = await b.ev(`BMF.journal.clean([{id:'ok',title:5,date:'soon',text:'x'.repeat(20000),updated:'n'},{id:'bad id!'},null,'x',{id:'ok',title:'twin'},{id:'z',title:'<script>',date:'2026-02-02',text:[],updated:3}])`);
  ok('odd stored notes are repaired or dropped', c.length === 2 && c.find(x => x.id === 'ok').title === '' && c.find(x => x.id === 'ok').text.length === 16000 && /^\d{4}-/.test(c.find(x => x.id === 'ok').date) && c.find(x => x.id === 'z').text === '', JSON.stringify(c).slice(0, 200));
  /* A clock that runs ahead on another device must not let its older copy win later. */
  await b.ev(`localStorage.setItem('bmf.journal', JSON.stringify({entries:[{id:'ahead',title:'Far clock',date:'2026-03-03',text:'old',updated:Date.now()+86400000}]}))`);
  const T0 = await b.ev(`JSON.parse(localStorage.getItem('bmf.journal')).entries[0].updated`);
  await b.goto(URL0); await b.sleep(300);
  await click('#dashNotes .jrow'); await b.sleep(150); await setVal('jText', 'edited here later'); await b.sleep(100);
  const far = await b.ev(`(()=>{const e=BMF.journal.all().find(x=>x.id==='ahead');return [e.updated>Date.now()+86000000, BMF.journal.merge([e],[{id:'ahead',title:'Far clock',date:'2026-03-03',text:'old',updated:${T0}}])[0].text]})()`);
  ok('an edit made after reading a far-ahead copy still counts as newer', far[0] && far[1] === 'edited here later', JSON.stringify(far));
  /* Another tab changes the note that is open and typed in here. */
  await b.ev(`(()=>{const all=BMF.journal.all();const e=all.find(x=>x.id==='ahead');const theirs=[{id:'ahead',title:'Far clock',date:'2026-03-03',text:'changed in another tab',updated:e.updated+50,from:e.updated-5}];window.dispatchEvent(new StorageEvent('storage',{key:'bmf.journal',newValue:JSON.stringify({entries:theirs})}))})()`); await b.sleep(150);
  ok('the editor shows the other tab\'s newer text', (await b.ev(`document.getElementById('jText').value`)) === 'changed in another tab');
  const kept = await b.ev(`BMF.journal.entries().map(n=>n.title+'='+n.text).sort()`);
  ok('the version typed here is kept as a separate note', kept.length === 2 && kept.includes('Far clock (this device)=edited here later') && kept.includes('Far clock=changed in another tab'), JSON.stringify(kept));
  ok('the editor says so', /kept as a separate note/.test(await text('#jSaved')));
  ok('the kept copy is stored in this browser at once', (await stored()).some(n => n.title === 'Far clock (this device)'));
  /* A change that started from the text typed here replaces it with no extra copy. */
  await setVal('jText', 'typed here again'); await b.sleep(100);
  await b.ev(`(()=>{const e=BMF.journal.all().find(x=>x.id==='ahead');window.dispatchEvent(new StorageEvent('storage',{key:'bmf.journal',newValue:JSON.stringify({entries:[{id:'ahead',title:'Far clock',date:'2026-03-03',text:'typed here again, and more there',updated:e.updated+50,from:e.updated}]})}))})()`); await b.sleep(150);
  ok('a change built on the text typed here makes no extra copy', (await b.ev(`BMF.journal.entries().length`)) === 2 && (await b.ev(`document.getElementById('jText').value`)) === 'typed here again, and more there');
  await setVal('jText', 'typed a third time'); await b.sleep(100);
  await b.ev(`(()=>{const e=BMF.journal.all().find(x=>x.id==='ahead');window.dispatchEvent(new StorageEvent('storage',{key:'bmf.journal',newValue:JSON.stringify({entries:[{id:'ahead',deleted:true,updated:e.updated+50,from:e.updated-1}]})}))})()`); await b.sleep(150);
  ok('a note removed elsewhere without seeing the text typed here keeps that text', !(await hidden('jListView')) && /kept as a separate note/.test(await text('#jHint')) && (await b.ev(`BMF.journal.entries().some(n=>n.text==='typed a third time')`)) && !(await b.ev(`BMF.journal.entries().some(n=>n.id==='ahead')`)));
  /* A larger stamp alone is no proof that the other change saw the text typed here. */
  await b.ev(`(()=>{BMF.journal.add();document.getElementById('jText').value='typed and unsent';document.getElementById('jText').dispatchEvent(new Event('input'));const e=BMF.journal.entries().find(n=>n.text==='typed and unsent');window.dispatchEvent(new StorageEvent('storage',{key:'bmf.journal',newValue:JSON.stringify({entries:[{id:e.id,title:e.title,date:e.date,text:'written elsewhere',updated:e.updated+900,from:e.updated+500}]})}))})()`); await b.sleep(150);
  ok('a change that started from another version keeps the text typed here', await b.ev(`BMF.journal.entries().some(n=>n.text==='typed and unsent'&&/this device/.test(n.title))&&BMF.journal.entries().some(n=>n.text==='written elsewhere')`));
  await click('#jDone'); await b.sleep(100);
  await b.ev(`(()=>{BMF.journal.add();document.getElementById('jText').value='x';document.getElementById('jText').dispatchEvent(new Event('input'));const e=BMF.journal.entries().find(n=>n.text==='x');window.__id=e.id;})()`); await b.sleep(100);
  await setVal('jText', 'typed after the merge'); await b.sleep(100);
  ok('typing after the merge edits the open note', (await b.ev(`BMF.journal.entries().find(n=>n.id===window.__id).text`)) === 'typed after the merge');
  await click('#jDone'); await b.sleep(100);
  /* The note limit is said out loud, and nothing is dropped. */
  await b.ev(`localStorage.setItem('bmf.journal', JSON.stringify({entries:Array.from({length:300},(_,i)=>({id:'n'+i,title:'N'+i,date:'2026-01-01',text:'',updated:i+1}))}))`);
  await b.goto(URL0); await b.sleep(300);
  await click('#btnNoteNew'); await b.sleep(200);
  ok('a full journal refuses a new note with a message', (await b.ev(`BMF.journal.entries().length`)) === 300 && /holds 300 notes/.test(await text('#jHint')) && !(await hidden('jListView')));
  await click('#jClose'); await b.sleep(100);
  await b.ev(`localStorage.setItem('bmf.journal', '{broken')`);
  await b.goto(URL0); await b.sleep(300);
  ok('an unreadable journal starts empty', (await text('#dashNotes .empty')) === 'No session notes yet.');

  /* ---------- Phone width ---------- */
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await b.goto(URL0); await b.sleep(400);
  ok('dashboard is one column on a phone', (await b.ev(`getComputedStyle(document.querySelector('.lobby-actions')).gridTemplateColumns.split(' ').length`)) === 1);
  ok('nothing is wider than the phone screen', await b.ev(`document.querySelector('.lobby-card').getBoundingClientRect().width <= 390 && document.documentElement.scrollWidth <= 390`));
  await closeHelp(); await b.shot(OUT + '/dashboard-phone.png');
} catch (e) { fail++; console.log('TEST CRASH ' + e.stack); }
console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
