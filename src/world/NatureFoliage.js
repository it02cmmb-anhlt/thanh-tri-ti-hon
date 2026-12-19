import * as THREE from 'three';
import { CELL } from '../core/constants.js';
import { parseKey } from './GridStore.js';
import { safeMergeGeometries } from '../mesher/OrganicDeformer.js';
import { cloneGlbAsset } from '../props/PropFactory.js';

const ZERO_MAT = new THREE.Matrix4().makeScale(0, 0, 0);
const hash2D = (i, salt) => {
  const n = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
  return n - Math.floor(n);
};

function createCrossedTuftGeometry(width = 0.62, height = 0.56) {
  const p1 = new THREE.PlaneGeometry(width, height);
  p1.translate(0, height * 0.5, 0);
  const p2 = new THREE.PlaneGeometry(width, height);
  p2.rotateY(Math.PI / 2);
  p2.translate(0, height * 0.5, 0);
  return safeMergeGeometries([p1, p2]);
}

/**
 * Manages shoreline boulders, cattail reeds, and meadow 3D foliage (HIGH GLB scatter vs LOW InstancedMesh).
 */
export class NatureFoliage {
  constructor({ parentGroup, assets, qualityManager, getTerrainHeight }) {
    this.parentGroup = parentGroup;
    this.assets = assets;
    this.qualityManager = qualityManager;
    this.getTerrainHeight = getTerrainHeight;

    this.group = new THREE.Group();
    this.group.name = 'NatureFoliage';
    this.parentGroup.add(this.group);

    this._dummy = new THREE.Object3D();
    this._disposables = [];
    this._glbFlora = [];
    this._instancedLayers = [];
    this._lastMode = qualityManager.tier;

    this._buildAll(this._lastMode);
  }

  _track(res) { this._disposables.push(res); return res; }

  _buildAll(mode) {
    this._buildCoastalRocks();
    this._buildCoastalPebbles();
    this._buildShorelineReeds();
    if (mode === 'HIGH' && this._hasGlbFlora()) {
      this._buildGlbMeadowFlora();
    } else {
      this._buildInstancedMeadowFlora();
    }
    this.updateWindSway(0);
  }

  _hasGlbFlora() {
    const m = this.assets?.models || {};
    return Boolean(m.grassTuft || m.cloverPatch || m.wildflower);
  }

  _buildCoastalRocks() {
    const template = this.assets?.models?.mossyBoulder;
    if (template) {
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + Math.sin(i * 2.1) * 0.16;
        const rad = 14.3 + (i % 3) * 0.45;
        const rx = Math.cos(ang) * rad;
        const rz = Math.sin(ang) * rad;
        const rock = cloneGlbAsset(template, [], null, 'mossyBoulder', {
          scale: 0.55 + (i % 4) * 0.11,
          rotY: ang + i * 0.7,
          castShadow: true
        });
        rock.position.set(rx, this.getTerrainHeight(rx, rz) - 0.08, rz);
        this.group.add(rock);
      }
      return;
    }

    const rockGeo = this._track(new THREE.IcosahedronGeometry(0.4, 2));
    const rockMat = this._track(new THREE.MeshStandardMaterial({ color: '#9d9385', roughness: 0.88, flatShading: false }));
    const rocks = this._track(new THREE.InstancedMesh(rockGeo, rockMat, 24));
    rocks.castShadow = rocks.receiveShadow = true;
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + Math.sin(i * 2.7) * 0.12;
      const rad = 14.8 + (i % 3) * 0.45;
      const rx = Math.cos(ang) * rad, rz = Math.sin(ang) * rad, sc = 0.65 + (i % 4) * 0.24;
      this._dummy.position.set(rx, this.getTerrainHeight(rx, rz) + 0.08, rz);
      this._dummy.rotation.set(0.1, ang, 0.08);
      this._dummy.scale.set(sc * 1.35, sc * 0.68, sc);
      this._dummy.updateMatrix();
      rocks.setMatrixAt(i, this._dummy.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    rocks.userData.ignoreRaycast = true;
    this.group.add(rocks);
  }

  _buildCoastalPebbles() {
    const count = 52;
    const pebbleGeo = this._track(new THREE.IcosahedronGeometry(0.18, 1));
    const pebbleMat = this._track(new THREE.MeshStandardMaterial({
      color: '#ffffff', roughness: 0.88, metalness: 0.02, flatShading: false
    }));
    const pebbles = this._track(new THREE.InstancedMesh(pebbleGeo, pebbleMat, count));
    pebbles.receiveShadow = true;
    pebbles.userData.ignoreRaycast = true;

    const tones = ['#c8bda9', '#a99f8e', '#949186', '#b8ae96', '#8d967c'];
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const ang = hash2D(i, 91) * Math.PI * 2;
      const rad = 13.3 + hash2D(i, 97) * 1.6;
      const px = Math.cos(ang) * rad, pz = Math.sin(ang) * rad;
      const sx = 0.72 + hash2D(i, 101) * 0.95;
      const sy = 0.34 + hash2D(i, 103) * 0.24;
      const sz = 0.65 + hash2D(i, 107) * 0.82;
      this._dummy.position.set(px, this.getTerrainHeight(px, pz) + 0.02, pz);
      this._dummy.rotation.set(hash2D(i, 109) * 0.2, ang + i * 0.9, hash2D(i, 113) * 0.2);
      this._dummy.scale.set(sx, sy, sz);
      this._dummy.updateMatrix();
      pebbles.setMatrixAt(i, this._dummy.matrix);
      pebbles.setColorAt(i, c.set(tones[i % tones.length]));
    }
    pebbles.instanceMatrix.needsUpdate = true;
    if (pebbles.instanceColor) pebbles.instanceColor.needsUpdate = true;
    this.group.add(pebbles);
  }

  _buildShorelineReeds() {
    const template = this.assets?.models?.shorelineReeds;
    if (!template) return;
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + 0.28 + Math.cos(i * 3.1) * 0.12;
      const rad = 14.5 + (i % 2) * 0.65;
      const rx = Math.cos(ang) * rad;
      const rz = Math.sin(ang) * rad;
      const scale = 0.85 + (i % 4) * 0.11;
      const reed = cloneGlbAsset(template, [], null, 'shorelineReeds', {
        scale,
        rotY: ang * 1.3,
        castShadow: false
      });
      reed.position.set(rx, this.getTerrainHeight(rx, rz) - 0.04, rz);
      this.group.add(reed);
      this._glbFlora.push({
        obj: reed, x: rx, z: rz, rotY: reed.rotation.y, phase: ang * 2.0,
        canBlock: false, visible: true
      });
    }
  }

  _buildGlbMeadowFlora() {
    const specs = [
      ['grassTuft', 24, 11, 0.85, 0.45, false],
      ['cloverPatch', 10, 29, 0.78, 0.35, false],
      ['wildflower', 12, 47, 0.82, 0.38, false]
    ];
    specs.forEach(([key, count, salt, scaleMin, scaleSpan, castShadow]) => {
      const template = this.assets?.models?.[key];
      if (!template) return;
      for (let i = 0; i < count; i++) {
        const ang = hash2D(i, salt) * Math.PI * 2;
        const rad = 2.2 + Math.sqrt(hash2D(i, salt + 3)) * 9.6;
        const x = Math.cos(ang) * rad;
        const z = Math.sin(ang) * rad;
        const rotY = hash2D(i, salt + 9) * Math.PI * 2;
        const scale = scaleMin + hash2D(i, salt + 7) * scaleSpan;
        const item = cloneGlbAsset(template, [], null, key, { scale, rotY, castShadow });
        item.position.set(x, this.getTerrainHeight(x, z) - 0.02, z);
        this.group.add(item);
        this._glbFlora.push({ obj: item, x, z, rotY, phase: ang * 2.1 + i * 0.37, canBlock: true, visible: true });
      }
    });
  }

  _buildInstancedMeadowFlora() {
    const tuftGeo = this._track(createCrossedTuftGeometry(0.62, 0.56));
    [[1, 44, 11, 0.72], [2, 38, 29, 0.78], [3, 64, 47, 0.85]].forEach(([quad, count, salt, scaleBase]) => {
      const subTex = this.assets?.getFoliageSubTexture?.(quad) || null;
      if (subTex) this._track(subTex);
      const mat = this._track(new THREE.MeshStandardMaterial({
        map: subTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.86, metalness: 0.01, flatShading: false
      }));
      const mesh = this._track(new THREE.InstancedMesh(tuftGeo, mat, count));
      mesh.receiveShadow = true;
      mesh.userData.ignoreRaycast = true;
      const items = [];
      for (let i = 0; i < count; i++) {
        const ang = hash2D(i, salt) * Math.PI * 2;
        const rad = 1.8 + Math.sqrt(hash2D(i, salt + 3)) * 10.6;
        const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
        items.push({
          x, y: this.getTerrainHeight(x, z) - 0.02, z,
          scale: scaleBase + hash2D(i, salt + 7) * 0.38,
          rotY: hash2D(i, salt + 9) * Math.PI, phase: ang * 2.1 + i * 0.37, visible: true
        });
      }
      this._instancedLayers.push({ mesh, items });
      this.group.add(mesh);
    });
  }

  rebuildForQuality(mode, store = null) {
    if (mode === this._lastMode) return;
    this._lastMode = mode;
    this._clearNodes();
    this._buildAll(mode);
    if (store) this.syncWithStore(store);
  }

  syncWithStore(store) {
    const foundations = [];
    for (const key of store.keys()) {
      const { x, y, z } = parseKey(key);
      if (y === 0) foundations.push([(x + 0.5) * CELL, (z + 0.5) * CELL]);
    }
    this._instancedLayers.forEach((layer) => layer.items.forEach((it) => {
      it.visible = !foundations.some(([fx, fz]) => Math.hypot(fx - it.x, fz - it.z) < 1.38);
    }));
    this._glbFlora.forEach((it) => {
      if (!it.canBlock) return;
      it.visible = !foundations.some(([fx, fz]) => Math.hypot(fx - it.x, fz - it.z) < 1.45);
      it.obj.visible = it.visible;
    });
    this.updateWindSway(0);
  }

  updateWindSway(elapsed) {
    const d = this._dummy;
    this._instancedLayers.forEach(({ mesh, items }) => {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (!it.visible) { mesh.setMatrixAt(i, ZERO_MAT); continue; }
        d.position.set(it.x, it.y, it.z);
        d.rotation.set(Math.sin(elapsed * 1.45 + it.phase) * 0.08, it.rotY, Math.cos(elapsed * 1.2 + it.phase) * 0.06);
        d.scale.setScalar(it.scale);
        d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    });

    for (let i = 0; i < this._glbFlora.length; i++) {
      const it = this._glbFlora[i];
      if (!it.visible) continue;
      it.obj.rotation.set(
        Math.sin(elapsed * 1.35 + it.phase) * 0.045,
        it.rotY,
        Math.cos(elapsed * 1.1 + it.phase) * 0.035
      );
    }
  }

  _clearNodes() {
    while (this.group.children.length > 0) this.group.remove(this.group.children[0]);
    this._disposables.forEach((item) => item.dispose());
    this._disposables.length = 0;
    this._glbFlora.length = 0;
    this._instancedLayers.length = 0;
  }

  dispose() {
    this._clearNodes();
    this.parentGroup.remove(this.group);
  }
}
