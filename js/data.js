/* Battle-Map-Forge: shared helpers, portraits and the token library. */
window.BMF = window.BMF || {};
(function (B) {
  'use strict';

  const COLOURS = {
    red: '#d04a3c', blue: '#4a8fe0', green: '#4caf6a', gold: '#d4af37', yellow: '#e0c341',
    purple: '#8a5bd6', violet: '#8a5bd6', orange: '#e08a3c', teal: '#2fa8a0', cyan: '#3cc0d8',
    pink: '#e070a8', white: '#e8e4f0', black: '#3a3442', grey: '#8c8799', gray: '#8c8799',
    brown: '#8a6240', silver: '#b8bcc8', crimson: '#b0283c', lime: '#8bc34a'
  };
  const DEFAULT_COLOUR = COLOURS.blue;

  const util = {
    uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },
    clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); },
    num(v, def) { const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v); return Number.isFinite(n) ? n : def; },
    int(v, lo, hi, def) { const n = util.num(v, NaN); return Number.isFinite(n) ? util.clamp(Math.round(n), lo, hi) : def; },
    esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
    /* Returns a #rrggbb colour, or null when the text is not a colour this app knows. */
    colour(v) {
      if (typeof v !== 'string') return null;
      const s = v.trim().toLowerCase();
      if (!s) return null;
      if (COLOURS[s]) return COLOURS[s];
      let m = /^#?([0-9a-f]{6})$/.exec(s);
      if (m) return '#' + m[1];
      m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
      if (m) return '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3];
      return null;
    },
    rgba(hex, a) {
      const n = parseInt(hex.slice(1), 16);
      return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    },
    /* Normalises any token-like object into a valid token for a cols x rows board. */
    token(o, cols, rows) {
      const w = util.int(o.w, 1, Math.min(8, cols), 1), h = util.int(o.h, 1, Math.min(8, rows), 1);
      return {
        id: typeof o.id === 'string' && /^[\w-]{1,40}$/.test(o.id) ? o.id : util.uid(),
        name: String(o.name == null ? '' : o.name).trim().slice(0, 60) || 'Token',
        color: util.colour(o.color) || DEFAULT_COLOUR,
        img: typeof o.img === 'string' && o.img ? o.img : '',
        /* The linked stat block: a built-in monster by rules and name, or one of the user's own by id. */
        sb: typeof o.sb === 'string' && /^(srd:5\.[12]:.{1,80}|own:[A-Za-z0-9_-]{1,60})$/.test(o.sb) ? o.sb : '',
        hp: util.int(o.hp, 0, 99999, 0),
        vision: util.int(o.vision, 0, 60, 12),
        w, h,
        x: util.int(o.x, 0, cols - w, 0),
        y: util.int(o.y, 0, rows - h, 0),
        init: util.int(o.init, 0, 999, 0),
        inInit: !!o.inInit
      };
    }
  };
  B.util = util;
  B.COLOURS = COLOURS;
  B.DEFAULT_COLOUR = DEFAULT_COLOUR;

  /* ---------- Portraits (generated SVG, so the app needs no image files) ---------- */
  function svg(inner, bg1, bg2) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 100 100">' +
      '<defs><radialGradient id="g" cx="50%" cy="35%" r="80%"><stop offset="0" stop-color="' + bg1 + '"/><stop offset="1" stop-color="' + bg2 + '"/></radialGradient></defs>' +
      '<rect width="100" height="100" fill="url(#g)"/>' + inner + '</svg>');
  }

  function person(o) {
    const dark = 'rgba(0,0,0,.25)';
    let s = '';
    if (o.hair && o.hairStyle === 'long') s += '<path d="M27 42 Q20 82 32 90 L68 90 Q80 82 73 42Z" fill="' + o.hair + '"/>';
    s += '<path d="M10 100 Q12 73 50 70 Q88 73 90 100Z" fill="' + o.cloth + '"/>';
    if (o.trim) s += '<path d="M38 71 L50 88 L62 71" fill="none" stroke="' + o.trim + '" stroke-width="3.5"/>';
    s += '<rect x="42" y="60" width="16" height="14" rx="3" fill="' + o.skin + '"/><rect x="42" y="60" width="16" height="8" fill="' + dark + '"/>';
    if (o.ears === 'elf') s += '<path d="M30 44 L15 30 L31 55Z M70 44 L85 30 L69 55Z" fill="' + o.skin + '"/>';
    else if (o.ears === 'gob') s += '<path d="M31 44 L6 36 L31 56Z M69 44 L94 36 L69 56Z" fill="' + o.skin + '"/>';
    else s += '<circle cx="29" cy="48" r="4.5" fill="' + o.skin + '"/><circle cx="71" cy="48" r="4.5" fill="' + o.skin + '"/>';
    s += '<ellipse cx="50" cy="46" rx="21" ry="' + (o.round ? 21 : 24) + '" fill="' + o.skin + '"/>';
    if (o.hair && o.hairStyle !== 'bald') {
      s += '<path d="M28 46 Q25 19 50 19 Q75 19 72 46 Q66 31 50 32 Q34 31 28 46Z" fill="' + o.hair + '"/>';
      if (o.hairStyle === 'bun') s += '<circle cx="50" cy="16" r="8" fill="' + o.hair + '"/>';
      if (o.hairStyle === 'braids') s += '<path d="M28 44 Q22 62 27 80 L33 80 Q30 62 33 46Z M72 44 Q78 62 73 80 L67 80 Q70 62 67 46Z" fill="' + o.hair + '"/>';
    }
    if (o.skull) {
      s += '<ellipse cx="41.5" cy="46" rx="5.5" ry="6.5" fill="#14101a"/><ellipse cx="58.5" cy="46" rx="5.5" ry="6.5" fill="#14101a"/>' +
        '<path d="M50 52 L47 59 L53 59Z" fill="#14101a"/><path d="M40 64 H60 M44 61 V67 M48 61 V67 M52 61 V67 M56 61 V67" stroke="#14101a" stroke-width="1.6"/>';
    } else {
      const eye = o.eyes || '#1b1420';
      s += '<ellipse cx="42" cy="47" rx="2.8" ry="3.2" fill="' + eye + '"/><ellipse cx="58" cy="47" rx="2.8" ry="3.2" fill="' + eye + '"/>';
      s += '<path d="M37 ' + (o.angry ? 39 : 41) + ' L46 ' + (o.angry ? 43 : 41) + ' M63 ' + (o.angry ? 39 : 41) + ' L54 ' + (o.angry ? 43 : 41) + '" stroke="' + (o.hair || '#2a1d18') + '" stroke-width="2.2" stroke-linecap="round"/>';
      s += '<path d="M44 59 Q50 ' + (o.angry ? 57 : 62) + ' 56 59" stroke="#4a2420" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
    }
    if (o.beard) s += '<path d="M29 50 Q28 86 50 92 Q72 86 71 50 Q63 60 50 57 Q37 60 29 50Z" fill="' + o.beard + '"/><path d="M45 64 Q50 66 55 64" stroke="rgba(0,0,0,.35)" stroke-width="1.6" fill="none"/>';
    if (o.tusks) s += '<path d="M41 62 L39 52 L45 60Z M59 62 L61 52 L55 60Z" fill="#f3ead2"/>';
    if (o.hat === 'helm') s += '<path d="M26 46 Q24 14 50 14 Q76 14 74 46 L67 40 L53 40 L53 54 L47 54 L47 40 L33 40Z" fill="#a4adb8" stroke="#5d646d" stroke-width="1.5"/><path d="M50 14 V40" stroke="#5d646d" stroke-width="1.5"/>';
    if (o.hat === 'wizard') s += '<path d="M54 0 L70 27 L30 27Z" fill="' + o.hatColor + '"/><ellipse cx="50" cy="28" rx="30" ry="6.5" fill="' + o.hatColor + '"/><path d="M34 25 Q50 30 66 25" stroke="#e8c84a" stroke-width="2.5" fill="none"/>';
    if (o.hat === 'hood') s += '<path d="M20 76 Q12 12 50 10 Q88 12 80 76 Q78 40 50 27 Q22 40 20 76Z" fill="' + o.cloth + '"/>';
    if (o.hat === 'horned') s += '<path d="M28 42 Q26 18 50 18 Q74 18 72 42 Q62 32 50 33 Q38 32 28 42Z" fill="#7d8590"/><path d="M29 30 Q14 26 14 10 Q22 22 33 24Z M71 30 Q86 26 86 10 Q78 22 67 24Z" fill="#efe6cc"/>';
    if (o.hat === 'band') s += '<path d="M29 38 Q50 30 71 38 L71 43 Q50 35 29 43Z" fill="' + o.hatColor + '"/>';
    if (o.mask) s += '<path d="M30 52 Q50 48 70 52 L68 66 Q50 76 32 66Z" fill="' + o.mask + '"/>';
    return svg(s, o.bg1, o.bg2);
  }

  function beast(o) {
    let s = '';
    if (o.kind === 'spider') {
      for (let i = 0; i < 4; i++) {
        const y = 38 + i * 9, k = 8 + i * 6;
        s += '<path d="M38 ' + (50 + i * 3) + ' Q18 ' + (y - 14) + ' 6 ' + (y + k) + ' M62 ' + (50 + i * 3) + ' Q82 ' + (y - 14) + ' 94 ' + (y + k) + '" stroke="' + o.body + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
      }
      s += '<ellipse cx="50" cy="62" rx="22" ry="24" fill="' + o.body + '"/><circle cx="50" cy="38" r="14" fill="' + o.body + '"/>' +
        '<path d="M44 66 L50 56 L56 66 L50 78Z" fill="#c0392b"/>';
      [[44, 34, 3], [56, 34, 3], [39, 39, 2], [61, 39, 2], [47, 41, 1.6], [53, 41, 1.6]].forEach(e => { s += '<circle cx="' + e[0] + '" cy="' + e[1] + '" r="' + e[2] + '" fill="#ff5a4a"/>'; });
      s += '<path d="M45 49 L43 57 M55 49 L57 57" stroke="#efe6cc" stroke-width="2.4" stroke-linecap="round"/>';
    } else if (o.kind === 'dragon') {
      s += '<path d="M30 30 L14 4 L40 24Z M70 30 L86 4 L60 24Z" fill="#efe6cc"/>' +
        '<path d="M24 36 Q50 12 76 36 L70 66 Q62 92 50 94 Q38 92 30 66Z" fill="' + o.body + '"/>' +
        '<path d="M40 30 L50 20 L60 30 L54 62 L46 62Z" fill="rgba(0,0,0,.18)"/>' +
        '<path d="M31 44 L45 50 L33 53Z M69 44 L55 50 L67 53Z" fill="#ffd23a"/><path d="M38 47 V52 M62 47 V52" stroke="#1b1420" stroke-width="2"/>' +
        '<circle cx="45" cy="82" r="2.4" fill="#1b1420"/><circle cx="55" cy="82" r="2.4" fill="#1b1420"/>' +
        '<path d="M36 72 L38 80 L41 73 M64 72 L62 80 L59 73" fill="#efe6cc" stroke="#efe6cc" stroke-width="1.5"/>';
    } else {
      /* wolf, rat, kobold: a muzzle with ears */
      const ear = o.kind === 'rat'
        ? '<circle cx="28" cy="28" r="13" fill="' + o.body + '"/><circle cx="72" cy="28" r="13" fill="' + o.body + '"/><circle cx="28" cy="28" r="7" fill="' + o.inner + '"/><circle cx="72" cy="28" r="7" fill="' + o.inner + '"/>'
        : '<path d="M26 44 L22 8 L44 28Z M74 44 L78 8 L56 28Z" fill="' + o.body + '"/><path d="M29 34 L27 17 L38 28Z M71 34 L73 17 L62 28Z" fill="' + o.inner + '"/>';
      s += ear + '<path d="M22 40 Q50 14 78 40 Q76 62 62 78 Q50 92 38 78 Q24 62 22 40Z" fill="' + o.body + '"/>' +
        '<path d="M40 58 Q50 50 60 58 Q58 80 50 86 Q42 80 40 58Z" fill="' + o.inner + '"/>' +
        '<ellipse cx="50" cy="' + (o.kind === 'rat' ? 82 : 78) + '" rx="5" ry="3.6" fill="#1b1420"/>' +
        '<ellipse cx="38" cy="46" rx="3.6" ry="3" fill="' + (o.eyes || '#ffd23a') + '"/><ellipse cx="62" cy="46" rx="3.6" ry="3" fill="' + (o.eyes || '#ffd23a') + '"/>' +
        '<circle cx="38" cy="46" r="1.4" fill="#1b1420"/><circle cx="62" cy="46" r="1.4" fill="#1b1420"/>';
      if (o.kind === 'rat') s += '<path d="M46 86 V92 M54 86 V92" stroke="#efe6cc" stroke-width="3"/><path d="M40 80 L20 76 M40 83 L20 86 M60 80 L80 76 M60 83 L80 86" stroke="rgba(255,255,255,.5)" stroke-width="1"/>';
      if (o.kind === 'wolf') s += '<path d="M43 84 L45 90 L47 85 M57 84 L55 90 L53 85" fill="#efe6cc"/>';
    }
    return svg(s, o.bg1, o.bg2);
  }

  const P = {};
  const hero = (key, o) => { P[key] = person(o); };
  hero('fighter_m', { bg1: '#5a6d8c', bg2: '#1c2333', skin: '#e0ac86', hair: '#4a2f1c', cloth: '#7b8794', trim: '#c9a23a', hat: 'helm' });
  hero('fighter_f', { bg1: '#5a6d8c', bg2: '#1c2333', skin: '#eec3a2', hair: '#d8b15a', hairStyle: 'braids', cloth: '#7b8794', trim: '#c9a23a' });
  hero('ranger_m', { bg1: '#4f7a4a', bg2: '#14251a', skin: '#ecc9a4', hair: '#c9c2a0', hairStyle: 'long', ears: 'elf', cloth: '#2f5a34', trim: '#8a6240', eyes: '#2f6a4a' });
  hero('ranger_f', { bg1: '#4f7a4a', bg2: '#14251a', skin: '#f0d2b2', hair: '#8a4a24', hairStyle: 'long', ears: 'elf', cloth: '#2f5a34', trim: '#8a6240', eyes: '#2f6a4a', hat: 'band', hatColor: '#2f5a34' });
  hero('cleric_m', { bg1: '#b79a4a', bg2: '#33260f', skin: '#d99e7a', hair: '#8a3a1c', cloth: '#e6dfc8', trim: '#c9a23a', beard: '#a5451f', round: true });
  hero('cleric_f', { bg1: '#b79a4a', bg2: '#33260f', skin: '#e2ae8c', hair: '#b5552a', hairStyle: 'braids', cloth: '#e6dfc8', trim: '#c9a23a', round: true });
  hero('barb_m', { bg1: '#9a4a3a', bg2: '#2a1210', skin: '#7f9a62', hair: '#1c1a1a', cloth: '#5a4030', tusks: true, angry: true, hairStyle: 'bald' });
  hero('barb_f', { bg1: '#9a4a3a', bg2: '#2a1210', skin: '#8aa56c', hair: '#1c1a1a', hairStyle: 'bun', cloth: '#5a4030', tusks: true, angry: true });
  hero('wizard_m', { bg1: '#6a4aa8', bg2: '#1a1030', skin: '#ecc09c', hair: '#7a5a3a', cloth: '#4a2f8a', trim: '#e8c84a', hat: 'wizard', hatColor: '#4a2f8a', round: true });
  hero('wizard_f', { bg1: '#6a4aa8', bg2: '#1a1030', skin: '#f0cdb0', hair: '#c0703a', hairStyle: 'long', cloth: '#4a2f8a', trim: '#e8c84a', hat: 'wizard', hatColor: '#4a2f8a', round: true });
  hero('npc_smith', { bg1: '#8a6a4a', bg2: '#261a10', skin: '#d39a74', hair: '#3a2a20', cloth: '#5a3a24', beard: '#3a2a20', round: true, hat: 'band', hatColor: '#7a2f24' });
  hero('npc_merchant', { bg1: '#4a8a8a', bg2: '#102626', skin: '#e2b08a', hair: '#2a2020', cloth: '#1f6a6a', trim: '#e8c84a' });
  hero('npc_innkeeper', { bg1: '#a8704a', bg2: '#2a1a10', skin: '#f0c8a8', hair: '#6a3a20', hairStyle: 'bun', cloth: '#8a3a3a', trim: '#f0e6d0' });
  hero('npc_herbalist', { bg1: '#6aa86a', bg2: '#14301a', skin: '#f0d6b8', hair: '#e8e0c0', hairStyle: 'long', ears: 'elf', cloth: '#3a6a4a', trim: '#c0e08a', eyes: '#5a3a8a' });
  hero('goblin', { bg1: '#6a7a3a', bg2: '#1a200c', skin: '#7fae4a', cloth: '#4a3a24', ears: 'gob', hairStyle: 'bald', angry: true, eyes: '#c8281c', round: true });
  hero('orc', { bg1: '#5a5a4a', bg2: '#181814', skin: '#5f8a52', hair: '#1a1a1a', cloth: '#3a2a20', tusks: true, angry: true, eyes: '#c8281c' });
  hero('skeleton', { bg1: '#5a5a6a', bg2: '#14141c', skin: '#e8e2d0', cloth: '#3a3642', skull: true, hairStyle: 'bald' });
  hero('zombie', { bg1: '#4a5a4a', bg2: '#101810', skin: '#8fa58a', hair: '#3a3a2a', cloth: '#4a4238', eyes: '#e8e8d0', angry: true });
  hero('bandit', { bg1: '#6a5a4a', bg2: '#1c1610', skin: '#d8a880', hair: '#2a2018', cloth: '#3a3430', mask: '#8a2a24', hat: 'hood', angry: true });
  hero('hobgoblin', { bg1: '#8a4a2a', bg2: '#24100a', skin: '#c8683a', hair: '#1a1a1a', cloth: '#5a1c1c', ears: 'elf', tusks: true, angry: true, hat: 'horned', eyes: '#ffd23a' });
  hero('cultist', { bg1: '#5a2a5a', bg2: '#140a18', skin: '#cfa88a', cloth: '#3a1238', hat: 'hood', eyes: '#c8281c', hairStyle: 'bald', angry: true });
  hero('giant', { bg1: '#7ab0e0', bg2: '#1a2a4a', skin: '#a8b8d8', hair: '#f0f4ff', hairStyle: 'long', cloth: '#3a4a7a', trim: '#f0e08a', beard: '#f0f4ff', eyes: '#3ac8ff', angry: true });
  P.kobold = beast({ kind: 'kobold', bg1: '#8a5a3a', bg2: '#24140a', body: '#b8623a', inner: '#d8946a', eyes: '#ffe04a' });
  P.rat = beast({ kind: 'rat', bg1: '#6a6258', bg2: '#1a1814', body: '#7a6a5a', inner: '#c8a8a0', eyes: '#ff5a4a' });
  P.wolf = beast({ kind: 'wolf', bg1: '#5a6a7a', bg2: '#141a20', body: '#6a727c', inner: '#c8ccd2' });
  P.dragon = beast({ kind: 'dragon', bg1: '#c8502a', bg2: '#2a0c08', body: '#a01c1c' });
  P.spider = beast({ kind: 'spider', bg1: '#5a4a6a', bg2: '#120e18', body: '#1c1820' });
  B.portraits = P;

  /* Resolves a stored portrait value ("lib:key", a data URL or a web address) to something an <img> can load. */
  B.portraitSrc = function (img) {
    if (!img) return '';
    if (img.indexOf('lib:') === 0) return P[img.slice(4)] || '';
    return img;
  };

  /* ---------- Library ---------- */
  const C = COLOURS;
  const t = (key, name, sub, hp, vision, color, w) => ({ key, name, sub, hp, vision, color, w: w || 1, h: w || 1 });
  B.LIB = [
    { title: 'Default characters', items: [
      t('fighter_m', 'Aldric', 'Human Fighter', 45, 12, C.blue), t('fighter_f', 'Sigrun', 'Human Fighter', 45, 12, C.blue),
      t('ranger_m', 'Thalion', 'Elf Ranger', 38, 14, C.green), t('ranger_f', 'Sylva', 'Elf Ranger', 38, 14, C.green),
      t('cleric_m', 'Borin', 'Dwarf Cleric', 40, 12, C.gold), t('cleric_f', 'Freydis', 'Dwarf Cleric', 40, 12, C.gold),
      t('barb_m', 'Grok', 'Half-Orc Barbarian', 60, 10, C.red), t('barb_f', 'Ugga', 'Half-Orc Barbarian', 60, 10, C.red),
      t('wizard_m', 'Pip', 'Halfling Wizard', 30, 12, C.purple), t('wizard_f', 'Marnie', 'Halfling Wizard', 30, 12, C.purple)
    ] },
    { title: 'NPCs', items: [
      t('npc_smith', 'Marcus', 'Dwarf blacksmith', 22, 12, C.brown), t('npc_merchant', 'Elias', 'Human merchant', 12, 12, C.teal),
      t('npc_innkeeper', 'Rosalind', 'Human innkeeper', 14, 12, C.orange), t('npc_herbalist', 'Alba', 'Elf herbalist', 16, 14, C.lime)
    ] },
    { title: 'Monsters', items: [
      t('goblin', 'Goblin', 'Small humanoid', 7, 12, C.lime), t('orc', 'Orc', 'Humanoid', 15, 12, C.green),
      t('kobold', 'Kobold', 'Small humanoid', 5, 12, C.orange), t('rat', 'Giant Rat', 'Small beast', 2, 12, C.grey),
      t('wolf', 'Wolf', 'Beast', 11, 12, C.silver), t('skeleton', 'Skeleton', 'Undead', 13, 12, C.white),
      t('zombie', 'Zombie', 'Undead', 22, 12, C.teal), t('bandit', 'Bandit', 'Humanoid', 11, 12, C.brown),
      t('hobgoblin', 'Hobgoblin', 'Humanoid', 11, 12, C.crimson), t('cultist', 'Cultist', 'Humanoid', 9, 12, C.purple)
    ] },
    { title: 'Bosses', items: [
      t('dragon', 'Dragon', '3 × 3', 200, 12, C.crimson, 3), t('spider', 'Huge Spider', '3 × 3', 80, 12, C.violet, 3),
      t('giant', 'Storm Giant', '2 × 2', 162, 12, C.cyan, 2)
    ] }
  ];
  B.libItem = function (key) {
    for (const sec of B.LIB) for (const it of sec.items) if (it.key === key) return it;
    return null;
  };
})(window.BMF);
