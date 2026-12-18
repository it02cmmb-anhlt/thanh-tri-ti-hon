import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Normalizes a BufferGeometry before mergeGeometries per RULES.md:
 * - Converts indexed geometry to non-indexed (and disposes the replaced indexed buffer).
 * - Guarantees strictly the 3 attributes: position, normal, uv.
 * - Strips any extra inconsistent attributes and morph targets.
 */
export function prepareForMerge(inputGeo) {
  let geo = inputGeo;
  if (geo.index !== null) {
    const nonIndexed = geo.toNonIndexed();
    geo.dispose();
    geo = nonIndexed;
  }

  const pos = geo.getAttribute('position');
  if (!pos) return geo;

  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  if (!geo.getAttribute('uv')) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }

  for (const attrName of Object.keys(geo.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      geo.deleteAttribute(attrName);
    }
  }
  geo.morphAttributes = {};
  return geo;
}

/**
 * Prepares, merges an array of geometries safely, and immediately disposes all intermediates.
 */
export function safeMergeGeometries(geometries) {
  const valid = geometries.filter((g) => g && g.getAttribute('position')?.count > 0);
  if (valid.length === 0) return null;

  const prepared = valid.map((g) => prepareForMerge(g));
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) {
    g.dispose();
  }
  return merged;
}

/**
 * Applies smooth world-space organic vertex sculpting so masonry looks softly hand-shaped
 * while keeping shared boundaries between adjacent cells 100% flush and watertight.
 */
export function applyWorldOrganicSculpt(geo, offsetWorldPos, amplitude = 0.048) {
  const pos = geo.getAttribute('position');
  if (!pos) return geo;

  const ox = offsetWorldPos?.x || 0;
  const oy = offsetWorldPos?.y || 0;
  const oz = offsetWorldPos?.z || 0;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const lz = pos.getZ(i);

    const wx = lx + ox;
    const wy = ly + oy;
    const wz = lz + oz;

    // Continuous world-space waves guarantee identical displacement at matching cell seams
    const waveX = Math.sin(wy * 1.15 + wz * 0.72) * 0.62 + Math.cos(wx * 0.54 - wy * 0.85) * 0.38;
    const waveZ = Math.cos(wy * 1.12 + wx * 0.74) * 0.62 + Math.sin(wz * 0.56 + wy * 0.82) * 0.38;
    const waveY = Math.sin(wx * 0.62 + wz * 0.62) * 0.25;

    const groundPin = THREE.MathUtils.clamp(wy / 0.32, 0, 1);
    pos.setXYZ(
      i,
      lx + waveX * amplitude,
      ly + waveY * amplitude * 0.35 * groundPin,
      lz + waveZ * amplitude
    );
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
