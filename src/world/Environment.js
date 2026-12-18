import * as THREE from 'three';
import { CELL, ISLAND_RADIUS, WATER_LEVEL } from '../core/constants.js';
import { parseKey } from './GridStore.js';
import { safeMergeGeometries } from '../mesher/OrganicDeformer.js';

const ZERO_MAT = new THREE.Matrix4().makeScale(0, 0, 0);

const makeKey = (t, sky, fogDensity, sun, sunI, elev, azim, hSky, hGnd, hI, rim, rimI, water, bloom, exposure, foamOpacity) => ({
  t, sky: new THREE.Color(sky), fogDensity, sun: new THREE.Color(sun), sunI, elev, azim,
  hSky: new THREE.Color(hSky), hGnd: new THREE.Color(hGnd), hI, rim: new THREE.Color(rim), rimI,
  water: new THREE.Color(water), bloom, exposure, foamOpacity
});

const TIME_KEYS = [
  makeKey(0.0, '#93d5fa', 0.0005, '#fff7e0', 2.35, 0.98, 0.65, '#e0f2fe', '#7c6d56', 0.95, '#bae6fd', 0.35, '#1d8cc4', 0.18, 1.04, 0.36),
  makeKey(0.5, '#f0b692', 0.0006, '#ffb26b', 2.30, 0.40, 0.92, '#ffdab8', '#6a5444', 0.88, '#93c5fd', 0.45, '#227cb8', 0.34, 1.06, 0.34),
  makeKey(1.0, '#0f1d3a', 0.00075, '#93c5fd', 0.85, 0.72, 2.15, '#283b66', '#141926', 0.45, '#60a5fa', 0.28, '#123e75', 0.42, 0.96, 0.16)
];

const hash2D = (i, salt) => { const n = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123; return n - Math.floor(n); };

export function getTerrainHeight(wx, wz) {
  const angle = Math.atan2(wz, wx);
  const coastOffset = Math.sin(angle * 3.0) * 0.38 + Math.cos(angle * 5.0 + 0.7) * 0.22;
  const effectiveR = Math.hypot(wx, wz) + coastOffset;
  const gentleRoll = Math.sin(wx * 0.22) * Math.cos(wz * 0.22) * 0.14 + Math.cos((wx + wz) * 0.15) * 0.07;
  const meadowY = 0.04 + gentleRoll * 0.45;

  if (effectiveR <= 11.2) return meadowY;
  if (effectiveR <= ISLAND_RADIUS + 1.2) {
    const t = (effectiveR - 11.2) / (ISLAND_RADIUS + 1.2 - 11.2);
    return THREE.MathUtils.lerp(meadowY, -1.2, t * t * (3 - 2 * t));
  }
  return -1.22;
}

function buildCircularIslandGeometry(outerRadius = 22.5, radialSegs = 40, angularSegs = 72) {
  const positions = [], colors = [], uvs = [], indices = [];
  const cGrassHigh = new THREE.Color('#97c46d');
  const cGrassMid = new THREE.Color('#7eae57');
  const cSand = new THREE.Color('#dfd0af');
  const cWetBed = new THREE.Color('#777063');
  const tmpColor = new THREE.Color();

  const pushVertex = (vx, vz) => {
    const vy = getTerrainHeight(vx, vz);
    positions.push(vx, vy, vz);
    uvs.push(vx / (outerRadius * 2) + 0.5, vz / (outerRadius * 2) + 0.5);
    if (vy > -0.1) tmpColor.copy(cGrassMid).lerp(cGrassHigh, THREE.MathUtils.clamp((vy + 0.1) / 0.25, 0, 1));
    else if (vy > WATER_LEVEL - 0.12) tmpColor.copy(cSand).lerp(cGrassMid, THREE.MathUtils.clamp((vy - (WATER_LEVEL - 0.12)) / 0.62, 0, 1));
    else tmpColor.copy(cWetBed).lerp(cSand, THREE.MathUtils.clamp((vy + 1.22) / 0.52, 0, 1));
    colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
  };

  pushVertex(0, 0);
  for (let rIdx = 1; rIdx <= radialSegs; rIdx++) {
    const radius = (rIdx / radialSegs) * outerRadius;
    for (let aIdx = 0; aIdx < angularSegs; aIdx++) {
      const a = (aIdx / angularSegs) * Math.PI * 2;
      pushVertex(Math.cos(a) * radius, Math.sin(a) * radius);
    }
  }
  for (let aIdx = 0; aIdx < angularSegs; aIdx++) indices.push(0, 1 + ((aIdx + 1) % angularSegs), 1 + aIdx);
  for (let rIdx = 1; rIdx < radialSegs; rIdx++) {
    const ring = 1 + (rIdx - 1) * angularSegs, nextRing = 1 + rIdx * angularSegs;
    for (let aIdx = 0; aIdx < angularSegs; aIdx++) {
      const nextA = (aIdx + 1) % angularSegs;
      indices.push(ring + aIdx, ring + nextA, nextRing + aIdx, ring + nextA, nextRing + nextA, nextRing + aIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCrossedTuftGeometry(width = 0.56, height = 0.52) {
  const p1 = new THREE.PlaneGeometry(width, height);
  p1.translate(0, height * 0.5, 0);
  const p2 = new THREE.PlaneGeometry(width, height);
  p2.rotateY(Math.PI / 2);
  p2.translate(0, height * 0.5, 0);
  return safeMergeGeometries([p1, p2]);
}

/**
 * Manages the meadow island (with 14x14 grass texture & alpha-cutout wildflowers/clover),
 * calm moat water, fog, and Golden Hour lighting.
 */
export class Environment {
  constructor(engine, assets = null) {
    this.engine = engine;
    this.scene = engine.scene;
    this.assets = assets;
    this._timeOfDay = 0.5;
    this._disposables = [];
    this._floraLayers = [];
    this._dummy = new THREE.Object3D();

    this.scene.background = new THREE.Color('#f0b692');
    this.scene.fog = new THREE.FogExp2('#f0b692', 0.0006);
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this._buildTerrainAndWater();
    this._buildNatureDetails();
    this._buildLights();

    this._unsubQuality = engine.qualityManager.onChange((p) => { this._updateShadowMapSize(p.shadowMapSize); this._syncTerrainNormal(p.mode); });
    this._unsubFrame = engine.onFrame((_dt, elapsed) => {
      this._updateWindSway(elapsed);
      if (this.waterMesh) this.waterMesh.position.set(this.engine.camera.position.x, WATER_LEVEL, this.engine.camera.position.z);
      return false;
    });
    this.setTimeOfDay(0.5);
  }

  _track(res) { this._disposables.push(res); return res; }

  _buildTerrainAndWater() {
    const islandGeo = this._track(buildCircularIslandGeometry());
    const grassTex = this.assets?.textures?.meadowGrass || null;
    if (grassTex) {
      grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping;
      grassTex.repeat.set(14, 14);
    }
    this._grassNormal = this.assets?.normalMaps?.meadowGrass || null;
    this.terrainMat = this._track(new THREE.MeshStandardMaterial({
      vertexColors: true, map: grassTex,
      normalMap: this.engine.qualityManager.tier === 'HIGH' ? this._grassNormal : null,
      normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.92, metalness: 0.01, flatShading: false
    }));
    this.terrainMesh = new THREE.Mesh(islandGeo, this.terrainMat);
    this.terrainMesh.receiveShadow = true;

    const waterGeo = this._track(new THREE.CircleGeometry(2200, 72));
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = this._track(new THREE.MeshStandardMaterial({
      color: '#227cb8', roughness: 0.28, metalness: 0.06, transparent: false, flatShading: false
    }));
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.waterMesh.receiveShadow = true;

    const foamGeo = this._track(new THREE.RingGeometry(15.2, 15.95, 72));
    foamGeo.rotateX(-Math.PI / 2);
    this.foamMat = this._track(new THREE.MeshBasicMaterial({ color: '#fff8ee', transparent: true, opacity: 0.34, depthWrite: false }));
    this.foamRingMesh = new THREE.Mesh(foamGeo, this.foamMat);
    this.foamRingMesh.position.y = WATER_LEVEL + 0.025;

    this.group.add(this.terrainMesh, this.waterMesh, this.foamRingMesh);
  }

  _syncTerrainNormal(mode) {
    if (!this.terrainMat) return;
    this.terrainMat.normalMap = mode === 'HIGH' ? this._grassNormal : null;
    this.terrainMat.needsUpdate = true;
  }

  _buildNatureDetails() {
    const rockGeo = this._track(new THREE.IcosahedronGeometry(0.4, 2));
    const rockMat = this._track(new THREE.MeshStandardMaterial({ color: '#9d9385', roughness: 0.88, flatShading: false }));
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 24);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + Math.sin(i * 2.7) * 0.12;
      const rad = 14.8 + (i % 3) * 0.45;
      const rx = Math.cos(ang) * rad, rz = Math.sin(ang) * rad, sc = 0.65 + (i % 4) * 0.24;
      this._dummy.position.set(rx, getTerrainHeight(rx, rz) + 0.08, rz);
      this._dummy.rotation.set(0.1, ang, 0.08);
      this._dummy.scale.set(sc * 1.35, sc * 0.68, sc);
      this._dummy.updateMatrix();
      rocks.setMatrixAt(i, this._dummy.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    this.group.add(rocks);

    // 3 atlas foliage InstancedMesh layers: Q1 daisies, Q2 lavender, Q3 clover/grass tufts
    const tuftGeo = this._track(createCrossedTuftGeometry(0.62, 0.56));
    [[1, 44, 11, 0.72], [2, 38, 29, 0.78], [3, 64, 47, 0.85]].forEach(([quad, count, salt, scaleBase]) => {
      const subTex = this.assets?.getFoliageSubTexture?.(quad) || null;
      if (subTex) this._track(subTex);
      const mat = this._track(new THREE.MeshStandardMaterial({
        map: subTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.86, metalness: 0.01, flatShading: false
      }));
      const mesh = new THREE.InstancedMesh(tuftGeo, mat, count);
      mesh.receiveShadow = true;
      const items = [];
      for (let i = 0; i < count; i++) {
        const ang = hash2D(i, salt) * Math.PI * 2, rad = 1.8 + Math.sqrt(hash2D(i, salt + 3)) * 10.6;
        const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
        items.push({
          x, y: getTerrainHeight(x, z) - 0.02, z,
          scale: scaleBase + hash2D(i, salt + 7) * 0.38, rotY: hash2D(i, salt + 9) * Math.PI, phase: ang * 2.1 + i * 0.37, visible: true
        });
      }
      this._floraLayers.push({ mesh, items });
      this.group.add(mesh);
    });
    this._updateWindSway(0);
  }

  syncWithStore(store) {
    const foundations = [];
    for (const key of store.keys()) {
      const { x, y, z } = parseKey(key);
      if (y === 0) foundations.push([(x + 0.5) * CELL, (z + 0.5) * CELL]);
    }
    this._floraLayers.forEach((layer) => layer.items.forEach((it) => {
      it.visible = !foundations.some(([fx, fz]) => Math.hypot(fx - it.x, fz - it.z) < 1.38);
    }));
    this._updateWindSway(this.engine._elapsed || 0);
  }

  _updateWindSway(elapsed) {
    const d = this._dummy;
    this._floraLayers.forEach(({ mesh, items }) => {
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
  }

  _buildLights() {
    this.hemiLight = new THREE.HemisphereLight('#ffdab8', '#6a5444', 0.88);
    this.sunLight = new THREE.DirectionalLight('#ffb26b', 2.3);
    this.sunLight.castShadow = true;
    const shadowSize = this.engine.qualityManager.getProfile().shadowMapSize;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(this.sunLight.shadow.camera, { near: 2, far: 96, left: -25, right: 25, top: 25, bottom: -25 });
    this.sunLight.shadow.normalBias = 0.022;
    this.sunLight.shadow.bias = -0.00035;
    this.rimLight = new THREE.DirectionalLight('#93c5fd', 0.45);
    this.scene.add(this.hemiLight, this.sunLight, this.rimLight);
  }

  _updateShadowMapSize(size) {
    if (this.sunLight.shadow.map) { this.sunLight.shadow.map.dispose(); this.sunLight.shadow.map = null; }
    this.sunLight.shadow.mapSize.set(size, size);
    this.engine.requestShadowUpdate();
  }

  setTimeOfDay(t) {
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    this._timeOfDay = clamped;
    const k0 = clamped <= 0.5 ? TIME_KEYS[0] : TIME_KEYS[1];
    const k1 = clamped <= 0.5 ? TIME_KEYS[1] : TIME_KEYS[2];
    const a = clamped <= 0.5 ? clamped / 0.5 : (clamped - 0.5) / 0.5;

    this.scene.background.copy(k0.sky).lerp(k1.sky, a);
    this.scene.fog.color.copy(this.scene.background);
    this.scene.fog.density = THREE.MathUtils.lerp(k0.fogDensity, k1.fogDensity, a);
    this.sunLight.color.copy(k0.sun).lerp(k1.sun, a);
    this.sunLight.intensity = THREE.MathUtils.lerp(k0.sunI, k1.sunI, a);
    this.hemiLight.color.copy(k0.hSky).lerp(k1.hSky, a);
    this.hemiLight.groundColor.copy(k0.hGnd).lerp(k1.hGnd, a);
    this.hemiLight.intensity = THREE.MathUtils.lerp(k0.hI, k1.hI, a);
    this.rimLight.color.copy(k0.rim).lerp(k1.rim, a);
    this.rimLight.intensity = THREE.MathUtils.lerp(k0.rimI, k1.rimI, a);
    this.waterMat.color.copy(k0.water).lerp(k1.water, a);
    this.foamMat.opacity = THREE.MathUtils.lerp(k0.foamOpacity, k1.foamOpacity, a);

    const elev = THREE.MathUtils.lerp(k0.elev, k1.elev, a), azim = THREE.MathUtils.lerp(k0.azim, k1.azim, a);
    const cosE = Math.cos(elev);
    this.sunLight.position.set(Math.cos(azim) * cosE * 38, Math.sin(elev) * 38, Math.sin(azim) * cosE * 38);
    this.rimLight.position.set(-this.sunLight.position.x * 0.65, Math.max(8, this.sunLight.position.y * 0.6), -this.sunLight.position.z * 0.65);

    this.engine.renderer.toneMappingExposure = THREE.MathUtils.lerp(k0.exposure, k1.exposure, a);
    this.engine.postFX.setBloomStrength(THREE.MathUtils.lerp(k0.bloom, k1.bloom, a));
    this.engine.requestShadowUpdate();
  }

  getTimeOfDay() { return this._timeOfDay; }
  getTerrainMesh() { return this.terrainMesh; }

  dispose() {
    this._unsubQuality?.();
    this._unsubFrame?.();
    this.scene.remove(this.group, this.hemiLight, this.sunLight, this.rimLight);
    this._disposables.forEach((item) => item.dispose());
    this._disposables.length = 0;
  }
}
