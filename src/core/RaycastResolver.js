import * as THREE from 'three';
import { isBuildableCell, worldToGridXZ } from './constants.js';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Resolves the owning grid cell metadata ({ gx, gy, gz, key }) for a triangle faceIndex
 * inside a globally batched decor mesh using binary search over sorted decorRanges.
 */
export function resolveDecorOwner(mesh, faceIndex) {
  const ranges = mesh?.userData?.decorRanges;
  if (!Array.isArray(ranges) || !Number.isInteger(faceIndex) || faceIndex < 0) return null;
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = ranges[mid];
    if (faceIndex < r.startFace) hi = mid - 1;
    else if (faceIndex >= r.endFace) lo = mid + 1;
    else return r.owner;
  }
  return null;
}

function toBlockHit(h) {
  const normal = (h.face ? h.face.normal.clone() : UP.clone())
    .transformDirection(h.object.matrixWorld)
    .normalize();
  return {
    type: 'block',
    mesh: h.object,
    point: h.point.clone(),
    normal,
    userData: h.object.userData
  };
}

/**
 * Unified raycast resolver separating Demolish picking (protruding decor hits its owner cell,
 * never missing or piercing to rear cells) from Build picking (preserves structural face.normal
 * for same-cell overlays and blocks building through protruding decor onto terrain/rear cells).
 */
export function resolveSceneHit({ raycaster, blocks = [], decorMeshes = [], terrainMesh = null, forDemolish = false }) {
  const blockHits = blocks.length > 0 ? raycaster.intersectObjects(blocks, false) : [];
  const bh = blockHits[0] || null;

  const decorHits = decorMeshes.length > 0 ? raycaster.intersectObjects(decorMeshes, false) : [];
  let dh = null;
  let decorOwner = null;
  for (let i = 0; i < decorHits.length; i++) {
    const candidate = decorHits[i];
    const owner = resolveDecorOwner(candidate.object, candidate.faceIndex);
    if (owner) {
      dh = candidate;
      decorOwner = owner;
      break;
    }
  }

  const decorInFront = Boolean(dh && (!bh || dh.distance < bh.distance - 1e-4));

  if (forDemolish) {
    if (decorInFront) {
      return {
        type: 'block',
        isDecorHit: true,
        mesh: dh.object,
        point: dh.point.clone(),
        normal: UP.clone(),
        userData: decorOwner
      };
    }
    if (bh) return toBlockHit(bh);
  } else {
    if (decorInFront) {
      if (bh && bh.object.userData?.key === decorOwner.key) {
        return toBlockHit(bh);
      }
      return null;
    }
    if (bh) return toBlockHit(bh);
  }

  if (terrainMesh) {
    const terrainHits = raycaster.intersectObject(terrainMesh, false);
    if (terrainHits.length > 0) {
      const th = terrainHits[0];
      const { gx, gz } = worldToGridXZ(th.point.x, th.point.z);
      if (isBuildableCell(gx, gz)) {
        return { type: 'terrain', gx, gz, point: th.point.clone(), normal: UP.clone() };
      }
    }
  }
  return null;
}
