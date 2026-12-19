import * as THREE from 'three';
import { ISLAND_RADIUS, WATER_LEVEL } from '../core/constants.js';
import { NatureFoliage } from './NatureFoliage.js';
import { SkyAndOcean } from './SkyAndOcean.js';

const makeKey = (t, sky, fogDensity, sun, sunI, elev, azim, hSky, hGnd, hI, rim, rimI, water, bloom, exposure, foamOpacity) => ({
  t, sky: new THREE.Color(sky), fogDensity, sun: new THREE.Color(sun), sunI, elev, azim,
  hSky: new THREE.Color(hSky), hGnd: new THREE.Color(hGnd), hI, rim: new THREE.Color(rim), rimI,
  water: new THREE.Color(water), bloom, exposure, foamOpacity
});

const TIME_KEYS = [
  makeKey(0.0, '#93d5fa', 0.0005, '#fff7e0', 2.35, 0.98, 0.65, '#e0f2fe', '#8d806a', 1.04, '#bae6fd', 0.38, '#1d8cc4', 0.18, 1.04, 0.36),
  makeKey(0.5, '#f0b692', 0.0006, '#ffb26b', 2.30, 0.40, 0.92, '#ffdab8', '#836e5d', 0.98, '#93c5fd', 0.52, '#227cb8', 0.34, 1.06, 0.34),
  makeKey(1.0, '#0f1d3a', 0.00075, '#93c5fd', 0.85, 0.72, 2.15, '#283b66', '#1a2234', 0.50, '#60a5fa', 0.28, '#123e75', 0.42, 0.96, 0.16)
];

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
  const cGrassSunlit = new THREE.Color('#a6cf74');
  const cGrassHigh = new THREE.Color('#92c068');
  const cGrassMid = new THREE.Color('#75a652');
  const cGrassShade = new THREE.Color('#638f47');
  const cSand = new THREE.Color('#e2d2ae');
  const cSandWet = new THREE.Color('#b6a07e');
  const cWetBed = new THREE.Color('#6e685d');
  const tmpColor = new THREE.Color();
  const patchColor = new THREE.Color();

  const pushVertex = (vx, vz) => {
    const vy = getTerrainHeight(vx, vz);
    positions.push(vx, vy, vz);
    uvs.push(vx / (outerRadius * 2) + 0.5, vz / (outerRadius * 2) + 0.5);
    const mottle = Math.sin(vx * 0.34 + vz * 0.21) * 0.5 + Math.cos(vx * 0.19 - vz * 0.41) * 0.5;
    if (vy > -0.1) {
      tmpColor.copy(cGrassMid).lerp(cGrassHigh, THREE.MathUtils.clamp((vy + 0.1) / 0.25, 0, 1));
      if (mottle > 0) tmpColor.lerp(cGrassSunlit, mottle * 0.34);
      else tmpColor.lerp(cGrassShade, -mottle * 0.26);
    } else if (vy > WATER_LEVEL - 0.12) {
      const tBeach = THREE.MathUtils.clamp((vy - (WATER_LEVEL - 0.12)) / 0.62, 0, 1);
      patchColor.copy(cSandWet).lerp(cSand, THREE.MathUtils.smoothstep(tBeach, 0.0, 0.45));
      tmpColor.copy(patchColor).lerp(cGrassMid, THREE.MathUtils.smoothstep(tBeach, 0.35, 1.0));
    } else {
      tmpColor.copy(cWetBed).lerp(cSandWet, THREE.MathUtils.clamp((vy + 1.22) / 0.52, 0, 1));
    }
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

/**
 * Manages the meadow island, infinite calm sea, Golden Hour lighting, and NatureFoliage details.
 */
export class Environment {
  constructor(engine, assets = null) {
    this.engine = engine;
    this.scene = engine.scene;
    this.assets = assets;
    this._timeOfDay = 0.5;
    this._disposables = [];
    this._lastStore = null;

    this.scene.background = new THREE.Color('#f0b692');
    this.scene.fog = new THREE.FogExp2('#f0b692', 0.0006);
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this._buildTerrainAndWater();
    this.foliage = new NatureFoliage({
      parentGroup: this.group,
      assets: this.assets,
      qualityManager: engine.qualityManager,
      getTerrainHeight
    });
    this._buildLights();

    this._unsubQuality = engine.qualityManager.onChange((p) => {
      this._updateShadowMapSize(p.shadowMapSize);
      this._syncTerrainNormal(p.mode);
      this.foliage.rebuildForQuality(p.mode, this._lastStore);
    });
    this._unsubFrame = engine.onFrame((dt, elapsed) => {
      this.foliage.updateWindSway(elapsed);
      this.skyOcean.update(dt, elapsed, this.engine.camera.position);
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
      normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.92, metalness: 0.01, flatShading: false
    }));
    this.terrainMesh = new THREE.Mesh(islandGeo, this.terrainMat);
    this.terrainMesh.receiveShadow = true;

    this.group.add(this.terrainMesh);
    this.skyOcean = new SkyAndOcean({ parentGroup: this.group });
  }

  _syncTerrainNormal(mode) {
    if (!this.terrainMat) return;
    this.terrainMat.normalMap = mode === 'HIGH' ? this._grassNormal : null;
    this.terrainMat.needsUpdate = true;
  }

  syncWithStore(store) {
    this._lastStore = store;
    this.foliage.syncWithStore(store);
    this.foliage.updateWindSway(this.engine._elapsed || 0);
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

    const elev = THREE.MathUtils.lerp(k0.elev, k1.elev, a), azim = THREE.MathUtils.lerp(k0.azim, k1.azim, a);
    const cosE = Math.cos(elev);
    this.sunLight.position.set(Math.cos(azim) * cosE * 38, Math.sin(elev) * 38, Math.sin(azim) * cosE * 38);
    this.rimLight.position.set(-this.sunLight.position.x * 0.65, Math.max(8, this.sunLight.position.y * 0.6), -this.sunLight.position.z * 0.65);

    const deepWater = new THREE.Color().copy(k0.water).lerp(k1.water, a);
    const foamOpacity = THREE.MathUtils.lerp(k0.foamOpacity, k1.foamOpacity, a);
    this.skyOcean?.setTimeOfDay(clamped, this.sunLight.position, this.scene.background, deepWater, foamOpacity);

    this.engine.renderer.toneMappingExposure = THREE.MathUtils.lerp(k0.exposure, k1.exposure, a);
    this.engine.postFX.setBloomStrength(THREE.MathUtils.lerp(k0.bloom, k1.bloom, a));
    this.engine.requestShadowUpdate();
  }

  getTimeOfDay() { return this._timeOfDay; }
  getTerrainMesh() { return this.terrainMesh; }

  dispose() {
    this._unsubQuality?.();
    this._unsubFrame?.();
    this.foliage.dispose();
    this.skyOcean?.dispose();
    this.scene.remove(this.group, this.hemiLight, this.sunLight, this.rimLight);
    this._disposables.forEach((item) => item.dispose());
    this._disposables.length = 0;
  }
}
