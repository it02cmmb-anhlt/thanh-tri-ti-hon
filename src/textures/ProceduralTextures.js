import * as THREE from 'three';

const TEX_SIZE = 512;

/**
 * Configures seamless RepeatWrapping, trilinear mipmaps, and max GPU anisotropy.
 */
export function configureSmoothTexture(tex, maxAniso, rx = 1, ry = 1, isSRGB = false) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(1, maxAniso);
  if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale/color canvas into an OpenGL tangent-space NormalMap via Sobel filter.
 */
export function heightCanvasToNormalTexture(sourceCanvas, maxAniso, strength = 2.2, rx = 1, ry = 1) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const src = sourceCanvas.getContext('2d').getImageData(0, 0, w, h).data;

  const normCanvas = document.createElement('canvas');
  normCanvas.width = w;
  normCanvas.height = h;
  const nCtx = normCanvas.getContext('2d');
  const out = nCtx.createImageData(w, h);
  const dst = out.data;

  const sample = (x, y) => {
    const idx = (((y + h) % h) * w + ((x + w) % w)) * 4;
    return (src[idx] * 0.299 + src[idx + 1] * 0.587 + src[idx + 2] * 0.114) / 255.0;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y), r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const nx = -dX * strength, ny = dY * strength, nz = 1.0;
      const invLen = 1.0 / (Math.hypot(nx, ny, nz) || 1.0);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  nCtx.putImageData(out, 0, 0);
  return configureSmoothTexture(new THREE.CanvasTexture(normCanvas), maxAniso, rx, ry, false);
}

/**
 * Generates a Sobel NormalMap directly from any loaded THREE.Texture (HTMLImageElement or Canvas).
 */
export function textureToSobelNormalMap(tex, maxAniso = 4, strength = 2.0, rx = 1, ry = 1) {
  const img = tex?.image;
  if (!img) return null;
  const size = Math.min(512, img.width || 256);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);
  return heightCanvasToNormalTexture(c, maxAniso, strength, rx, ry);
}

export function createCobblestoneCanvases() {
  const col = document.createElement('canvas');
  const hgt = document.createElement('canvas');
  col.width = hgt.width = col.height = hgt.height = TEX_SIZE;
  const cCtx = col.getContext('2d'), hCtx = hgt.getContext('2d');
  cCtx.fillStyle = '#bfb6a6'; cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = '#343434'; hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 8, cols = 4, rowH = TEX_SIZE / rows, colW = TEX_SIZE / cols;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH, shift = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols + 1; c++) {
      const wc = ((c % cols) + cols) % cols;
      const s1 = Math.sin(r * 37.3 + wc * 23.1) * 0.5 + 0.5;
      const s2 = Math.cos(r * 13.7 + wc * 51.9) * 0.5 + 0.5;
      const x = c * colW + shift, pad = 4.2, w = colW - pad * 2, h = rowH - pad * 2, rad = 11 + s2 * 5;
      const lum = Math.floor(228 + (s1 - 0.5) * 26), warm = Math.floor((s2 - 0.5) * 10);

      const g = cCtx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, `rgb(${Math.min(255, lum + 9)},${Math.min(255, lum + 7)},${Math.min(255, lum + warm + 4)})`);
      g.addColorStop(1, `rgb(${lum - 9},${lum - 11},${lum + warm - 13})`);
      cCtx.fillStyle = g; cCtx.beginPath(); cCtx.roundRect(x + pad, y + pad, w, h, rad); cCtx.fill();

      const hv = Math.floor(192 + s1 * 50);
      const hg = hCtx.createRadialGradient(x + pad + w * 0.5, y + pad + h * 0.48, w * 0.1, x + pad + w * 0.5, y + pad + h * 0.48, w * 0.72);
      hg.addColorStop(0, `rgb(${hv},${hv},${hv})`); hg.addColorStop(0.82, `rgb(${hv - 32},${hv - 32},${hv - 32})`); hg.addColorStop(1, '#3e3e3e');
      hCtx.fillStyle = hg; hCtx.beginPath(); hCtx.roundRect(x + pad, y + pad, w, h, rad); hCtx.fill();

      if (s1 > 0.68) {
        cCtx.fillStyle = 'rgba(104,144,78,0.36)';
        cCtx.beginPath(); cCtx.ellipse(x + pad + w * (0.28 + s2 * 0.4), y + rowH - 2, 10 + s2 * 6, 3.8, 0.08, 0, Math.PI * 2); cCtx.fill();
      }
    }
  }
  return { colorCanvas: col, heightCanvas: hgt };
}

export function createShingleCanvases() {
  const col = document.createElement('canvas');
  const hgt = document.createElement('canvas');
  col.width = hgt.width = col.height = hgt.height = TEX_SIZE;
  const cCtx = col.getContext('2d'), hCtx = hgt.getContext('2d');
  cCtx.fillStyle = '#998f86'; cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = '#2e2e2e'; hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 8, cols = 8, rowH = TEX_SIZE / rows, colW = TEX_SIZE / cols;
  for (let r = rows; r >= -1; r--) {
    const y = r * rowH, wr = ((r % rows) + rows) % rows, off = (wr % 2) * (colW * 0.5);
    for (let c = -1; c <= cols + 1; c++) {
      const wc = ((c % cols) + cols) % cols;
      const s1 = Math.sin(wr * 29.4 + wc * 41.2) * 0.5 + 0.5;
      const s2 = Math.cos(wr * 17.8 + wc * 19.6) * 0.5 + 0.5;
      const x = c * colW + off, lum = Math.floor(214 + (s1 - 0.5) * 40), warm = Math.floor((s2 - 0.5) * 16);

      cCtx.fillStyle = 'rgba(24,14,10,0.28)';
      cCtx.beginPath(); cCtx.roundRect(x + 1.5, y + 5, colW - 3, rowH * 1.18, [3, 3, 24, 24]); cCtx.fill();

      const g = cCtx.createLinearGradient(x, y, x, y + rowH * 1.15);
      g.addColorStop(0, `rgb(${lum - 14},${lum - 18},${lum - 20})`);
      g.addColorStop(0.76, `rgb(${Math.min(255, lum + 10)},${Math.min(255, lum + warm)},${lum - 4})`);
      g.addColorStop(1, `rgb(${Math.min(255, lum + 18)},${Math.min(255, lum + 10)},${lum + 4})`);
      cCtx.fillStyle = g; cCtx.beginPath(); cCtx.roundRect(x + 2, y, colW - 4, rowH * 1.14, [3, 3, 22, 22]); cCtx.fill();

      const hp = Math.floor(212 + s1 * 34);
      const hg = hCtx.createLinearGradient(0, y, 0, y + rowH * 1.14);
      hg.addColorStop(0, '#5c5c5c'); hg.addColorStop(0.84, `rgb(${hp},${hp},${hp})`); hg.addColorStop(1, '#262626');
      hCtx.fillStyle = hg; hCtx.beginPath(); hCtx.roundRect(x + 2, y, colW - 4, rowH * 1.14, [3, 3, 22, 22]); hCtx.fill();
    }
  }
  return { colorCanvas: col, heightCanvas: hgt };
}

export function createMeadowGrassCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e5edd8';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 360; i++) {
    const x = (Math.sin(i * 91.7) * 0.5 + 0.5) * 256;
    const y = (Math.cos(i * 47.3) * 0.5 + 0.5) * 256;
    const bright = i % 3 === 0 ? 'rgba(255,255,235,0.22)' : 'rgba(130,165,92,0.22)';
    ctx.strokeStyle = bright;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 3, y - 8, x + (i % 2 ? 5 : -5), y - 14);
    ctx.stroke();
  }
  return c;
}

/**
 * Generates a transparent 512x512 2x2 botanical atlas matching foliage_ivy_atlas.png:
 * Q0 (top-left): Ivy vines | Q1 (top-right): Daisies | Q2 (bottom-left): Lavender | Q3 (bottom-right): Clover grass
 */
export function createFoliageAtlasCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Q0 (top-left: x 0..256, y 0..256): Trailing ivy leaves
  ctx.strokeStyle = '#3c6e32'; ctx.lineWidth = 5;
  for (let s = 0; s < 4; s++) {
    const sx = 42 + s * 56;
    ctx.beginPath(); ctx.moveTo(sx, 245); ctx.quadraticCurveTo(sx + (s % 2 ? 18 : -18), 130, sx + 6, 28); ctx.stroke();
    for (let l = 0; l < 7; l++) {
      const ly = 225 - l * 28, lx = sx + (l % 2 ? 16 : -16);
      ctx.fillStyle = l % 2 ? '#4d8a3f' : '#65a64e';
      ctx.beginPath(); ctx.ellipse(lx, ly, 16, 11, (l % 2 ? 0.45 : -0.45), 0, Math.PI * 2); ctx.fill();
    }
  }

  // Q1 (top-right: x 256..512, y 0..256): Meadow daisies
  for (let i = 0; i < 6; i++) {
    const bx = 295 + i * 34, ty = 78 + (i % 3) * 28;
    ctx.strokeStyle = '#4e8a42'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(bx, 248); ctx.quadraticCurveTo(bx + (i % 2 ? 8 : -8), 170, bx, ty); ctx.stroke();
    ctx.fillStyle = '#fffdf7';
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2;
      ctx.beginPath(); ctx.ellipse(bx + Math.cos(a) * 11, ty + Math.sin(a) * 11, 7, 4, a, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(bx, ty, 6.5, 0, Math.PI * 2); ctx.fill();
  }

  // Q2 (bottom-left: x 0..256, y 256..512): Lavender sprigs
  for (let i = 0; i < 7; i++) {
    const bx = 36 + i * 31, ty = 300 + (i % 3) * 22;
    ctx.strokeStyle = '#4f7f48'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(bx, 504); ctx.lineTo(bx + (i % 2 ? 5 : -5), ty); ctx.stroke();
    for (let b = 0; b < 5; b++) {
      ctx.fillStyle = b % 2 ? '#a855f7' : '#c084fc';
      ctx.beginPath(); ctx.ellipse(bx + (b % 2 ? 5 : -5), ty + b * 12, 7, 5, 0.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Q3 (bottom-right: x 256..512, y 256..512): Clover & grass tuft
  for (let i = 0; i < 11; i++) {
    const bx = 285 + i * 19;
    ctx.strokeStyle = i % 2 ? '#599646' : '#74b358'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(bx, 506); ctx.quadraticCurveTo(bx + (i - 5) * 4, 410, bx + (i - 5) * 8, 320 + (i % 3) * 32); ctx.stroke();
  }
  return c;
}
