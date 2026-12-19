import * as THREE from 'three';

const TEX_SIZE = 512;
const hash2 = (x, y, salt = 0) => { const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453123; return n - Math.floor(n); };
const drawWrapped = (size, fn) => { for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) fn(ox * size, oy * size); };
const makePair = (bgC, bgH) => {
  const col = document.createElement('canvas'), hgt = document.createElement('canvas');
  col.width = hgt.width = col.height = hgt.height = TEX_SIZE;
  const cCtx = col.getContext('2d'), hCtx = hgt.getContext('2d');
  cCtx.fillStyle = bgC; cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = bgH; hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  return { col, hgt, cCtx, hCtx };
};

/** Configures seamless RepeatWrapping, trilinear mipmaps, and max GPU anisotropy. */
export function configureSmoothTexture(tex, maxAniso, rx = 1, ry = 1, isSRGB = false) {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(1, maxAniso);
  if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Converts a grayscale/color canvas into an OpenGL tangent-space NormalMap via Sobel filter. */
export function heightCanvasToNormalTexture(sourceCanvas, maxAniso, strength = 2.2, rx = 1, ry = 1) {
  const w = sourceCanvas.width, h = sourceCanvas.height;
  const src = sourceCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const normCanvas = document.createElement('canvas');
  normCanvas.width = w; normCanvas.height = h;
  const nCtx = normCanvas.getContext('2d'), out = nCtx.createImageData(w, h), dst = out.data;
  const sample = (x, y) => {
    const idx = (((y + h) % h) * w + ((x + w) % w)) * 4;
    return (src[idx] * 0.299 + src[idx + 1] * 0.587 + src[idx + 2] * 0.114) / 255.0;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y), r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);
      const nx = -((tr + 2 * r + br) - (tl + 2 * l + bl)) * strength;
      const ny = ((bl + 2 * b + br) - (tl + 2 * t + tr)) * strength;
      const invLen = 1.0 / (Math.hypot(nx, ny, 1.0) || 1.0), idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  nCtx.putImageData(out, 0, 0);
  return configureSmoothTexture(new THREE.CanvasTexture(normCanvas), maxAniso, rx, ry, false);
}

/** Generates a Sobel NormalMap directly from any loaded THREE.Texture (HTMLImageElement or Canvas). */
export function textureToSobelNormalMap(tex, maxAniso = 4, strength = 2.0, rx = 1, ry = 1) {
  const img = tex?.image;
  if (!img) return null;
  const size = Math.min(512, img.width || 256), c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').drawImage(img, 0, 0, size, size);
  return heightCanvasToNormalTexture(c, maxAniso, strength, rx, ry);
}

export function createCobblestoneCanvases() {
  const { col, hgt, cCtx, hCtx } = makePair('#cfc6b6', '#444444');
  const rows = 8, rowH = TEX_SIZE / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const rawW = [0.85, 1.15, 0.92, 1.08].map((w, i) => w + (hash2(r, i, 3) - 0.5) * 0.24);
    const sumW = rawW.reduce((a, b) => a + b, 0);
    const widths = rawW.map((w) => (w / sumW) * TEX_SIZE);
    let cursor = (r % 2) * (TEX_SIZE * 0.27) + (hash2(r, 9, 5) - 0.5) * 18;
    for (let c = 0; c < widths.length; c++) {
      const bw = widths[c], bx0 = ((cursor % TEX_SIZE) + TEX_SIZE) % TEX_SIZE;
      cursor += bw;
      const s1 = hash2(r, c, 11), s2 = hash2(r, c, 23), s3 = hash2(r, c, 37);
      const pad = 4.4, w = bw - pad * 2, h = rowH - pad * 2, rad = 11 + s2 * 6;
      const lum = Math.floor(235 + (s1 - 0.5) * 16), warm = Math.floor((s2 - 0.5) * 8), cool = Math.floor((s3 - 0.5) * 4);
      for (const ox of [-TEX_SIZE, 0, TEX_SIZE]) {
        const x = bx0 + ox;
        if (x + bw < -4 || x > TEX_SIZE + 4) continue;
        cCtx.fillStyle = 'rgba(68,56,44,0.14)';
        cCtx.beginPath(); cCtx.roundRect(x + pad, y + pad + 2.4, w, h, rad); cCtx.fill();
        const g = cCtx.createLinearGradient(x, y + pad, x, y + pad + h);
        g.addColorStop(0, `rgb(${Math.min(255, lum + 12)},${Math.min(255, lum + 9)},${Math.min(255, lum + warm + 4)})`);
        g.addColorStop(0.72, `rgb(${lum},${lum - 2},${Math.min(255, Math.max(0, lum + cool - 4))})`);
        g.addColorStop(1, `rgb(${lum - 14},${lum - 16},${Math.max(0, lum + warm - 18)})`);
        cCtx.fillStyle = g; cCtx.beginPath(); cCtx.roundRect(x + pad, y + pad, w, h, rad); cCtx.fill();
        cCtx.strokeStyle = 'rgba(255,252,244,0.42)'; cCtx.lineWidth = 2.0;
        cCtx.beginPath(); cCtx.roundRect(x + pad + 1.5, y + pad + 1.5, w - 3, h - 4, Math.max(4, rad - 1)); cCtx.stroke();
        for (let k = 0; k < 6; k++) {
          const sx = x + pad + 6 + hash2(r * 13 + k, c, 41) * Math.max(4, w - 12);
          const sy = y + pad + 5 + hash2(r * 17 + k, c, 53) * Math.max(4, h - 10);
          cCtx.fillStyle = 'rgba(255,253,246,0.18)';
          cCtx.beginPath(); cCtx.arc(sx, sy, 1.1 + hash2(k, r + c, 67) * 1.6, 0, Math.PI * 2); cCtx.fill();
        }
        const hv = Math.floor(194 + s1 * 50);
        const hg = hCtx.createRadialGradient(x + pad + w * 0.5, y + pad + h * 0.44, w * 0.08, x + pad + w * 0.5, y + pad + h * 0.5, Math.max(w, h) * 0.66);
        hg.addColorStop(0, `rgb(${hv},${hv},${hv})`); hg.addColorStop(0.76, `rgb(${hv - 28},${hv - 28},${hv - 28})`); hg.addColorStop(1, '#343434');
        hCtx.fillStyle = hg; hCtx.beginPath(); hCtx.roundRect(x + pad, y + pad, w, h, rad); hCtx.fill();
        if (s1 > 0.62) {
          const mx = x + pad + w * (0.24 + s2 * 0.52), my = y + rowH - 2.2;
          for (let m = 0; m < 5; m++) {
            cCtx.fillStyle = m % 2 === 0 ? 'rgba(98,142,72,0.34)' : 'rgba(128,168,94,0.28)';
            cCtx.beginPath(); cCtx.arc(mx + (hash2(r + m, c, 79) - 0.5) * 18, my + (hash2(c, r + m, 83) - 0.5) * 4.5, 2.2 + hash2(m, c, 89) * 3.0, 0, Math.PI * 2); cCtx.fill();
          }
        }
      }
    }
  }
  return { colorCanvas: col, heightCanvas: hgt };
}

export function createShingleCanvases() {
  const { col, hgt, cCtx, hCtx } = makePair('#a3988e', '#242424');
  // Scalloped bottom lips point down (v = 0 at canvas bottom per RULES.md #4)
  const rows = 8, cols = 8, rowH = TEX_SIZE / rows, colW = TEX_SIZE / cols;
  for (let r = rows; r >= -1; r--) {
    const y = r * rowH, wr = ((r % rows) + rows) % rows, off = (wr % 2) * (colW * 0.5);
    for (let c = -1; c <= cols + 1; c++) {
      const wc = ((c % cols) + cols) % cols;
      const s1 = hash2(wr, wc, 13), s2 = hash2(wr, wc, 29), s3 = hash2(wr, wc, 47);
      const x = c * colW + off, tw = colW - 3.6, th = rowH * 1.15;
      const lum = Math.floor(224 + (s1 - 0.5) * 38), warm = Math.floor((s2 - 0.5) * 16);
      cCtx.fillStyle = 'rgba(20,12,8,0.23)';
      cCtx.beginPath(); cCtx.roundRect(x + 1.2, y + 6.5, colW - 2.4, rowH * 1.2, [3, 3, 25, 25]); cCtx.fill();
      const g = cCtx.createLinearGradient(x, y, x, y + th);
      g.addColorStop(0, `rgb(${Math.max(0, lum - 20)},${Math.max(0, lum - 23)},${Math.max(0, lum - 25)})`);
      g.addColorStop(0.72, `rgb(${Math.min(255, lum + 10)},${Math.min(255, lum + warm)},${Math.max(0, lum - 4)})`);
      g.addColorStop(1, `rgb(${Math.min(255, lum + 22)},${Math.min(255, lum + 14)},${Math.min(255, lum + 6)})`);
      cCtx.fillStyle = g; cCtx.beginPath(); cCtx.roundRect(x + 1.8, y, tw, th, [3, 3, 24, 24]); cCtx.fill();
      cCtx.save(); cCtx.beginPath(); cCtx.roundRect(x + 1.8, y, tw, th, [3, 3, 24, 24]); cCtx.clip();
      for (let st = 0; st < 4; st++) {
        const sx = x + 9 + st * ((tw - 14) / 3) + (hash2(wr + st, wc, 59) - 0.5) * 5;
        cCtx.strokeStyle = st % 2 === 0 ? 'rgba(255,248,236,0.16)' : 'rgba(52,38,30,0.12)'; cCtx.lineWidth = 1.6;
        cCtx.beginPath(); cCtx.moveTo(sx, y + 4); cCtx.lineTo(sx + (s2 - 0.5) * 4, y + th - 6); cCtx.stroke();
      }
      cCtx.strokeStyle = 'rgba(255,250,238,0.44)'; cCtx.lineWidth = 2.1;
      cCtx.beginPath(); cCtx.arc(x + colW * 0.5, y + th - 23, 22.5, 0.14 * Math.PI, 0.86 * Math.PI); cCtx.stroke();
      if (s3 > 0.78) {
        cCtx.fillStyle = 'rgba(116,154,88,0.22)';
        cCtx.beginPath(); cCtx.arc(x + 14 + s2 * 26, y + th - 14, 5.5, 0, Math.PI * 2); cCtx.fill();
      }
      cCtx.restore();
      const hp = Math.floor(214 + s1 * 36), hg = hCtx.createLinearGradient(0, y, 0, y + th);
      hg.addColorStop(0, '#505050'); hg.addColorStop(0.84, `rgb(${hp},${hp},${hp})`); hg.addColorStop(1, '#1e1e1e');
      hCtx.fillStyle = hg; hCtx.beginPath(); hCtx.roundRect(x + 1.8, y, tw, th, [3, 3, 24, 24]); hCtx.fill();
    }
  }
  return { colorCanvas: col, heightCanvas: hgt };
}

export function createMeadowGrassCanvas() {
  const size = TEX_SIZE, c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e2ebd2'; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 42; i++) {
    const px = hash2(i, 1, 17) * size, py = hash2(i, 2, 23) * size, rad = 34 + hash2(i, 3, 31) * 58;
    const tone = i % 3 === 0 ? 'rgba(255,252,226,0.20)' : i % 3 === 1 ? 'rgba(138,176,104,0.18)' : 'rgba(166,196,120,0.16)';
    drawWrapped(size, (ox, oy) => {
      const gx = px + ox, gy = py + oy;
      if (gx < -rad || gx > size + rad || gy < -rad || gy > size + rad) return;
      const g = ctx.createRadialGradient(gx, gy, rad * 0.1, gx, gy, rad);
      g.addColorStop(0, tone); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(gx, gy, rad, 0, Math.PI * 2); ctx.fill();
    });
  }
  for (let i = 0; i < 640; i++) {
    const px = hash2(i, 4, 41) * size, py = hash2(i, 5, 43) * size, lean = (hash2(i, 6, 53) - 0.5) * 14, h = 9 + hash2(i, 7, 59) * 12;
    ctx.strokeStyle = i % 4 === 0 ? 'rgba(255,255,232,0.28)' : i % 3 === 0 ? 'rgba(112,152,78,0.26)' : 'rgba(148,186,102,0.24)';
    ctx.lineWidth = 1.6 + (i % 3) * 0.45;
    drawWrapped(size, (ox, oy) => {
      const gx = px + ox, gy = py + oy;
      if (gx < -20 || gx > size + 20 || gy < -20 || gy > size + 20) return;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx + lean * 0.4, gy - h * 0.6, gx + lean, gy - h); ctx.stroke();
    });
  }
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = i % 5 === 0 ? 'rgba(186,162,126,0.20)' : i % 2 === 0 ? 'rgba(122,164,86,0.26)' : 'rgba(244,248,224,0.24)';
    ctx.beginPath(); ctx.arc(hash2(i, 8, 67) * size, hash2(i, 9, 71) * size, 1.3 + hash2(i, 10, 73) * 2.1, 0, Math.PI * 2); ctx.fill();
  }
  return c;
}

/** Generates a transparent 512x512 2x2 botanical atlas: Q0 Ivy | Q1 Daisies | Q2 Lavender | Q3 Clover/Grass. */
export function createFoliageAtlasCanvas() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const ctx = c.getContext('2d'); ctx.clearRect(0, 0, 512, 512);
  for (let s = 0; s < 4; s++) {
    const sx = 38 + s * 58;
    ctx.strokeStyle = '#335f2a'; ctx.lineWidth = 4.6;
    ctx.beginPath(); ctx.moveTo(sx, 248); ctx.quadraticCurveTo(sx + (s % 2 ? 20 : -20), 132, sx + 5, 22); ctx.stroke();
    for (let l = 0; l < 8; l++) {
      ctx.save(); ctx.translate(sx + (l % 2 ? 15 : -15), 228 - l * 26); ctx.rotate(l % 2 ? 0.55 : -0.55);
      ctx.fillStyle = l % 3 === 0 ? '#3f7634' : l % 2 ? '#549443' : '#71b356';
      ctx.beginPath(); ctx.moveTo(0, -13); ctx.bezierCurveTo(15, -14, 17, 6, 0, 14); ctx.bezierCurveTo(-17, 6, -15, -14, 0, -13); ctx.fill();
      ctx.strokeStyle = 'rgba(218,244,186,0.34)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(0, 11); ctx.stroke(); ctx.restore();
    }
  }
  for (let i = 0; i < 6; i++) {
    const bx = 290 + i * 36, ty = 70 + (i % 3) * 32;
    ctx.strokeStyle = '#48823c'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(bx, 248); ctx.quadraticCurveTo(bx + (i % 2 ? 10 : -10), 165, bx, ty); ctx.stroke();
    ctx.fillStyle = '#5c9c4a'; ctx.beginPath(); ctx.ellipse(bx + (i % 2 ? 9 : -9), 182, 10, 4.5, i % 2 ? -0.5 : 0.5, 0, Math.PI * 2); ctx.fill();
    for (let p = 0; p < 8; p++) {
      const a = (p / 8) * Math.PI * 2;
      ctx.fillStyle = p % 2 === 0 ? '#fffdf8' : '#f3efe4';
      ctx.beginPath(); ctx.ellipse(bx + Math.cos(a) * 11, ty + Math.sin(a) * 11, 7.6, 4.1, a, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(bx, ty, 6.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(bx - 1.5, ty - 1.5, 4.2, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 7; i++) {
    const bx = 34 + i * 32, ty = 294 + (i % 3) * 24;
    ctx.strokeStyle = '#4a7b44'; ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.moveTo(bx, 504); ctx.quadraticCurveTo(bx + (i % 2 ? 6 : -6), 410, bx + (i % 2 ? 4 : -4), ty); ctx.stroke();
    for (let b = 0; b < 6; b++) {
      ctx.fillStyle = b === 0 ? '#d8b4fe' : b % 2 ? '#9333ea' : '#c084fc';
      ctx.beginPath(); ctx.ellipse(bx + (b % 2 ? 4.5 : -4.5), ty + b * 11.5, 6.8, 4.8, b % 2 ? 0.3 : -0.3, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (let i = 0; i < 12; i++) {
    const bx = 278 + i * 18;
    ctx.strokeStyle = i % 3 === 0 ? '#447a38' : i % 2 ? '#5c9c48' : '#7bbd5c'; ctx.lineWidth = 4.6;
    ctx.beginPath(); ctx.moveTo(bx, 506); ctx.quadraticCurveTo(bx + (i - 5.5) * 4, 408, bx + (i - 5.5) * 8, 314 + (i % 3) * 30); ctx.stroke();
  }
  for (let cIdx = 0; cIdx < 5; cIdx++) {
    const cx = 296 + cIdx * 42, cy = 418 + (cIdx % 2) * 36;
    for (let p = 0; p < 3; p++) {
      const a = (p / 3) * Math.PI * 2 - Math.PI / 2;
      ctx.fillStyle = p === 0 ? '#7ec060' : '#589644';
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, 8.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  return c;
}
