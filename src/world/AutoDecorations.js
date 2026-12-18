import * as THREE from 'three';
import { CELL } from '../core/constants.js';
import { parseKey } from './GridStore.js';
import { createPropInstance } from '../props/PropFactory.js';

const DECOR_SPOTS = [
  { type: 'windmill', x: -7.2, z: -3.6, rot: 0, colorId: 0, clearance: 2.3 },
  { type: 'stone_well', x: 5.4, z: 3.2, rot: 0, colorId: 0, clearance: 1.9 },
  { type: 'oak_tree', x: -6.4, z: 4.4, rot: 1, colorId: 0, clearance: 1.9 },
  { type: 'oak_tree', x: 5.8, z: -5.4, rot: 2, colorId: 0, clearance: 1.9 },
  { type: 'oak_tree', x: -1.4, z: -7.2, rot: 3, colorId: 0, clearance: 1.9 },
  { type: 'oak_tree', x: 2.2, z: 7.4, rot: 0, colorId: 0, clearance: 1.9 }
];

/**
 * Automatically spawns scenic meadow decorations (windmill, stone well, oak trees)
 * completely outside GridStore so they never occupy cells, never inflate block counts,
 * and yield automatically whenever the player builds near them.
 */
export class AutoDecorations {
  constructor({ engine, store, materials, juice, getTerrainHeight, assets = null }) {
    this.engine = engine;
    this.store = store;
    this.materials = materials;
    this.juice = juice;
    this.getTerrainHeight = getTerrainHeight;
    this.assets = assets;

    this.group = new THREE.Group();
    this.group.name = 'AutoDecorations';
    engine.scene.add(this.group);
    this._unsubMaterials = materials.registerRoot(this.group);

    this._items = [];
    this._buildAll();

    this._unsubStore = store.onChange(() => this.syncWithStore());
    this.syncWithStore();
  }

  _buildAll() {
    DECOR_SPOTS.forEach((spot) => {
      const obj = createPropInstance(spot.type, spot.colorId, this.materials, spot.rot, this.assets);
      const y = this.getTerrainHeight ? this.getTerrainHeight(spot.x, spot.z) : 0;
      obj.position.set(spot.x, y, spot.z);

      let rotor = null;
      obj.traverse((child) => {
        if (child.isMesh) child.userData.ignoreRaycast = true;
        if (child.userData?.isWindmillRotor) rotor = child;
      });

      this.group.add(obj);
      this._items.push({ ...spot, group: obj, rotor });
    });
  }

  syncWithStore() {
    const occupiedCenters = [];
    for (const key of this.store.keys()) {
      const { x, y, z } = parseKey(key);
      if (y <= 1) {
        occupiedCenters.push([(x + 0.5) * CELL, (z + 0.5) * CELL]);
      }
    }

    const activeRotors = [];
    let changed = false;

    for (const item of this._items) {
      let blocked = false;
      for (let i = 0; i < occupiedCenters.length; i++) {
        const dx = occupiedCenters[i][0] - item.x;
        const dz = occupiedCenters[i][1] - item.z;
        if (Math.hypot(dx, dz) < item.clearance) {
          blocked = true;
          break;
        }
      }
      const nextVisible = !blocked;
      if (item.group.visible !== nextVisible) {
        item.group.visible = nextVisible;
        changed = true;
      }
      if (nextVisible && item.rotor) activeRotors.push(item.rotor);
    }

    this.juice?.setWindmillRotors(activeRotors);
    if (changed) this.engine.requestShadowUpdate();
  }

  dispose() {
    this._unsubStore?.();
    this._unsubMaterials?.();
    this._items.forEach((item) => {
      item.group.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
    });
    this._items = [];
    this.juice?.setWindmillRotors([]);
    this.engine.scene.remove(this.group);
  }
}
