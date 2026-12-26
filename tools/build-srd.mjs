// Builds the built-in monster libraries (js/srd51.js and js/srd52.js) from a checkout of the Foundry dnd5e system.
// Usage: node tools/build-srd.mjs <path to the dnd5e repository> [--report]
// The source holds SRD 5.1 and SRD 5.2 monsters (CC BY 4.0) as YAML with Foundry markup. This script turns each into a plain stat block.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml } from './yaml-lite.mjs';

const here = dirname(fileURLToPath(import.meta.url)), out = resolve(here, '..', 'js');
const src = process.argv[2], REPORT = process.argv.includes('--report');
if (!src) { console.error('usage: node tools/build-srd.mjs <path to the dnd5e repository> [--report]'); process.exit(1); }

const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ABIL_NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const ABIL_SHORT = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };
const SKILL = { acr: ['Acrobatics', 'dex'], ani: ['Animal Handling', 'wis'], arc: ['Arcana', 'int'], ath: ['Athletics', 'str'], dec: ['Deception', 'cha'], his: ['History', 'int'], ins: ['Insight', 'wis'], itm: ['Intimidation', 'cha'], inv: ['Investigation', 'int'], med: ['Medicine', 'wis'], nat: ['Nature', 'int'], prc: ['Perception', 'wis'], prf: ['Performance', 'cha'], per: ['Persuasion', 'cha'], rel: ['Religion', 'int'], slt: ['Sleight of Hand', 'dex'], ste: ['Stealth', 'dex'], sur: ['Survival', 'wis'] };
const SIZE = { tiny: 'Tiny', sm: 'Small', med: 'Medium', lg: 'Large', huge: 'Huge', grg: 'Gargantuan' };
const LANG = { common: 'Common', aarakocra: 'Aarakocra', abyssal: 'Abyssal', aquan: 'Aquan', auran: 'Auran', celestial: 'Celestial', deep: 'Deep Speech', draconic: 'Draconic', druidic: 'Druidic', dwarvish: 'Dwarvish', elvish: 'Elvish', giant: 'Giant', gith: 'Gith', gnomish: 'Gnomish', gnoll: 'Gnoll', goblin: 'Goblin', halfling: 'Halfling', ignan: 'Ignan', infernal: 'Infernal', orc: 'Orc', primordial: 'Primordial', sylvan: 'Sylvan', terran: 'Terran', cant: "Thieves' Cant", undercommon: 'Undercommon', sign: 'Common Sign Language' };
const XP = { 0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000 };
const mod = v => Math.floor(((Number(v) || 10) - 10) / 2);
const signed = n => (n >= 0 ? '+' : '−') + Math.abs(n);
const prof = cr => (cr < 5 ? 2 : cr < 9 ? 3 : cr < 13 ? 4 : cr < 17 ? 5 : cr < 21 ? 6 : cr < 25 ? 7 : cr < 29 ? 8 : 9);
const cap = s => String(s).replace(/\b[a-z]/g, c => c.toUpperCase());
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

/* The source leaves the damage type off some weapons. These names have one type throughout both documents. */
const GUESS = [[/sickle|sword|scimitar|axe|claw|glaive|halberd|whip|rend|talon/i, 'slashing'], [/dagger|bow|spear|javelin|pike|bite|sting|rapier|trident|gore|horn|beak|pick|morningstar|lance|dart|arrow|bolt|fang/i, 'piercing'], [/mace|club|staff|hammer|slam|fist|tail|rock|hoo(f|ves)|flail|maul|unarmed|ram|constrict|crush|pseudopod|tentacle|sling|stomp|wing/i, 'bludgeoning']];
/* Natural weapons of SRD 5.1 whose published attack bonus uses Strength although Dexterity is higher. */
const STR_NATURAL = ['Deer/Bite', 'Giant Bat/Bite', 'Giant Crab/Claw', 'Giant Owl/Talons', 'Giant Sea Horse/Ram', 'Hyena/Bite', 'Jackal/Bite', 'Mastiff/Bite', 'Couatl/Constrict'];
/* SRD 5.1 attack bonuses that do not follow from the monster's abilities and challenge. The published number is used. */
const PUBLISHED_HIT = { 'Couatl/Bite': 8, 'Couatl/Constrict': 6 };
const unresolved = new Map();
const miss = what => unresolved.set(what, (unresolved.get(what) || 0) + 1);

function convert(a, rules) {
  const s = a.system, old = rules === '2014';
  const cr = num(s.details.cr), pb = prof(cr);
  const A = Object.fromEntries(ABIL.map(k => [k, num(s.abilities[k].value) || 10]));
  const M = Object.fromEntries(ABIL.map(k => [k, mod(A[k])]));
  const spellAbil = s.attributes.spellcasting || 'int';
  const skillBonus = k => { const sk = s.skills[k] || {}; return M[sk.ability || SKILL[k][1]] + Math.floor(pb * num(sk.value)); };
  const items = (a.items || []).slice().sort((x, y) => num(x.sort) - num(y.sort));
  const typeLabel = (() => { const t = s.details.type || {}; return (t.value === 'custom' ? t.custom : t.value) || 'creature'; })();

  /* Dice and numbers out of a Foundry formula. Returns the text for a stat block and the average. */
  function formula(f, data) {
    let t = String(f || '').replace(/\[[^\]]*\]/g, '').replace(/@([\w.]+)/g, (m, p) => {
      if (p === 'mod') return String(data.mod || 0);
      if (p === 'prof') return String(pb);
      const mm = /^abilities\.(\w+)\.mod$/.exec(p); if (mm) return String(M[mm[1]] || 0);
      if (p === 'details.cr') return String(cr);
      miss('formula @' + p); return '0';
    });
    const terms = t.replace(/\s+/g, '').replace(/-/g, '+-').split('+').filter(Boolean);
    let k = 0, avg = 0; const dice = [];
    for (const term of terms) {
      const d = /^(-?)(\d*)d(\d+)/.exec(term);
      if (d && !num(d[3])) continue; // a die with no sides adds nothing
      if (d) { const n = num(d[2] || 1); dice.push((d[1] ? '− ' : '') + n + 'd' + d[3]); avg += (d[1] ? -1 : 1) * n * (num(d[3]) + 1) / 2; }
      else if (/^-?\d+(\.\d+)?$/.test(term)) k += Number(term);
      else if (term) miss('formula term ' + term.replace(/\d+/g, 'N'));
    }
    avg = Math.floor(avg + k);
    let text = dice.join(' + ').replace(/\+ − /g, '− ');
    if (k) text = text ? text + (k > 0 ? ' + ' : ' − ') + Math.abs(k) : String(k);
    return { text: text || '0', avg, flat: !dice.length };
  }

  function entry(it) {
    const sys = it.system, acts = Object.values(sys.activities || {}).sort((x, y) => num(x.sort) - num(y.sort));
    const byId = id => (id && (sys.activities || {})[id]) || null;
    const first = (type, id) => byId(id) || acts.find(x => x.type === type) || null;
    const weaponType = (sys.type && sys.type.value) || '';
    const props = Array.isArray(sys.properties) ? sys.properties : [];

    function attackData(act) {
      const at = (act && act.attack) || {};
      const cls = (at.type && at.type.classification) || (it.type === 'weapon' ? 'weapon' : it.type === 'spell' ? 'spell' : 'weapon');
      let kind = (at.type && at.type.value) || (/R$/.test(weaponType) ? 'ranged' : 'melee');
      const thrown = props.includes('thr') && kind === 'melee';
      let ab = at.ability;
      if (ab === 'spellcasting') ab = spellAbil;
      /* SRD 5.1 source data names no ability for most natural weapons. The published document uses the better of Strength and Dexterity for them, apart from the few in STR_NATURAL. */
      const agile = props.includes('fin') || (old && weaponType === 'natural' && STR_NATURAL.indexOf(a.name + '/' + it.name) < 0);
      if (!ab || ab === 'none') ab = at.ability === 'none' ? null : cls === 'spell' ? spellAbil : kind === 'ranged' ? 'dex' : (agile && M.dex > M.str ? 'dex' : 'str');
      const m = ab ? M[ab] : 0;
      const extra = at.bonus ? formula(at.bonus, { mod: m }).avg : 0; // the bonus may be a formula, such as an ability modifier
      const fixed = old ? PUBLISHED_HIT[a.name + '/' + it.name] : undefined;
      const bonus = fixed !== undefined ? fixed : at.flat ? extra : m + (sys.proficient === 0 ? 0 : pb) + extra + num(sys.magicalBonus);
      return { cls, kind, thrown, m, bonus };
    }
    function reachOf(act) {
      const r = (act && act.range) || {}, ir = sys.range || {};
      const thrown = props.includes('thr') || num(ir.value);
      return (thrown ? 0 : num(r.value)) || num(ir.reach) || (props.includes('rch') ? 10 : 5);
    }
    function attackText(act, extended) {
      const d = attackData(act);
      if (!extended) return signed(d.bonus) + (old ? ' to hit' : '');
      const ir = sys.range || {}, r = (act && act.range) || {};
      const rng = num(ir.value) || (d.kind === 'ranged' ? num(r.value) : 0), long = num(ir.long);
      const rangeText = rng ? 'range ' + rng + (long ? '/' + long : '') + ' ft.' : '';
      const reachText = 'reach ' + reachOf(act) + ' ft.';
      const aff = (act && act.target && act.target.affects) || {};
      const target = (aff.count && num(aff.count) > 1 ? aff.count + ' ' : 'one ') + (aff.type === 'creature' ? 'creature' : 'target') + (num(aff.count) > 1 ? 's' : '');
      const where = d.kind === 'ranged' ? rangeText || reachText : d.thrown && rangeText ? reachText.slice(0, -1) + ' or ' + rangeText : reachText;
      const both = d.thrown && rangeText;
      if (old) return (both ? 'Melee or Ranged ' : cap(d.kind) + ' ') + cap(d.cls) + ' Attack: ' + signed(d.bonus) + ' to hit, ' + where + ', ' + target;
      return (both ? 'Melee or Ranged' : cap(d.kind)) + ' Attack Roll: ' + signed(d.bonus) + ', ' + where.replace(/\.$/, '');
    }
    function parts(act, twoHanded) {
      if (!act) return [];
      const dmg = act.damage || {}, res = [];
      /* @mod is the attack's ability for an attack, and the ability behind the save DC for a save. */
      const calc = act.save && act.save.dc && act.save.dc.calculation;
      const d = act.type === 'attack' ? attackData(act) : { m: calc === 'spellcasting' ? M[spellAbil] : M[calc] || 0, cls: '' };
      const push = (p, addMod) => {
        if (!p) return;
        const custom = p.custom && p.custom.enabled && p.custom.formula;
        if (!custom && !num(p.number) && !p.bonus) return;
        let f = custom || ((num(p.number) ? num(p.number) + 'd' + num(p.denomination) : '') + (p.bonus ? (num(p.number) ? ' + ' : '') + p.bonus : ''));
        if (addMod && !custom && num(p.number) && d.cls === 'weapon' && !/@mod/.test(f) && d.m) f += ' + ' + d.m; // a spell attack and a fixed damage with no dice add no ability modifier
        const r = formula(f, { mod: d.m });
        let types = (p.types || []).filter(Boolean);
        if (!types.length && addMod) { const g = GUESS.find(x => x[0].test(it.name)); if (g) types = [g[1]]; else miss('no damage type: ' + it.name); }
        res.push(Object.assign(r, { types }));
      };
      if (act.type === 'attack' && dmg.includeBase !== false && sys.damage) push(twoHanded && sys.damage.versatile && num(sys.damage.versatile.number) ? sys.damage.versatile : sys.damage.base, true);
      for (const p of dmg.parts || []) push(p, false);
      return res;
    }
    function damageText(act, opt) {
      const ps = parts(act, opt.twoHanded);
      if (!ps.length) { miss('damage with no parts'); return ''; }
      const one = p => { const ty = p.types.length ? ' ' + list(p.types.map(t => (old ? t : cap(t)))).replace(' and ', ' or ') : ''; return (opt.average && !p.flat ? p.avg + ' (' + p.text + ')' : p.flat ? String(p.avg) : p.text) + ty + (opt.extended ? ' damage' : ''); };
      return (opt.extended ? 'Hit: ' : '') + ps.map(one).join(' plus ');
    }
    function dcOf(spec, kind) {
      const dc = (spec && spec.dc) || {};
      const c = dc.calculation;
      if (c === 'spellcasting') return 8 + pb + M[spellAbil];
      if (c && M[c] !== undefined) return 8 + pb + M[c];
      if (c === 'initial' || !c) { const f = String(dc.formula || ''); if (/^\d+$/.test(f)) return Number(f); if (f) return formula(f, {}).avg; }
      miss(kind + ' dc ' + c); return 10;
    }
    const abilNames = v => (Array.isArray(v) ? v : v ? [v] : []).map(k => ABIL_NAME[k] || cap(k));
    function saveText(act, long) {
      if (!act || !act.save) { miss('save with no activity'); return 'a'; }
      return 'DC ' + dcOf(act.save, 'save') + ' ' + abilNames(act.save.ability).join(' or ') + (long ? ' saving throw' : '');
    }
    function checkText(act, long) {
      if (!act || !act.check) { miss('check with no activity'); return 'an ability'; }
      const c = act.check, sk = (c.associated || []).map(k => SKILL[k]).filter(Boolean);
      const ab = c.ability ? ABIL_NAME[c.ability] : sk.length ? ABIL_NAME[sk[0][1]] : '';
      const hasDc = (c.dc && (c.dc.calculation || c.dc.formula));
      return (hasDc ? 'DC ' + dcOf(c, 'check') + ' ' : '') + ab + (sk.length ? ' (' + sk.map(x => x[0]).join(' or ') + ')' : '') + (long ? ' check' : '');
    }
    function templateText(act) {
      const t = (act && act.target && act.target.template) || {};
      if (!t.type) { miss('template with no type'); return ''; }
      const u = t.units === 'mi' ? 'mile' : 'foot';
      if (t.type === 'line') return t.size + '-' + u + ' line that is ' + (t.width || 5) + ' feet wide';
      if (t.type === 'cylinder') return t.size + '-' + u + '-radius, ' + (t.height || t.size) + '-' + u + '-high cylinder';
      if (t.type === 'radius' || t.type === 'circle' || t.type === 'sphere') return t.size + '-' + u + '-radius sphere';
      return t.size + '-' + u + ' ' + t.type;
    }
    const durationText = act => { const d = (act && act.duration) || {}; return d.units === 'inst' ? 'instantaneous' : d.value ? d.value + ' ' + ({ minute: 'minute', hour: 'hour', day: 'day', round: 'round', turn: 'turn' }[d.units] || d.units) + (num(d.value) === 1 ? '' : 's') : (d.special || ''); };

    const refDc = v => { if (v === '@attributes.spell.dc') return 8 + pb + M[spellAbil]; let m = /^@abilities\.(\w+)\.dc$/.exec(v || ''); if (m) return 8 + pb + (M[m[1]] || 0); m = /^@skills\.(\w+)\.passive$/.exec(v || ''); if (m && SKILL[m[1]]) return 10 + skillBonus(m[1]); return v; };
    function lookup(path, args, fallback) {
      const idm = /\bactivity=(\S+)/.exec(args), act = byId(idm && idm[1]) || acts[0] || null;
      const lower = /\blowercase\b/.test(args), up = /\bcapitalize\b/.test(args);
      const fin = v => { v = String(v); return lower ? v.toLowerCase() : up ? v.charAt(0).toUpperCase() + v.slice(1) : v; };
      const t = (act && act.target) || {}, tpl = t.template || {}, aff = t.affects || {};
      switch (path) {
        case 'name': return fin(a.name);
        case 'item.name': return fin(it.name);
        case 'item.requirements': return fin(sys.requirements || fallback || '');
        case 'item.range.value': return String(num(sys.range && sys.range.value) || fallback || '');
        case 'item.range.long': return String(num(sys.range && sys.range.long) || fallback || '');
        case 'details.type.value': case 'details.type.config.label': return fin(typeLabel);
        case 'resources.legact.label': return 'The ' + a.name.toLowerCase() + ' can take ' + num(s.resources.legact.max) + ' legendary action' + (num(s.resources.legact.max) === 1 ? '' : 's') + ', choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature\'s turn. The ' + a.name.toLowerCase() + ' regains spent legendary actions at the start of its turn.';
        case 'labels.description.range': case 'labels.range': { const r = (act && act.range) || {}; return r.units === 'touch' ? 'touch' : r.units === 'self' ? 'self' : r.value ? r.value + ' ' + (r.units === 'mi' ? 'mile' + (num(r.value) === 1 ? '' : 's') : 'feet') : (r.special || fallback || ''); }
        case 'labels.description.template': return templateText(act);
        case 'labels.description.affects': case 'target.affects.labels.statblock': return fallback || ((aff.count && num(aff.count) > 1 ? aff.count : 'one') + ' ' + (aff.type || 'creature') + (num(aff.count) > 1 ? 's' : ''));
        case 'labels.duration': return durationText(act);
        case 'target.template.size': return fin(tpl.size || fallback || '');
        case 'target.template.width': return fin(tpl.width || fallback || '5');
        case 'target.template.height': return fin(tpl.height || fallback || '');
        case 'target.template.type': return fin(tpl.type === 'radius' ? 'emanation' : tpl.type || fallback || '');
        case 'target.template.units': return fin(tpl.units || 'ft');
        case 'target.affects.type': return fin(aff.type || fallback || 'creature');
        case 'target.affects.special': return fin(aff.special || fallback || '');
        case 'range.value': return fin((act && act.range && act.range.value) || fallback || '');
        case 'range.units': return fin((act && act.range && act.range.units) || 'ft');
        case 'range.special': return fin((act && act.range && act.range.special) || fallback || '');
        case 'duration.value': return fin((act && act.duration && act.duration.value) || fallback || '');
        case 'duration.units': { const d = (act && act.duration) || {}; return fin((d.units || '') + (num(d.value) === 1 ? '' : 's')); }
        case 'duration.special': return fin((act && act.duration && act.duration.special) || fallback || '');
        case 'activation.condition': return fin((act && act.activation && act.activation.condition) || fallback || '');
        case 'roll.formula': return fin(formula(act && act.roll && act.roll.formula, {}).text);
        case 'healing.formula': { const h = (act && act.healing) || {}; return fin(formula(h.custom && h.custom.enabled ? h.custom.formula : (num(h.number) ? h.number + 'd' + h.denomination : '') + (h.bonus ? ' + ' + h.bonus : ''), {}).text); }
        case 'damage.onSave': return fin((act && act.damage && act.damage.onSave) || 'none');
        case 'save.dc.value': case 'save.dc.formula': return String(dcOf(act && act.save, 'save'));
        case 'check.dc.value': return String(dcOf(act && act.check, 'check'));
        case 'attributes.spell.dc': case 'attributes.spelldc': return String(8 + pb + M[spellAbil]);
        case 'item.range.reach': { const im = /\bitem=(\S+)/.exec(args), o = im && items.find(x => x._id === im[1]); return String(num(o && o.system.range && o.system.range.reach) || 5); }
        default: {
          let m = /^abilities\.(\w+)\.dc$/.exec(path); if (m) return String(8 + pb + (M[m[1]] || 0));
          m = /^skills\.(\w+)\.passive$/.exec(path); if (m && SKILL[m[1]]) return String(10 + skillBonus(m[1]));
          if (fallback === undefined) miss('lookup @' + path);
          return fallback || '';
        }
      }
    }

    function enrich(html) {
      let t = String(html || '').replace(/\]\}\{/g, ']]{').replace(/(&(?:amp;)?[Rr]eference\[[^\]}]*)\}/g, '$1]'); // two typing slips in the source
      t = t.replace(/\[\[\s*l;?ookup\s+@([\w.-]+)([^\]]*)\]\](?:\{([^}]*)\})?/g, (m, p, args, fb) => lookup(p, args || '', fb));
      t = t.replace(/\[\[\s*\/(\w+)([^\]]*)\]\](?:\{([^}]*)\})?/g, (m, cmd, rest, label) => {
        if (label !== undefined) return label;
        rest = rest.trim();
        const idm = /\bactivity=(\S+)/.exec(rest), id = idm && idm[1];
        const words = rest.replace(/\bactivity=\S+/, '').trim();
        if (cmd === 'attack') { if (/^[+-]\d+$/.test(words)) return words.replace('-', '−') + (old ? ' to hit' : ''); return attackText(first('attack', id), /\bextended\b/.test(words)); }
        if (cmd === 'damage') {
          const inline = /(\d*d\d+[^\s]*|\bformula=\S+)/.test(words);
          if (inline) {
            const f = (/formula=(\S+)/.exec(words) || [])[1] || words.split(/\s+/).filter(w => /\d|^[+-]$/.test(w) && !/=/.test(w)).join(' ');
            const ty = ((/type=(\S+)/.exec(words) || [])[1] || words.split(/\s+/).filter(w => /^(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)$/.test(w)).join(' or ')).replace(/\//g, ' or ');
            const r = formula(f, {});
            return (/\b(average|extended)\b/.test(words) && !r.flat ? r.avg + ' (' + r.text + ')' : r.text) + (ty ? ' ' + (old ? ty : cap(ty)) : '');
          }
          const act = byId(id) || acts.find(x => parts(x).length) || null;
          return damageText(act, { extended: /\bextended\b/.test(words), average: /\b(average|extended)\b/.test(words) || old, twoHanded: /\btwoHanded\b/.test(words) });
        }
        if (cmd === 'save') {
          const ab = (/\bability=(\w+)/.exec(words) || [])[1], dc = (/\bdc=(\S+)/.exec(words) || [])[1];
          if (ab || dc) return 'DC ' + refDc(dc) + ' ' + (ABIL_NAME[ab] || '') + (/format=long/.test(words) ? ' saving throw' : '');
          return saveText(first('save', id), /format=long/.test(words));
        }
        if (cmd === 'check' || cmd === 'skill') {
          const kv = Object.fromEntries([...words.matchAll(/(\w+)=(\S+)/g)].map(x => [x[1], x[2]]));
          const bare = words.replace(/\w+=\S+/g, '').trim().split(/\s+/).filter(Boolean);
          if (Object.keys(kv).some(k => k !== 'format') || bare.length) {
            let dc = kv.dc, ab = kv.ability, sk = kv.skill;
            for (const w of bare) { const lw = w.toLowerCase(); if (/^\d+$/.test(w)) dc = w; else if (SKILL[lw]) sk = lw; else if (ABIL_NAME[lw]) ab = lw; else { const a2 = ABIL.find(k => ABIL_NAME[k].toLowerCase() === lw); const s2 = Object.keys(SKILL).find(k => SKILL[k][0].toLowerCase() === lw); if (a2) ab = a2; else if (s2) sk = s2; } }
            dc = refDc(dc);
            const an = ABIL_NAME[ab] || (sk ? ABIL_NAME[SKILL[sk][1]] : '');
            return (dc ? 'DC ' + dc + ' ' : '') + an + (sk ? ' (' + SKILL[sk][0] + ')' : '') + (kv.format === 'long' ? ' check' : '');
          }
          return checkText(first('check', id), kv.format === 'long');
        }
        if (cmd === 'healing' || cmd === 'heal') {
          const act = first('heal', id), h = (act && act.healing) || {};
          const r = formula(h.custom && h.custom.enabled ? h.custom.formula : (num(h.number) ? h.number + 'd' + h.denomination : '') + (h.bonus ? ' + ' + h.bonus : ''), {});
          return (r.flat ? String(r.avg) : r.avg + ' (' + r.text + ')') + ' hit points';
        }
        if (cmd === 'r' || cmd === 'gmr' || cmd === 'roll') return words.replace(/#.*$/, '').replace(/&gt;.*$/, '').trim();
        if (cmd === 'item') { if (words && words[0] !== '.') return words; const o = words && items.find(x => x._id === words.slice(1)); return o ? o.name : it.name; }
        miss('enricher /' + cmd); return '';
      });
      t = t.replace(/\[\[[^\]]*\]\]\{([^}]*)\}/g, '$1').replace(/\[\[[^\]]*\]\]/g, m => { miss('enricher ' + m.slice(0, 24)); return ''; });
      t = t.replace(/@abilities\.(\w+)\.dc\b/g, (m, k) => String(8 + pb + (M[k] || 0))).replace(/@skills\.(\w+)\.passive\b/g, (m, k) => (SKILL[k] ? String(10 + skillBonus(k)) : m)).replace(/@attributes\.spell\.dc\b/g, String(8 + pb + M[spellAbil]));
      t = t.replace(/damage damage/g, 'damage');
      t = t.replace(/@Embed\[[^\]]*\]/g, '').replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1').replace(/@\w+\[([^\]]*)\]/g, (m, inner) => { const o = items.find(x => inner.endsWith(x._id)); if (o) return o.name; const n = NAMES.get(inner.split('.').pop()); if (n) return n; miss('link with no label'); return ''; });
      t = t.replace(/&(?:amp;)?[Rr]eference\[([^\]]*)\](?:\{([^}]*)\})?/g, (m, inner, label) => label || inner.replace(/\b\w+=\S+/g, '').trim());
      return text(t);
    }
    return { it, sys, acts, enrich, attackText, damageText, first };
  }

  function text(html) {
    return String(html).replace(/<\/(p|li|h\d|div|tr)>\s*/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ' | ').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
      .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').replace(/ +([.,;:])/g, '$1').replace(/\.\./g, '.').trim();
  }

  const sections = { traits: [], actions: [], bonus: [], reactions: [], legendary: [], lair: [] };
  let legIntro = '';
  for (const it of items) {
    if (it.type === 'spell' || it.type === 'loot' || it.type === 'consumable' || it.type === 'container' || it.type === 'tool') continue;
    const e = entry(it), sys = e.sys;
    if (it.type === 'equipment') continue; // armour and shields are already counted in the armour class
    let body = e.enrich(sys.description && sys.description.value);
    if (/^legendary actions?$/i.test(it.name.trim())) { legIntro = body; continue; }
    const main = e.acts.find(x => x.activation && x.activation.type && x.activation.type !== 'special' && x.activation.type !== 'none') || e.acts[0];
    const kind = (main && main.activation && main.activation.type) || '';
    if (!body && e.first('attack')) body = e.attackText(e.first('attack'), true) + '. ' + e.damageText(e.first('attack'), { extended: true, average: true }) + '.';
    let name = it.name.trim().replace(/\s+/g, ' ');
    const uses = sys.uses || {}, rec = (uses.recovery || [])[0] || {};
    if (!/\(/.test(name)) {
      if (rec.period === 'recharge') name += ' (Recharge ' + (num(rec.formula) >= 6 ? '6' : num(rec.formula) + '–6') + ')';
      else if (num(uses.max) && rec.period === 'day') name += ' (' + num(uses.max) + '/Day)';
      else if (num(uses.max) && (rec.period === 'sr' || rec.period === 'lr')) name += ' (' + num(uses.max) + '/' + (rec.period === 'sr' ? 'Short or Long Rest' : 'Long Rest') + ')';
      else if (/^legendary resistance$/i.test(name) && num(s.resources.legres && s.resources.legres.max)) name += ' (' + num(s.resources.legres.max) + '/Day)';
      else if (kind === 'legendary' && main && num(main.activation.value) > 1) name += ' (Costs ' + num(main.activation.value) + ' Actions)';
    }
    const sec = kind === 'action' ? 'actions' : kind === 'bonus' ? 'bonus' : kind === 'reaction' ? 'reactions' : kind === 'legendary' || kind === 'mythic' ? 'legendary' : kind === 'lair' ? 'lair' : it.type === 'weapon' ? 'actions' : 'traits';
    if (!body) { miss('empty text'); continue; }
    sections[sec].push({ n: name, t: body });
  }
  if (sections.legendary.length && !legIntro && num(s.resources.legact.max)) legIntro = entry({ name: '', system: {} }).enrich('[[lookup @resources.legact.label]]');

  /* Armour class: a stated number, or armour worn plus Dexterity. */
  const ac = (() => {
    const c = s.attributes.ac || {};
    if (c.calc === 'flat' || c.calc === 'natural') return { v: num(c.flat), note: c.calc === 'natural' && old && num(c.flat) !== 10 + M.dex ? 'natural armor' : '' };
    const worn = items.filter(x => x.type === 'equipment' && x.system.equipped !== false && x.system.armor && num(x.system.armor.value));
    const body = worn.find(x => ['light', 'medium', 'heavy'].includes(x.system.type && x.system.type.value));
    const shield = worn.find(x => (x.system.type && x.system.type.value) === 'shield');
    let v = 10 + M.dex; const names = [];
    if (body) { const k = body.system.type.value, base = num(body.system.armor.value) + num(body.system.armor.magicalBonus); v = k === 'light' ? base + M.dex : k === 'medium' ? base + Math.min(M.dex, 2) : base; names.push(body.name.toLowerCase()); }
    if (shield) { v += num(shield.system.armor.value) + num(shield.system.armor.magicalBonus); names.push('shield'); }
    if (c.calc && c.calc !== 'default' && !body) { if (c.flat) return { v: num(c.flat), note: '' }; miss('ac calc ' + c.calc); }
    return { v, note: old ? names.join(', ') : '' };
  })();

  const mv = s.attributes.movement || {};
  const speed = [num(mv.walk) + ' ft.'].concat(['burrow', 'climb', 'fly', 'swim'].filter(k => num(mv[k])).map(k => k + ' ' + num(mv[k]) + ' ft.' + (k === 'fly' && mv.hover ? ' (hover)' : ''))).join(', ');
  const saves = ABIL.filter(k => num(s.abilities[k].proficient)).map(k => ABIL_SHORT[k] + ' ' + signed(M[k] + pb * num(s.abilities[k].proficient))).join(', ');
  const skills = Object.keys(SKILL).filter(k => s.skills[k] && num(s.skills[k].value)).map(k => SKILL[k][0] + ' ' + signed(skillBonus(k))).join(', ');
  const sn = Object.assign({}, s.attributes.senses, (s.attributes.senses || {}).ranges);
  const senses = ['blindsight', 'darkvision', 'tremorsense', 'truesight'].filter(k => num(sn[k])).map(k => k + ' ' + num(sn[k]) + ' ft.').concat(sn.special ? [String(sn.special)] : []).concat(['passive Perception ' + (10 + skillBonus('prc'))]).join(', ');
  const tr = s.traits || {};
  const dmg = t => {
    if (!t) return '';
    const v = (t.value || []).slice(), by = t.bypasses || [], phys = ['bludgeoning', 'piercing', 'slashing'];
    const hasPhys = by.length && phys.every(p => v.includes(p));
    const rest = hasPhys ? v.filter(x => !phys.includes(x)) : v;
    const out = rest.slice();
    if (hasPhys) out.push('bludgeoning, piercing, and slashing from nonmagical attacks' + (by.includes('ada') ? " that aren't adamantine" : by.includes('sil') ? " that aren't silvered" : ''));
    if (t.custom) out.push(...String(t.custom).split(';').map(x => x.trim()).filter(Boolean));
    return (hasPhys ? [rest.join(', ')].filter(Boolean).concat(out.slice(rest.length)) : out).join(hasPhys ? '; ' : ', ');
  };
  const lg = tr.languages || {};
  const langs = (lg.value || []).filter(k => k !== 'custom').map(k => (k === 'ALL' ? 'All' : LANG[k] || cap(k))).concat(lg.custom ? String(lg.custom).split(';').map(x => x.trim()).filter(Boolean) : [])
    .concat(lg.communication && lg.communication.telepathy && num(lg.communication.telepathy.value) ? ['telepathy ' + num(lg.communication.telepathy.value) + ' ft.'] : []).join(', ');
  const ty = s.details.type || {};
  const kindText = (ty.swarm ? 'swarm of ' + (SIZE[ty.swarm] || cap(ty.swarm)) + ' ' + typeLabel + 's' : typeLabel) + (ty.subtype ? ' (' + String(ty.subtype).toLowerCase() + ')' : '');
  const crText = cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr);

  const b = { n: a.name, size: SIZE[tr.size] || cap(tr.size || 'Medium'), type: kindText, align: String(s.details.alignment || '').toLowerCase() || 'unaligned', ac: ac.v, hp: num(s.attributes.hp.max), hd: String(s.attributes.hp.formula || '').replace(/\s+/g, ' ').replace(/-/g, '−'), speed, abil: ABIL.map(k => A[k]), cr: crText, xp: XP[cr] || 0, pb };
  if (ac.note) b.acNote = ac.note;
  const opt = { saves, skills, vuln: dmg(tr.dv), res: dmg(tr.dr), imm: dmg(tr.di), cimm: (tr.ci && (tr.ci.value || []).concat(tr.ci.custom ? String(tr.ci.custom).split(';').map(x => x.trim()).filter(Boolean) : []).join(', ')) || '', senses, langs: langs || '—', legIntro };
  for (const k of Object.keys(opt)) if (opt[k]) b[k] = opt[k];
  for (const k of Object.keys(sections)) if (sections[k].length) b[k] = sections[k];
  if (!old && num(s.attributes.init && s.attributes.init.bonus)) b.init = signed(M.dex + num(s.attributes.init.bonus));
  return b;
}

const NAMES = new Map();
function index(dir) {
  for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) index(p); else if (f.endsWith('.yml')) { const t = readFileSync(p, 'utf8'); const id = /^_id: (\S+)/m.exec(t), n = /^name: (.+)$/m.exec(t); if (id && n) NAMES.set(id[1].replace(/['"]/g, ''), n[1].trim().replace(/^['"]|['"]$/g, '')); } }
}
index(join(src, 'packs', '_source'));

function load(dir, rules) {
  const res = [];
  /* Folders of player characters, spell effects and objects are passed over: they hold no monsters. */
  const walk = d => { for (const f of readdirSync(d).sort()) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!/premades|companions|conjurations|summons|magic-items|vehicles/i.test(f)) walk(p); } else if (f.endsWith('.yml') && f !== '_folder.yml') {
    let o; try { o = parseYaml(readFileSync(p, 'utf8')); } catch (e) { console.error('skipped ' + f + ': ' + e.message); continue; }
    if (!o || o.type !== 'npc' || !o.system) continue;
    const lic = o.system.source && o.system.source.license;
    if (lic && lic !== 'CC-BY-4.0') { console.error('skipped ' + f + ': licence ' + lic); continue; }
    try { res.push(convert(o, rules)); } catch (e) { console.error('failed ' + f + ': ' + e.message); }
  } } };
  walk(dir);
  const seen = new Set();
  return res.filter(b => !seen.has(b.n) && seen.add(b.n)).sort((x, y) => x.n.localeCompare(y.n));
}

const sets = [['srd51', '5.1', '2014', 'monsters'], ['srd52', '5.2', '2024', 'actors24']];
for (const [file, ver, rules, folder] of sets) {
  unresolved.clear();
  const list2 = load(join(src, 'packs', '_source', folder), rules);
  const head = '/* Monsters from the System Reference Document ' + ver + ' by Wizards of the Coast LLC, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/legalcode).\n   Built by tools/build-srd.mjs from the data in the Foundry dnd5e system. Do not edit by hand. */\n';
  const body = '(window.BMF = window.BMF || {}).srd = Object.assign(window.BMF.srd || {}, { ' + JSON.stringify(ver) + ': ' + JSON.stringify(list2) + ' });\n';
  if (!REPORT) writeFileSync(join(out, file + '.js'), head + body);
  console.log(file + ': ' + list2.length + ' monsters, ' + Math.round((head.length + body.length) / 1024) + ' KB' + (REPORT ? ' (not written)' : ''));
  const left = [...unresolved.entries()].sort((x, y) => y[1] - x[1]);
  if (left.length) console.log('  unresolved: ' + left.map(([k, v]) => v + '× ' + k).join('; '));
}
