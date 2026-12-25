/* Battle-Map-Forge: built-in map backgrounds, painted in the browser from seeded noise. */
(function (B) {
  'use strict';

  function hash(x, y, s) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, s, oct) {
    let amp = 0.5, f = 1, t = 0, n = 0;
    for (let i = 0; i < oct; i++) { t += amp * vnoise(x * f, y * f, s + i * 17); n += amp; amp *= 0.5; f *= 2; }
    return t / n;
  }
  const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

  /* Each painter takes a position in grid cells (x 0..22, y 0..17) and a per-pixel grain value. */
  const PAINT = {
    grass(x, y, g) {
      const n = fbm(x * 0.32, y * 0.32, 1, 4), m = fbm(x * 1.7, y * 1.7, 2, 3);
      let c = mul(mix([52, 96, 40], [118, 158, 66], n), 0.82 + 0.36 * m);
      const dirt = ss(0.66, 0.74, fbm(x * 0.22 + 9, y * 0.22, 3, 3));
      c = mix(c, [132, 112, 72], dirt * 0.55);
      if (g > 0.9975) c = g > 0.999 ? [240, 232, 200] : [236, 204, 78];
      return c;
    },
    meadow(x, y, g) {
      const dx = (x - 11) / 11, dy = (y - 8.5) / 8.5;
      const r = Math.sqrt(dx * dx + dy * dy) + (fbm(x * 0.45, y * 0.45, 5, 3) - 0.5) * 0.55;
      const m = fbm(x * 1.8, y * 1.8, 6, 3);
      let c = mul(mix([74, 124, 52], [150, 182, 86], 1 - ss(0.2, 0.75, r)), 0.84 + 0.32 * m);
      const py = 8.5 + Math.sin(x * 0.42) * 1.6 + (fbm(x * 0.6, 0, 7, 2) - 0.5) * 1.5;
      const path = 1 - ss(0.35, 0.95, Math.abs(y - py));
      c = mix(c, mul([168, 140, 96], 0.85 + 0.3 * m), path * 0.8);
      const canopy = ss(0.86, 1.0, r);
      const leaf = fbm(x * 2.6, y * 2.6, 8, 3);
      c = mix(c, mul(mix([20, 50, 26], [52, 98, 44], leaf), 0.8 + 0.4 * ss(0.4, 0.7, leaf)), canopy);
      c = mul(c, 1 - 0.35 * ss(0.78, 0.9, r) * (1 - canopy));
      if (g > 0.9972 && canopy < 0.1 && path < 0.2) c = g > 0.9988 ? [246, 240, 214] : [228, 120, 150];
      return c;
    },
    caves(x, y, g) {
      const n = fbm(x * 0.27, y * 0.27, 9, 4);
      const open = ss(0.44, 0.52, n), m = fbm(x * 1.5, y * 1.5, 10, 3);
      const floor = mul(mix([84, 76, 66], [132, 122, 104], m), 0.75 + 0.5 * ss(0.5, 0.68, n));
      const wall = mul(mix([18, 15, 22], [48, 42, 52], fbm(x * 2.2, y * 2.2, 11, 3)), 0.8 + 0.4 * g);
      let c = mix(wall, floor, open);
      const pool = ss(0.74, 0.78, n);
      c = mix(c, mix([28, 70, 86], [52, 118, 132], m), pool * 0.9);
      return c;
    },
    avernus(x, y, g) {
      const m = fbm(x * 1.4, y * 1.4, 22, 3);
      let c = mul(mix([36, 12, 12], [104, 38, 26], fbm(x * 0.45, y * 0.45, 20, 4)), 0.75 + 0.5 * m);
      const ridge = 1 - Math.abs(2 * fbm(x * 0.3, y * 0.3, 21, 4) - 1);
      c = mix(c, [150, 30, 12], ss(0.8, 0.93, ridge) * 0.7);
      c = mix(c, mix([255, 106, 20], [255, 220, 110], ss(0.955, 0.995, ridge)), ss(0.92, 0.96, ridge));
      c = mul(c, 0.94 + 0.12 * g);
      return c;
    }
  };

  const PARCHMENT = [217, 200, 162];
  const LIST = [
    { id: 'dungeon', name: 'Dungeon' },
    { id: 'grass', name: 'Grass Plains' },
    { id: 'meadow', name: 'Meadow Clearing' },
    { id: 'caves', name: 'Underground Caves' },
    { id: 'avernus', name: 'Avernus Hellscape' }
  ];
  const COLS = 22, ROWS = 17;

  function paint(id, pxPerCell) {
    const w = COLS * pxPerCell, h = ROWS * pxPerCell;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const im = ctx.createImageData(w, h), d = im.data, fn = PAINT[id];
    let i = 0;
    for (let py = 0; py < h; py++) {
      const y = (py + 0.5) / pxPerCell;
      for (let px = 0; px < w; px++) {
        const c = fn((px + 0.5) / pxPerCell, y, hash(px, py, 99));
        d[i++] = c[0]; d[i++] = c[1]; d[i++] = c[2]; d[i++] = 255;
      }
    }
    ctx.putImageData(im, 0, 0);
    return cv;
  }

  const full = {}, thumbs = {};
  B.maps = {
    list: LIST,
    parchment: 'rgb(' + PARCHMENT.join(',') + ')',
    name(id) { const m = LIST.find(m => m.id === id); return m ? m.name : 'Custom map'; },
    isBuiltIn(id) { return LIST.some(m => m.id === id); },
    /* Full-size canvas for a built-in map. The plain dungeon grid has no image, so it returns null. */
    canvas(id) {
      if (!PAINT[id]) return null;
      if (!full[id]) full[id] = paint(id, 40);
      return full[id];
    },
    thumb(id) {
      if (thumbs[id]) return thumbs[id];
      let cv;
      if (PAINT[id]) cv = paint(id, 6);
      else {
        cv = document.createElement('canvas');
        cv.width = COLS * 6; cv.height = ROWS * 6;
        const c = cv.getContext('2d');
        c.fillStyle = B.maps.parchment; c.fillRect(0, 0, cv.width, cv.height);
        c.strokeStyle = 'rgba(70,48,24,.45)'; c.lineWidth = 0.5; c.beginPath();
        for (let x = 0; x <= COLS; x++) { c.moveTo(x * 6, 0); c.lineTo(x * 6, cv.height); }
        for (let y = 0; y <= ROWS; y++) { c.moveTo(0, y * 6); c.lineTo(cv.width, y * 6); }
        c.stroke();
      }
      return (thumbs[id] = cv.toDataURL('image/png'));
    }
  };
})(window.BMF);
