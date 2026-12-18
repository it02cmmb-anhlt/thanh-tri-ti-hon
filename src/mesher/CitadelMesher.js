import * as THREE from 'three';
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

export function createStarterCitadelEntries() {
  const cell = (x, y, z, colorId = 0, mode = 'auto') => [keyOf(x, y, z), { colorId, mode, propType: null, rot: 0 }];
  return [
    // Cánh Tây + Tháp Canh Tròn tầng 3 (mái chóp phù thủy + cờ)
    cell(-2, 0, 0, 0),
    cell(-2, 1, 0, 0),
    cell(-2, 2, 0, 1),
    // Cổng vòm đá nối liền mái với khu nhà chính
    cell(-1, 1, 0, 0),
    // Khu nhà chính mái ngói nối liền mạch (East block có cột đá chống đất)
    cell(0, 0, 0, 0),
    cell(0, 1, 0, 0),
    cell(1, 1, 0, 0),
    // Cánh tường thành răng cưa bo tròn (không sinh mái ngói) nối tiếp về phía Nam & Đông
    cell(0, 0, 1, 0, 'wall'),
    cell(0, 1, 1, 0, 'wall'),
    cell(0, 0, 2, 0, 'wall'),
    cell(0, 1, 2, 0, 'wall'),
    cell(1, 0, 2, 0, 'wall'),
    // Tháp Canh Tròn độc lập phía Đông Bắc
    cell(2, 0, -2, 4),
    cell(2, 1, -2, 4)
  ];
}

/**
 * Pure automatic procedural mesher combining OrganicWallBuilder (walls, grounded support columns,
 * decorative auto-balconies) and RoofConnectorBuilder (unified seamless connected roofs & watchtowers).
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
    this.engine.scene.add(this.group);
    this._unsubMaterials = this.materials.registerRoot(this.group);

    this._cellGroups = new Map();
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

  ensureStarterCitadel() {
    this._animateChanges = false;
    const loaded = this.store.load();
    // Clean up any legacy saved prop cells from previous builds so decorations stay purely automatic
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
    dirtyKeys.forEach((key) => {
      const oldGrp = this._cellGroups.get(key);
      if (oldGrp) {
        this.group.remove(oldGrp);
        disposeCellGroup(oldGrp);
        this._cellGroups.delete(key);
      }

      const data = this.store.getByKey(key);
      if (!data) return;

      const { x, y, z } = parseKey(key);
      const neighbors = this.store.getNeighbors(x, y, z);
      const worldPos = gridToWorld(x, y, z);
      const cellGroup = this._buildCellGroup(x, y, z, key, data, neighbors, worldPos);
      this.group.add(cellGroup);
      this._cellGroups.set(key, cellGroup);

      if (shouldBounce) this.juice?.triggerBounce(cellGroup);
    });

    this._refreshHitMeshes();
    this._onUpdateListeners.forEach((fn) => fn(this.store.size));
    this.engine.requestShadowUpdate();
  }

  _buildCellGroup(gx, gy, gz, cellKey, data, neighbors, worldPos) {
    const userData = { gx, gy, gz, key: cellKey };
    const buckets = {};
    const decorBuckets = {};

    appendOrganicWallParts(buckets, decorBuckets, gx, gy, gz, data, neighbors, worldPos, this.store, this.getTerrainHeight);
    appendRoofConnectorParts(buckets, gx, gy, gz, data, neighbors, worldPos, this.store);

    const group = new THREE.Group();
    group.position.set(worldPos.x, worldPos.y, worldPos.z);

    const emitBucket = (source, isDecor) => {
      Object.entries(source).forEach(([matKey, geos]) => {
        const merged = safeMergeGeometries(geos);
        if (!merged) return;
        const mesh = new THREE.Mesh(merged, this.materials.get(matKey));
        mesh.castShadow = matKey !== 'windowGlow' && matKey !== 'lanternGlow';
        mesh.receiveShadow = true;
        mesh.userData = isDecor ? { ignoreRaycast: true } : userData;
        group.add(mesh);
      });
    };

    emitBucket(buckets, false);
    emitBucket(decorBuckets, true);
    this._appendGroundWallIvyGlb(group, gx, gy, gz, neighbors);
    return group;
  }

  _appendGroundWallIvyGlb(group, gx, gy, gz, neighbors) {
    if (gy !== 0 || this.engine.qualityManager.tier !== 'HIGH') return;
    const ivyTemplate = this.assets?.models?.wallIvy;
    if (!ivyTemplate) return;

    const faces = [
      [!neighbors.hasS, 0, 0.88, Math.PI],
      [!neighbors.hasN, 0, -0.88, 0],
      [!neighbors.hasE, 0.88, 0, -Math.PI / 2],
      [!neighbors.hasW, -0.88, 0, Math.PI / 2]
    ];
    faces.forEach(([open, dx, dz, rotY], idx) => {
      if (!open || cellFaceHash(gx, gz, idx) < 0.72) return;
      const ivy = cloneGlbAsset(ivyTemplate, [], null, 'wallIvy', {
        scale: 0.76,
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
    this._hitMeshes = [];
    this.engine.scene.remove(this.group);
  }
}
