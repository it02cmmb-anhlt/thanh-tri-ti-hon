import * as THREE from 'three';
import { PALETTES } from '../core/constants.js';
import { configureSmoothTexture, heightCanvasToNormalTexture } from './ProceduralTextures.js';
import {
  createBannerClothCanvas, createPavingCanvases, createSoftGlowCanvas,
  createTrimStoneCanvases, createWindowPaneCanvas, createWoodGrainCanvases
} from './DetailTextures.js';

const DAY_GLASS_COLOR = new THREE.Color('#dce8f2');
const NIGHT_GLASS_COLOR = new THREE.Color('#fff2cc');
const tagMaterial = (mat, key) => { mat.userData.libKey = key; return mat; };

function buildMaterialPair(key, opts, matcapTex) {
  const highParams = { color: opts.color, roughness: opts.roughness ?? 0.85, metalness: opts.metalness ?? 0.03, flatShading: false };
  if (opts.vertexColors) highParams.vertexColors = true;
  if (opts.map) highParams.map = opts.map;
  if (opts.normalMap) {
    highParams.normalMap = opts.normalMap;
    highParams.normalScale = opts.normalScale || new THREE.Vector2(0.75, 0.75);
  }
  if (opts.emissive) {
    highParams.emissive = new THREE.Color(opts.emissive);
    highParams.emissiveIntensity = opts.emissiveIntensity ?? 1.0;
    if (opts.emissiveMap) highParams.emissiveMap = opts.emissiveMap;
  }
  if (opts.alphaTest) highParams.alphaTest = opts.alphaTest;
  if (opts.side !== undefined) highParams.side = opts.side;

  let lowMat;
  if (opts.useMatcap && matcapTex) {
    const mc = { matcap: matcapTex, color: opts.color, flatShading: false };
    if (opts.map) mc.map = opts.map;
    if (opts.vertexColors) mc.vertexColors = true;
    if (opts.side !== undefined) mc.side = opts.side;
    lowMat = new THREE.MeshMatcapMaterial(mc);
  } else {
    const lm = { color: opts.color, flatShading: false };
    if (opts.map) lm.map = opts.map;
    if (opts.vertexColors) lm.vertexColors = true;
    if (opts.alphaTest) lm.alphaTest = opts.alphaTest;
    if (opts.side !== undefined) lm.side = opts.side;
    if (opts.emissive) {
      lm.emissive = new THREE.Color(opts.emissive);
      lm.emissiveIntensity = opts.emissiveIntensity ?? 1.0;
      if (opts.emissiveMap) lm.emissiveMap = opts.emissiveMap;
    }
    lowMat = new THREE.MeshLambertMaterial(lm);
  }
  return { HIGH: tagMaterial(new THREE.MeshStandardMaterial(highParams), key), LOW: tagMaterial(lowMat, key) };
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
    this._pendingNormals = null;

    this._buildAllMaterials();
    this._syncSceneEnvironment();
    this.setTimeOfDay(0.5);

    this._unsubQuality = qualityManager.onChange((_, mode) => {
      this._mode = mode;
      if (mode === 'HIGH') this._ensureHighNormals();
      this._syncSceneEnvironment();
      this._roots.forEach((root) => this.applyToObject(root));
      this.engine.requestRender();
    });
  }

  _ownTex(tex) { if (tex) this._ownedTextures.push(tex); return tex; }

  _createDetailPair(pair, aniso, strength, rx, ry) {
    if (!pair) return { map: null, normalMap: null, spec: null };
    const map = this._ownTex(configureSmoothTexture(new THREE.CanvasTexture(pair.colorCanvas), aniso, rx, ry, true));
    // Defer CPU-heavy Sobel normal map generation when booting in LOW mode
    const normalMap = this._mode === 'HIGH'
      ? this._ownTex(heightCanvasToNormalTexture(pair.heightCanvas, aniso, strength, rx, ry))
      : null;
    const spec = normalMap ? null : { heightCanvas: pair.heightCanvas, aniso, strength, rx, ry };
    return { map, normalMap, spec };
  }

  _ensureHighNormals() {
    if (!this._pendingNormals) return;
    const p = this._pendingNormals;
    this._pendingNormals = null;
    const build = (spec) => (spec ? this._ownTex(heightCanvasToNormalTexture(spec.heightCanvas, spec.aniso, spec.strength, spec.rx, spec.ry)) : null);
    const trimN = build(p.trim);
    const pavingN = build(p.paving);
    const woodN = build(p.wood);
    const attach = (key, tex) => {
      const m = this._sets.HIGH.get(key);
      if (m && tex) { m.normalMap = tex; m.needsUpdate = true; }
    };
    if (trimN) PALETTES.forEach((_, idx) => attach(`trim:${idx}`, trimN));
    if (pavingN) attach('paving', pavingN);
    if (woodN) { attach('oak', woodN); attach('darkWood', woodN); }
  }

  _createSingleTex(canvas, aniso, isRepeat = false, useMipmaps = true) {
    if (!canvas) return null;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = useMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = useMipmaps;
    tex.anisotropy = Math.max(1, aniso);
    if (isRepeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return this._ownTex(tex);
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
    const aniso = Math.min(this.assets?.maxAnisotropy || 4, 8);

    const trimDetail = this._createDetailPair(createTrimStoneCanvases(), aniso, 1.4, 1.5, 1.5);
    const pavingDetail = this._createDetailPair(createPavingCanvases(), aniso, 1.8, 1.5, 1.5);
    const woodDetail = this._createDetailPair(createWoodGrainCanvases(), aniso, 1.6, 2.0, 2.0);
    const windowMap = this._createSingleTex(createWindowPaneCanvas(), aniso, false, true);
    const bannerMap = this._createSingleTex(createBannerClothCanvas(), aniso, false, true);
    const lanternHaloTex = this._createSingleTex(createSoftGlowCanvas('#fff8db', 'rgba(255,188,82,0.52)', 'rgba(255,136,36,0)'), 1, false, false);
    if (trimDetail.spec || pavingDetail.spec || woodDetail.spec) {
      this._pendingNormals = { trim: trimDetail.spec, paving: pavingDetail.spec, wood: woodDetail.spec };
    }

    PALETTES.forEach((p, idx) => {
      this._register(`wall:${idx}`, { color: p.wall, map: tex.stoneWall, normalMap: norms.stoneWall, normalScale: new THREE.Vector2(0.58, 0.58), roughness: 0.88, metalness: 0.03, useMatcap: true });
      this._register(`trim:${idx}`, { color: p.trim, map: trimDetail.map, normalMap: trimDetail.normalMap || norms.stoneWall, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.82, metalness: 0.04, useMatcap: true });
      this._register(`roof:${idx}`, { color: p.roof, map: tex.roofShingle, normalMap: norms.roofShingle, normalScale: new THREE.Vector2(0.68, 0.68), roughness: 0.78, metalness: 0.04, useMatcap: true });
    });

    this._register('foundation', { color: '#b8ae9e', map: tex.stoneWall, normalMap: norms.stoneWall, normalScale: new THREE.Vector2(0.66, 0.66), roughness: 0.9, metalness: 0.03, useMatcap: true });
    this._register('paving', { color: '#dfd3be', map: pavingDetail.map, normalMap: pavingDetail.normalMap || norms.stoneWall, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.87, metalness: 0.02, useMatcap: true });
    this._register('oak', { color: '#7d563c', map: woodDetail.map, normalMap: woodDetail.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.82, metalness: 0.03, useMatcap: true });
    this._register('darkWood', { color: '#472e1d', map: woodDetail.map, normalMap: woodDetail.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.85, metalness: 0.04, useMatcap: true });
    this._register('iron', { color: '#2d3643', roughness: 0.45, metalness: 0.65 });
    this._register('copper', { color: '#c98a55', roughness: 0.35, metalness: 0.72 });
    this._register('foliage', { color: '#4e8a42', roughness: 0.84, metalness: 0.02, useMatcap: true });
    this._register('foliageLight', { color: '#6da958', roughness: 0.84, metalness: 0.02, useMatcap: true });
    this._register('flowerPink', { color: '#f472b6', roughness: 0.68, metalness: 0.02 });
    this._register('flowerGold', { color: '#fbbf24', roughness: 0.68, metalness: 0.02 });
    this._register('banner', { color: '#cf3f36', map: bannerMap, roughness: 0.72, metalness: 0.02, side: THREE.DoubleSide });
    this._register('sailCloth', { color: '#fbf6ec', roughness: 0.84, metalness: 0.02, side: THREE.DoubleSide });
    this._register('wellWater', { color: '#38bdf8', roughness: 0.16, metalness: 0.15 });

    const ivyTex = this._ownTex(this.assets?.getFoliageSubTexture?.(0));
    this._register('ivy', { color: '#ffffff', map: ivyTex, alphaTest: 0.45, roughness: 0.85, metalness: 0.01, side: THREE.DoubleSide });
    this._register('windowGlow', { color: '#fff2cc', map: windowMap, emissive: '#ff9d2e', emissiveMap: windowMap, emissiveIntensity: 1.35, roughness: 0.24, metalness: 0.08 });
    this._register('lanternGlow', { color: '#fff6db', emissive: '#ffae38', emissiveIntensity: 2.1, roughness: 0.2, metalness: 0.05 });

    for (const mode of ['HIGH', 'LOW']) {
      this._sets[mode].set('lanternHalo', tagMaterial(new THREE.SpriteMaterial({
        map: lanternHaloTex, color: '#ffcf78', transparent: true, opacity: 0.35,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      }), 'lanternHalo'));
    }
  }

  _clampPalette(index) { const count = PALETTES.length; return ((index % count) + count) % count; }
  getMode() { return this._mode; }
  get(key) { return this._sets[this._mode].get(key) || this._sets[this._mode].get('wall:0'); }
  getWall(idx = 0) { return this.get(`wall:${this._clampPalette(idx)}`); }
  getTrim(idx = 0) { return this.get(`trim:${this._clampPalette(idx)}`); }
  getRoof(idx = 0) { return this.get(`roof:${this._clampPalette(idx)}`); }
  registerRoot(root) { this._roots.add(root); return () => this._roots.delete(root); }

  applyToObject(root) {
    if (!root) return;
    const swap = (mat) => (mat?.userData?.libKey ? this.get(mat.userData.libKey) : mat);
    root.traverse((obj) => {
      if ((!obj.isMesh && !obj.isSprite) || !obj.material) return;
      obj.material = Array.isArray(obj.material) ? obj.material.map(swap) : swap(obj.material);
    });
  }

  setTimeOfDay(t) {
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    const duskFactor = THREE.MathUtils.smoothstep(clamped, 0.22, 0.85);
    const windowEmissive = THREE.MathUtils.lerp(0.1, 2.35, duskFactor);
    const lanternEmissive = THREE.MathUtils.lerp(0.35, 3.0, duskFactor);
    const haloOpacity = THREE.MathUtils.lerp(0.08, 0.78, duskFactor);

    for (const mode of ['HIGH', 'LOW']) {
      const win = this._sets[mode].get('windowGlow');
      const lan = this._sets[mode].get('lanternGlow');
      const halo = this._sets[mode].get('lanternHalo');
      if (win) { win.color.copy(DAY_GLASS_COLOR).lerp(NIGHT_GLASS_COLOR, duskFactor); win.emissiveIntensity = windowEmissive; }
      if (lan) lan.emissiveIntensity = lanternEmissive;
      if (halo) halo.opacity = haloOpacity;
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
    this._pendingNormals = null;
  }
}
