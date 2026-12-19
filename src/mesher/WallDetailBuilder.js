import * as THREE from 'three';
import { applyWorldOrganicSculpt } from './OrganicDeformer.js';

const pushPart = (buckets, key, geo) => { (buckets[key] ||= []).push(geo); };

function pushBox(buckets, key, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  pushPart(buckets, key, g);
}

function emitLocal(targetBuckets, local, dx, dy, dz, ry) {
  Object.entries(local).forEach(([k, geos]) => geos.forEach((g) => {
    if (ry) g.rotateY(ry);
    g.translate(dx, dy, dz);
    pushPart(targetBuckets, k, g);
  }));
}

/**
 * Carved stone stringcourse ring between stacked stories for grounded diorama silhouettes.
 */
export function appendStoryBeltMolding(buckets, trimKey, neighbors, worldPos, createCellShape) {
  const belt = new THREE.ExtrudeGeometry(createCellShape(neighbors, 0.975, 0.975), {
    depth: 0.085, bevelEnabled: false, curveSegments: 16, steps: 1
  });
  belt.rotateX(-Math.PI / 2);
  belt.translate(0, 0.02, 0);
  applyWorldOrganicSculpt(belt, worldPos, 0.042);
  pushPart(buckets, trimKey, belt);
}

/**
 * Selective clinging trailing ivy card + tidy mossy base tufts (never clipping doors/flowerpots).
 */
export function appendLayeredWallIvy(decorBuckets, gx, gz, neighbors, cellHash, isHigh = true) {
  const dirs = [
    [!neighbors.hasS, 0, 1, 0], [!neighbors.hasE, 1, 0, Math.PI / 2],
    [!neighbors.hasW, -1, 0, -Math.PI / 2], [!neighbors.hasN, 0, -1, Math.PI]
  ];
  let doorSkipped = false;
  dirs.forEach(([open, dx, dz, ry], idx) => {
    if (!open) return;
    if (!doorSkipped && cellHash(gx, 0, gz, 83 + idx) > 0.72) {
      doorSkipped = true;
      return;
    }
    const h = cellHash(gx, 0, gz, 11 + idx);
    if (h < 0.62) return;
    const side = (h - 0.5) * 0.44;
    const local = {};

    const card = new THREE.PlaneGeometry(0.86 + (h - 0.62) * 0.4, 0.8 + (h - 0.62) * 0.36);
    card.rotateX(-0.07);
    card.translate(side, 0.42, 0.05);
    pushPart(local, 'ivy', card);

    if (isHigh) {
      for (let i = 0; i < 2; i++) {
        const r = 0.095 + cellHash(gx, i, gz, 71 + idx) * 0.04;
        const nub = new THREE.IcosahedronGeometry(r, 1);
        nub.scale(1.3, 0.62, 0.82);
        nub.translate(side + (i - 0.5) * 0.24, 0.075, 0.08);
        pushPart(local, i === 0 ? 'foliage' : 'foliageLight', nub);
      }
    }

    emitLocal(decorBuckets, local, dx * 1.01, 0, dz * 1.01, ry);
  });
}

/**
 * Selective, mutually exclusive wooden shutters OR window flower box (never crowded on one window).
 */
export function appendCottageWindowDecor(decorBuckets, _trimKey, dx, wy, dz, ry, h) {
  const local = {};
  const hasFlowerBox = h > 0.72;
  const hasShutters = h > 0.5 && h <= 0.72;

  if (hasShutters) {
    [-0.27, 0.27].forEach((sx) => {
      const sign = Math.sign(sx);
      pushBox(local, 'oak', 0.15, 0.46, 0.04, sx + sign * 0.04, 0.01, 0.07, 0, -sign * 0.24);
      pushBox(local, 'darkWood', 0.15, 0.04, 0.05, sx + sign * 0.04, 0.15, 0.075, 0, -sign * 0.24);
      pushBox(local, 'darkWood', 0.15, 0.04, 0.05, sx + sign * 0.04, -0.13, 0.075, 0, -sign * 0.24);
    });
  }

  if (hasFlowerBox) {
    pushBox(local, 'oak', 0.48, 0.11, 0.15, 0, -0.26, 0.13);
    pushBox(local, 'darkWood', 0.5, 0.03, 0.17, 0, -0.2, 0.13);
    for (let i = -1; i <= 1; i++) {
      const leaf = new THREE.IcosahedronGeometry(0.068, 1);
      leaf.scale(1.15, 0.8, 0.9);
      leaf.translate(i * 0.13, -0.17, 0.14);
      pushPart(local, i === 0 ? 'foliageLight' : 'foliage', leaf);

      const blossom = new THREE.IcosahedronGeometry(0.04, 0);
      blossom.translate(i * 0.13 + 0.03, -0.125, 0.16);
      pushPart(local, (i + 1) % 2 === 0 ? 'flowerPink' : 'flowerGold', blossom);
    }
  }

  if (Object.keys(local).length > 0) {
    emitLocal(decorBuckets, local, dx, wy, dz, ry);
  }
}

/**
 * Cozy arched oak ground-floor entrance door with stone doorstep, iron hardware, and optional lantern.
 */
export function appendGroundArchedDoor(decorBuckets, trimKey, dx, dz, ry, withLantern, isHigh = true) {
  const local = {};
  // Stone doorstep
  pushBox(local, trimKey, 0.9, 0.12, 0.4, 0, 0.06, 0.18);
  pushBox(local, trimKey, 0.72, 0.08, 0.28, 0, 0.16, 0.12);

  // Carved arched stone surround & recessed oak door
  pushBox(local, trimKey, 0.11, 0.72, 0.18, -0.32, 0.52, 0.05);
  pushBox(local, trimKey, 0.11, 0.72, 0.18, 0.32, 0.52, 0.05);
  const archRing = new THREE.TorusGeometry(0.32, 0.065, 8, 14, Math.PI);
  archRing.translate(0, 0.88, 0.06);
  pushPart(local, trimKey, archRing);

  const keystone = new THREE.BoxGeometry(0.12, 0.15, 0.18);
  keystone.translate(0, 1.22, 0.08);
  pushPart(local, trimKey, keystone);

  // Door leaf (oak planks + curved top)
  pushBox(local, 'oak', 0.54, 0.7, 0.09, 0, 0.53, 0.04);
  const doorTop = new THREE.CylinderGeometry(0.27, 0.27, 0.09, 14, 1, false, 0, Math.PI);
  doorTop.rotateZ(Math.PI / 2);
  doorTop.rotateY(Math.PI / 2);
  doorTop.translate(0, 0.88, 0.04);
  pushPart(local, 'oak', doorTop);

  // Timber frame & iron strap hinges / handle
  pushBox(local, 'darkWood', 0.03, 0.92, 0.1, -0.1, 0.62, 0.055);
  pushBox(local, 'darkWood', 0.03, 0.92, 0.1, 0.1, 0.62, 0.055);
  pushBox(local, 'iron', 0.28, 0.04, 0.03, -0.12, 0.42, 0.095);
  pushBox(local, 'iron', 0.28, 0.04, 0.03, -0.12, 0.76, 0.095);
  const handle = new THREE.TorusGeometry(0.042, 0.011, 6, 10);
  handle.translate(0.17, 0.56, 0.1);
  pushPart(local, 'iron', handle);

  if (withLantern) {
    // Embed bracket deep enough inside curved tower walls so the wall lantern never floats
    pushBox(local, 'iron', 0.04, 0.04, 0.3, 0.36, 1.06, 0.06);
    pushBox(local, 'iron', 0.03, 0.16, 0.03, 0.36, 0.98, 0.19);
    const cap = new THREE.ConeGeometry(0.085, 0.08, 6);
    cap.translate(0.36, 0.94, 0.19);
    pushPart(local, 'iron', cap);
    const glow = new THREE.CylinderGeometry(0.052, 0.042, 0.11, 8);
    glow.translate(0.36, 0.86, 0.19);
    pushPart(local, 'lanternGlow', glow);
  }

  // Miniature terracotta potted plant tucked squarely on the stone doorstep (HIGH only)
  if (isHigh) {
    const pot = new THREE.CylinderGeometry(0.1, 0.072, 0.16, 10);
    pot.translate(-0.38, 0.18, 0.17);
    pushPart(local, 'roof:0', pot);
    const tuft = new THREE.IcosahedronGeometry(0.095, 1);
    tuft.scale(1.05, 0.9, 1.05);
    tuft.translate(-0.38, 0.31, 0.17);
    pushPart(local, 'foliageLight', tuft);
    const blossom = new THREE.IcosahedronGeometry(0.042, 0);
    blossom.translate(-0.35, 0.37, 0.2);
    pushPart(local, withLantern ? 'flowerPink' : 'flowerGold', blossom);
  }

  emitLocal(decorBuckets, local, dx, 0, dz, ry);
}

/**
 * Upgraded Juliet balcony with arched French-door hood, joist ends, corbels, and optional planter.
 */
export function appendUpgradedBalcony(decorBuckets, dx, dz, ry, hasFlowers = true) {
  const local = {};
  pushBox(local, 'oak', 1.02, 0.1, 0.58, 0, 0.18, 0.28);
  [-0.38, 0, 0.38].forEach((jx) => pushBox(local, 'darkWood', 0.075, 0.07, 0.68, jx, 0.11, 0.31));
  [-0.38, 0.38].forEach((sx) => {
    pushBox(local, 'darkWood', 0.08, 0.58, 0.08, sx, -0.07, 0.18, 0.72);
    pushBox(local, 'darkWood', 0.07, 0.48, 0.07, sx, 0.46, 0.52);
  });
  pushBox(local, 'darkWood', 0.06, 0.46, 0.06, 0, 0.45, 0.52);
  pushBox(local, 'oak', 1.06, 0.075, 0.095, 0, 0.72, 0.52);
  pushBox(local, 'oak', 0.09, 0.075, 0.56, -0.47, 0.72, 0.26);
  pushBox(local, 'oak', 0.09, 0.075, 0.56, 0.47, 0.72, 0.26);

  // Arched French door opening
  pushBox(local, 'darkWood', 0.48, 0.66, 0.08, 0, 0.56, 0.01);
  pushBox(local, 'windowGlow', 0.32, 0.54, 0.1, 0, 0.56, 0.02);
  const hood = new THREE.CylinderGeometry(0.24, 0.24, 0.12, 12, 1, false, 0, Math.PI);
  hood.rotateZ(Math.PI / 2);
  hood.rotateY(Math.PI / 2);
  hood.translate(0, 0.89, 0.03);
  pushPart(local, 'darkWood', hood);

  if (hasFlowers) {
    pushBox(local, 'oak', 0.56, 0.11, 0.14, 0, 0.66, 0.59);
    for (let i = -1; i <= 1; i++) {
      const leaf = new THREE.IcosahedronGeometry(0.068, 1);
      leaf.translate(i * 0.16, 0.74, 0.6);
      pushPart(local, 'foliageLight', leaf);
      const fl = new THREE.IcosahedronGeometry(0.04, 0);
      fl.translate(i * 0.16 + 0.02, 0.79, 0.62);
      pushPart(local, i % 2 === 0 ? 'flowerPink' : 'flowerGold', fl);
    }
  }

  emitLocal(decorBuckets, local, dx, 0, dz, ry);
}

/**
 * Carved voussoir trim stones around stone archways & stepped pier base plinths.
 */
export function appendArchDetails(buckets, trimKey, archR, springY, orient) {
  [-0.96, 0.96].forEach((fz) => {
    for (let i = 1; i <= 6; i++) {
      const a = (i / 7) * Math.PI;
      const stone = new THREE.BoxGeometry(0.11, 0.16, 0.11);
      stone.rotateZ(a - Math.PI * 0.5);
      stone.translate(Math.cos(a) * (archR + 0.07), springY + Math.sin(a) * (archR + 0.07), fz);
      pushPart(buckets, trimKey, orient(stone));
    }
  });
  [-0.82, 0.82].forEach((px) => {
    const plinth = new THREE.BoxGeometry(0.42, 0.22, 1.98);
    plinth.translate(px, 0.11, 0);
    pushPart(buckets, trimKey, orient(plinth));
  });
}

/**
 * Molded stone necking collar and stepped base ring on floating support columns.
 */
export function appendColumnCollars(decorBuckets, trimKey, colH) {
  const neck = new THREE.TorusGeometry(0.36, 0.06, 8, 18);
  neck.rotateX(Math.PI / 2);
  neck.translate(0, -0.32, 0);
  pushPart(decorBuckets, trimKey, neck);

  const baseRing = new THREE.TorusGeometry(0.46, 0.065, 8, 18);
  baseRing.rotateX(Math.PI / 2);
  baseRing.translate(0, -colH + 0.36, 0);
  pushPart(decorBuckets, trimKey, baseRing);
}
