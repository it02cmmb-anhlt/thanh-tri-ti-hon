import * as THREE from 'three';
import { CELL, LEVEL_H } from '../core/constants.js';
import { applyWorldOrganicSculpt } from './OrganicDeformer.js';
import {
  appendArchDetails,
  appendColumnCollars,
  appendCottageWindowDecor,
  appendGroundArchedDoor,
  appendLayeredWallIvy,
  appendStoryBeltMolding,
  appendUpgradedBalcony
} from './WallDetailBuilder.js';

const WALL_HALF = 0.94;
const CORNER_R = 0.94;
const CURVE_SEGS = 20;

const SEAMLESS_UV_GEN = {
  generateTopUV(_geo, v, a, b, c) {
    return [a, b, c].map((i) => new THREE.Vector2(v[i * 3] * 0.5 + 0.5, v[i * 3 + 1] * 0.5 + 0.5));
  },
  generateSideWallUV(_geo, v, a, b, c, d) {
    let a1 = Math.atan2(v[a * 3 + 1], v[a * 3]);
    let a2 = Math.atan2(v[b * 3 + 1], v[b * 3]);
    if (a2 - a1 > Math.PI) a2 -= Math.PI * 2;
    if (a2 - a1 < -Math.PI) a2 += Math.PI * 2;
    const s = 3.0 / (Math.PI * 2);
    const u1 = a1 * s, u2 = a2 * s;
    return [
      new THREE.Vector2(u1, v[a * 3 + 2] / LEVEL_H),
      new THREE.Vector2(u2, v[b * 3 + 2] / LEVEL_H),
      new THREE.Vector2(u2, v[c * 3 + 2] / LEVEL_H),
      new THREE.Vector2(u1, v[d * 3 + 2] / LEVEL_H)
    ];
  }
};

const cellHash = (x, y, z, salt = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + salt * 19.19) * 43758.5453;
  return n - Math.floor(n);
};

/**
 * Builds a 2D CCW Shape (shapeX = x, shapeY = -z) with large circular arcs (R = 0.94, 20 segs)
 * on every corner without adjacent horizontal neighbors.
 */
export function createCellShape(neighbors, freeHalf = WALL_HALF, radius = CORNER_R) {
  const { hasN, hasS, hasE, hasW } = neighbors;
  const halfCell = CELL * 0.5;
  const xMin = hasW ? -halfCell : -freeHalf;
  const xMax = hasE ? halfCell : freeHalf;
  const yMin = hasS ? -halfCell : -freeHalf;
  const yMax = hasN ? halfCell : freeHalf;

  const rSW = !hasW && !hasS ? radius : 0;
  const rSE = !hasE && !hasS ? radius : 0;
  const rNE = !hasE && !hasN ? radius : 0;
  const rNW = !hasW && !hasN ? radius : 0;

  const shape = new THREE.Shape();
  let cx = xMin + rSW, cy = yMin;
  shape.moveTo(cx, cy);
  const line = (tx, ty) => {
    if (Math.hypot(tx - cx, ty - cy) > 1e-4) shape.lineTo(tx, ty);
    cx = tx; cy = ty;
  };

  if (rSE > 0) { line(xMax - rSE, yMin); shape.absarc(xMax - rSE, yMin + rSE, rSE, -Math.PI / 2, 0, false); cx = xMax; cy = yMin + rSE; }
  else line(xMax, yMin);
  if (rNE > 0) { line(xMax, yMax - rNE); shape.absarc(xMax - rNE, yMax - rNE, rNE, 0, Math.PI / 2, false); cx = xMax - rNE; cy = yMax; }
  else line(xMax, yMax);
  if (rNW > 0) { line(xMin + rNW, yMax); shape.absarc(xMin + rNW, yMax - rNW, rNW, Math.PI / 2, Math.PI, false); cx = xMin; cy = yMax - rNW; }
  else line(xMin, yMax);
  if (rSW > 0) { line(xMin, yMin + rSW); shape.absarc(xMin + rSW, yMin + rSW, rSW, Math.PI, Math.PI * 1.5, false); }
  else line(xMin, yMin);

  shape.closePath();
  return shape;
}

function extrudeXZ(shape, height, steps = 4) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height, bevelEnabled: false, curveSegments: CURVE_SEGS, steps, UVGenerator: SEAMLESS_UV_GEN
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

const pushPart = (buckets, key, geo) => { (buckets[key] ||= []).push(geo); };

function pushBox(buckets, key, w, h, d, x, y, z, rx = 0, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  pushPart(buckets, key, g);
}

function appendFoundationAndGreenery(buckets, decorBuckets, gx, gz, neighbors, worldPos, isHigh) {
  const plinthGeo = extrudeXZ(createCellShape(neighbors, 1.04, 1.04), 0.62, 2);
  plinthGeo.translate(0, -0.36, 0);
  applyWorldOrganicSculpt(plinthGeo, worldPos, 0.025);
  pushPart(buckets, 'foundation', plinthGeo);

  appendLayeredWallIvy(decorBuckets, gx, gz, neighbors, cellHash, isHigh);
}

function appendSupportColumn(decorBuckets, trimKey, gx, gy, gz, worldPos, store, getTerrainHeight, isHigh) {
  let supportY = (getTerrainHeight ? getTerrainHeight(worldPos.x, worldPos.z) : 0) - 0.45;
  if (store) {
    for (let by = gy - 1; by >= 0; by--) {
      if (store.hasStructure(gx, by, gz)) { supportY = (by + 1) * LEVEL_H - 0.06; break; }
    }
  }
  const colH = Math.max(0.4, worldPos.y - supportY);
  const capital = new THREE.CylinderGeometry(0.68, 0.36, 0.36, 18);
  capital.translate(0, -0.14, 0);
  const shaft = new THREE.CylinderGeometry(0.32, 0.42, colH, 18);
  shaft.translate(0, -colH * 0.5, 0);
  const footing = new THREE.CylinderGeometry(0.5, 0.64, 0.38, 18);
  footing.translate(0, -colH + 0.19, 0);
  pushPart(decorBuckets, trimKey, capital);
  pushPart(decorBuckets, 'foundation', shaft);
  pushPart(decorBuckets, 'foundation', footing);
  if (isHigh) appendColumnCollars(decorBuckets, trimKey, colH);
}

function appendStoneArch(buckets, decorBuckets, wallKey, trimKey, spanAlongX, worldPos, isHigh) {
  const archR = 0.64, springY = 0.68;
  const shape = new THREE.Shape();
  shape.moveTo(-1.0, 0);
  shape.lineTo(-archR, 0);
  shape.lineTo(-archR, springY);
  shape.absarc(0, springY, archR, Math.PI, 0, true);
  shape.lineTo(archR, 0);
  shape.lineTo(1.0, 0);
  shape.lineTo(1.0, LEVEL_H);
  shape.lineTo(-1.0, LEVEL_H);
  shape.closePath();

  const body = new THREE.ExtrudeGeometry(shape, { depth: 1.88, bevelEnabled: false, curveSegments: 20, steps: 3 });
  body.translate(0, 0, -0.94);
  if (!spanAlongX) body.rotateY(Math.PI / 2);
  const uv = body.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) / LEVEL_H);
  applyWorldOrganicSculpt(body, worldPos, 0.03);
  pushPart(buckets, wallKey, body);

  const rotY = spanAlongX ? 0 : Math.PI / 2;
  const orient = (g) => { if (rotY) g.rotateY(rotY); return g; };

  [-0.95, 0.95].forEach((fz) => {
    const ring = new THREE.TorusGeometry(archR + 0.05, 0.07, 8, 18, Math.PI);
    ring.translate(0, springY, fz);
    pushPart(buckets, trimKey, orient(ring));

    const key = new THREE.CylinderGeometry(0.11, 0.15, 0.24, 4);
    key.rotateY(Math.PI / 4);
    key.scale(1.15, 1.0, 0.72);
    key.translate(0, springY + archR + 0.08, fz + Math.sign(fz) * 0.04);
    pushPart(buckets, trimKey, orient(key));
  });

  if (isHigh) appendArchDetails(decorBuckets, trimKey, archR, springY, orient);

  for (let i = -2; i <= 2; i++) {
    const bx = i * 0.22;
    const topY = springY + Math.sqrt(Math.max(0.02, archR * archR - bx * bx));
    const bar = new THREE.CylinderGeometry(0.022, 0.022, topY - 0.52, 6);
    bar.translate(bx, (topY + 0.52) * 0.5, 0);
    pushPart(decorBuckets, 'iron', orient(bar));
  }
  [0.64, 0.96].forEach((hy) => {
    const span = hy > springY ? Math.sqrt(Math.max(0.05, archR * archR - (hy - springY) ** 2)) * 1.95 : archR * 1.95;
    const cross = new THREE.BoxGeometry(span, 0.04, 0.045);
    cross.translate(0, hy, 0);
    pushPart(decorBuckets, 'iron', orient(cross));
  });
}

function appendFaceOpenings(decorBuckets, trimKey, gx, gy, gz, neighbors, isHigh) {
  const faces = [
    [!neighbors.hasS, 0, 0.94, 0], [!neighbors.hasE, 0.94, 0, Math.PI / 2],
    [!neighbors.hasW, -0.94, 0, -Math.PI / 2], [!neighbors.hasN, 0, -0.94, Math.PI]
  ];
  const wy = LEVEL_H * 0.54;
  let balconyPlaced = false;
  let doorPlaced = false;

  faces.forEach(([open, dx, dz, ry], idx) => {
    if (!open) return;
    const hBalcony = cellHash(gx, gy, gz, 51 + idx);
    if (gy >= 1 && !balconyPlaced && hBalcony > 0.68) {
      appendUpgradedBalcony(decorBuckets, dx, dz, ry, isHigh && hBalcony > 0.76);
      balconyPlaced = true;
      return;
    }

    const hDoor = cellHash(gx, 0, gz, 83 + idx);
    if (gy === 0 && !doorPlaced && hDoor > 0.72) {
      appendGroundArchedDoor(decorBuckets, trimKey, dx, dz, ry, hDoor > 0.8, isHigh);
      doorPlaced = true;
      return;
    }

    const hWin = cellHash(gx, gy, gz, 31 + idx);
    if (!neighbors.hasTop && gy === 0 && hWin < 0.35) return;

    const local = {};
    pushBox(local, trimKey, 0.58, 0.09, 0.22, 0, -0.3, 0.06);
    pushBox(local, trimKey, 0.1, 0.52, 0.16, -0.2, -0.02, 0.04);
    pushBox(local, trimKey, 0.1, 0.52, 0.16, 0.2, -0.02, 0.04);
    const hood = new THREE.CylinderGeometry(0.25, 0.25, 0.16, 14, 1, false, 0, Math.PI);
    hood.rotateZ(Math.PI / 2);
    hood.rotateY(Math.PI / 2);
    hood.translate(0, 0.24, 0.04);
    pushPart(local, trimKey, hood);
    pushBox(local, 'windowGlow', 0.32, 0.48, 0.06, 0, 0.01, 0.035);
    pushBox(local, 'darkWood', 0.036, 0.5, 0.08, 0, 0.01, 0.06);
    pushBox(local, 'darkWood', 0.34, 0.036, 0.08, 0, 0.05, 0.06);

    Object.entries(local).forEach(([k, geos]) => geos.forEach((g) => {
      if (ry) g.rotateY(ry);
      g.translate(dx, wy, dz);
      pushPart(decorBuckets, k, g);
    }));

    if (isHigh) appendCottageWindowDecor(decorBuckets, trimKey, dx, wy, dz, ry, hWin);
  });
}

/**
 * Appends organic walls, grounded support columns, stone arches, belt moldings, doors, windows, and balconies.
 */
export function appendOrganicWallParts(buckets, decorBuckets, gx, gy, gz, cellData, neighbors, worldPos, store, getTerrainHeight, qualityTier = 'HIGH') {
  const isHigh = qualityTier === 'HIGH';
  const colorId = cellData.colorId ?? 0;
  const wallKey = `wall:${colorId}`;
  const trimKey = `trim:${colorId}`;
  const { hasN, hasS, hasE, hasW, hasBottom } = neighbors;

  const spanX = hasE && hasW && !hasN && !hasS;
  const spanZ = hasN && hasS && !hasE && !hasW;
  const isGroundedArch =
    gy > 0 && !hasBottom && store && (
      (spanX && store.hasStructure(gx - 1, gy - 1, gz) && store.hasStructure(gx + 1, gy - 1, gz)) ||
      (spanZ && store.hasStructure(gx, gy - 1, gz - 1) && store.hasStructure(gx, gy - 1, gz + 1))
    );

  if (isGroundedArch) {
    appendStoneArch(buckets, decorBuckets, wallKey, trimKey, spanX, worldPos, isHigh);
    return;
  }

  const wallGeo = extrudeXZ(createCellShape(neighbors, WALL_HALF, CORNER_R), LEVEL_H, 4);
  applyWorldOrganicSculpt(wallGeo, worldPos, 0.045);
  pushPart(buckets, wallKey, wallGeo);

  if (gy === 0) {
    appendFoundationAndGreenery(buckets, decorBuckets, gx, gz, neighbors, worldPos, isHigh);
  } else if (!hasBottom) {
    appendSupportColumn(decorBuckets, trimKey, gx, gy, gz, worldPos, store, getTerrainHeight, isHigh);
  } else if (isHigh) {
    appendStoryBeltMolding(decorBuckets, trimKey, neighbors, worldPos, createCellShape);
  }
  appendFaceOpenings(decorBuckets, trimKey, gx, gy, gz, neighbors, isHigh);
}

/**
 * Disposes merged geometries of a rebuilt/removed cell without disposing shared MaterialLibrary instances.
 */
export function disposeCellGroup(group) {
  if (!group) return;
  group.traverse((obj) => {
    if (obj.isMesh && obj.geometry && !obj.userData?.sharedGlb) obj.geometry.dispose();
  });
}
