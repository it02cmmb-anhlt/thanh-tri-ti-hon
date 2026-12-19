import * as THREE from 'three';

const pushPart = (buckets, key, geo) => { (buckets[key] ||= []).push(geo); };
const placed = (geo, x, y, z) => { geo.translate(x, y, z); return geo; };

const roofHash = (gx, gy, gz, salt = 0) => {
  const n = Math.sin(gx * 91.7 + gy * 157.3 + gz * 269.5 + salt * 31.7) * 43758.5453;
  return n - Math.floor(n);
};

// Checkerboard parity prevents twin side-by-side chimneys on adjacent 2m roof cells
const shouldPlaceChimney = (gx, gy, gz) => ((gx + gz) & 1) === 0 && roofHash(gx, gy, gz, 11) >= 0.56;

/**
 * Tiny sculpted white perched dove pushed strictly into decorBuckets (ignoreRaycast: true).
 */
export function appendPerchedDove(decorBuckets, x, y, z, yaw = 0) {
  const body = new THREE.SphereGeometry(0.068, 8, 6);
  body.scale(0.85, 0.78, 1.35);
  body.translate(0, 0.055, 0);
  if (yaw) body.rotateY(yaw);
  pushPart(decorBuckets, 'sailCloth', placed(body, x, y, z));

  const tail = new THREE.ConeGeometry(0.042, 0.11, 5);
  tail.rotateX(-1.18);
  tail.translate(0, 0.072, -0.095);
  if (yaw) tail.rotateY(yaw);
  pushPart(decorBuckets, 'sailCloth', placed(tail, x, y, z));
}

/**
 * Symmetric two-slope gable roof with local +Y oriented from eaves (v = 0) to ridge (v = 1) per RULES.md #4.
 */
export function appendMiniGableRoof(targetBuckets, roofKey, width, span, height, yBase, zOffset = 0) {
  const halfSpan = span * 0.5;
  const slopeLen = Math.hypot(halfSpan, height);
  const pitch = Math.atan2(height, halfSpan);
  const tilt = -(Math.PI * 0.5 - pitch);

  for (let side = 0; side < 2; side++) {
    const plate = new THREE.BoxGeometry(width, slopeLen, 0.07);
    plate.rotateX(tilt);
    plate.translate(0, height * 0.5, halfSpan * 0.5);
    if (side === 1) plate.rotateY(Math.PI);
    pushPart(targetBuckets, roofKey, placed(plate, 0, yBase, zOffset));
  }
  const ridge = new THREE.CylinderGeometry(0.045, 0.045, width + 0.06, 8);
  ridge.rotateZ(Math.PI / 2);
  pushPart(targetBuckets, 'darkWood', placed(ridge, 0, yBase + height + 0.015, zOffset));
}

/**
 * Subtle exposed timber rafter tails under open roof eaves overhangs.
 */
export function appendRoofEavesBrackets(decorBuckets, rn, y0) {
  // Only place outer rafters when the wall continues straight on that side (avoids floating corners)
  const openFaces = [
    [!rn.hasS, 0, 1.01, 0, rn.hasW, rn.hasE],
    [!rn.hasN, 0, -1.01, Math.PI, rn.hasE, rn.hasW],
    [!rn.hasE, 1.01, 0, Math.PI / 2, rn.hasS, rn.hasN],
    [!rn.hasW, -1.01, 0, -Math.PI / 2, rn.hasN, rn.hasS]
  ];
  openFaces.forEach(([open, dx, dz, ry, hasLeft, hasRight]) => {
    if (!open) return;
    const offsets = [0];
    if (hasLeft) offsets.push(-0.56);
    if (hasRight) offsets.push(0.56);
    offsets.forEach((ox) => {
      const rafter = new THREE.BoxGeometry(0.08, 0.1, 0.24);
      rafter.rotateX(0.28);
      rafter.translate(ox, 0, 0);
      if (ry) rafter.rotateY(ry);
      pushPart(decorBuckets, 'darkWood', placed(rafter, dx, y0 - 0.14, dz));
    });
  });
}

/**
 * Deterministic cozy tapered stone chimney rising from connected roof crests.
 */
export function appendRoofChimney(decorBuckets, wallKey, trimKey, gx, gy, gz, rn, sampleRoofY) {
  if (!shouldPlaceChimney(gx, gy, gz)) return;
  const h = roofHash(gx, gy, gz, 11);
  const cx = (rn.hasE ? 0.34 : rn.hasW ? -0.34 : 0) + (h - 0.8) * 0.35;
  const cz = (rn.hasS ? 0.28 : rn.hasN ? -0.28 : 0);
  const ry = sampleRoofY(cx, cz);

  const stack = new THREE.CylinderGeometry(0.18, 0.25, 0.96, 4);
  stack.rotateY(Math.PI / 4);
  pushPart(decorBuckets, wallKey, placed(stack, cx, ry + 0.32, cz));

  const crown = new THREE.BoxGeometry(0.42, 0.12, 0.42);
  pushPart(decorBuckets, trimKey, placed(crown, cx, ry + 0.82, cz));

  const rim = new THREE.BoxGeometry(0.48, 0.06, 0.48);
  pushPart(decorBuckets, trimKey, placed(rim, cx, ry + 0.9, cz));

  const pot = new THREE.CylinderGeometry(0.08, 0.1, 0.2, 10);
  pushPart(decorBuckets, 'roof:0', placed(pot, cx, ry + 1.01, cz));

  const flue = new THREE.CylinderGeometry(0.055, 0.055, 0.06, 8);
  pushPart(decorBuckets, 'darkWood', placed(flue, cx, ry + 1.1, cz));

  if (h > 0.78) {
    appendPerchedDove(decorBuckets, cx + 0.16, ry + 0.93, cz + 0.14, h * Math.PI * 2);
  }
}

/**
 * Miniature storybook gable dormer window perched on open eaves of connected roofs.
 */
export function appendRoofDormer(decorBuckets, trimKey, roofKey, gx, gy, gz, rn, sampleRoofY) {
  if (shouldPlaceChimney(gx, gy, gz)) return;
  const h = roofHash(gx, gy, gz, 29);
  if (h < 0.64) return;

  const candidates = [
    [!rn.hasS, 0, 0.54, 0], [!rn.hasN, 0, -0.54, Math.PI],
    [!rn.hasE, 0.54, 0, Math.PI / 2], [!rn.hasW, -0.54, 0, -Math.PI / 2]
  ].filter(([open]) => open);
  if (candidates.length === 0) return;

  const [, fx, fz, ry] = candidates[Math.floor(h * 17) % candidates.length];
  const baseY = sampleRoofY(fx, fz);
  const local = {};

  pushPart(local, trimKey, placed(new THREE.BoxGeometry(0.5, 0.52, 0.52), 0, 0.2, 0));
  pushPart(local, trimKey, placed(new THREE.BoxGeometry(0.56, 0.07, 0.14), 0, 0.02, 0.25));
  pushPart(local, 'windowGlow', placed(new THREE.BoxGeometry(0.26, 0.28, 0.06), 0, 0.2, 0.25));
  pushPart(local, 'darkWood', placed(new THREE.BoxGeometry(0.032, 0.3, 0.08), 0, 0.2, 0.265));
  pushPart(local, 'darkWood', placed(new THREE.BoxGeometry(0.28, 0.032, 0.08), 0, 0.2, 0.265));

  // Turn gable roof so its ridge runs along local Z (perpendicular to wall face)
  const gableLocal = {};
  appendMiniGableRoof(gableLocal, roofKey, 0.64, 0.72, 0.34, 0.44, 0);
  Object.entries(gableLocal).forEach(([k, geos]) => geos.forEach((g) => {
    g.rotateY(Math.PI / 2);
    pushPart(local, k, g);
  }));

  Object.entries(local).forEach(([k, geos]) => geos.forEach((g) => {
    if (ry) g.rotateY(ry);
    g.translate(fx, baseY - 0.04, fz);
    pushPart(decorBuckets, k, g);
  }));

  if (h > 0.74) {
    appendPerchedDove(decorBuckets, fx, baseY + 0.74, fz, ry + 0.45);
  }
}

/**
 * Watchtower spire accents: pale carved eaves collar, copper finial orb, and select mini dormer + dove.
 */
export function appendSpireDetails(decorBuckets, trimKey, roofKey, gx, gz, y0, spireH, isHigh = true) {
  const collar = new THREE.TorusGeometry(1.26, 0.062, 8, 24);
  collar.rotateX(Math.PI / 2);
  pushPart(decorBuckets, trimKey, placed(collar, 0, y0 + 0.44, 0));

  const tipY = y0 + 0.42 + spireH;
  const orb = new THREE.SphereGeometry(0.085, 10, 8);
  pushPart(decorBuckets, 'copper', placed(orb, 0, tipY + 0.22, 0));

  if (!isHigh) return;
  const h = roofHash(gx, 0, gz, 43);
  if (h > 0.35) {
    const yaw = (Math.floor(h * 8) % 4) * (Math.PI * 0.5);
    const local = {};
    // Deepened cheek box seals inside cone while window face sits clearly outside cone radius
    pushPart(local, trimKey, placed(new THREE.BoxGeometry(0.38, 0.42, 0.44), 0, 0, -0.04));
    pushPart(local, 'windowGlow', placed(new THREE.BoxGeometry(0.19, 0.22, 0.06), 0, 0.02, 0.18));
    pushPart(local, 'darkWood', placed(new THREE.BoxGeometry(0.028, 0.24, 0.08), 0, 0.02, 0.195));
    const cap = {};
    appendMiniGableRoof(cap, roofKey, 0.48, 0.62, 0.28, 0.19, -0.02);
    Object.entries(cap).forEach(([k, geos]) => geos.forEach((g) => {
      g.rotateY(Math.PI / 2);
      pushPart(local, k, g);
    }));
    Object.entries(local).forEach(([k, geos]) => geos.forEach((g) => {
      g.translate(0, y0 + 1.14, 0.86);
      if (yaw) g.rotateY(yaw);
      pushPart(decorBuckets, k, g);
    }));
    if (h > 0.72) {
      const dx = Math.sin(yaw) * 0.86, dz = Math.cos(yaw) * 0.86;
      appendPerchedDove(decorBuckets, dx, y0 + 1.61, dz, yaw + 0.6);
    }
  }
}

/**
 * Rampart parapet stone corbel dentils, merlon cap stones, and select corner iron lanterns.
 */
export function appendRampartDetails(decorBuckets, trimKey, gx, gy, gz, neighbors, y0, isHigh = true) {
  const { hasN, hasS, hasE, hasW } = neighbors;
  if (isHigh) {
    const openFaces = [
      [!hasS, 0, 0.9, 0, hasW, hasE],
      [!hasN, 0, -0.9, Math.PI, hasE, hasW],
      [!hasE, 0.9, 0, Math.PI / 2, hasS, hasN],
      [!hasW, -0.9, 0, -Math.PI / 2, hasN, hasS]
    ];
    openFaces.forEach(([open, dx, dz, ry, hasLeft, hasRight]) => {
      if (!open) return;
      const offsets = [0];
      if (hasLeft) offsets.push(-0.52);
      if (hasRight) offsets.push(0.52);
      offsets.forEach((ox) => {
        const corbel = new THREE.BoxGeometry(0.12, 0.16, 0.14);
        corbel.translate(ox, 0, 0);
        if (ry) corbel.rotateY(ry);
        pushPart(decorBuckets, trimKey, placed(corbel, dx, y0 - 0.05, dz));
      });
    });
  }

  // Optional wrought-iron rampart lantern post on exposed corners
  const corners = [
    [!hasS && !hasE, 0.62, 0.62], [!hasS && !hasW, -0.62, 0.62],
    [!hasN && !hasE, 0.62, -0.62], [!hasN && !hasW, -0.62, -0.62]
  ];
  let placedLantern = false;
  corners.forEach(([open, cx, cz], idx) => {
    if (!open || placedLantern || roofHash(gx, gy, gz, 61 + idx) < 0.42) return;
    placedLantern = true;
    pushPart(decorBuckets, 'iron', placed(new THREE.CylinderGeometry(0.025, 0.035, 0.72, 6), cx, y0 + 0.36, cz));
    pushPart(decorBuckets, 'iron', placed(new THREE.ConeGeometry(0.095, 0.09, 6), cx, y0 + 0.8, cz));
    pushPart(decorBuckets, 'lanternGlow', placed(new THREE.CylinderGeometry(0.058, 0.048, 0.12, 8), cx, y0 + 0.71, cz));
  });

  if (isHigh && roofHash(gx, gy, gz, 89) > 0.58) {
    appendPerchedDove(decorBuckets, 0.18, y0 + 0.07, -0.14, roofHash(gx, gy, gz, 97) * Math.PI * 2);
  }
}
