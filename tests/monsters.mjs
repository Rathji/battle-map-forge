// The monster library, the user's own stat blocks and pictures, and the token sheet.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';
const OUT = (process.argv[2] || '.shots');
const b = await launch(9345);
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)))); };
const URL0 = (process.env.BMF_URL || 'http://127.0.0.1:8765/index.html');
const RESET = "(async()=>{localStorage.clear();await new Promise(r=>{const q=indexedDB.deleteDatabase('bmf');q.onsuccess=q.onerror=q.onblocked=()=>r();setTimeout(r,1500)})})()";
const click = sel => b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const hidden = id => b.ev(`document.getElementById('${id}').hidden`);
const text = sel => b.ev(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent`);
const setVal = (id, v, ev = 'input') => b.ev(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(String(v))};e.dispatchEvent(new Event('${ev}'))})()`);
const rows = () => b.ev(`[...document.querySelectorAll('#monList .jrow')].map(r=>r.dataset.key)`);
const closeHelp = async () => { if (!(await hidden('modalBack'))) { await click('#btnGotIt'); await b.sleep(150); } };
const tokens = () => b.ev(`BMF.debug.state().tokens`);
const openRow = async key => { await b.ev(`document.querySelector('#monList .jrow[data-key=${JSON.stringify(key)}]').click()`); await b.sleep(250); };
/* A picture file chosen through the hidden file input, as a browser's file dialog would deliver it. */
const choose = (w, h) => b.ev(`(async()=>{const c=document.createElement('canvas');c.width=${w};c.height=${h};const x=c.getContext('2d');x.fillStyle='#c33';x.fillRect(0,0,${w},${h});x.fillStyle='#39c';x.fillRect(0,0,${w}/2,${h}/2);
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'pic.png',{type:'image/png'}));const f=document.getElementById('monFile');f.files=dt.files;f.dispatchEvent(new Event('change'))})()`);

/* ---------- The shipped lists, read as files ---------- */
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'js');
const srd = {};
for (const [ver, file] of [['5.1', 'srd51.js'], ['5.2', 'srd52.js']]) {
  const src = readFileSync(join(root, file), 'utf8'), w = {};
  new Function('window', src)(w);
  srd[ver] = w.BMF.srd[ver];
  ok('SRD ' + ver + ' file credits its source and licence', /System Reference Document 5\.[12] by Wizards of the Coast LLC/.test(src) && /CC BY 4\.0/.test(src) && src.indexOf('System Reference Document ' + ver) > 0);
  ok('SRD ' + ver + ' holds no leftover markup', !/\[\[|\]\]|@UUID|@Embed|&Reference|&amp;|<\/?[a-z]|undefined|NaN/.test(JSON.stringify(srd[ver])));
  const bad = srd[ver].filter(m => !m.n || !(m.ac > 0) || !(m.hp > 0) || m.abil.length !== 6 || !m.abil.every(v => v >= 1 && v <= 30) || !/^(\d+|1\/[248])$/.test(m.cr) || !m.speed || !m.size);
  ok('every SRD ' + ver + ' monster has a name, armor class, hit points, six abilities and a challenge', bad.length === 0, bad.slice(0, 3).map(m => m.n));
  ok('SRD ' + ver + ' names are unique', new Set(srd[ver].map(m => m.n)).size === srd[ver].length);
}
ok('the two lists have their expected sizes', srd['5.1'].length === 324 && srd['5.2'].length === 330, [srd['5.1'].length, srd['5.2'].length]);
const find = (ver, n) => srd[ver].find(m => m.n === n) || {};
const act = (ver, n, a, sec = 'actions') => ((find(ver, n)[sec] || []).find(x => x.n.indexOf(a) === 0) || {}).t || '';
/* Numbers checked against the published documents. The source data gives only dice and abilities, so these prove the arithmetic. */
ok('5.1 Aboleth: armor class, hit points and saves', find('5.1', 'Aboleth').ac === 17 && find('5.1', 'Aboleth').hp === 135 && find('5.1', 'Aboleth').saves === 'Con +6, Int +8, Wis +6' && find('5.1', 'Aboleth').skills === 'History +12, Perception +10', find('5.1', 'Aboleth'));
ok('5.1 Aboleth tentacle: +9 to hit, 12 (2d6 + 5), DC 14', /^Melee Weapon Attack: \+9 to hit, reach 10 ft\., one creature\. Hit: 12 \(2d6 \+ 5\) bludgeoning damage\./.test(act('5.1', 'Aboleth', 'Tentacle')) && /DC 14 Constitution saving throw/.test(act('5.1', 'Aboleth', 'Tentacle')), act('5.1', 'Aboleth', 'Tentacle'));
ok('5.1 Goblin: armor from leather and shield, +4 to hit', find('5.1', 'Goblin').ac === 15 && find('5.1', 'Goblin').acNote === 'leather armor, shield' && /^Melee Weapon Attack: \+4 to hit, reach 5 ft\., one target\. Hit: 5 \(1d6 \+ 2\) slashing damage\.$/.test(act('5.1', 'Goblin', 'Scimitar')) && /range 80\/320 ft\./.test(act('5.1', 'Goblin', 'Shortbow')), [find('5.1', 'Goblin').acNote, act('5.1', 'Goblin', 'Scimitar')]);
ok('5.1 Adult Red Dragon: bite, breath and recharge', /\+14 to hit, reach 10 ft\., one target\. Hit: 19 \(2d10 \+ 8\) piercing damage plus 7 \(2d6\) fire damage\./.test(act('5.1', 'Adult Red Dragon', 'Bite')) && /DC 21 Dexterity saving throw, taking 63 \(18d6\) fire damage/.test(act('5.1', 'Adult Red Dragon', 'Fire Breath (Recharge 5–6)')), act('5.1', 'Adult Red Dragon', 'Fire Breath'));
ok('5.1 Adult Red Dragon: legendary wing attack DC 22 and its cost', /DC 22 Dexterity saving throw or take 15 \(2d6 \+ 8\) bludgeoning damage/.test(act('5.1', 'Adult Red Dragon', 'Wing Attack (Costs 2 Actions)', 'legendary')) && /can take 3 legendary actions/.test(find('5.1', 'Adult Red Dragon').legIntro), act('5.1', 'Adult Red Dragon', 'Wing Attack', 'legendary'));
ok('5.1 Lich: a spell attack adds no ability to damage', /^Melee Spell Attack: \+12 to hit, reach 5 ft\., one creature\. Hit: 10 \(3d6\) cold damage\./.test(act('5.1', 'Lich', 'Paralyzing Touch')) && /DC 18 Constitution/.test(act('5.1', 'Lich', 'Paralyzing Touch')), act('5.1', 'Lich', 'Paralyzing Touch'));
ok('5.1 Lich: resistances, immunities and the spell list', find('5.1', 'Lich').imm === 'poison; bludgeoning, piercing, and slashing from nonmagical attacks' && find('5.1', 'Lich').res === 'cold, lightning, necrotic' && /spell save DC 20, \+12 to hit with spell attacks/.test(act('5.1', 'Lich', 'Spellcasting', 'traits')), [find('5.1', 'Lich').imm, find('5.1', 'Lich').res]);
ok('5.1 Mage: a thrown dagger keeps its reach of 5 ft', /^Melee or Ranged Weapon Attack: \+5 to hit, reach 5 ft or range 20\/60 ft\., one target\. Hit: 4 \(1d4 \+ 2\) piercing damage\.$/.test(act('5.1', 'Mage', 'Dagger')), act('5.1', 'Mage', 'Dagger'));
ok('5.1 Swarm of Rats is a swarm with no armor note', find('5.1', 'Swarm of Rats').type === 'swarm of Tiny beasts' && !find('5.1', 'Swarm of Rats').acNote && find('5.1', 'Swarm of Rats').hd === '7d8 − 7', find('5.1', 'Swarm of Rats'));
ok('5.2 Aboleth: hit points, tentacle and named attacks', find('5.2', 'Aboleth').hp === 150 && /^Melee Attack Roll: \+9, reach 10 ft\. Hit: 12 \(2d6 \+ 5\) Bludgeoning damage\./.test(act('5.2', 'Aboleth', 'Tentacle')) && act('5.2', 'Aboleth', 'Multiattack') === 'The aboleth makes two Tentacle attacks and uses either Consume Memories or Dominate Mind if available.' && /darkvision 120 ft\./.test(find('5.2', 'Aboleth').senses), [act('5.2', 'Aboleth', 'Multiattack'), find('5.2', 'Aboleth').senses]);
ok('5.2 Lich: armor class 20, 315 hit points, save text', find('5.2', 'Lich').ac === 20 && find('5.2', 'Lich').hp === 315 && /^Constitution Saving Throw: DC 20,/.test(act('5.2', 'Lich', 'Disrupt Life', 'legendary')) && /teleports up to 60 ft\. to an unoccupied space/.test(act('5.2', 'Lich', 'Deathly Teleport', 'legendary')) && find('5.2', 'Lich').langs === 'All', [act('5.2', 'Lich', 'Disrupt Life', 'legendary'), find('5.2', 'Lich').langs]);
/* The source names no ability for these attacks. The published bonus decides between Strength and Dexterity. */
const hit = (ver, n, a) => (/([+−]\d+)(?: to hit|,)/.exec(act(ver, n, a)) || [])[1];
const natural = { 'Giant Rat/Bite': '+4', 'Eagle/Talons': '+4', 'Blood Hawk/Beak': '+4', 'Ghoul/Claws': '+4', 'Ghoul/Bite': '+2', 'Air Elemental/Slam': '+8', 'Couatl/Bite': '+8', 'Couatl/Constrict': '+6', 'Jackal/Bite': '+1', 'Mastiff/Bite': '+3', 'Deer/Bite': '+2', 'Giant Bat/Bite': '+4', 'Hyena/Bite': '+2', 'Giant Crab/Claw': '+3', 'Giant Owl/Talons': '+3', 'Giant Sea Horse/Ram': '+3', 'Wraith/Life Drain': '+6', 'Marilith/Longsword': '+9', 'Druid/Quarterstaff': '+2', 'Cat/Claws': '+0', 'Rat/Bite': '+0', 'Bat/Bite': '+0', 'Barbed Devil/Hurl Flame': '+5' };
const wrong = Object.keys(natural).filter(k => hit('5.1', ...k.split('/')) !== natural[k]).map(k => k + ' ' + hit('5.1', ...k.split('/')));
ok('5.1 attack bonuses match the published document where the source names no ability', wrong.length === 0, wrong);
ok('5.1 Giant Rat and Rat: damage follows the same ability, and a fixed damage stays fixed', /Hit: 4 \(1d4 \+ 2\) piercing damage\./.test(act('5.1', 'Giant Rat', 'Bite')) && /Hit: 1 piercing damage\./.test(act('5.1', 'Rat', 'Bite')) && /Hit: 1 slashing damage\./.test(act('5.1', 'Cat', 'Claws')), [act('5.1', 'Giant Rat', 'Bite'), act('5.1', 'Rat', 'Bite'), act('5.1', 'Cat', 'Claws')]);
ok('5.2 attack bonuses keep the ability the source names', hit('5.2', 'Jackal', 'Bite') === '+1' && hit('5.2', 'Mastiff', 'Bite') === '+3' && hit('5.2', 'Giant Rat', 'Bite') === '+5' && /Hit: 1 Piercing damage plus 3 \(1d6\) Poison damage\./.test(act('5.2', 'Scorpion', 'Sting')), [hit('5.2', 'Jackal', 'Bite'), act('5.2', 'Scorpion', 'Sting')]);
for (const ver of ['5.1', '5.2']) {
  const odd = srd[ver].flatMap(mo => ['traits', 'actions', 'bonus', 'reactions', 'legendary', 'lair'].flatMap(k => (mo[k] || []).filter(e => /\dd0\b|Hit: [-−]|Hit: 0 |\(0\)/.test(e.t)).map(e => mo.n + '/' + e.n)));
  ok('SRD ' + ver + ' holds no zero-sided die, no zero hit and no bare minus sign', odd.length === 0, odd.slice(0, 8));
}
ok('5.2 Goblin Warrior: +4, 5 (1d6 + 2) Slashing', find('5.2', 'Goblin Warrior').ac === 15 && find('5.2', 'Goblin Warrior').hp === 10 && /^Melee Attack Roll: \+4, reach 5 ft\. Hit: 5 \(1d6 \+ 2\) Slashing damage/.test(act('5.2', 'Goblin Warrior', 'Scimitar')), act('5.2', 'Goblin Warrior', 'Scimitar'));

try {
  await b.goto(URL0); await b.ev(RESET); await b.goto(URL0); await b.sleep(300);
  /* ---------- The library on the start screen ---------- */
  await click('#btnMonsters'); await b.sleep(700);
  ok('the start screen opens the library', !(await hidden('monBack')) && !(await hidden('monV_list')) && (await hidden('sheetDlg')));
  ok('a new device starts on the 2024 rules', (await b.ev(`document.getElementById('monRules').value`)) === '5.2' && (await rows()).length === 330, (await rows()).length);
  ok('the count line follows the list', (await text('#monCount')) === '330 stat blocks', await text('#monCount'));
  await setVal('monSearch', 'abol'); await b.sleep(150);
  ok('search narrows by name', JSON.stringify(await rows()) === '["srd:5.2:Aboleth"]', await rows());
  await setVal('monSearch', 'zzzz'); await b.sleep(150);
  ok('a search with no match says so', (await rows()).length === 0 && (await text('#monList .empty')) === 'Nothing matches.');
  await setVal('monSearch', ''); await setVal('monRules', '5.1', 'change'); await b.sleep(700);
  ok('the rules switch loads the 2014 list and is remembered', (await rows()).length === 324 && (await b.ev(`localStorage.getItem('bmf.rules')`)) === '5.1', (await rows()).length);
  await setVal('monCr', 'e', 'change'); await b.sleep(150);
  let r = await rows();
  ok('the challenge filter keeps only that band', r.includes('srd:5.1:Ancient Red Dragon') && r.includes('srd:5.1:Lich') && !r.includes('srd:5.1:Goblin') && r.length < 40, r.length);
  await setVal('monCr', '', 'change'); await setVal('monSearch', 'undead'); await b.sleep(150);
  ok('search also matches the creature type', (await rows()).includes('srd:5.1:Lich') && !(await rows()).includes('srd:5.1:Goblin'));
  await setVal('monSearch', 'aboleth'); await b.sleep(150); await openRow('srd:5.1:Aboleth');
  ok('a row opens the stat block', !(await hidden('monV_block')) && (await text('#monName')) === 'Aboleth' && (await text('#monSub')) === 'SRD 5.1');
  const body = await b.ev(`document.getElementById('monBody').innerHTML`);
  ok('the stat block shows its lines, table and sections', /<b>Armor Class<\/b> 17 \(natural armor\)/.test(body) && /<th>STR<\/th>/.test(body) && /<td>21 \(\+5\)<\/td>/.test(body) && /<td>9 \(−1\)<\/td>/.test(body) && /<h4>Legendary Actions<\/h4>/.test(body) && /<b><i>Tentacle\.<\/i><\/b> Melee Weapon Attack: \+9 to hit/.test(body) && /5,900 XP/.test(body), body.slice(0, 500));
  ok('with no table open, the stat block says how to place it', (await hidden('monAddRow')) && !(await hidden('monNoTable')) && (await hidden('monLink')));
  ok('a built-in stat block offers a copy, and no edit or delete', !(await hidden('monCopy')) && (await hidden('monEdit')) && (await hidden('monDelete')));
  await b.shot(OUT + '/monster-block.png');
  await b.key('Escape'); await b.sleep(150);
  ok('Escape closes the library', await hidden('monBack'));

  /* ---------- Text handling ---------- */
  const h = await b.ev(`BMF.mon.html('<img src=x onerror=alert(1)> **bold** and *it* <script>x</script>\\n\\n## Head <b>\\n- one\\n- two\\n\\n| A | B |\\n|---|---|\\n| 1 | <i> |')`);
  ok('stat block text cannot add tags of its own', !/<img|<script|<b>\s*<\/h4>/.test(h) && /&lt;img src=x onerror=alert\(1\)&gt; <b>bold<\/b> and <i>it<\/i> &lt;script&gt;/.test(h) && /<h4>Head &lt;b&gt;<\/h4>/.test(h) && /<ul><li>one<\/li><li>two<\/li><\/ul>/.test(h) && /<table><tr><th>A<\/th><th>B<\/th><\/tr><tr><td>1<\/td><td>&lt;i&gt;<\/td><\/tr><\/table>/.test(h), h);
  let p = await b.ev(`BMF.mon.parse('Ash Hound\\nMedium fiend, neutral evil\\nArmor Class 14 (natural armor)\\nHit Points 33 (6d8 + 6)\\nChallenge 2 (450 XP)\\nBite. +5 to hit.')`);
  ok('plain text: the first line names the stat block and the numbers are read', p.length === 1 && p[0].n === 'Ash Hound' && p[0].ac === '14' && p[0].hp === '33' && p[0].cr === '2' && p[0].size === 1 && /^Medium fiend/.test(p[0].text), p);
  p = await b.ev(`BMF.mon.parse('# Creatures of the Marsh\\nSome words about the marsh.\\n\\n## Bog Lurker\\n*Large plant, unaligned*\\n**Armor Class** 13\\n**Hit Points** 68 (8d10 + 24)\\n**Challenge** 1/2\\n\\n### Actions\\n***Slam.*** Hit: 9.\\n\\n## Reed Wisp\\nTiny fey\\nAC 15, HP 7, CR 1/4\\n\\n## Marsh weather\\nRain most days.')`);
  ok('headed text: each heading with numbers under it is one stat block', p.length === 2 && p[0].n === 'Bog Lurker' && p[0].ac === '13' && p[0].hp === '68' && p[0].cr === '1/2' && p[0].size === 2 && /### Actions/.test(p[0].text) && !/Reed Wisp/.test(p[0].text) && p[1].n === 'Reed Wisp' && p[1].ac === '15' && p[1].hp === '7' && p[1].cr === '1/4', p.map(x => [x.n, x.ac, x.hp, x.cr, x.size]));
  p = await b.ev(`BMF.mon.parse('## Fen Goblin\\nSmall humanoid\\nArmor Class 13\\nHit Points 7\\n\\n## Actions\\n***Stab.*** Hit: 4.\\n\\n## Fen Orc\\nMedium humanoid\\nArmor Class 12\\nHit Points 15\\n\\n## Actions\\n***Chop.*** Hit: 9.\\n\\n# Appendix\\nNot a creature.')`);
  ok('headed text: a heading of the same level inside a stat block stays part of it', p.length === 2 && p[0].n === 'Fen Goblin' && /## Actions\n\*\*\*Stab/.test(p[0].text) && !/Fen Orc|Chop/.test(p[0].text) && p[1].n === 'Fen Orc' && /Chop/.test(p[1].text) && !/Appendix|Not a creature/.test(p[1].text), p.map(x => [x.n, x.text]));
  p = await b.ev(`BMF.mon.parse('# Tarn Goblin\\n## Defense\\nArmor Class 13\\n## Health\\nHit Points 7\\n# Tarn Orc\\n## Defense\\nAC 12\\n## Health\\nHP 15')`);
  ok('headed text: numbers under sub-headings still split one stat block from the next', p.length === 2 && p[0].n === 'Tarn Goblin' && p[0].ac === '13' && p[0].hp === '7' && !/Orc/.test(p[0].text) && p[1].n === 'Tarn Orc' && p[1].ac === '12' && p[1].hp === '15', p.map(x => [x.n, x.ac, x.hp]));
  p = await b.ev(`BMF.mon.parse('## Tarn Wisp\\nArmor Class 15\\nHit Points 7\\n\\n## Reactions\\n***Blink.*** Gone.\\n\\n## Weather\\nRain most days.\\n\\n## Tarn Eel\\nAC 11, HP 4')`);
  ok('headed text: nothing between two stat blocks is dropped', p.length === 2 && /Blink/.test(p[0].text) && /## Weather\nRain most days\./.test(p[0].text) && !/Tarn Eel/.test(p[0].text) && p[1].n === 'Tarn Eel', p.map(x => [x.n, x.text]));
  p = await b.ev(`BMF.mon.parse('## Tarn Lord\\nArmor Class 18\\nHit Points 90\\n\\n## Actions:\\n***Cut.*** Hit: 9.\\n\\n## Legendary Actions (3/Turn)\\n***Step.*** Moves.\\n\\n## Villain Actions\\n***Roar.*** Loud.')`);
  ok('headed text: unusual section titles stay inside their stat block', p.length === 1 && /Cut/.test(p[0].text) && /Step/.test(p[0].text) && /Roar/.test(p[0].text), p.map(x => [x.n, x.text]));
  p = await b.ev(`BMF.mon.parse('# Chapter\\n## Tarn Goblin\\n### Defense\\nArmor Class 13\\n### Health\\nHit Points 7\\n## Tarn Orc\\nAC 12, HP 15')`);
  ok('headed text: a chapter above nested stat blocks is no stat block', p.length === 2 && p[0].n === 'Tarn Goblin' && p[0].ac === '13' && p[0].hp === '7' && p[1].n === 'Tarn Orc', p.map(x => [x.n, x.ac, x.hp]));
  p = await b.ev(`BMF.mon.parse('# Tarn Witch\\nShe waits.\\n## Statistics\\nArmor Class 14\\nHit Points 40\\n## Actions\\n***Hex.*** Bad luck.\\n# Tarn Cat\\n## Statistics\\nAC 12, HP 2')`);
  ok('headed text: a Statistics heading leaves the name to the heading above it', p.length === 2 && p[0].n === 'Tarn Witch' && /She waits/.test(p[0].text) && /Hex/.test(p[0].text) && p[0].ac === '14' && !/Tarn Cat/.test(p[0].text) && p[1].n === 'Tarn Cat' && p[1].hp === '2', p.map(x => [x.n, x.ac, x.hp, x.text]));
  p = await b.ev(`BMF.mon.parse('Words before.\\n\\n> **[Stat Block]**\\n>\\n> Glass Crab\\n>\\n> Small construct, unaligned\\n>\\n> Armor Class 16 (natural armor)\\n>\\n> Hit Points 22 (4d6 + 8)\\n>\\n> > **[Stat Block]**\\n> >\\n> > STR\\n> >\\n> > 14 (+2)\\n>\\n> Challenge 1 (200 XP)\\n\\nWords between.\\n\\n> **[Stat Block]**\\n>\\n> Glass Hawk\\n>\\n> Armor Class 13\\n>\\n> Hit Points 9 (2d8)\\n')`);
  ok('quoted stat blocks: each marked block is read, without quote marks or inner markers', p.length === 2 && p[0].n === 'Glass Crab' && p[0].ac === '16' && p[0].hp === '22' && p[0].cr === '1' && /STR\n\n14 \(\+2\)/.test(p[0].text) && !/>|Stat Block|Words/.test(p[0].text) && p[1].n === 'Glass Hawk' && p[1].hp === '9', p);
  p = await b.ev(`BMF.mon.parse(JSON.stringify([{name:'Tin Soldier',ac:15,hp:19,cr:'1',size:'Small',text:'Marches.'},{text:'no name'},{name:'Clay Ox',abil:[18,8,16,2,10,4],size:'Large',type:'construct',align:'unaligned',ac:12,hp:45,speed:'40 ft.',cr:'2',xp:450,pb:2,actions:[{n:'Gore',t:'Hit: 9.'}]}]))`);
  ok('JSON: named entries are read, and a built-in-style entry gets its text', p.length === 2 && p[0].n === 'Tin Soldier' && p[0].ac === 15 && p[0].size === 1 && p[1].n === 'Clay Ox' && p[1].size === 2 && /\*\*Armor Class\*\* 12/.test(p[1].text) && /\*\*\*Gore\.\*\*\* Hit: 9\./.test(p[1].text), p);
  ok('empty text holds no stat block', (await b.ev(`BMF.mon.parse('   ').length`)) === 0);
  const c = await b.ev(`BMF.mon.clean([{id:'a',n:' Two   words ',ac:500,hp:-4,cr:'x',size:99,text:7,updated:5},{id:'a',n:'dup'},{id:'bad id',n:'x'},{id:'p1',kind:'art',n:'Owl',img:'javascript:alert(1)'},{id:'p2',kind:'art',n:'Owl',img:'data:image/png;base64,AAAA',updated:3},{id:'d',deleted:true,n:'gone',updated:9},null,'x'])`);
  ok('stored entries are checked field by field', c.length === 3 && c.find(e => e.id === 'a').n === 'Two words' && c.find(e => e.id === 'a').ac === 99 && c.find(e => e.id === 'a').hp === 0 && c.find(e => e.id === 'a').cr === '' && c.find(e => e.id === 'a').size === 8 && c.find(e => e.id === 'a').text === '' && c.find(e => e.id === 'p2').img === 'data:image/png;base64,AAAA' && JSON.stringify(c.find(e => e.id === 'd')) === '{"id":"d","deleted":true,"updated":9}', c);
  const mg = await b.ev(`BMF.mon.merge([{id:'a',n:'old',updated:1},{id:'b',n:'mine',updated:5}],[{id:'a',n:'new',updated:2},{id:'b',deleted:true,updated:4},{id:'c',n:'theirs',updated:1}])`);
  ok('two copies merge by the latest change to each entry', mg.length === 3 && mg.find(e => e.id === 'a').n === 'new' && mg.find(e => e.id === 'b').n === 'mine' && mg.find(e => e.id === 'c').n === 'theirs', mg);

  /* ---------- The user's own stat blocks ---------- */
  await click('#btnMonsters'); await b.sleep(400);
  await click('#monNew'); await b.sleep(150);
  ok('New stat block opens the editor', !(await hidden('monV_edit')) && (await text('#monEditTitle')) === 'New stat block');
  await click('#meSave'); await b.sleep(100);
  ok('a stat block needs a name', !(await hidden('meErr')) && (await text('#meErr')) === 'Give the stat block a name.');
  await setVal('meName', 'Brass Sentinel'); await setVal('meAc', 18); await setVal('meHp', 52); await setVal('meCr', 'four');
  await click('#meSave'); await b.sleep(100);
  ok('challenge must be a number', /Challenge is a number/.test(await text('#meErr')));
  await setVal('meCr', '4'); await setVal('meSize', '2', 'change'); await setVal('meText', '*Large construct*\n\n**Armor Class** 18\n\n## Actions\n***Halberd.*** +7 to hit. <b>raw</b>');
  await click('#meSave'); await b.sleep(400);
  ok('saving shows the new stat block', !(await hidden('monV_block')) && (await text('#monName')) === 'Brass Sentinel' && (await text('#monSub')) === 'Your own stat block' && /<h4>Actions<\/h4><p><b><i>Halberd\.<\/i><\/b> \+7 to hit\. &lt;b&gt;raw&lt;\/b&gt;<\/p>/.test(await b.ev(`document.getElementById('monBody').innerHTML`)), await b.ev(`document.getElementById('monBody').innerHTML`));
  ok('your own stat block can be edited and deleted', !(await hidden('monEdit')) && !(await hidden('monDelete')) && (await hidden('monCopy')));
  ok('the library says where it saved', (await text('#monNote')) === 'Saved in this browser.', await text('#monNote'));
  let kept = await b.ev(`BMF.dbLocal.getDoc('monsters')`);
  ok('the stat block is kept in this browser, apart from the tables', kept && kept.entries.length === 1 && kept.entries[0].n === 'Brass Sentinel' && kept.entries[0].ac === 18 && kept.entries[0].size === 2 && (await b.ev(`BMF.debug.tables().then(t=>t.length)`)) === 0, kept);
  const ownKey = 'own:' + kept.entries[0].id;
  await click('#monEdit'); await b.sleep(150);
  await setVal('meHp', 60); await click('#meSave'); await b.sleep(300);
  ok('an edit keeps the same entry', (await b.ev(`BMF.mon.entries().length`)) === 1 && (await b.ev(`BMF.mon.entries()[0].hp`)) === 60);
  await click('#monBackBtn'); await b.sleep(300);
  await setVal('monSource', 'own', 'change'); await b.sleep(200);
  ok('the source filter lists only your own', JSON.stringify(await rows()) === JSON.stringify([ownKey]) && (await text('#monList .jrow small')) === 'Yours' && (await text('#monList .jrow span')) === 'CR 4', await rows());
  await click('#monImport'); await b.sleep(150);
  await click('#miRun'); await b.sleep(150);
  ok('an empty import explains what it needs', /No stat block found/.test(await text('#miNote')));
  await setVal('miText', '## Mire Toad\nHuge beast\nArmor Class 11\nHit Points 85\nChallenge 3\n\n## Mire Gnat\nTiny beast\nAC 13\nHP 2\nCR 0');
  await click('#miRun'); await b.sleep(400);
  r = await rows();
  ok('an import adds each stat block found', r.length === 3 && (await b.ev(`BMF.mon.entries().map(e=>e.n+':'+e.ac+':'+e.hp+':'+e.cr+':'+e.size).sort().join()`)) === 'Brass Sentinel:18:60:4:2,Mire Gnat:13:2:0:1,Mire Toad:11:85:3:3' && (await text('#monNote')) === 'Imported 2 stat blocks. Saved in this browser.', [r.length, await b.ev(`BMF.mon.entries().map(e=>e.n+':'+e.ac+':'+e.hp+':'+e.cr+':'+e.size).sort().join()`)]);
  await b.goto(URL0); await b.sleep(500);
  ok('your stat blocks survive a reload', (await b.ev(`BMF.mon.ready.then(()=>BMF.mon.entries().length)`)) === 3);

  /* ---------- Placing monsters on a table ---------- */
  await click('#btnDemo'); await b.sleep(900); await closeHelp();
  ok('a new table takes the rules chosen last', (await b.ev(`BMF.debug.state().rules`)) === '5.1');
  const before = (await tokens()).length;
  await b.ev(`document.querySelector('[data-tab="import"]').click()`); await b.sleep(150);
  await click('#btnMonsters2'); await b.sleep(600);
  ok('the Import tab opens the library on the table\'s rules', !(await hidden('monBack')) && (await b.ev(`document.getElementById('monRules').value`)) === '5.1');
  await setVal('monRules', '5.2', 'change'); await b.sleep(600);
  ok('the rules switch changes the open table', (await b.ev(`BMF.debug.state().rules`)) === '5.2');
  await setVal('monSource', 'all', 'change'); await setVal('monSearch', 'goblin warrior'); await b.sleep(200); await openRow('srd:5.2:Goblin Warrior');
  ok('with a table open, the stat block offers Add to map', !(await hidden('monAddRow')) && (await hidden('monNoTable')));
  await setVal('monQty', 3); await click('#monAdd'); await b.sleep(300);
  let t = await tokens();
  const gob = t.filter(x => x.sb === 'srd:5.2:Goblin Warrior');
  ok('Add to map places the count asked for, numbered', t.length === before + 3 && gob.length === 3 && gob.map(x => x.name).join() === 'Goblin Warrior 1,Goblin Warrior 2,Goblin Warrior 3' && (await hidden('monBack')), gob.map(x => x.name));
  ok('placed monsters carry hit points, size and no vision', gob.every(x => x.hp === 10 && x.w === 1 && x.h === 1 && x.vision === 0 && x.img === ''), gob[0]);
  ok('placed monsters do not overlap', new Set(t.map(x => x.x + ',' + x.y)).size === t.length);
  await click('#btnUndoTop'); await b.sleep(200);
  ok('one Undo removes the whole group', (await tokens()).length === before);
  await click('#btnRedoTop'); await b.sleep(200);
  await click('#btnMonsters2'); await b.sleep(400); await setVal('monSearch', 'mire toad'); await b.sleep(200); await openRow((await rows())[0]);
  /* A picture for the monster, used by every token placed from it afterwards. */
  await click('#monPicSet'); await choose(600, 300); await b.sleep(600);
  let art = await b.ev(`BMF.mon.entries().find(e=>e.kind==='art')`);
  ok('Set picture stores a square picture of at most 256 pixels under the monster\'s name', art && /^art-mire-toad-[a-z0-9]+$/.test(art.id) && art.n === 'Mire Toad' && /^data:image\/(webp|png);base64,/.test(art.img) && !(await hidden('monPic')) && !(await hidden('monPicDrop')), art && art.id);
  const dims = await b.ev(`new Promise(r=>{const i=new Image();i.onload=()=>r([i.naturalWidth,i.naturalHeight]);i.src=BMF.mon.entries().find(e=>e.kind==='art').img})`);
  ok('the picture is cut to 256 by 256', dims[0] === 256 && dims[1] === 256, dims);
  await click('#monAdd'); await b.sleep(300);
  t = await tokens();
  const toad = t.find(x => x.name === 'Mire Toad');
  ok('your own stat block places a token of its size with its picture', toad && toad.w === 3 && toad.h === 3 && toad.hp === 85 && toad.img === art.img && /^own:/.test(toad.sb), toad && [toad.w, toad.hp, toad.sb]);
  const pic = await b.ev(`BMF.debug.picture().S.tokens`);
  ok('the player display gets no hit points and no stat block link, and keeps the picture', pic.length === t.length && pic.every(x => x.hp === 0 && x.sb === '') && pic.find(x => x.name === 'Mire Toad').img === art.img, pic.filter(x => x.sb || x.hp).length);

  /* ---------- The token sheet ---------- */
  await b.ev(`document.getElementById('btnSideClose').click()`); await b.sleep(200);
  const at = async name => b.ev(`(()=>{const t=BMF.debug.state().tokens.find(x=>x.name===${JSON.stringify(name)}),v=BMF.debug.view(),r=document.getElementById('map').getBoundingClientRect();return [r.left+v.x+(t.x+t.w/2)*v.z,r.top+v.y+(t.y+t.h/2)*v.z]})()`);
  let xy = await at('Goblin Warrior 2');
  await b.click(xy[0], xy[1]); await b.sleep(700);
  ok('one press selects and opens nothing', (await hidden('monBack')) && (await b.ev(`BMF.debug.ui().sel`)) === gob[1].id);
  await b.click(xy[0], xy[1]); await b.sleep(700);
  ok('a slow second press opens nothing either', await hidden('monBack'));
  await b.click(xy[0], xy[1]); await b.click(xy[0], xy[1]); await b.sleep(400);
  ok('a second press opens the token sheet', !(await hidden('monBack')) && !(await hidden('sheetDlg')) && (await hidden('monDlg')) && (await b.ev(`document.getElementById('shName').value`)) === 'Goblin Warrior 2');
  ok('the sheet shows the linked stat block', /^Goblin Warrior \(SRD 5\.2\)$/.test(await text('#shBlockName')) && !(await hidden('shBody')) && /Nimble Escape/.test(await text('#shBody')) && !(await hidden('shUnlink')), await text('#shBlockName'));
  await b.shot(OUT + '/token-sheet.png');
  const hist = await b.ev(`BMF.debug.history()[0]`);
  await setVal('shName', 'Snik the Bold'); await setVal('shHp', 14); await setVal('shVision', 6); await setVal('shColour', '#3366cc'); await setVal('shSize', '2', 'change');
  await click('#shPicSet'); await choose(120, 120); await b.sleep(500);
  ok('a chosen picture shows in the sheet before it is saved', !(await hidden('shPic')) && (await hidden('shPicNone')) && (await tokens()).find(x => x.id === gob[1].id).img === '');
  await click('#shDone'); await b.sleep(300);
  let snik = (await tokens()).find(x => x.id === gob[1].id);
  ok('Done changes the token in one step', snik.name === 'Snik the Bold' && snik.hp === 14 && snik.vision === 6 && snik.color === '#3366cc' && snik.w === 2 && snik.h === 2 && /^data:image\//.test(snik.img) && snik.sb === 'srd:5.2:Goblin Warrior' && (await hidden('monBack')) && (await b.ev(`BMF.debug.history()[0]`)) === hist + 1, snik);
  /* An emptied number box saves 0. A monster must not gain sight from an emptied vision box. */
  await b.ev(`BMF.mon.sheet(${JSON.stringify(gob[1].id)})`); await b.sleep(300);
  await setVal('shVision', ''); await setVal('shHp', ''); await click('#shDone'); await b.sleep(250);
  snik = (await tokens()).find(x => x.id === gob[1].id);
  ok('an emptied vision or hit point box saves 0', snik.vision === 0 && snik.hp === 0, [snik.vision, snik.hp]);
  await click('#btnUndoTop'); await b.sleep(200);
  await click('#btnUndoTop'); await b.sleep(200);
  snik = (await tokens()).find(x => x.id === gob[1].id);
  ok('Undo restores the token', snik.name === 'Goblin Warrior 2' && snik.hp === 10 && snik.w === 1 && snik.img === '');
  await click('#btnRedoTop'); await b.sleep(200);
  /* A sheet opened and closed with no change adds no Undo step. */
  await b.ev(`BMF.mon.sheet(${JSON.stringify(gob[0].id)})`); await b.sleep(300);
  const h2 = await b.ev(`BMF.debug.history()[0]`);
  await click('#shDone'); await b.sleep(200);
  ok('Done with no change adds no Undo step', (await b.ev(`BMF.debug.history()[0]`)) === h2);
  await b.ev(`BMF.mon.sheet(${JSON.stringify(gob[0].id)})`); await b.sleep(300);
  await setVal('shName', 'Thrown away'); await click('#shCancel'); await b.sleep(200);
  ok('Cancel changes nothing', (await tokens()).find(x => x.id === gob[0].id).name === 'Goblin Warrior 1' && (await hidden('monBack')));
  await b.ev(`BMF.mon.sheet(${JSON.stringify(gob[0].id)})`); await b.sleep(300);
  await setVal('shName', ''); await click('#shDone'); await b.sleep(150);
  ok('a token needs a name', !(await hidden('shErr')) && !(await hidden('sheetDlg')));
  await click('#shCancel'); await b.sleep(150);

  /* Linking a stat block to a hero placed from the character library. */
  const hero = (await tokens()).find(x => !x.sb);
  await b.ev(`(()=>{const c=document.getElementById('map');BMF.debug.ui().sel=${JSON.stringify(hero.id)}})()`);
  await click('#btnSheet'); await b.sleep(300);
  ok('the sheet button opens the selected token', !(await hidden('sheetDlg')) && (await b.ev(`document.getElementById('shName').value`)) === hero.name && (await text('#shBlockName')) === 'No stat block linked.' && (await hidden('shBody')) && (await hidden('shUnlink')));
  await click('#shLink'); await b.sleep(500);
  ok('Link opens the library to pick for that token', !(await hidden('monDlg')) && (await hidden('sheetDlg')) && (await text('#monHint')) === 'Pick the stat block for ' + hero.name + '.');
  await setVal('monSearch', 'knight'); await b.sleep(200); await openRow('srd:5.2:Knight');
  ok('in pick mode the stat block offers the link, and no Add to map', !(await hidden('monLink')) && (await text('#monLink')) === 'Use for ' + hero.name && (await hidden('monAddRow')));
  await click('#monLink'); await b.sleep(400);
  ok('the pick returns to the sheet with the stat block shown', !(await hidden('sheetDlg')) && (await hidden('monDlg')) && (await text('#shBlockName')) === 'Knight (SRD 5.2)' && /Parry/.test(await text('#shBody')) && (await b.ev(`document.getElementById('shHp').value`)) === String(hero.hp));
  await click('#shLink'); await b.sleep(300); await b.key('Escape'); await b.sleep(200);
  ok('Escape in the pick returns to the sheet, and keeps the link', !(await hidden('sheetDlg')) && !(await hidden('monBack')) && (await text('#shBlockName')) === 'Knight (SRD 5.2)');
  await click('#shDone'); await b.sleep(300);
  ok('the link is saved on the token', (await tokens()).find(x => x.id === hero.id).sb === 'srd:5.2:Knight' && (await tokens()).find(x => x.id === hero.id).img === hero.img);
  await b.ev(`BMF.mon.sheet(${JSON.stringify(hero.id)})`); await b.sleep(300);
  await click('#shUnlink'); await b.sleep(150); await click('#shDone'); await b.sleep(200);
  ok('Unlink removes it', (await tokens()).find(x => x.id === hero.id).sb === '');
  await b.ev(`BMF.debug.ui().sel=null`); await click('#btnSheet'); await b.sleep(200);
  ok('the sheet button with no token selected says so', (await hidden('monBack')) && /Select a token first/.test(await text('#toasts')));

  /* ---------- Scene files and stored tables ---------- */
  /* Another tab stores an entry of its own. A save from this tab must keep it. */
  await b.ev(`BMF.dbLocal.getDoc('monsters').then(d=>BMF.dbLocal.putDoc('monsters',{entries:d.entries.concat([{id:'othertab1',kind:'block',n:'From another tab',ac:12,hp:8,size:1,cr:'',text:'',updated:Date.now()}])}))`);
  await b.ev(`(()=>{BMF.mon.open();document.getElementById('monNew').click();document.getElementById('meName').value='Written here';document.getElementById('meSave').click()})()`); await b.sleep(500);
  const both = (await b.ev(`BMF.dbLocal.getDoc('monsters')`)).entries.map(e => e.n);
  ok('a save keeps what another tab stored meanwhile', both.includes('From another tab') && both.includes('Written here') && (await b.ev(`BMF.mon.entries().some(e=>e.n==='From another tab')`)), both);
  /* Two saves at once, each holding an entry the other lacks: the store must end with both. */
  const racers = await b.ev(`BMF.dbLocal.putDoc('racetest',{entries:[{id:'seed',n:'Seed',updated:1}]}).then(()=>Promise.all([BMF.dbLocal.mergeDoc('racetest',d=>({entries:BMF.mon.merge(d&&d.entries,[{id:'race1',n:'Racer one',updated:5}])})),BMF.dbLocal.mergeDoc('racetest',d=>({entries:BMF.mon.merge(d&&d.entries,[{id:'race2',n:'Racer two',updated:5}])}))])).then(()=>BMF.dbLocal.getDoc('racetest')).then(d=>d.entries.map(e=>e.id))`);
  ok('two saves at the same moment both land', racers.length === 3 && racers.includes('race1') && racers.includes('race2') && racers.includes('seed'), racers);
  const many = await b.ev(`(()=>{const live=Array.from({length:2000},(x,i)=>({id:'L'+i,n:'L'+i,updated:10+i})),gone=Array.from({length:300},(x,i)=>({id:'G'+i,deleted:true,updated:1}));const c=BMF.mon.clean(gone.concat(live));return [c.length,c.filter(e=>e.deleted).length]})()`);
  ok('a full library keeps its removal markers', many[0] === 2300 && many[1] === 300, many);
  await b.ev(`BMF.mon.close()`);
  const nat = await b.ev(`BMF.debug.native()`);
  const natObj = typeof nat === 'string' ? JSON.parse(nat) : nat;
  ok('a scene file names each token\'s stat block', natObj.tokens.some(x => x.sb === 'srd:5.2:Goblin Warrior') && natObj.tokens.every(x => typeof x.sb === 'string'), natObj.tokens.map(x => x.sb));
  ok('a scene file names the table\'s rules', natObj.rules === '5.2', natObj.rules);
  natObj.tokens[0].sb = 'javascript:alert(1)'; natObj.rules = '5.1';
  b.ev(`BMF.debug.importText(${JSON.stringify(JSON.stringify(natObj))})`); await b.sleep(700); // the import waits on its confirm dialog, so it is not awaited
  if (!(await hidden('confirmDlg'))) { await click('#btnConfirmYes'); await b.sleep(500); }
  t = await tokens();
  ok('an imported scene keeps valid stat block links and drops others', t.some(x => x.sb === 'srd:5.2:Goblin Warrior') && t.every(x => x.sb === '' || /^(srd:5\.[12]:|own:)/.test(x.sb)) && t[0].sb === '', t.map(x => x.sb));
  await b.sleep(500); await b.goto(URL0); await b.sleep(500);
  await click('#btnContinue'); await b.sleep(900); await closeHelp();
  ok('a reopened table keeps the rules its scene file named, and its links', (await b.ev(`BMF.debug.state().rules`)) === '5.1' && (await tokens()).some(x => x.sb === 'srd:5.2:Goblin Warrior'));

  /* ---------- Deleting, and removing a picture ---------- */
  await b.ev(`BMF.mon.open()`); await b.sleep(400); await setVal('monSource', 'own', 'change'); await setVal('monSearch', 'mire toad'); await b.sleep(200); await openRow((await rows())[0]);
  await click('#monPicDrop'); await b.sleep(400);
  ok('Remove picture drops it for later tokens', !(await b.ev(`BMF.mon.entries().some(e=>e.kind==='art')`)) && (await hidden('monPic')) && (await text('#monPicSet')) === 'Set picture');
  await click('#monDelete'); await b.sleep(100);
  ok('Delete asks for a second press', (await text('#monDelete')) === 'Press again to delete' && (await b.ev(`BMF.mon.entries().length`)) === 5);
  await click('#monDelete'); await b.sleep(400);
  ok('the second press deletes it and leaves a marker for other devices', (await b.ev(`BMF.mon.entries().length`)) === 4 && (await b.ev(`BMF.mon.all().filter(e=>e.deleted).length`)) === 2 && !(await hidden('monV_list')));
  const orphan = (await tokens()).find(x => x.name === 'Mire Toad');
  if (orphan) {
    await b.ev(`BMF.mon.close();BMF.mon.sheet(${JSON.stringify(orphan.id)})`); await b.sleep(300);
    ok('a token whose stat block was deleted says so', (await text('#shBlockName')) === 'The linked stat block is not in this library.' && (await hidden('shBody')));
    await click('#shCancel');
  } else ok('a token whose stat block was deleted says so', false, 'no Mire Toad token after the import');
  await b.ev(`BMF.mon.open()`); await b.sleep(300); await setVal('monSource', 'all', 'change'); await setVal('monSearch', 'lich'); await b.sleep(300); await openRow('srd:5.1:Lich');
  await click('#monCopy'); await b.sleep(300);
  ok('Copy to edit makes an editable copy of a built-in stat block', !(await hidden('monV_edit')) && (await b.ev(`document.getElementById('meName').value`)) === 'Lich (copy)' && (await b.ev(`document.getElementById('meHp').value`)) === '135' && /\*\*Armor Class\*\* 17/.test(await b.ev(`document.getElementById('meText').value`)));
  await click('#meCancel'); await b.sleep(200); await b.ev(`BMF.mon.close()`);

  /* ---------- A phone ---------- */
  await b.size(390, 780, true); await b.sleep(300);
  await b.ev(`BMF.mon.open()`); await b.sleep(400); await setVal('monSearch', 'aboleth'); await b.sleep(200); await openRow('srd:5.1:Aboleth');
  const fit = await b.ev(`(()=>{const d=document.getElementById('monDlg').getBoundingClientRect(),s=document.getElementById('monBody');return [d.left>=0,d.right<=innerWidth+1,d.bottom<=innerHeight+1,s.scrollHeight>s.clientHeight,s.clientHeight>120]})()`);
  ok('on a phone the stat block fits the screen and scrolls', fit.every(Boolean), fit);
  await b.shot(OUT + '/monster-phone.png');
  await b.ev(`BMF.mon.close()`);
} catch (e) { fail++; console.log('TEST CRASH ' + (e.stack || e.message)); }

console.log('console errors: ' + (b.errors.length ? '\n' + b.errors.join('\n') : 'none'));
if (b.errors.some(e => !e.startsWith('LOG Failed to load resource'))) fail++;
console.log(pass + ' passed, ' + fail + ' failed');
b.close();
process.exit(fail ? 1 : 0);
