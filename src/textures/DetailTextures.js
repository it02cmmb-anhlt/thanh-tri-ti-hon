const hasDom = () => typeof document !== 'undefined' && typeof document.createElement === 'function';

const hash2 = (x, y, salt = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453123;
  return n - Math.floor(n);
};

function makeCanvas(w, h) {
  if (!hasDom()) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Seamless neutral-light hand-hewn timber planks (256x256) so oak/darkWood tints stay true.
 */
export function createWoodGrainCanvases() {
  const size = 256;
  const col = makeCanvas(size, size);
  const hgt = makeCanvas(size, size);
  if (!col || !hgt) return null;

  const cCtx = col.getContext('2d');
  const hCtx = hgt.getContext('2d');
  cCtx.fillStyle = '#ddd6cc';
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#b4b4b4';
  hCtx.fillRect(0, 0, size, size);

  const planks = 4;
  const plankH = size / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * plankH;
    const tone = Math.floor(224 + (hash2(p, 1, 7) - 0.5) * 26);
    const g = cCtx.createLinearGradient(0, y0, 0, y0 + plankH);
    g.addColorStop(0, `rgb(${tone + 10},${tone + 7},${tone + 3})`);
    g.addColorStop(0.88, `rgb(${tone - 4},${tone - 6},${tone - 9})`);
    g.addColorStop(1, `rgb(${tone - 22},${tone - 24},${tone - 26})`);
    cCtx.fillStyle = g;
    cCtx.fillRect(0, y0, size, plankH - 2);

    // Fine wood grain fibers
    for (let i = 0; i < 20; i++) {
      const fy = y0 + 3 + (i / 20) * (plankH - 7);
      const amp = 1.4 + hash2(p, i, 13) * 2.2;
      const freq = Math.PI * 2 * (1 + (i % 2));
      const phase = hash2(p, i, 19) * Math.PI * 2;
      cCtx.strokeStyle = i % 3 === 0 ? 'rgba(255,252,244,0.22)' : 'rgba(62,48,38,0.16)';
      cCtx.lineWidth = 1.1 + (i % 2) * 0.5;
      cCtx.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const y = fy + Math.sin((x / size) * freq + phase) * amp;
        if (x === 0) cCtx.moveTo(x, y);
        else cCtx.lineTo(x, y);
      }
      cCtx.stroke();
    }

    // Subtle wood knot
    const kx = 28 + hash2(p, 5, 29) * (size - 56);
    const ky = y0 + plankH * (0.3 + hash2(p, 8, 31) * 0.4);
    cCtx.strokeStyle = 'rgba(72,56,44,0.22)';
    cCtx.lineWidth = 1.4;
    for (let r = 1; r <= 3; r++) {
      cCtx.beginPath();
      cCtx.ellipse(kx, ky, r * 4.5, r * 2.1, 0, 0, Math.PI * 2);
      cCtx.stroke();
    }

    // Plank seam line & recessed height
    cCtx.fillStyle = 'rgba(42,32,26,0.48)';
    cCtx.fillRect(0, y0 + plankH - 2.2, size, 2.2);
    hCtx.fillStyle = '#383838';
    hCtx.fillRect(0, y0 + plankH - 2.5, size, 2.5);
    hCtx.fillStyle = '#d4d4d4';
    hCtx.fillRect(0, y0 + 2, size, plankH - 6);
  }
  return { colorCanvas: col, heightCanvas: hgt };
}

/**
 * Seamless dressed ashlar limestone blocks (256x256) with neutral-light base for palette trim tints.
 */
export function createTrimStoneCanvases() {
  const size = 256;
  const col = makeCanvas(size, size);
  const hgt = makeCanvas(size, size);
  if (!col || !hgt) return null;

  const cCtx = col.getContext('2d');
  const hCtx = hgt.getContext('2d');
  cCtx.fillStyle = '#c8c3ba';
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#484848';
  hCtx.fillRect(0, 0, size, size);

  const rows = 4, cols = 2, rowH = size / rows, colW = size / cols;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const shift = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols + 1; c++) {
      const wc = ((c % cols) + cols) % cols;
      const s = hash2(r, wc, 23);
      const x = c * colW + shift;
      const pad = 2.6, w = colW - pad * 2, h = rowH - pad * 2;
      const lum = Math.floor(236 + (s - 0.5) * 20);

      const g = cCtx.createLinearGradient(x, y + pad, x, y + pad + h);
      g.addColorStop(0, `rgb(${Math.min(255, lum + 8)},${Math.min(255, lum + 7)},${Math.min(255, lum + 5)})`);
      g.addColorStop(1, `rgb(${lum - 10},${lum - 11},${lum - 13})`);
      cCtx.fillStyle = g;
      cCtx.beginPath(); cCtx.roundRect(x + pad, y + pad, w, h, 4); cCtx.fill();

      for (let k = 0; k < 12; k++) {
        const sx = x + pad + 4 + hash2(r + k, wc, 41) * (w - 8);
        const sy = y + pad + 4 + hash2(r, wc + k, 47) * (h - 8);
        cCtx.fillStyle = k % 2 ? 'rgba(255,255,250,0.22)' : 'rgba(92,86,78,0.12)';
        cCtx.fillRect(sx, sy, 2, 2);
      }

      const hv = Math.floor(204 + s * 36);
      hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hCtx.beginPath(); hCtx.roundRect(x + pad, y + pad, w, h, 4); hCtx.fill();
    }
  }
  return { colorCanvas: col, heightCanvas: hgt };
}

/**
 * Seamless cozy courtyard flagstones (256x256) with rounded joints and faint moss flecks.
 */
export function createPavingCanvases() {
  const size = 256;
  const col = makeCanvas(size, size);
  const hgt = makeCanvas(size, size);
  if (!col || !hgt) return null;

  const cCtx = col.getContext('2d');
  const hCtx = hgt.getContext('2d');
  cCtx.fillStyle = '#aba292';
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#303030';
  hCtx.fillRect(0, 0, size, size);

  const rows = 4, cols = 4, rowH = size / rows, colW = size / cols;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const shift = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols + 1; c++) {
      const wc = ((c % cols) + cols) % cols;
      const s1 = hash2(r, wc, 61), s2 = hash2(r, wc, 73);
      const x = c * colW + shift, pad = 3.2, w = colW - pad * 2, h = rowH - pad * 2, rad = 9 + s2 * 4;
      const lum = Math.floor(228 + (s1 - 0.5) * 26);

      cCtx.fillStyle = `rgb(${lum},${lum - 2},${lum - 5})`;
      cCtx.beginPath(); cCtx.roundRect(x + pad, y + pad, w, h, rad); cCtx.fill();
      cCtx.strokeStyle = 'rgba(255,252,242,0.34)';
      cCtx.lineWidth = 1.6;
      cCtx.beginPath(); cCtx.roundRect(x + pad + 1.5, y + pad + 1.5, w - 3, h - 3, rad - 1); cCtx.stroke();

      const hv = Math.floor(196 + s1 * 44);
      hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hCtx.beginPath(); hCtx.roundRect(x + pad, y + pad, w, h, rad); hCtx.fill();

      if (s1 > 0.65) {
        cCtx.fillStyle = 'rgba(112,148,84,0.32)';
        cCtx.beginPath(); cCtx.arc(x + pad + w * s2, y + rowH - 2, 4.2, 0, Math.PI * 2); cCtx.fill();
      }
    }
  }
  return { colorCanvas: col, heightCanvas: hgt };
}

/**
 * Warm leaded cottage-window glass texture (128x128) with subtle diamond lattice mullions.
 */
export function createWindowPaneCanvas() {
  const size = 128;
  const c = makeCanvas(size, size);
  if (!c) return null;
  const ctx = c.getContext('2d');

  const g = ctx.createRadialGradient(size * 0.5, size * 0.62, 8, size * 0.5, size * 0.52, size * 0.68);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.58, '#eaf0f6');
  g.addColorStop(1, '#c2ccd6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(58,40,26,0.62)';
  ctx.lineWidth = 7;
  ctx.strokeRect(3.5, 3.5, size - 7, size - 7);
  return c;
}

/**
 * Neutral-light woven medieval pennant cloth (128x128) with bright stitched trim borders.
 */
export function createBannerClothCanvas() {
  const size = 128;
  const c = makeCanvas(size, size);
  if (!c) return null;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#ebe4d8';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(60,40,30,0.08)';
    ctx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 6) {
    ctx.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(60,40,30,0.06)';
    ctx.fillRect(x, 0, 2, size);
  }
  // Stitched gold-cream upper and lower trim bands
  ctx.fillStyle = '#fff3d4';
  ctx.fillRect(0, 6, size, 8);
  ctx.fillRect(0, size - 14, size, 8);
  ctx.fillStyle = 'rgba(72,48,30,0.22)';
  ctx.fillRect(0, 15, size, 2);
  ctx.fillRect(0, size - 17, size, 2);
  return c;
}

/**
 * Reusable radial soft-glow canvas (64x64) for lantern halos, stars, and fireflies.
 */
export function createSoftGlowCanvas(
  innerHex = '#fff8db',
  midRgba = 'rgba(255,188,82,0.52)',
  outerRgba = 'rgba(255,136,36,0)'
) {
  const size = 64;
  const c = makeCanvas(size, size);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size * 0.5, size * 0.5, 1, size * 0.5, size * 0.5, size * 0.5);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.32, midRgba);
  g.addColorStop(1, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}
