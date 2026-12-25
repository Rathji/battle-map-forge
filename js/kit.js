/* Battle-Map-Forge: the map-building kit. Ground tiles are painted from seeded noise, objects are drawn as SVG. */
(function (B) {
  'use strict';
  const U = B.util;
  const P = 4, TPX = 48;            // a tile texture repeats every 4 cells and holds 48 pixels per cell
  const MAX_ASSETS = 60, MAX_PROPS = 2000, MAX_ASSET_CHARS = 1500000;
  const MIN_SIZE = 0.25, MAX_SIZE = 40;

  /* ---------- Noise that repeats every P cells, so neighbouring tiles join without a seam ---------- */
  function hash(x, y, s) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const wrap = (v, n) => ((v % n) + n) % n;
  function pnoise(x, y, s, per) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const x0 = wrap(xi, per), x1 = wrap(xi + 1, per), y0 = wrap(yi, per), y1 = wrap(yi + 1, per);
    const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  /* f: lattice points per cell at the first octave. */
  function fbm(u, v, s, oct, f) {
    let amp = 0.5, t = 0, n = 0;
    for (let i = 0; i < oct; i++) { t += amp * pnoise(u * f, v * f, s + i * 17, P * f); n += amp; amp *= 0.5; f *= 2; }
    return t / n;
  }
  const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const frac = x => x - Math.floor(x);

  /* Jittered stones: returns [distance to the stone edge, stone id hash]. n stones per cell side. */
  function stones(u, v, n, s) {
    const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y), per = P * n;
    let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j, wx = wrap(cx, per), wy = wrap(cy, per);
      const px = cx + 0.2 + 0.6 * hash(wx, wy, s), py = cy + 0.2 + 0.6 * hash(wx, wy, s + 1);
      const d = Math.hypot(x - px, y - py);
      if (d < d1) { d2 = d1; d1 = d; id = hash(wx, wy, s + 2); } else if (d < d2) d2 = d;
    }
    return [d2 - d1, id];
  }

  /* Each painter takes a position in cells (0..4) and a per-pixel grain value, and returns a colour. */
  const PAINT = {
    grass(u, v, g) {
      let c = mul(mix([56, 102, 42], [112, 152, 64], fbm(u, v, 1, 3, 1)), 0.84 + 0.32 * fbm(u, v, 2, 2, 5));
      if (g > 0.996) c = g > 0.9985 ? [236, 228, 190] : [226, 198, 76];
      return c;
    },
    dirt(u, v, g) {
      const c = mul(mix([98, 74, 48], [140, 110, 74], fbm(u, v, 3, 3, 1)), 0.84 + 0.3 * fbm(u, v, 4, 2, 6));
      return g > 0.99 ? mul(c, 0.7) : c;
    },
    road(u, v, g) {
      const c = mul(mix([146, 124, 90], [182, 160, 120], fbm(u, v, 5, 3, 1)), 0.88 + 0.22 * fbm(u, v, 6, 2, 7));
      return g > 0.985 ? mul(c, g > 0.995 ? 1.18 : 0.76) : c;
    },
    sand(u, v, g) {
      const rip = 0.5 + 0.5 * Math.sin((v + 0.6 * fbm(u, v, 7, 2, 1)) * Math.PI * 4);
      return mul(mix([204, 180, 124], [228, 208, 156], fbm(u, v, 8, 3, 1)), 0.93 + 0.08 * rip + 0.04 * g);
    },
    snow(u, v, g) {
      return mul(mix([214, 224, 238], [250, 252, 255], fbm(u, v, 9, 3, 1)), 0.96 + 0.05 * g);
    },
    water(u, v) {
      const n = fbm(u, v, 10, 3, 1), r = 1 - Math.abs(2 * fbm(u, v, 11, 3, 2) - 1);
      return mix(mix([26, 78, 118], [56, 132, 164], n), [190, 226, 236], ss(0.86, 0.98, r) * 0.65);
    },
    lava(u, v, g) {
      const r = 1 - Math.abs(2 * fbm(u, v, 12, 4, 1) - 1);
      let c = mul(mix([48, 14, 10], [110, 36, 22], fbm(u, v, 13, 3, 2)), 0.9 + 0.2 * g);
      c = mix(c, [200, 52, 14], ss(0.6, 0.82, r));
      return mix(c, mix([255, 130, 24], [255, 226, 120], ss(0.93, 0.99, r)), ss(0.82, 0.92, r));
    },
    cavefloor(u, v, g) {
      return mul(mix([86, 78, 68], [130, 120, 102], fbm(u, v, 14, 3, 1)), 0.82 + 0.3 * fbm(u, v, 15, 2, 6) + 0.04 * g);
    },
    rock(u, v, g) {
      return mul(mix([30, 26, 36], [72, 64, 78], fbm(u, v, 16, 4, 2)), 0.8 + 0.4 * g);
    },
    flagstone(u, v, g) {
      const fu = frac(u), fv = frac(v), d = Math.min(fu, 1 - fu, fv, 1 - fv);
      const k = 0.82 + 0.3 * hash(Math.floor(u), Math.floor(v), 17);
      const c = mul(mix([118, 114, 108], [150, 146, 138], fbm(u, v, 18, 2, 5)), k * (0.96 + 0.08 * g));
      return mix([62, 58, 56], c, ss(0.012, 0.05, d));
    },
    cobble(u, v, g) {
      const s = stones(u, v, 3, 19);
      const c = mul(mix([104, 100, 98], [156, 150, 142], s[1]), 0.92 + 0.14 * g);
      return mix([52, 48, 46], c, ss(0.03, 0.16, s[0]));
    },
    planks(u, v, g) {
      const row = Math.floor(v * 4), fr = frac(v * 4), k = hash(row, 0, 20);
      const joint = frac((u + k * P) / 2);
      let c = mul(mix([112, 78, 44], [158, 114, 66], k), 0.9 + 0.18 * pnoise(u * 2, v * 32, 21, P * 2) + 0.04 * g);
      if (fr < 0.07 || fr > 0.96 || joint < 0.012) c = mul(c, 0.45);
      return c;
    },
    dark() { return [14, 12, 18]; }
  };

  const TILES = [
    { key: 'grass', name: 'Grass' }, { key: 'dirt', name: 'Dirt' }, { key: 'road', name: 'Road' }, { key: 'cobble', name: 'Cobblestone' },
    { key: 'flagstone', name: 'Stone floor' }, { key: 'planks', name: 'Wood floor' }, { key: 'cavefloor', name: 'Cave floor' }, { key: 'rock', name: 'Dark rock' },
    { key: 'water', name: 'Water' }, { key: 'lava', name: 'Lava' }, { key: 'sand', name: 'Sand' }, { key: 'snow', name: 'Snow' }, { key: 'dark', name: 'Darkness' }
  ];

  const tileCv = {}, tileThumbs = {};
  /* A 4 × 4 cell texture. Cell (x, y) of the board uses the square at (x mod 4, y mod 4). */
  function tileCanvas(key) {
    if (tileCv[key]) return tileCv[key];
    const fn = PAINT[key];
    if (!fn) return null;
    const n = P * TPX, cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const c = cv.getContext('2d'), im = c.createImageData(n, n), d = im.data;
    let i = 0;
    for (let py = 0; py < n; py++) for (let px = 0; px < n; px++) {
      const col = fn((px + 0.5) / TPX, (py + 0.5) / TPX, hash(px, py, 99));
      d[i++] = col[0]; d[i++] = col[1]; d[i++] = col[2]; d[i++] = 255;
    }
    c.putImageData(im, 0, 0);
    return (tileCv[key] = cv);
  }
  function tileThumb(key) {
    if (tileThumbs[key]) return tileThumbs[key];
    const src = tileCanvas(key), cv = document.createElement('canvas');
    cv.width = cv.height = 72;
    cv.getContext('2d').drawImage(src, 0, 0, TPX * 1.5, TPX * 1.5, 0, 0, 72, 72);
    return (tileThumbs[key] = cv.toDataURL('image/png'));
  }

  /* ---------- Objects, seen from above. One cell is 100 units. ---------- */
  const W1 = '#8a5a2b', W2 = '#5e3b1a', W3 = '#b07a3f', OUT = '#2a1a0c';
  const sh = (x, y, w, h, r) => "<rect x='" + (x + 4) + "' y='" + (y + 6) + "' width='" + w + "' height='" + h + "' rx='" + (r || 6) + "' fill='#000' opacity='.3'/>";
  const shc = (cx, cy, r) => "<circle cx='" + (cx + 4) + "' cy='" + (cy + 6) + "' r='" + r + "' fill='#000' opacity='.3'/>";
  const box = (x, y, w, h, fill, r, sw) => "<rect x='" + x + "' y='" + y + "' width='" + w + "' height='" + h + "' rx='" + (r == null ? 6 : r) + "' fill='" + fill + "' stroke='" + OUT + "' stroke-width='" + (sw || 3) + "'/>";
  const circ = (cx, cy, r, fill, sw) => "<circle cx='" + cx + "' cy='" + cy + "' r='" + r + "' fill='" + fill + "' stroke='" + OUT + "' stroke-width='" + (sw == null ? 3 : sw) + "'/>";
  const line = (d, col, w) => "<path d='" + d + "' fill='none' stroke='" + (col || OUT) + "' stroke-width='" + (w || 2) + "' stroke-linecap='round'/>";
  const shape = (d, fill, sw) => "<path d='" + d + "' fill='" + fill + "' stroke='" + OUT + "' stroke-width='" + (sw == null ? 3 : sw) + "' stroke-linejoin='round'/>";

  const O = (key, name, w, h, body) => ({ key, name, w, h, body });
  const GROUPS = [
    { title: 'Furniture', items: [
      O('table', 'Table', 2, 1, sh(8, 10, 184, 80) + box(8, 10, 184, 80, W1) + line('M10 36H190M10 62H190', W2, 2)),
      O('roundtable', 'Round table', 2, 2, shc(100, 100, 86) + circ(100, 100, 86, W1) + circ(100, 100, 60, 'none', 2) + line('M100 14V186M14 100H186', W2, 1.5)),
      O('chair', 'Chair', 0.5, 0.5, sh(8, 8, 34, 36, 4) + box(8, 12, 34, 32, W3, 4, 2.5) + box(6, 5, 38, 10, W2, 4, 2.5)),
      O('bench', 'Bench', 2, 0.5, sh(6, 8, 188, 34, 4) + box(6, 8, 188, 34, W3, 4) + line('M8 25H192', W2, 1.5)),
      O('bed', 'Bed', 1, 2, sh(8, 8, 84, 184) + box(8, 8, 84, 184, W2) + box(14, 14, 72, 172, '#e9e2d0', 4, 2) + box(22, 20, 56, 30, '#fbf8ee', 8, 2) + box(14, 66, 72, 120, '#9b2f2f', 4, 2) + line('M14 84H86', '#c9a24a', 4)),
      O('chest', 'Chest', 1, 0.5, sh(8, 5, 84, 40, 5) + box(8, 5, 84, 40, W1, 5) + line('M30 6V44M70 6V44', '#c9a24a', 5) + box(44, 18, 12, 14, '#e2c257', 2, 2)),
      O('barrel', 'Barrel', 1, 1, shc(50, 50, 38) + circ(50, 50, 38, W1) + circ(50, 50, 30, W3, 2) + line('M32 26V74M44 21V79M56 21V79M68 26V74', W2, 1.5) + circ(50, 50, 38, 'none', 5)),
      O('crate', 'Crate', 1, 1, sh(12, 12, 76, 76, 3) + box(12, 12, 76, 76, W3, 3) + box(22, 22, 56, 56, W1, 2, 2) + line('M22 22L78 78M78 22L22 78', W2, 5)),
      O('bookshelf', 'Bookshelf', 2, 0.5, sh(4, 4, 192, 42, 3) + box(4, 4, 192, 42, W2, 3) +
        [['#7a2e2e', 12, 22], ['#2e5a7a', 36, 18], ['#3f7a3a', 56, 26], ['#c9a24a', 84, 14], ['#5a3a7a', 100, 24], ['#7a2e2e', 126, 20], ['#2e5a7a', 148, 16], ['#3f7a3a', 166, 22]]
          .map(b => "<rect x='" + b[1] + "' y='10' width='" + b[2] + "' height='30' fill='" + b[0] + "' stroke='" + OUT + "' stroke-width='1.5'/>").join('')),
      O('rug', 'Rug', 2, 3, box(10, 10, 180, 280, '#8c2f39', 6) + box(26, 26, 148, 248, 'none', 4, 4).replace(OUT, '#e2c257') + shape('M100 80L150 150L100 220L50 150Z', '#e2c257', 2) + shape('M100 112L126 150L100 188L74 150Z', '#8c2f39', 2)),
      O('throne', 'Throne', 1, 1, sh(14, 10, 72, 80) + box(14, 22, 72, 68, '#6a4a1e') + box(24, 34, 52, 50, '#8c2f39', 4, 2) + box(10, 8, 80, 20, '#c9a24a', 5) + circ(20, 18, 6, '#e2c257', 2) + circ(80, 18, 6, '#e2c257', 2))
    ] },
    { title: 'Food and small items', items: [
      O('roast', 'Roast platter', 0.5, 0.5, circ(25, 25, 22, '#cfcfd4', 2) + circ(25, 25, 16, '#e6e6ea', 1) + "<ellipse cx='25' cy='25' rx='13' ry='9' fill='#a5562a' stroke='" + OUT + "' stroke-width='1.5'/>" + line('M34 20L42 13', '#f3ead8', 4) + circ(14, 34, 3, '#5d9a3a', 1) + circ(20, 37, 3, '#d9602b', 1)),
      O('bread', 'Bread', 0.5, 0.5, "<ellipse cx='29' cy='29' rx='18' ry='11' fill='#000' opacity='.3'/><ellipse cx='25' cy='25' rx='19' ry='12' fill='#c98a3c' stroke='" + OUT + "' stroke-width='2'/>" + line('M15 21L19 29M23 19L27 30M31 19L35 29', '#f0d49a', 2.5)),
      O('tankard', 'Tankard', 0.5, 0.5, shc(24, 26, 13) + line('M34 25H44', '#8a8a92', 6) + circ(24, 25, 14, '#8a8a92', 2) + circ(24, 25, 10, '#e9c35a', 1.5) + circ(21, 22, 3, '#fff6d8', 0)),
      O('fruit', 'Fruit bowl', 0.5, 0.5, shc(25, 26, 19) + circ(25, 25, 20, W3, 2) + circ(25, 25, 15, W2, 1) + circ(19, 21, 7, '#c0392b', 1) + circ(31, 22, 7, '#e2a11c', 1) + circ(25, 32, 7, '#6aa33a', 1)),
      O('plate', 'Plate of food', 0.5, 0.5, shc(25, 26, 19) + circ(25, 25, 20, '#ecebe4', 2) + circ(25, 25, 14, '#f8f7f1', 1) + circ(20, 22, 6, '#a5562a', 1) + circ(30, 28, 5, '#e3c66a', 1) + circ(29, 19, 4, '#5d9a3a', 1)),
      O('candle', 'Candle', 0.5, 0.5, "<circle cx='25' cy='25' r='24' fill='#ffd76a' opacity='.28'/>" + circ(25, 25, 10, '#b9912e', 2) + circ(25, 25, 6, '#f4efdf', 1.5) + circ(25, 25, 3, '#ff9d2e', 0)),
      O('coins', 'Coin pile', 0.5, 0.5, [[16, 30], [28, 33], [34, 22], [22, 20], [26, 27], [14, 21], [36, 31]].map(p => circ(p[0], p[1], 6, '#e2c257', 1.5)).join('') + circ(25, 25, 6, '#f0d98a', 1.5)),
      O('book', 'Open book', 0.5, 0.5, sh(5, 10, 40, 30, 2) + box(5, 10, 40, 30, '#6a3a1e', 2, 2) + box(7, 12, 17, 26, '#f3ead8', 1, 1) + box(26, 12, 17, 26, '#f3ead8', 1, 1) + line('M10 18H21M10 23H21M10 28H21M29 18H40M29 23H40M29 28H40', '#8a7a66', 1)),
      O('bottle', 'Bottles', 0.5, 0.5, shc(18, 20, 9) + shc(33, 32, 8) + circ(18, 19, 10, '#2f6d4a', 2) + circ(18, 19, 4, '#173826', 1) + circ(33, 31, 8, '#6b2d5c', 2) + circ(33, 31, 3, '#341229', 1))
    ] },
    { title: 'Outdoors', items: [
      O('tree', 'Tree', 2, 2, shc(104, 106, 84) + shape('M100 14C132 8 150 30 168 44C192 62 190 98 180 122C172 150 150 178 116 184C84 192 56 178 36 156C14 132 10 98 24 70C36 44 66 20 100 14Z', '#2f6b2c') +
        shape('M96 40C122 34 146 52 150 78C156 104 140 132 112 140C84 148 56 132 50 104C44 76 66 46 96 40Z', '#3f8a38', 0) + shape('M92 60C108 56 122 66 124 82C126 98 114 110 98 112C82 114 70 102 68 88C66 74 78 62 92 60Z', '#56a64a', 0) + circ(100, 100, 7, '#4a3018', 2)),
      O('pine', 'Pine tree', 2, 2, shc(104, 106, 80) + shape('M100 10L122 58L172 40L146 88L190 100L146 114L170 164L120 144L100 190L80 144L30 164L54 114L10 100L54 88L28 40L78 58Z', '#1f4d2e') +
        shape('M100 46L114 78L146 70L130 98L156 104L128 116L138 142L108 128L100 152L90 128L62 142L72 116L44 104L70 98L54 70L86 78Z', '#2f6b3c', 0) + circ(100, 100, 6, '#4a3018', 2)),
      O('bush', 'Bush', 1, 1, shc(52, 54, 38) + shape('M50 10C66 6 80 16 86 30C96 44 92 64 82 76C70 90 48 94 32 86C14 78 6 58 12 40C18 24 32 12 50 10Z', '#3a7a34') + circ(40, 40, 12, '#52983f', 0) + circ(62, 56, 10, '#52983f', 0) + circ(58, 30, 4, '#d94a6a', 0) + circ(34, 62, 4, '#d94a6a', 0)),
      O('rock', 'Rock', 1, 1, shape('M24 80L12 54L22 28L48 14L76 20L90 46L84 74L58 88Z', '#000', 0).replace("fill='#000'", "fill='#000' opacity='.3' transform='translate(4 6)'") + shape('M24 80L12 54L22 28L48 14L76 20L90 46L84 74L58 88Z', '#84807c') + shape('M30 60L26 40L48 24L70 30L74 50L52 62Z', '#a3a09a', 0) + line('M48 24L52 62M26 40L12 54M74 50L84 74', '#5c5956', 2)),
      O('log', 'Fallen log', 2, 0.5, sh(8, 8, 184, 34, 16) + box(8, 8, 184, 34, '#6e4a26', 16) + line('M30 18H150M40 30H170', W2, 2) + "<ellipse cx='184' cy='25' rx='9' ry='16' fill='#c9a06a' stroke='" + OUT + "' stroke-width='2.5'/><ellipse cx='184' cy='25' rx='4' ry='8' fill='none' stroke='" + W1 + "' stroke-width='1.5'/>"),
      O('stump', 'Tree stump', 1, 1, shc(52, 54, 34) + shape('M50 12L64 18L80 22L84 40L92 54L80 66L74 84L54 82L36 90L26 72L10 60L18 44L16 26L34 22Z', '#6e4a26') + circ(50, 50, 24, '#c9a06a', 2) + circ(50, 50, 15, 'none', 1.5) + circ(50, 50, 7, 'none', 1.5)),
      O('campfire', 'Campfire', 1, 1, "<circle cx='50' cy='50' r='49' fill='#ff9d2e' opacity='.22'/>" + [0, 45, 90, 135, 180, 225, 270, 315].map(a => circ(50 + 34 * Math.cos(a * Math.PI / 180), 50 + 34 * Math.sin(a * Math.PI / 180), 9, '#8a8682', 2)).join('') +
        circ(50, 50, 25, '#2a1a12', 2) + line('M34 38L66 62M66 38L34 62', '#5e3b1a', 8) + shape('M50 30C60 42 66 50 58 62C54 68 44 68 40 60C34 50 44 44 50 30Z', '#ff7a1a', 0) + shape('M50 44C55 50 57 55 53 60C50 63 46 62 45 58C43 53 48 50 50 44Z', '#ffe08a', 0)),
      O('tent', 'Tent', 2, 2, sh(16, 16, 168, 168, 4) + box(16, 16, 168, 168, '#a8905e', 4) + shape('M16 16L100 100L16 184Z', '#8c764a', 2) + shape('M184 16L100 100L184 184Z', '#bfa772', 2) + line('M100 16V184', OUT, 4) + shape('M84 184L100 140L116 184Z', '#3a2c1c', 2)),
      O('well', 'Well', 1, 1, shc(52, 54, 40) + circ(50, 50, 42, '#8a8682') + circ(50, 50, 30, '#1d3d52', 2) + circ(44, 44, 8, '#3f7391', 0) + line('M50 8V20M50 80V92M8 50H20M80 50H92M20 20L29 29M71 71L80 80M80 20L71 29M29 71L20 80', '#5c5956', 2) + line('M6 50H94', W2, 6)),
      O('cart', 'Cart', 1, 2, sh(20, 14, 60, 120, 4) + box(6, 28, 12, 40, '#3a2a1a', 3, 2) + box(82, 28, 12, 40, '#3a2a1a', 3, 2) + box(6, 84, 12, 40, '#3a2a1a', 3, 2) + box(82, 84, 12, 40, '#3a2a1a', 3, 2) +
        box(18, 14, 64, 122, W1, 4) + box(26, 22, 48, 106, W3, 2, 2) + line('M26 48H74M26 75H74M26 102H74', W2, 2) + line('M36 136V190M64 136V190', W2, 6) + line('M32 188H68', W2, 6)),
      O('hay', 'Hay bale', 1, 1, sh(10, 18, 80, 64, 8) + box(10, 18, 80, 64, '#d9b64a', 8) + line('M34 18V82M66 18V82', '#8a5a2b', 4) + line('M16 30H28M40 44H60M72 34H84M18 62H30M42 70H58M72 66H86M44 28H58', '#b08f2e', 2)),
      O('fence', 'Fence', 2, 0.5, line('M6 18H194M6 32H194', W1, 7) + [8, 68, 128, 188].map(x => box(x - 6, 8, 12, 34, W2, 3, 2)).join('')),
      O('boat', 'Rowing boat', 1, 2, shape('M54 12C82 44 90 96 84 150C82 176 70 190 54 192C38 190 26 176 24 150C18 96 26 44 54 12Z', '#000', 0).replace("fill='#000'", "fill='#000' opacity='.3'") + shape('M50 8C78 40 86 92 80 146C78 172 66 186 50 188C34 186 22 172 20 146C14 92 22 40 50 8Z', W1) +
        shape('M50 28C68 54 72 96 68 142C66 160 60 170 50 172C40 170 34 160 32 142C28 96 32 54 50 28Z', W3, 2) + box(26, 84, 48, 12, W2, 2, 2) + box(30, 134, 40, 12, W2, 2, 2) + line('M4 70L46 92M96 70L54 92', '#d9c8a2', 4)),
      O('bridge', 'Plank bridge', 2, 3, sh(12, 4, 176, 292, 2) + box(12, 4, 176, 292, W1, 2) + line([28, 52, 76, 100, 124, 148, 172, 196, 220, 244, 268].map(y => 'M12 ' + y + 'H188').join(''), W2, 2.5) + box(6, 2, 14, 296, W2, 3) + box(180, 2, 14, 296, W2, 3))
    ] },
    { title: 'Dungeon', items: [
      O('stairs', 'Stairs', 1, 2, box(6, 4, 88, 192, '#6e6a66', 2) + [0, 1, 2, 3, 4, 5, 6, 7].map(i => "<rect x='8' y='" + (6 + i * 23.5) + "' width='84' height='23.5' fill='rgb(" + (168 - i * 15) + ',' + (164 - i * 15) + ',' + (158 - i * 15) + ")' stroke='" + OUT + "' stroke-width='1.5'/>").join('')),
      O('door', 'Door', 1, 0.5, sh(4, 14, 92, 22, 2) + box(4, 14, 92, 22, W1, 2) + line('M27 15V35M50 15V35M73 15V35', W2, 2) + box(0, 8, 10, 34, '#6e6a66', 2, 2) + box(90, 8, 10, 34, '#6e6a66', 2, 2) + circ(80, 25, 4, '#e2c257', 1.5)),
      O('pillar', 'Pillar', 1, 1, sh(12, 12, 76, 76, 4) + box(12, 12, 76, 76, '#8a8682', 4) + circ(50, 50, 30, '#b4b0aa') + circ(50, 50, 20, '#c9c5be', 1.5)),
      O('statue', 'Statue', 1, 1, sh(14, 14, 72, 72, 4) + box(14, 14, 72, 72, '#77736f', 4) + "<ellipse cx='50' cy='54' rx='24' ry='15' fill='#b4b0aa' stroke='" + OUT + "' stroke-width='2.5'/>" + circ(50, 48, 11, '#cfcbc4', 2.5) + line('M26 54L18 34M74 54L80 70', '#b4b0aa', 7)),
      O('altar', 'Altar', 2, 1, sh(8, 12, 184, 76, 4) + box(8, 12, 184, 76, '#8a8682', 4) + box(20, 22, 160, 56, '#a8a49e', 2, 2) + box(70, 12, 60, 76, '#6b2d5c', 0, 2) + circ(100, 50, 12, '#e2c257', 2) + circ(36, 50, 7, '#f4efdf', 2) + circ(164, 50, 7, '#f4efdf', 2) + circ(36, 50, 3, '#ff9d2e', 0) + circ(164, 50, 3, '#ff9d2e', 0)),
      O('brazier', 'Brazier', 1, 1, "<circle cx='50' cy='50' r='49' fill='#ff9d2e' opacity='.25'/>" + shc(50, 50, 28) + circ(50, 50, 30, '#3c3a40') + circ(50, 50, 22, '#1c1a1e', 2) + shape('M50 30C60 40 64 50 58 60C54 66 44 66 40 58C36 48 46 42 50 30Z', '#ff7a1a', 0) + shape('M50 44C54 49 55 54 52 58C50 60 47 59 46 56C45 52 48 49 50 44Z', '#ffe08a', 0)),
      O('trapdoor', 'Trapdoor', 1, 1, box(10, 10, 80, 80, W2, 3) + box(16, 16, 68, 68, W1, 2, 2) + line('M33 16V84M50 16V84M67 16V84', W2, 2) + line('M16 30H84M16 70H84', '#3c3a40', 6) + circ(50, 76, 5, 'none', 3)),
      O('pit', 'Pit', 2, 2, shape('M100 8L150 20L188 60L190 110L166 164L112 192L56 180L16 140L8 84L40 30Z', '#5c5956') + shape('M100 28L140 38L170 70L170 108L150 150L108 172L64 162L34 130L28 88L54 46Z', '#15121a', 2) + shape('M100 52L128 60L146 82L144 108L130 132L104 146L76 138L58 118L56 92L72 64Z', '#06050a', 0)),
      O('fountain', 'Fountain', 2, 2, shc(102, 104, 88) + circ(100, 100, 90, '#8a8682') + circ(100, 100, 74, '#2f7391', 2) + circ(100, 100, 52, 'none', 1.5).replace(OUT, '#8fc4d8') + circ(100, 100, 34, 'none', 1.5).replace(OUT, '#8fc4d8') + circ(100, 100, 20, '#b4b0aa') + circ(100, 100, 9, '#d6eef6', 2)),
      O('sarcophagus', 'Sarcophagus', 1, 2, shape('M34 12H74L90 46L78 192H30L18 46Z', '#000', 0).replace("fill='#000'", "fill='#000' opacity='.3'") + shape('M30 8H70L86 42L74 188H26L14 42Z', '#8a8682') + shape('M36 20H64L74 44L66 176H34L26 44Z', '#a8a49e', 2) + line('M50 40V110M36 62H64', '#5c5956', 5)),
      O('circle', 'Magic circle', 2, 2, "<circle cx='100' cy='100' r='96' fill='#7a4fd0' opacity='.18'/>" + circ(100, 100, 90, 'none', 4).replace(OUT, '#b89cff') + circ(100, 100, 70, 'none', 2).replace(OUT, '#b89cff') +
        "<path d='M100 30L160.6 135L39.4 135Z M100 170L39.4 65L160.6 65Z' fill='none' stroke='#d9c8ff' stroke-width='3'/>" + circ(100, 100, 14, '#d9c8ff', 0).replace("fill='#d9c8ff'", "fill='#d9c8ff' opacity='.7'")),
      O('rubble', 'Rubble', 1, 1, [[28, 30, 16], [58, 24, 12], [72, 50, 17], [42, 60, 19], [22, 68, 10], [66, 78, 11], [48, 38, 9]].map((p, i) =>
        shape('M' + (p[0] - p[2]) + ' ' + (p[1] + p[2] * 0.4) + 'L' + (p[0] - p[2] * 0.5) + ' ' + (p[1] - p[2] * 0.8) + 'L' + (p[0] + p[2] * 0.7) + ' ' + (p[1] - p[2] * 0.6) + 'L' + (p[0] + p[2]) + ' ' + (p[1] + p[2] * 0.3) + 'L' + (p[0] + p[2] * 0.2) + ' ' + (p[1] + p[2] * 0.9) + 'Z', i % 2 ? '#9a9690' : '#7c7874', 2)).join('')),
      O('bones', 'Bones', 0.5, 0.5, line('M8 12L40 40M40 12L10 38', '#e9e2d0', 5) + circ(25, 22, 10, '#f3ead8', 2) + circ(21, 21, 2.5, OUT, 0) + circ(29, 21, 2.5, OUT, 0) + box(21, 29, 8, 6, '#f3ead8', 1, 1.5)),
      O('blood', 'Blood stain', 1, 1, "<path d='M50 16C66 14 80 26 82 42C90 52 86 70 74 76C66 90 44 90 34 80C18 78 10 60 18 46C16 30 32 16 50 16Z' fill='#6e0f12' opacity='.8'/><circle cx='88' cy='78' r='5' fill='#6e0f12' opacity='.8'/><circle cx='14' cy='24' r='4' fill='#6e0f12' opacity='.8'/><circle cx='80' cy='18' r='3' fill='#6e0f12' opacity='.8'/>"),
      O('web', 'Cobweb', 1, 1, line('M4 4L96 96M4 4L96 40M4 4L40 96M4 4L96 8M4 4L8 96', '#e8e6ee', 1.5) + line('M30 6C32 16 22 28 6 30M56 7C58 30 34 54 7 56M82 8C84 44 48 80 8 82', '#e8e6ee', 1.5)),
      O('crystal', 'Crystals', 1, 1, "<circle cx='50' cy='52' r='44' fill='#58d0e0' opacity='.2'/>" + shape('M50 10L66 44L50 78L34 44Z', '#58d0e0') + shape('M24 40L38 60L26 86L12 62Z', '#3aa7c0') + shape('M76 44L90 64L78 90L64 66Z', '#7fe3ee') + line('M50 10V78M24 40V86M76 44V90', '#d6f6fa', 1.5))
    ] }
  ];
  const OBJ = {};
  GROUPS.forEach(g => g.items.forEach(o => { OBJ[o.key] = o; }));
  const objSrcCache = {};
  function objSrc(key) {
    const o = OBJ[key];
    if (!o) return '';
    if (!objSrcCache[key]) {
      const w = o.w * 100, h = o.h * 100;
      objSrcCache[key] = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 " + w + ' ' + h + "' width='" + w * 2 + "' height='" + h * 2 + "'>" + o.body + '</svg>');
    }
    return objSrcCache[key];
  }

  /* ---------- Checking design data that comes from a save or a file ---------- */
  const ID = /^[\w-]{1,40}$/, CELL = /^(\d{1,3}),(\d{1,3})$/, IMG = /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i;
  /* Returns { tiles, props, assets } holding only entries this app can draw, inside the board. */
  function clean(d, cols, rows) {
    d = d && typeof d === 'object' ? d : {};
    const assets = [], seen = new Set();
    for (const a of Array.isArray(d.assets) ? d.assets : []) {
      if (assets.length >= MAX_ASSETS) break;
      if (!a || typeof a !== 'object' || !ID.test(a.id) || seen.has(a.id)) continue;
      if (a.kind !== 'tile' && a.kind !== 'object') continue;
      if (typeof a.src !== 'string' || a.src.length > MAX_ASSET_CHARS || !IMG.test(a.src)) continue;
      seen.add(a.id);
      assets.push({ id: a.id, kind: a.kind, name: String(a.name || 'Imported').slice(0, 40), src: a.src,
        w: U.clamp(U.num(a.w, 1), MIN_SIZE, MAX_SIZE), h: U.clamp(U.num(a.h, 1), MIN_SIZE, MAX_SIZE) });
    }
    const has = (k, kind) => typeof k === 'string' && k.indexOf('a:') === 0 && assets.some(a => a.kind === kind && a.id === k.slice(2));
    const tiles = {};
    if (d.tiles && typeof d.tiles === 'object' && !Array.isArray(d.tiles)) {
      for (const k of Object.keys(d.tiles)) {
        const m = CELL.exec(k), v = d.tiles[k];
        if (!m || +m[1] >= cols || +m[2] >= rows) continue;
        if (Object.prototype.hasOwnProperty.call(PAINT, v) || has(v, 'tile')) tiles[+m[1] + ',' + +m[2]] = v;
      }
    }
    const props = [], ids = new Set();
    for (const p of Array.isArray(d.props) ? d.props : []) {
      if (props.length >= MAX_PROPS) break;
      if (!p || typeof p !== 'object') continue;
      if (!Object.prototype.hasOwnProperty.call(OBJ, p.k) && !has(p.k, 'object')) continue;
      const x = U.num(p.x, NaN), y = U.num(p.y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      let id = ID.test(p.id) && !ids.has(p.id) ? p.id : U.uid();
      ids.add(id);
      props.push({ id, k: p.k, x: U.clamp(x, 0, cols), y: U.clamp(y, 0, rows),
        w: U.clamp(U.num(p.w, 1), MIN_SIZE, MAX_SIZE), h: U.clamp(U.num(p.h, 1), MIN_SIZE, MAX_SIZE),
        r: wrap(Math.round(U.num(p.r, 0)), 360), fx: !!p.fx, b: !!p.b });
    }
    return { tiles, props, assets };
  }

  B.kit = {
    tiles: TILES, groups: GROUPS, P, TPX, MAX_ASSETS, MAX_PROPS, MIN_SIZE, MAX_SIZE,
    isTile: k => Object.prototype.hasOwnProperty.call(PAINT, k),
    obj: k => (Object.prototype.hasOwnProperty.call(OBJ, k) ? OBJ[k] : null),
    tileCanvas, tileThumb, objSrc, clean
  };
})(window.BMF);
