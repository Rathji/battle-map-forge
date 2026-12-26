/* Battle-Map-Forge: scene file export and import. Everything here runs on this device. */
(function (B) {
  'use strict';
  const U = B.util;
  const MIN_SIDE = 4, MAX_SIDE = 80, MAX_WALLS = 1000, MAX_TOKENS = 500, FOUNDRY_GRID = 100;
  const FLAG = 'battle-map-forge';

  const isWebAddress = s => typeof s === 'string' && /^(https?:)?\/\//i.test(s);
  const isDataUrl = s => typeof s === 'string' && /^data:image\//i.test(s);
  const round3 = n => Math.round(n * 1000) / 1000;

  /* ---------- Export ---------- */
  function exportNative(S) {
    return {
      format: 'battle-map-forge', version: 1, exportedAt: new Date().toISOString(), name: S.name,
      board: { cols: S.cols, rows: S.rows },
      map: { id: S.map.id, name: S.map.name, src: S.map.src || null },
      tokens: S.tokens.map(t => Object.assign({}, t)),
      walls: S.walls.map(w => (w.door ? { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, door: true, open: !!w.open } : { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 })),
      fog: !!S.fog,
      initiative: { current: S.initCurrent, lowFirst: !!S.initAsc },
      notes: S.notes.map(n => Object.assign({}, n)),
      ended: !!S.ended,
      tiles: Object.assign({}, S.tiles),
      props: S.props.map(p => Object.assign({}, p)),
      assets: S.assets.map(a => Object.assign({}, a)),
      rules: S.rules
    };
  }

  /* Universal VTT: positions in grid cells, origin at the top-left, image embedded as base64. */
  function exportUVTT(S, imageBase64, pixelsPerGrid) {
    return {
      format: 0.3,
      resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: S.cols, y: S.rows }, pixels_per_grid: pixelsPerGrid },
      line_of_sight: S.walls.filter(w => !w.door).map(w => [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]),
      objects_line_of_sight: [],
      portals: S.walls.filter(w => w.door).map(w => ({
        position: { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 }, bounds: [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }],
        rotation: Math.atan2(w.y2 - w.y1, w.x2 - w.x1), closed: !w.open, freestanding: false
      })),
      environment: { baked_lighting: true, ambient_light: 'ffffffff' },
      lights: [],
      tokens: S.tokens.map(t => ({
        name: t.name, position: { x: t.x, y: t.y }, size: { x: t.w, y: t.h }, hp: t.hp, vision: t.vision, color: t.color,
        image: isWebAddress(t.img) ? t.img : (t.img && t.img.indexOf('lib:') === 0 ? t.img : ''),
        initiative: t.init, in_tracker: t.inInit, current: S.initCurrent === t.id, stat_block: t.sb || ''
      })),
      image: imageBase64 || ''
    };
  }

  /* Foundry scene: pixels at 100 per cell, no padding, token x/y at the top-left corner, size in cells. */
  function exportFoundry(S) {
    const g = FOUNDRY_GRID, src = isWebAddress(S.map.src) ? S.map.src : null;
    return {
      name: 'Battle-Map-Forge scene',
      width: S.cols * g, height: S.rows * g, padding: 0,
      grid: { type: 1, size: g, distance: 5, units: 'ft' },
      gridDistance: 5, gridUnits: 'ft',
      background: { src: src },
      img: src,
      backgroundColor: '#d9c8a2',
      tokenVision: !!S.fog, fogExploration: false, globalLight: !S.fog,
      walls: S.walls.map(w => ({
        c: [Math.round(w.x1 * g), Math.round(w.y1 * g), Math.round(w.x2 * g), Math.round(w.y2 * g)],
        move: 20, sight: 20, light: 20, sound: 20, door: w.door ? 1 : 0, ds: w.door && w.open ? 1 : 0, dir: 0
      })),
      tokens: S.tokens.map(t => {
        const tex = isWebAddress(t.img) ? t.img : null;
        const o = {
          name: t.name, x: t.x * g, y: t.y * g, width: t.w, height: t.h, displayName: 30, displayBars: 20,
          disposition: 0, actorLink: false,
          sight: { enabled: true, range: t.vision * 5 },
          flags: {}
        };
        o.flags[FLAG] = { hp: t.hp, vision: t.vision, color: t.color, initiative: t.init, inTracker: t.inInit, current: S.initCurrent === t.id, portrait: t.img && t.img.indexOf('lib:') === 0 ? t.img : '' };
        if (tex) { o.texture = { src: tex }; o.img = tex; }
        return o;
      }),
      lights: [], notes: [], sounds: [], drawings: [], tiles: [], templates: [],
      flags: { [FLAG]: { cols: S.cols, rows: S.rows, lowFirst: !!S.initAsc } }
    };
  }

  /* ---------- Import ---------- */
  function fail(msg) { const e = new Error(msg); e.friendly = true; throw e; }

  function side(v, what) {
    const n = U.num(v, NaN);
    if (!Number.isFinite(n) || n <= 0) fail('This file has no usable ' + what + ', so the board size is unknown.');
    return n;
  }

  /* Clamps a raw scene into this app's limits and reports what changed. */
  function finish(kind, label, raw, notes) {
    const cols = U.int(raw.cols, MIN_SIDE, MAX_SIDE, 22), rows = U.int(raw.rows, MIN_SIDE, MAX_SIDE, 17);
    if (cols !== Math.round(raw.cols) || rows !== Math.round(raw.rows)) {
      notes.push('The file asked for a ' + Math.round(raw.cols) + ' × ' + Math.round(raw.rows) + ' board. It was limited to ' + cols + ' × ' + rows + '.');
    }
    let walls = [];
    for (const w of raw.walls) {
      const x1 = U.clamp(U.num(w.x1, NaN), 0, cols), y1 = U.clamp(U.num(w.y1, NaN), 0, rows);
      const x2 = U.clamp(U.num(w.x2, NaN), 0, cols), y2 = U.clamp(U.num(w.y2, NaN), 0, rows);
      if ([x1, y1, x2, y2].some(Number.isNaN)) continue;
      if (Math.abs(x1 - x2) < 1e-4 && Math.abs(y1 - y2) < 1e-4) continue;
      const o = { id: U.uid(), x1: round3(x1), y1: round3(y1), x2: round3(x2), y2: round3(y2) };
      if (w.door) { o.door = true; o.open = !!w.open; }
      walls.push(o);
    }
    if (walls.length > MAX_WALLS) { notes.push('The file holds ' + walls.length + ' walls. The first ' + MAX_WALLS + ' were kept.'); walls = walls.slice(0, MAX_WALLS); }
    let rawTokens = raw.tokens;
    if (rawTokens.length > MAX_TOKENS) { notes.push('The file holds ' + rawTokens.length + ' tokens. The first ' + MAX_TOKENS + ' were kept.'); rawTokens = rawTokens.slice(0, MAX_TOKENS); }
    const seen = new Set(), idMap = new Map();
    const tokens = rawTokens.filter(t => t && typeof t === 'object').map(t => {
      const tok = U.token(t, cols, rows);
      const old = tok.id;
      if (seen.has(tok.id)) tok.id = U.uid();
      seen.add(tok.id);
      if (!idMap.has(old)) idMap.set(old, tok.id);
      return tok;
    });
    let cur = raw.initCurrent != null && idMap.has(raw.initCurrent) ? idMap.get(raw.initCurrent) : null;
    const curTok = tokens.find(t => t.id === cur);
    if (!curTok || !curTok.inInit) cur = null;
    if (!cur) { const first = tokens.filter(t => t.inInit).sort((a, b) => raw.initAsc ? a.init - b.init : b.init - a.init)[0]; cur = first ? first.id : null; }
    const notesList = (Array.isArray(raw.notes) ? raw.notes : []).filter(n => n && typeof n.text === 'string').slice(-500).map(n => ({
      id: typeof n.id === 'string' ? n.id : U.uid(), name: String(n.name || 'Dungeon Master').slice(0, 30), text: n.text.slice(0, 400), t: U.num(n.t, Date.now())
    }));
    const design = B.kit.clean(raw.design, cols, rows);
    const res = {
      kind, label, notes,
      scene: {
        name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 40) : '',
        cols, rows, tokens, walls, tiles: design.tiles, props: design.props, assets: design.assets,
        map: raw.map, fog: !!raw.fog, initCurrent: cur, initAsc: !!raw.initAsc, notes: notesList, ended: !!raw.ended
      }
    };
    /* Only a Battle-Map-Forge file says which rules its table used. Any other file leaves the table's rules as they are. */
    if (raw.rules === '5.1' || raw.rules === '5.2') res.scene.rules = raw.rules;
    return res;
  }

  function parseNative(o) {
    if (!o.board || !Array.isArray(o.tokens) || !Array.isArray(o.walls)) fail('This Battle-Map-Forge file is incomplete. It needs a board, tokens and walls.');
    const m = o.map && typeof o.map === 'object' ? o.map : {};
    let map;
    if (B.maps.isBuiltIn(m.id)) map = { id: m.id, name: B.maps.name(m.id), src: null };
    else if (typeof m.src === 'string' && m.src) map = { id: 'custom', name: String(m.name || 'Custom map').slice(0, 60), src: m.src };
    else map = { id: 'dungeon', name: 'Dungeon', src: null };
    const init = o.initiative || {};
    return finish('native', 'Battle-Map-Forge', {
      cols: side(o.board.cols, 'column count'), rows: side(o.board.rows, 'row count'),
      tokens: o.tokens, walls: o.walls, map, fog: o.fog, initCurrent: init.current, initAsc: init.lowFirst, notes: o.notes, ended: o.ended,
      design: { tiles: o.tiles, props: o.props, assets: o.assets }, name: o.name, rules: o.rules
    }, []);
  }

  function base64Mime(b64) {
    if (b64.indexOf('/9j/') === 0) return 'image/jpeg';
    if (b64.indexOf('UklGR') === 0) return 'image/webp';
    if (b64.indexOf('R0lGOD') === 0) return 'image/gif';
    return 'image/png';
  }

  function parseUVTT(o) {
    const res = o.resolution, notes = [];
    const cols = side(res.map_size && res.map_size.x, 'map width'), rows = side(res.map_size && res.map_size.y, 'map height');
    const ox = U.num(res.map_origin && res.map_origin.x, 0), oy = U.num(res.map_origin && res.map_origin.y, 0);
    const walls = [];
    const poly = (line, door, open) => {
      if (!Array.isArray(line)) return;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i];
        if (a && b) walls.push({ x1: a.x - ox, y1: a.y - oy, x2: b.x - ox, y2: b.y - oy, door: !!door, open: !!open });
      }
    };
    (Array.isArray(o.line_of_sight) ? o.line_of_sight : []).forEach(l => poly(l));
    (Array.isArray(o.objects_line_of_sight) ? o.objects_line_of_sight : []).forEach(l => poly(l));
    const portals = Array.isArray(o.portals) ? o.portals : [];
    portals.forEach(p => { if (p && Array.isArray(p.bounds)) poly(p.bounds, true, p.closed === false); });
    if (portals.length) notes.push(portals.length + ' door' + (portals.length === 1 ? ' was' : 's were') + ' imported. Click a door in Move mode to open or close it.');
    if (Array.isArray(o.lights) && o.lights.length) notes.push(o.lights.length + ' light' + (o.lights.length === 1 ? ' was' : 's were') + ' dropped. This app has no lighting.');
    let cur = null, anyInit = false;
    const tokens = (Array.isArray(o.tokens) ? o.tokens : []).filter(t => t && typeof t === 'object').map(t => {
      const pos = t.position || t, size = t.size || {};
      const id = U.uid();
      if (t.current) cur = id;
      if (t.in_tracker) anyInit = true;
      return {
        id, name: t.name, x: U.num(pos.x, 0) - ox, y: U.num(pos.y, 0) - oy, w: size.x || t.w, h: size.y || t.h,
        hp: t.hp, vision: t.vision, color: t.color, img: t.image || t.img || '', init: t.initiative, inInit: !!t.in_tracker, sb: t.stat_block
      };
    });
    let map = { id: 'dungeon', name: 'Dungeon', src: null };
    if (typeof o.image === 'string' && o.image.length > 32) {
      const b64 = o.image.replace(/^data:image\/[a-z+]+;base64,/i, '').replace(/\s+/g, '');
      map = { id: 'custom', name: 'Imported map', src: 'data:' + base64Mime(b64) + ';base64,' + b64 };
    } else notes.push('The file holds no map image, so the scene sits on the plain grid.');
    void anyInit;
    return finish('uvtt', 'Universal VTT', { cols, rows, tokens, walls, map, fog: false, initCurrent: cur, initAsc: false, notes: [], ended: false }, notes);
  }

  function dig(o, path) {
    for (const k of path) { if (o == null || typeof o !== 'object') return undefined; o = o[k]; }
    return o;
  }

  function parseFoundry(o) {
    const notes = [];
    const g = U.num(typeof o.grid === 'object' && o.grid ? o.grid.size : o.grid, 100);
    if (!(g > 0)) fail('This Foundry scene has an invalid grid size.');
    const dist = U.num(typeof o.grid === 'object' && o.grid ? o.grid.distance : o.gridDistance, 5) || 5;
    const width = side(o.width, 'scene width'), height = side(o.height, 'scene height');
    const pad = U.clamp(U.num(o.padding, 0), 0, 0.5);
    const padX = Math.ceil(pad * width / g) * g, padY = Math.ceil(pad * height / g) * g;
    const walls = (Array.isArray(o.walls) ? o.walls : []).filter(w => w && Array.isArray(w.c) && w.c.length >= 4).map(w => ({
      x1: (w.c[0] - padX) / g, y1: (w.c[1] - padY) / g, x2: (w.c[2] - padX) / g, y2: (w.c[3] - padY) / g, door: w.door > 0, open: w.door > 0 && w.ds === 1
    }));
    const doors = (Array.isArray(o.walls) ? o.walls : []).filter(w => w && w.door > 0).length;
    if (doors) notes.push(doors + ' door' + (doors === 1 ? ' was' : 's were') + ' imported. Click a door in Move mode to open or close it.');
    if (Array.isArray(o.lights) && o.lights.length) notes.push(o.lights.length + ' light' + (o.lights.length === 1 ? ' was' : 's were') + ' dropped. This app has no lighting.');
    let cur = null;
    const tokens = (Array.isArray(o.tokens) ? o.tokens : []).filter(t => t && typeof t === 'object').map(t => {
      const f = dig(t, ['flags', FLAG]) || {};
      const hp = [f.hp, dig(t, ['delta', 'system', 'attributes', 'hp', 'value']), dig(t, ['actorData', 'system', 'attributes', 'hp', 'value']),
        dig(t, ['actorData', 'data', 'attributes', 'hp', 'value']), dig(t, ['bar1', 'value'])].find(v => Number.isFinite(Number(v)) && v !== null && v !== '');
      let vision = f.vision;
      if (vision == null) {
        const range = U.num(dig(t, ['sight', 'range']), NaN);
        const old = Math.max(U.num(t.dimSight, 0), U.num(t.brightSight, 0));
        const d = Number.isFinite(range) && range > 0 ? range : old;
        vision = d > 0 ? d / dist : undefined;
      }
      const id = U.uid();
      if (f.current) cur = id;
      return {
        id, name: t.name, x: (U.num(t.x, 0) - padX) / g, y: (U.num(t.y, 0) - padY) / g,
        w: U.num(t.width, 1), h: U.num(t.height, 1), hp, vision, color: f.color,
        img: f.portrait || dig(t, ['texture', 'src']) || t.img || '', init: f.initiative, inInit: !!f.inTracker
      };
    });
    const src = dig(o, ['background', 'src']) || (typeof o.img === 'string' ? o.img : '');
    let map = { id: 'dungeon', name: 'Dungeon', src: null };
    if (src) map = { id: 'custom', name: String(o.name || 'Imported map').slice(0, 60), src };
    else notes.push('The scene names no map image, so it sits on the plain grid.');
    return finish('foundry', 'Foundry VTT', {
      cols: width / g, rows: height / g, tokens, walls, map, fog: !!o.tokenVision,
      initCurrent: cur, initAsc: !!dig(o, ['flags', FLAG, 'lowFirst']), notes: [], ended: false
    }, notes);
  }

  /* Reads scene file text. Throws an Error with a friendly message when the file is not a scene. */
  function parse(text) {
    let o;
    try { o = JSON.parse(String(text).replace(/^\uFEFF/, '')); }
    catch (e) { fail('This file could not be read as a scene. It is not valid JSON.'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) fail('This file is not a scene. A scene file holds one map with its grid and walls.');
    try {
      if (o.format === 'battle-map-forge') return parseNative(o);
      if (o.resolution && typeof o.resolution === 'object' && o.resolution.map_size) return parseUVTT(o);
      if ((Array.isArray(o.walls) || Array.isArray(o.tokens)) && o.width != null && o.height != null) return parseFoundry(o);
    } catch (e) {
      if (e.friendly) throw e;
      fail('This scene file is damaged and could not be read.');
    }
    fail('This file format is not recognised. Supported files: Battle-Map-Forge .json, Universal VTT .uvtt or .df2vtt, and Foundry VTT scene .json.');
  }

  B.io = { exportNative, exportUVTT, exportFoundry, parse, isWebAddress, isDataUrl, MIN_SIDE, MAX_SIDE, MAX_WALLS };
})(window.BMF);
