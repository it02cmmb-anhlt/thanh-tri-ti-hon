import * as THREE from 'three';
import { CELL, WATER_LEVEL } from '../core/constants.js';
import { parseKey } from './GridStore.js';
import { createPropInstance } from '../props/PropFactory.js';

const MODEL_ALIAS = { stone_well: 'well', oak_tree: 'oakTree' };
const PROCEDURAL_ALLOWED = new Set(['windmill', 'stone_well', 'oak_tree', 'fountain', 'cart', 'woodenJetty']);

const DECOR_SPOTS = [
  // Key village landmarks
  { type: 'windmill', x: -8.6, z: -3.2, rotY: 0.7, scale: 1.05, clearance: 2.5 },
  { type: 'stone_well', x: 5.8, z: 3.0, rotY: -0.4, scale: 0.92, clearance: 2.0 },
  { type: 'fountain', x: -2.4, z: 7.6, rotY: 0.0, scale: 0.95, clearance: 2.2 },
  { type: 'stoneBridge', x: 9.8, z: 4.8, rotY: -0.55, scale: 1.05, clearance: 2.4 },
  { type: 'woodenJetty', x: 5.55, z: 13.99, rotY: Math.atan2(5.55, 13.99), scale: 1.0, clearance: 2.3, anim: 'boat', fixedY: WATER_LEVEL + 0.24 },
  { type: 'cart', x: -6.2, z: -6.2, rotY: 0.85, scale: 0.95, clearance: 2.0 },
  { type: 'barrels', x: -6.8, z: -0.4, rotY: 1.2, scale: 0.95, clearance: 1.7 },
  { type: 'connectorGarden', x: 7.4, z: -2.2, rotY: -0.85, scale: 0.92, clearance: 2.2, highOnly: true },

  // Street lanterns & royal banners
  { type: 'lantern', x: 4.4, z: 0.2, rotY: -1.1, scale: 0.95, clearance: 1.5 },
  { type: 'lantern', x: -4.8, z: 3.6, rotY: 0.8, scale: 0.95, clearance: 1.5 },
  { type: 'banner', x: 3.4, z: 5.6, rotY: 0.3, scale: 0.95, clearance: 1.5 },
  { type: 'banner', x: -5.0, z: -2.6, rotY: -0.6, scale: 0.95, clearance: 1.5 },

  // Curved fences & pasture
  { type: 'curvedFence', x: -9.2, z: 2.2, rotY: 1.3, scale: 0.95, clearance: 1.7 },
  { type: 'curvedFence', x: -7.8, z: 5.2, rotY: 0.55, scale: 0.95, clearance: 1.7 },

  // Trees & meadow bushes
  { type: 'oak_tree', x: -6.8, z: 7.2, rotY: 0.4, scale: 0.98, clearance: 2.2 },
  { type: 'oak_tree', x: 6.6, z: -5.8, rotY: 2.1, scale: 1.02, clearance: 2.2 },
  { type: 'oak_tree', x: -1.6, z: -8.8, rotY: -1.2, scale: 0.94, clearance: 2.2 },
  { type: 'oak_tree', x: 3.6, z: 8.6, rotY: 0.9, scale: 0.96, clearance: 2.2 },
  { type: 'cypressTree', x: -9.8, z: -6.2, rotY: 0.5, scale: 0.96, clearance: 1.7 },
  { type: 'cypressTree', x: 9.8, z: -2.8, rotY: 1.4, scale: 1.04, clearance: 1.7 },
  { type: 'cypressTree', x: 7.4, z: -7.8, rotY: 2.3, scale: 0.92, clearance: 1.7 },
  { type: 'cypressTree', x: -9.8, z: 5.8, rotY: -0.8, scale: 1.0, clearance: 1.7 },
  { type: 'bushMeadow', x: -5.2, z: 6.2, rotY: 0.2, scale: 0.92, clearance: 1.5 },
  { type: 'bushMeadow', x: 7.6, z: 1.4, rotY: 1.6, scale: 0.95, clearance: 1.5 },
  { type: 'bushMeadow', x: -3.8, z: -7.4, rotY: -0.9, scale: 0.88, clearance: 1.5 },
  { type: 'bushMeadow', x: 1.4, z: -8.2, rotY: 2.4, scale: 0.92, clearance: 1.5 },
  { type: 'bushMeadow', x: 5.4, z: 7.0, rotY: 0.7, scale: 0.86, clearance: 1.5 },

  // Living creatures
  { type: 'alpaca', x: -7.4, z: 3.4, rotY: 0.65, scale: 0.92, clearance: 1.9, anim: 'alpaca' },
  { type: 'duckFamily', x: 17.8, z: 0, rotY: 0, scale: 0.95, clearance: 0, anim: 'duck', fixedY: WATER_LEVEL - 0.03 }
];

/**
 * Automatically spawns living cozy diorama props & creatures outside GridStore,
 * driving GLB AnimationMixers (Wind, Sway) and gentle creature motion while yielding to placed blocks.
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
      const modelKey = MODEL_ALIAS[spot.type] || spot.type;
      const hasModel = Boolean(this.assets?.models?.[modelKey]);
      if (spot.highOnly && !hasModel) return;
      if (!hasModel && !PROCEDURAL_ALLOWED.has(spot.type)) {
        return;
      }

      const obj = createPropInstance(spot.type, 0, this.materials, 0, this.assets, {
        scale: spot.scale,
        rotY: spot.rotY
      });
      const baseY = spot.fixedY !== undefined
        ? spot.fixedY
        : (this.getTerrainHeight ? this.getTerrainHeight(spot.x, spot.z) : 0);
      obj.position.set(spot.x, baseY, spot.z);

      let rotor = null;
      let boat = null;
      obj.traverse((child) => {
        if (child.isMesh || child.isSprite) child.userData.ignoreRaycast = true;
        if (child.userData?.isWindmillRotor) rotor = child;
        if (child.userData?.isBobbingBoat) boat = child;
      });

      const mixer = obj.userData?.mixer || null;
      let ambientUpdater = null;
      if (spot.anim === 'alpaca') {
        ambientUpdater = (_dt, elapsed) => {
          obj.position.y = baseY + Math.abs(Math.sin(elapsed * 2.1)) * 0.035;
          obj.rotation.x = Math.sin(elapsed * 1.15) * 0.055;
          obj.rotation.y = spot.rotY + Math.sin(elapsed * 0.45) * 0.14;
        };
      } else if (spot.anim === 'boat' && boat) {
        const boatBaseY = boat.position.y;
        const boatBaseRotY = boat.rotation.y;
        ambientUpdater = (_dt, elapsed) => {
          boat.position.y = boatBaseY + Math.sin(elapsed * 1.7) * 0.032;
          boat.rotation.z = Math.sin(elapsed * 1.35) * 0.055;
          boat.rotation.x = Math.cos(elapsed * 1.15) * 0.035;
          boat.rotation.y = boatBaseRotY + Math.sin(elapsed * 0.55) * 0.03;
        };
      } else if (spot.anim === 'duck') {
        const swimRadius = 17.8;
        ambientUpdater = (_dt, elapsed) => {
          const theta = elapsed * 0.11;
          const x = Math.cos(theta) * swimRadius;
          const z = Math.sin(theta) * swimRadius;
          const vx = -Math.sin(theta);
          const vz = Math.cos(theta);
          obj.position.set(x, baseY + Math.sin(elapsed * 2.4) * 0.025, z);
          obj.rotation.y = Math.atan2(-vx, -vz);
          obj.rotation.z = Math.sin(elapsed * 2.2) * 0.04;
        };
      }

      this.group.add(obj);
      this._items.push({ ...spot, group: obj, rotor, mixer, ambientUpdater });
    });
  }

  syncWithStore() {
    const occupiedCenters = [];
    for (const key of this.store.keys()) {
      const { x, y, z } = parseKey(key);
      if (y <= 1) occupiedCenters.push([(x + 0.5) * CELL, (z + 0.5) * CELL]);
    }

    const activeRotors = [];
    const activeMixers = [];
    const activeUpdaters = [];
    let changed = false;

    for (const item of this._items) {
      let blocked = false;
      if (item.clearance > 0) {
        for (let i = 0; i < occupiedCenters.length; i++) {
          if (Math.hypot(occupiedCenters[i][0] - item.x, occupiedCenters[i][1] - item.z) < item.clearance) {
            blocked = true;
            break;
          }
        }
      }
      const nextVisible = !blocked;
      if (item.group.visible !== nextVisible) {
        item.group.visible = nextVisible;
        changed = true;
      }
      if (nextVisible) {
        if (item.rotor) activeRotors.push(item.rotor);
        if (item.mixer) activeMixers.push(item.mixer);
        if (item.ambientUpdater) activeUpdaters.push(item.ambientUpdater);
      }
    }

    this.juice?.setWindmillRotors(activeRotors);
    this.juice?.setAnimationMixers(activeMixers);
    this.juice?.setAmbientUpdaters(activeUpdaters);
    if (changed) this.engine.requestShadowUpdate();
  }

  dispose() {
    this._unsubStore?.();
    this._unsubMaterials?.();
    this._items.forEach((item) => {
      if (item.mixer) {
        item.mixer.stopAllAction();
        item.mixer.uncacheRoot(item.mixer.getRoot());
      }
      item.group.traverse((o) => {
        if (o.isMesh && o.geometry && !o.userData?.sharedGlb) o.geometry.dispose();
      });
    });
    this._items = [];
    this.juice?.setWindmillRotors([]);
    this.juice?.setAnimationMixers([]);
    this.juice?.setAmbientUpdaters([]);
    this.engine.scene.remove(this.group);
  }
}
