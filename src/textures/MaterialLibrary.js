import * as THREE from 'three';
import { PALETTES } from '../core/constants.js';

const DAY_GLASS_COLOR = new THREE.Color('#dce8f2');
const NIGHT_GLASS_COLOR = new THREE.Color('#fff2cc');

function tagMaterial(mat, key) {
  mat.userData.libKey = key;
  return mat;
}

function buildMaterialPair(key, opts, matcapTex) {
  const highParams = {
    color: opts.color,
    roughness: opts.roughness ?? 0.85,
    metalness: opts.metalness ?? 0.03,
    flatShading: false
  };
  if (opts.vertexColors) highParams.vertexColors = true;
  if (opts.map) highParams.map = opts.map;
  if (opts.normalMap) {
    highParams.normalMap = opts.normalMap;
    highParams.normalScale = opts.normalScale || new THREE.Vector2(0.75, 0.75);
  }
  if (opts.emissive) {
    highParams.emissive = new THREE.Color(opts.emissive);
    highParams.emissiveIntensity = opts.emissiveIntensity ?? 1.0;
  }
  if (opts.alphaTest) highParams.alphaTest = opts.alphaTest;
  if (opts.side !== undefined) highParams.side = opts.side;

  let lowMat;
  if (opts.useMatcap && matcapTex) {
    const mcParams = {
      matcap: matcapTex,
      color: opts.color,
      flatShading: false
    };
    if (opts.map) mcParams.map = opts.map;
    if (opts.vertexColors) mcParams.vertexColors = true;
    if (opts.side !== undefined) mcParams.side = opts.side;
    lowMat = new THREE.MeshMatcapMaterial(mcParams);
  } else {
    const lambertParams = { color: opts.color, flatShading: false };
    if (opts.map) lambertParams.map = opts.map;
    if (opts.vertexColors) lambertParams.vertexColors = true;
    if (opts.alphaTest) lambertParams.alphaTest = opts.alphaTest;
    if (opts.side !== undefined) lambertParams.side = opts.side;
    if (opts.emissive) {
      lambertParams.emissive = new THREE.Color(opts.emissive);
      lambertParams.emissiveIntensity = opts.emissiveIntensity ?? 1.0;
    }
    lowMat = new THREE.MeshLambertMaterial(lambertParams);
  }

  return {
    HIGH: tagMaterial(new THREE.MeshStandardMaterial(highParams), key),
    LOW: tagMaterial(lowMat, key)
  };
}

/**
 * Shared material library switching seamlessly between HIGH (MeshStandardMaterial + Sobel NormalMap + HDRI)
 * and LOW (MeshMatcapMaterial with cozy clay MatCap for stone walls & roofs), keeping flatShading: false.
 */
export class MaterialLibrary {
  constructor(engine, qualityManager, assets) {
    this.engine = engine;
    this.qualityManager = qualityManager;
    this.assets = assets;

    this._mode = qualityManager.tier;
    this._sets = { HIGH: new Map(), LOW: new Map() };
    this._roots = new Set();
    this._ownedTextures = [];

    this._buildAllMaterials();
    this._syncSceneEnvironment();
    this.setTimeOfDay(0.5);

    this._unsubQuality = qualityManager.onChange((_, mode) => {
      this._mode = mode;
      this._syncSceneEnvironment();
      this._roots.forEach((root) => this.applyToObject(root));
      this.engine.requestRender();
    });
  }

  _syncSceneEnvironment() {
    if (this._mode === 'HIGH' && this.assets?.envMap) {
      this.engine.scene.environment = this.assets.envMap;
      this.engine.scene.environmentIntensity = 0.45;
    } else {
      this.engine.scene.environment = null;
    }
  }

  _register(key, opts) {
    const pair = buildMaterialPair(key, opts, this.assets?.textures?.matcapClay);
    this._sets.HIGH.set(key, pair.HIGH);
    this._sets.LOW.set(key, pair.LOW);
  }

  _buildAllMaterials() {
    const tex = this.assets?.textures || {};
    const norms = this.assets?.normalMaps || {};

    PALETTES.forEach((p, idx) => {
      this._register(`wall:${idx}`, {
        color: p.wall,
        map: tex.stoneWall,
        normalMap: norms.stoneWall,
        normalScale: new THREE.Vector2(0.82, 0.82),
        roughness: 0.86,
        metalness: 0.03,
        useMatcap: true
      });
      this._register(`trim:${idx}`, {
        color: p.trim,
        normalMap: norms.stoneWall,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughness: 0.83,
        metalness: 0.04,
        useMatcap: true
      });
      this._register(`roof:${idx}`, {
        color: p.roof,
        map: tex.roofShingle,
        normalMap: norms.roofShingle,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughness: 0.76,
        metalness: 0.04,
        useMatcap: true
      });
    });

    this._register('foundation', {
      color: '#b8ae9e',
      map: tex.stoneWall,
      normalMap: norms.stoneWall,
      normalScale: new THREE.Vector2(0.88, 0.88),
      roughness: 0.9,
      metalness: 0.03,
      useMatcap: true
    });
    this._register('paving', {
      color: '#dfd3be',
      normalMap: norms.stoneWall,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.88,
      metalness: 0.02,
      useMatcap: true
    });
    this._register('oak', { color: '#7d563c', roughness: 0.84, metalness: 0.03, useMatcap: true });
    this._register('darkWood', { color: '#472e1d', roughness: 0.86, metalness: 0.04, useMatcap: true });
    this._register('iron', { color: '#2d3643', roughness: 0.45, metalness: 0.65 });
    this._register('copper', { color: '#c98a55', roughness: 0.35, metalness: 0.72 });
    this._register('foliage', { color: '#4e8a42', roughness: 0.84, metalness: 0.02, useMatcap: true });
    this._register('foliageLight', { color: '#6da958', roughness: 0.84, metalness: 0.02, useMatcap: true });
    this._register('flowerPink', { color: '#f472b6', roughness: 0.68, metalness: 0.02 });
    this._register('flowerGold', { color: '#fbbf24', roughness: 0.68, metalness: 0.02 });
    this._register('banner', { color: '#cf3f36', roughness: 0.72, metalness: 0.02, side: THREE.DoubleSide });
    this._register('sailCloth', { color: '#fbf6ec', roughness: 0.84, metalness: 0.02, side: THREE.DoubleSide });
    this._register('wellWater', { color: '#38bdf8', roughness: 0.16, metalness: 0.15 });

    const ivyTex = this.assets?.getFoliageSubTexture?.(0);
    if (ivyTex) this._ownedTextures.push(ivyTex);
    this._register('ivy', {
      color: '#ffffff',
      map: ivyTex,
      alphaTest: 0.45,
      roughness: 0.85,
      metalness: 0.01,
      side: THREE.DoubleSide
    });

    this._register('windowGlow', {
      color: '#fff2cc',
      emissive: '#ff9d2e',
      emissiveIntensity: 1.35,
      roughness: 0.24,
      metalness: 0.08
    });
    this._register('lanternGlow', {
      color: '#fff6db',
      emissive: '#ffae38',
      emissiveIntensity: 2.1,
      roughness: 0.2,
      metalness: 0.05
    });
  }

  _clampPalette(index) {
    const count = PALETTES.length;
    return ((index % count) + count) % count;
  }

  getMode() { return this._mode; }
  get(key) { return this._sets[this._mode].get(key) || this._sets[this._mode].get('wall:0'); }
  getWall(idx = 0) { return this.get(`wall:${this._clampPalette(idx)}`); }
  getTrim(idx = 0) { return this.get(`trim:${this._clampPalette(idx)}`); }
  getRoof(idx = 0) { return this.get(`roof:${this._clampPalette(idx)}`); }

  registerRoot(root) {
    this._roots.add(root);
    return () => this._roots.delete(root);
  }

  applyToObject(root) {
    if (!root) return;
    const swap = (mat) => (mat?.userData?.libKey ? this.get(mat.userData.libKey) : mat);
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      obj.material = Array.isArray(obj.material) ? obj.material.map(swap) : swap(obj.material);
    });
  }

  setTimeOfDay(t) {
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    const duskFactor = THREE.MathUtils.smoothstep(clamped, 0.22, 0.85);
    const windowEmissive = THREE.MathUtils.lerp(0.1, 2.35, duskFactor);
    const lanternEmissive = THREE.MathUtils.lerp(0.35, 3.0, duskFactor);

    for (const mode of ['HIGH', 'LOW']) {
      const win = this._sets[mode].get('windowGlow');
      const lan = this._sets[mode].get('lanternGlow');
      if (win) {
        win.color.copy(DAY_GLASS_COLOR).lerp(NIGHT_GLASS_COLOR, duskFactor);
        win.emissiveIntensity = windowEmissive;
      }
      if (lan) lan.emissiveIntensity = lanternEmissive;
    }
    this.engine.requestRender();
  }

  dispose() {
    this._unsubQuality?.();
    this._roots.clear();
    for (const mode of ['HIGH', 'LOW']) {
      this._sets[mode].forEach((mat) => mat.dispose());
      this._sets[mode].clear();
    }
    this._ownedTextures.forEach((t) => t.dispose());
    this._ownedTextures.length = 0;
  }
}
