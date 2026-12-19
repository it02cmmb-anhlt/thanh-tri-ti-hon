import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gridToWorld } from '../core/constants.js';
import { keyOf, parseKey } from '../world/GridStore.js';
import { safeMergeGeometries } from './OrganicDeformer.js';
import { appendOrganicWallParts, disposeCellGroup } from './OrganicWallBuilder.js';
import { appendRoofConnectorParts } from './RoofConnectorBuilder.js';
import { cloneGlbAsset } from '../props/PropFactory.js';

const cellFaceHash = (gx, gz, idx) => {
  const n = Math.sin(gx * 127.1 + gz * 311.7 + idx * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

const cellDoorHash = (gx, gz, idx) => {
  const n = Math.sin(gx * 127.1 + gz * 74.7 + (83 + idx) * 19.19) * 43758.5453;
  return n - Math.floor(n);
};

export function createStarterCitadelEntries() {
  const cell = (x, y, z, colorId = 0, mode = 'auto') => [keyOf(x, y, z), { colorId, mode, propType: null, rot: 0 }];
  return [
    // Cánh Tây + Tháp Canh Tròn tầng 3 (mái chóp phù thủy + cờ)
    cell(-2, 0, 0, 0), cell(-2, 1, 0, 0), cell(-2, 2, 0, 1),
    // Cổng vòm đá nối liền mái với khu nhà chính
    cell(-1, 1, 0, 0),
    // Khu nhà chính mái ngói nối liền mạch (East block có cột đá chống đất)
    cell(0, 0, 0, 0), cell(0, 1, 0, 0), cell(1, 1, 0, 0),
    // Cánh tường thành răng cưa bo tròn (không sinh mái ngói) nối tiếp về phía Nam & Đông
    cell(0, 0, 1, 0, 'wall'), cell(0, 1, 1, 0, 'wall'),
    cell(0, 0, 2, 0, 'wall'), cell(0, 1, 2, 0, 'wall'), cell(1, 0, 2, 0, 'wall'),
    // Tháp Canh Tròn độc lập phía Đông Bắc
    cell(2, 0, -2, 4), cell(2, 1, -2, 4)
  ];
}

function disposePartsMap(entry) {
  const partsMap = entry?.parts || entry;
  if (!partsMap) return;
  Object.values(partsMap).forEach((geo) => geo?.dispose?.());
}

/**
 * Procedural mesher keeping per-cell raycastable hit meshes in _cellGroups while batching
 * all ignoreRaycast decorative parts globally by material key inside _decorGroup.
 */
export class CitadelMesher {
  constructor({ engine, store, materials, juice = null, getTerrainHeight = null, assets = null }) {
    this.engine = engine;
    this.store = store;
    this.materials = materials;
    this.juice = juice;
    this.getTerrainHeight = getTerrainHeight;
    this.assets = assets;
    this._animateChanges = false;

    this.group = new THREE.Group();
    this._decorGroup = new THREE.Group();
    this._decorGroup.name = 'BatchedCitadelDecor';
    this.group.add(this._decorGroup);
    this.engine.scene.add(this.group);
    this._unsubMaterials = this.materials.registerRoot(this.group);

    this._cellGroups = new Map();
    this._cellDecorParts = new Map();
    this._hitMeshes = [];
    this._onUpdateListeners = new Set();

    this._unsubStore = this.store.onChange((dirtyKeys) => this.rebuildDirty(dirtyKeys, this._animateChanges));
    this._unsubQuality = this.engine.qualityManager.onChange(() => {
      this.rebuildDirty(Array.from(this.store.keys()), false);
    });
  }

  onUpdate(fn) {
    this._onUpdateListeners.add(fn);
    return () => this._onUpdateListeners.delete(fn);
  }

  getHitMeshes() {
    return this._hitMeshes;
  }

  getDecorPickMeshes() {
    return this._decorGroup.children;
  }

  ensureStarterCitadel() {
    this._animateChanges = false;
    const loaded = this.store.load();
    if (loaded) {
      const legacyProps = [];
      for (const [key, data] of this.store.entries()) {
        if (data.mode === 'prop') legacyProps.push(key);
      }
      if (legacyProps.length > 0) {
        const cleaned = [];
        for (const [key, data] of this.store.entries()) {
          if (data.mode !== 'prop') {
            cleaned.push([key, { ...data, mode: data.mode === 'wall' ? 'wall' : 'auto', propType: null }]);
          }
        }
        this.store.loadEntries(cleaned, { recordUndo: false, persist: true });
      }
    } else {
      this.store.loadEntries(createStarterCitadelEntries(), { recordUndo: false, persist: true });
    }
    this._animateChanges = true;
  }

  resetToStarter({ recordUndo = true } = {}) {
    this._animateChanges = true;
    this.store.loadEntries(createStarterCitadelEntries(), { recordUndo, persist: true });
  }

  rebuildDirty(dirtyKeys, shouldBounce = false) {
    const qualityTier = this.engine.qualityManager.tier;
    let decorDirty = false;

    dirtyKeys.forEach((key) => {
      const oldGrp = this._cellGroups.get(key);
      if (oldGrp) {
        this.group.remove(oldGrp);
        disposeCellGroup(oldGrp);
        this._cellGroups.delete(key);
      }
      const oldDecor = this._cellDecorParts.get(key);
      if (oldDecor) {
        disposePartsMap(oldDecor);
        this._cellDecorParts.delete(key);
        decorDirty = true;
      }

      const data = this.store.getByKey(key);
      if (!data) return;

      const { x, y, z } = parseKey(key);
      const neighbors = this.store.getNeighbors(x, y, z);
      const worldPos = gridToWorld(x, y, z);
      const { cellGroup, decorParts } = this._buildCellGroup(x, y, z, key, data, neighbors, worldPos, qualityTier);
      this.group.add(cellGroup);
      this._cellGroups.set(key, cellGroup);

      if (Object.keys(decorParts).length > 0) {
        this._cellDecorParts.set(key, { owner: { gx: x, gy: y, gz: z, key }, parts: decorParts });
        decorDirty = true;
      }

      if (shouldBounce) this.juice?.triggerBounce(cellGroup);
    });

    if (decorDirty) this._rebuildBatchedDecor();
    this._refreshHitMeshes();
    this._onUpdateListeners.forEach((fn) => fn(this.store.size));
    this.engine.requestShadowUpdate();
  }

  _buildCellGroup(gx, gy, gz, cellKey, data, neighbors, worldPos, qualityTier) {
    const userData = { gx, gy, gz, key: cellKey };
    const buckets = {};
    const decorBuckets = {};

    appendOrganicWallParts(buckets, decorBuckets, gx, gy, gz, data, neighbors, worldPos, this.store, this.getTerrainHeight, qualityTier);
    appendRoofConnectorParts(buckets, gx, gy, gz, data, neighbors, worldPos, this.store, decorBuckets, qualityTier);

    const group = new THREE.Group();
    group.position.set(worldPos.x, worldPos.y, worldPos.z);

    Object.entries(buckets).forEach(([matKey, geos]) => {
      const merged = safeMergeGeometries(geos);
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, this.materials.get(matKey));
      mesh.castShadow = matKey !== 'windowGlow' && matKey !== 'lanternGlow';
      mesh.receiveShadow = true;
      mesh.userData = userData;
      group.add(mesh);
    });

    const decorParts = {};
    Object.entries(decorBuckets).forEach(([matKey, geos]) => {
      const merged = safeMergeGeometries(geos);
      if (!merged) return;
      merged.translate(worldPos.x, worldPos.y, worldPos.z);
      decorParts[matKey] = merged;
    });

    this._appendGroundWallIvyGlb(group, gx, gy, gz, neighbors);
    return { cellGroup: group, decorParts };
  }

  _rebuildBatchedDecor() {
    while (this._decorGroup.children.length > 0) {
      const child = this._decorGroup.children[0];
      this._decorGroup.remove(child);
      if (child.isMesh && child.geometry) child.geometry.dispose();
    }

    const byMat = {};
    this._cellDecorParts.forEach(({ owner, parts }) => {
      Object.entries(parts).forEach(([matKey, geo]) => {
        const triCount = Math.floor((geo.getAttribute('position')?.count || 0) / 3);
        if (triCount <= 0) return;
        const bucket = (byMat[matKey] ||= { geos: [], ranges: [], cursor: 0 });
        bucket.geos.push(geo);
        bucket.ranges.push({ startFace: bucket.cursor, endFace: bucket.cursor + triCount, owner });
        bucket.cursor += triCount;
      });
    });

    Object.entries(byMat).forEach(([matKey, { geos, ranges }]) => {
      if (geos.length === 0) return;
      const merged = geos.length === 1 ? geos[0].clone() : mergeGeometries(geos, false);
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, this.materials.get(matKey));
      mesh.castShadow = matKey !== 'windowGlow' && matKey !== 'lanternGlow' && matKey !== 'ivy';
      mesh.receiveShadow = true;
      mesh.userData = { ignoreRaycast: true, isDecorPick: true, decorRanges: ranges };
      this._decorGroup.add(mesh);
    });
  }

  _appendGroundWallIvyGlb(group, gx, gy, gz, neighbors) {
    if (gy !== 0 || this.engine.qualityManager.tier !== 'HIGH') return;
    if (!neighbors.hasN && !neighbors.hasS && !neighbors.hasE && !neighbors.hasW) return;
    const ivyTemplate = this.assets?.models?.wallIvy;
    if (!ivyTemplate) return;

    // Match OrganicWallBuilder face order (S=0, E=1, W=2, N=3) and skip cells with a ground door
    const faces = [
      [!neighbors.hasS, 0, 0.88, Math.PI],
      [!neighbors.hasE, 0.88, 0, -Math.PI / 2],
      [!neighbors.hasW, -0.88, 0, Math.PI / 2],
      [!neighbors.hasN, 0, -0.88, 0]
    ];
    for (let idx = 0; idx < faces.length; idx++) {
      if (faces[idx][0] && cellDoorHash(gx, gz, idx) > 0.72) return;
    }
    faces.forEach(([open, dx, dz, rotY], idx) => {
      if (!open || cellFaceHash(gx, gz, idx) < 0.74) return;
      const ivy = cloneGlbAsset(ivyTemplate, [], null, 'wallIvy', {
        scale: 0.56,
        rotY,
        castShadow: false
      });
      ivy.position.set(dx, 0.02, dz);
      group.add(ivy);
    });
  }

  _refreshHitMeshes() {
    this._hitMeshes = [];
    this._cellGroups.forEach((grp) => {
      grp.traverse((obj) => {
        if (obj.isMesh && !obj.userData?.ignoreRaycast) this._hitMeshes.push(obj);
      });
    });
  }

  dispose() {
    this._unsubStore?.();
    this._unsubQuality?.();
    this._unsubMaterials?.();
    this._cellGroups.forEach((grp) => {
      this.group.remove(grp);
      disposeCellGroup(grp);
    });
    this._cellGroups.clear();
    this._cellDecorParts.forEach((partsMap) => disposePartsMap(partsMap));
    this._cellDecorParts.clear();
    while (this._decorGroup.children.length > 0) {
      const child = this._decorGroup.children[0];
      this._decorGroup.remove(child);
      if (child.isMesh && child.geometry) child.geometry.dispose();
    }
    this._hitMeshes = [];
    this.engine.scene.remove(this.group);
  }
}
