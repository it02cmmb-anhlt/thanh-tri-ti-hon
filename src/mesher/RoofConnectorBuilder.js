import * as THREE from 'three';
import { CELL, LEVEL_H } from '../core/constants.js';
import { createCellShape } from './OrganicWallBuilder.js';
import {
  appendRampartDetails,
  appendRoofChimney,
  appendRoofDormer,
  appendRoofEavesBrackets,
  appendSpireDetails
} from './RoofDetailBuilder.js';

const WALL_HALF = 0.94;
const EAVES_OVERHANG = 0.16;
const ROOF_SEGS = 12;

const pushPart = (buckets, key, geo) => { (buckets[key] ||= []).push(geo); };
const placed = (geo, x, y, z) => { geo.translate(x, y, z); return geo; };

/**
 * Concave witch-hat spire LatheGeometry from eaves (v = 0) up to apex (v = 1) per RULES.md.
 */
export function createWitchHatSpireGeometry(baseRadius = 1.32, height = 2.35) {
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    pts.push(new THREE.Vector2(Math.max(0.002, baseRadius * Math.pow(1 - t, 1.44) + 0.014 * (1 - t)), height * Math.pow(t, 0.88)));
  }
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

function createWavingBannerGeometry(length = 0.84, height = 0.3) {
  const geo = new THREE.PlaneGeometry(length, height, 8, 2);
  geo.translate(length * 0.5, 0, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const ratio = pos.getX(i) / length;
    pos.setY(i, pos.getY(i) * (1 - ratio * 0.58));
    pos.setZ(i, Math.sin(ratio * Math.PI * 2.1) * 0.09 * ratio);
  }
  geo.computeVertexNormals();
  return geo;
}

function appendWatchtowerSpire(buckets, decorBuckets, gx, gz, colorId, isHigh) {
  const y0 = LEVEL_H;
  pushPart(buckets, `trim:${colorId}`, placed(new THREE.CylinderGeometry(1.06, 0.98, 0.44, 24), 0, y0 + 0.22, 0));
  for (const ry of [y0 + 0.04, y0 + 0.42]) {
    const ring = new THREE.TorusGeometry(1.03, 0.055, 8, 24);
    ring.rotateX(Math.PI / 2);
    pushPart(decorBuckets, 'darkWood', placed(ring, 0, ry, 0));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const corbel = new THREE.BoxGeometry(0.11, 0.26, 0.24);
    corbel.rotateX(0.35); corbel.rotateY(a);
    pushPart(decorBuckets, 'darkWood', placed(corbel, Math.sin(a) * 0.96, y0 - 0.04, Math.cos(a) * 0.96));
    const stud = new THREE.BoxGeometry(0.08, 0.42, 0.08);
    stud.rotateY(a);
    pushPart(decorBuckets, 'darkWood', placed(stud, Math.sin(a) * 1.03, y0 + 0.22, Math.cos(a) * 1.03));
  }
  for (const a of [0, Math.PI]) {
    const win = new THREE.BoxGeometry(0.22, 0.24, 0.08);
    win.rotateY(a);
    pushPart(decorBuckets, 'windowGlow', placed(win, Math.sin(a) * 1.03, y0 + 0.23, Math.cos(a) * 1.03));
  }
  const spireH = 2.25 + (Math.abs(gx * 7 + gz * 13) % 4) * 0.1;
  pushPart(buckets, `roof:${colorId}`, placed(createWitchHatSpireGeometry(1.34, spireH), 0, y0 + 0.42, 0));

  const tipY = y0 + 0.42 + spireH;
  pushPart(decorBuckets, 'copper', placed(new THREE.ConeGeometry(0.1, 0.24, 12), 0, tipY + 0.06, 0));
  pushPart(decorBuckets, 'copper', placed(new THREE.CylinderGeometry(0.022, 0.03, 0.78, 8), 0, tipY + 0.48, 0));
  const flag = createWavingBannerGeometry(0.84, 0.3);
  flag.rotateY(((gx + gz) % 3) * 0.22);
  pushPart(decorBuckets, 'banner', placed(flag, 0.02, tipY + 0.74, 0));

  appendSpireDetails(decorBuckets, `trim:${colorId}`, `roof:${colorId}`, gx, gz, y0, spireH, isHigh);
}

/**
 * Builds an open flat-topped castle rampart walkway with curved parapet & rounded battlements (no roof).
 */
function appendRampartWallTop(buckets, decorBuckets, gx, gy, gz, colorId, neighbors, isHigh) {
  const { hasN, hasS, hasE, hasW } = neighbors;
  const y0 = LEVEL_H, inset = 0.86;

  const deck = new THREE.ExtrudeGeometry(createCellShape(neighbors, WALL_HALF, WALL_HALF), {
    depth: 0.07, bevelEnabled: false, curveSegments: 20, steps: 1
  });
  deck.rotateX(-Math.PI / 2);
  pushPart(buckets, 'paving', placed(deck, 0, y0 - 0.01, 0));

  const lines = [];
  const addLine = (x1, z1, x2, z2) => { if (Math.hypot(x2 - x1, z2 - z1) > 0.02) lines.push([{ x: x1, z: z1 }, { x: x2, z: z2 }]); };
  const addArc = (a0, a1, segs = 8) => {
    const pts = [];
    for (let i = 0; i <= segs; i++) { const a = a0 + (a1 - a0) * (i / segs); pts.push({ x: Math.cos(a) * inset, z: Math.sin(a) * inset }); }
    lines.push(pts);
  };
  if (!hasS) addLine(hasW ? -1.0 : 0, inset, hasE ? 1.0 : 0, inset);
  if (!hasE) addLine(inset, hasS ? 1.0 : 0, inset, hasN ? -1.0 : 0);
  if (!hasN) addLine(hasE ? 1.0 : 0, -inset, hasW ? -1.0 : 0, -inset);
  if (!hasW) addLine(-inset, hasN ? -1.0 : 0, -inset, hasS ? 1.0 : 0);
  if (!hasS && !hasE) addArc(Math.PI * 0.5, 0);
  if (!hasN && !hasE) addArc(0, -Math.PI * 0.5);
  if (!hasN && !hasW) addArc(-Math.PI * 0.5, -Math.PI);
  if (!hasS && !hasW) addArc(Math.PI, Math.PI * 0.5);

  lines.forEach((pts) => {
    let acc = 0.28;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1], dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const yaw = -Math.atan2(dz, dx);
      const seg = new THREE.BoxGeometry(len + 0.08, 0.34, 0.18);
      seg.rotateY(yaw);
      pushPart(buckets, `wall:${colorId}`, placed(seg, (p0.x + p1.x) * 0.5, y0 + 0.17, (p0.z + p1.z) * 0.5));

      let d = 0;
      while (acc + (len - d) >= 0.56) {
        d += 0.56 - acc;
        const t = d / len;
        const mx = p0.x + dx * t, mz = p0.z + dz * t;
        const merlon = new THREE.CylinderGeometry(0.11, 0.12, 0.22, 10);
        merlon.scale(1.25, 1.0, 0.85); merlon.rotateY(yaw);
        pushPart(decorBuckets, `trim:${colorId}`, placed(merlon, mx, y0 + 0.44, mz));
        if (isHigh) {
          const cap = new THREE.CylinderGeometry(0.095, 0.12, 0.06, 10);
          cap.scale(1.32, 1.0, 0.92); cap.rotateY(yaw);
          pushPart(decorBuckets, `trim:${colorId}`, placed(cap, mx, y0 + 0.57, mz));
        }
        acc = 0;
      }
      acc += len - d;
    }
  });

  appendRampartDetails(decorBuckets, `trim:${colorId}`, gx, gy, gz, neighbors, y0, isHigh);
}

function collectEmptyRoofBoxes(gx, gy, gz, store) {
  const empty = [];
  for (let ox = -2; ox <= 2; ox++) {
    for (let oz = -2; oz <= 2; oz++) {
      if (ox === 0 && oz === 0) continue;
      if (!store || !store.hasRoofed(gx + ox, gy, gz + oz)) empty.push([ox * CELL, oz * CELL]);
    }
  }
  return empty;
}

function evalRoofSdf(lx, lz, emptyBoxes, rn) {
  const emptyHalf = CELL - WALL_HALF;
  let d = 99;
  for (let i = 0; i < emptyBoxes.length; i++) {
    const dx = Math.abs(lx - emptyBoxes[i][0]) - emptyHalf;
    const dz = Math.abs(lz - emptyBoxes[i][1]) - emptyHalf;
    const boxD = dx > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) : Math.max(dx, dz);
    if (boxD < d) d = boxD;
  }
  if (!rn.hasN && !rn.hasW && lx < 0 && lz < 0) d = Math.min(d, WALL_HALF - Math.hypot(lx, lz));
  if (!rn.hasN && !rn.hasE && lx > 0 && lz < 0) d = Math.min(d, WALL_HALF - Math.hypot(lx, lz));
  if (!rn.hasS && !rn.hasW && lx < 0 && lz > 0) d = Math.min(d, WALL_HALF - Math.hypot(lx, lz));
  if (!rn.hasS && !rn.hasE && lx > 0 && lz > 0) d = Math.min(d, WALL_HALF - Math.hypot(lx, lz));
  return d;
}

const sdfToRoofY = (d) => LEVEL_H - 0.08 + 1.56 * (1 - Math.exp(-Math.max(0, d + EAVES_OVERHANG) * 1.02));

function appendUnifiedSeamlessRoof(buckets, decorBuckets, gx, gy, gz, colorId, rn, worldPos, store, isHigh) {
  const emptyBoxes = collectEmptyRoofBoxes(gx, gy, gz, store);
  const halfOver = WALL_HALF + EAVES_OVERHANG;
  const xMin = rn.hasW ? -1.0 : -halfOver, xMax = rn.hasE ? 1.0 : halfOver;
  const zMin = rn.hasN ? -1.0 : -halfOver, zMax = rn.hasS ? 1.0 : halfOver;

  const stride = ROOF_SEGS + 1, grid = new Array(stride * stride), eps = 0.03;
  for (let iz = 0; iz <= ROOF_SEGS; iz++) {
    const lz = zMin + (zMax - zMin) * (iz / ROOF_SEGS);
    for (let ix = 0; ix <= ROOF_SEGS; ix++) {
      const lx = xMin + (xMax - xMin) * (ix / ROOF_SEGS);
      let px = lx, pz = lz;
      const inFreeCorner =
        (!rn.hasN && !rn.hasW && lx < 0 && lz < 0) || (!rn.hasN && !rn.hasE && lx > 0 && lz < 0) ||
        (!rn.hasS && !rn.hasW && lx < 0 && lz > 0) || (!rn.hasS && !rn.hasE && lx > 0 && lz > 0);
      if (inFreeCorner) {
        const rad = Math.hypot(lx, lz);
        if (rad > halfOver) { px = (lx / rad) * halfOver; pz = (lz / rad) * halfOver; }
      }
      const d = evalRoofSdf(px, pz, emptyBoxes, rn);
      const y = sdfToRoofY(d);
      const dydx = (sdfToRoofY(evalRoofSdf(px + eps, pz, emptyBoxes, rn)) - sdfToRoofY(evalRoofSdf(px - eps, pz, emptyBoxes, rn))) / (2 * eps);
      const dydz = (sdfToRoofY(evalRoofSdf(px, pz + eps, emptyBoxes, rn)) - sdfToRoofY(evalRoofSdf(px, pz - eps, emptyBoxes, rn))) / (2 * eps);
      const invLen = 1 / Math.hypot(-dydx, 1, -dydz);
      grid[iz * stride + ix] = { x: px, y, z: pz, d, s: Math.max(0, d + EAVES_OVERHANG), nx: -dydx * invLen, ny: invLen, nz: -dydz * invLen };
    }
  }

  const pos = [], norm = [], uv = [];
  const emitTri = (a, b, c) => {
    if (a.d < -EAVES_OVERHANG - 0.01 && b.d < -EAVES_OVERHANG - 0.01 && c.d < -EAVES_OVERHANG - 0.01) return;
    const fnx = (a.nx + b.nx + c.nx) / 3, fnz = (a.nz + b.nz + c.nz) / 3, hLen = Math.hypot(fnx, fnz);
    const tx = hLen > 0.06 ? -fnz / hLen : 1, tz = hLen > 0.06 ? fnx / hLen : 0;
    for (const v of [a, b, c]) {
      pos.push(v.x, v.y, v.z);
      norm.push(v.nx, v.ny, v.nz);
      uv.push(((v.x + worldPos.x) * tx + (v.z + worldPos.z) * tz) * 0.58, v.s * 0.88);
    }
  };

  for (let iz = 0; iz < ROOF_SEGS; iz++) {
    for (let ix = 0; ix < ROOF_SEGS; ix++) {
      const p00 = grid[iz * stride + ix], p10 = grid[iz * stride + ix + 1];
      const p01 = grid[(iz + 1) * stride + ix], p11 = grid[(iz + 1) * stride + ix + 1];
      emitTri(p00, p01, p11);
      emitTri(p00, p11, p10);
    }
  }

  if (pos.length > 0) {
    const roofGeo = new THREE.BufferGeometry();
    roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    roofGeo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    pushPart(buckets, `roof:${colorId}`, roofGeo);
  }

  const soffit = new THREE.ExtrudeGeometry(createCellShape(rn, halfOver - 0.03, halfOver - 0.03), {
    depth: 0.09, bevelEnabled: false, curveSegments: 20, steps: 1
  });
  soffit.rotateX(-Math.PI / 2);
  pushPart(decorBuckets, 'darkWood', placed(soffit, 0, LEVEL_H - 0.11, 0));

  if (isHigh) {
    const sampleRoofY = (lx, lz) => sdfToRoofY(evalRoofSdf(lx, lz, emptyBoxes, rn));
    appendRoofEavesBrackets(decorBuckets, rn, LEVEL_H);
    appendRoofChimney(decorBuckets, `wall:${colorId}`, `trim:${colorId}`, gx, gy, gz, rn, sampleRoofY);
    appendRoofDormer(decorBuckets, `trim:${colorId}`, `roof:${colorId}`, gx, gy, gz, rn, sampleRoofY);
  }
}

/**
 * Appends open stone battlements (mode === 'wall'), watchtower spires (isolated roofed top),
 * or seamlessly unified tiled roofs (connected roofed tops), placing ornaments in decorBuckets.
 */
export function appendRoofConnectorParts(buckets, gx, gy, gz, cellData, neighbors, worldPos, store, decorBuckets = buckets, qualityTier = 'HIGH') {
  if (neighbors.hasTop) return;

  const isHigh = qualityTier === 'HIGH';
  const colorId = cellData.colorId ?? 0;
  if (cellData.mode === 'wall') {
    appendRampartWallTop(buckets, decorBuckets, gx, gy, gz, colorId, neighbors, isHigh);
    return;
  }

  const rn = store
    ? {
      hasN: store.hasRoofed(gx, gy, gz - 1),
      hasS: store.hasRoofed(gx, gy, gz + 1),
      hasE: store.hasRoofed(gx + 1, gy, gz),
      hasW: store.hasRoofed(gx - 1, gy, gz)
    }
    : neighbors;
  const roofNeighborsCount = (rn.hasN ? 1 : 0) + (rn.hasS ? 1 : 0) + (rn.hasE ? 1 : 0) + (rn.hasW ? 1 : 0);

  if (roofNeighborsCount === 0) {
    appendWatchtowerSpire(buckets, decorBuckets, gx, gz, colorId, isHigh);
    return;
  }
  appendUnifiedSeamlessRoof(buckets, decorBuckets, gx, gy, gz, colorId, rn, worldPos, store, isHigh);
}
