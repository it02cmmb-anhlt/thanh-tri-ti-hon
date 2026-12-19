import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { CozySoundEngine as BaseSoundEngine } from '../fx/CozySoundEngine.js';
import { ACTIVE_LOAD_KEYS, MODEL_MANIFEST } from './ModelManifest.js';
import {
  configureSmoothTexture,
  createCobblestoneCanvases,
  createFoliageAtlasCanvas,
  createMeadowGrassCanvas,
  createShingleCanvases,
  heightCanvasToNormalTexture,
  textureToSobelNormalMap
} from '../textures/ProceduralTextures.js';

function resolveAssetUrl(path) {
  const base = import.meta.env?.BASE_URL || './';
  const clean = path.replace(/^\/+/, '');
  return `${base.endsWith('/') ? base : `${base}/`}${clean}`;
}

export const ASSET_MANIFEST = {
  // External textures/HDRI/sounds are not bundled under public/assets/; keep null so loaders
  // go straight to procedural fallbacks without issuing 404 requests. Fill relative paths once added.
  textures: {
    stoneWall: null,
    roofShingle: null,
    meadowGrass: null,
    foliageAtlas: null,
    matcapClay: null
  },
  hdri: {
    goldenHour: null
  },
  models: MODEL_MANIFEST,
  sounds: {
    stoneTap: null,
    woodTap: null,
    demolish: null,
    uiClick: null,
    flagRustle: null,
    birdsLoop: null
  }
};

export class CozySoundEngine extends BaseSoundEngine {
  constructor() {
    const resolved = {};
    Object.entries(ASSET_MANIFEST.sounds).forEach(([k, v]) => {
      if (typeof v === 'string' && v.trim().length > 0) {
        resolved[k] = resolveAssetUrl(v);
      }
    });
    super(resolved);
  }
}

async function fetchBinaryIfPresent(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) return null;
  try {
    const res = await fetch(resolveAssetUrl(relPath));
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return null;
    return res;
  } catch {
    return null;
  }
}

/**
 * Loads external textures, HDRI, and .glb models safely with rich procedural fallbacks
 * and Sobel NormalMap generation.
 */
export class AssetManager {
  constructor(renderer) {
    this.maxAnisotropy = renderer?.capabilities ? renderer.capabilities.getMaxAnisotropy() : 4;
    this.gltfLoader = new GLTFLoader();
    this.rgbeLoader = new RGBELoader();
    this.textures = {};
    this.normalMaps = {};
    this.models = {};
    this.animations = {};
    this.envMap = null;
  }

  async loadAll(quality = 'HIGH', onProgress = null) {
    const texEntries = Object.entries(ASSET_MANIFEST.textures);
    const modelKeys = ACTIVE_LOAD_KEYS[quality] || ACTIVE_LOAD_KEYS.HIGH;
    const hasHdri = quality === 'HIGH' && typeof ASSET_MANIFEST.hdri.goldenHour === 'string' && ASSET_MANIFEST.hdri.goldenHour.trim().length > 0;
    const total = texEntries.length + modelKeys.length + (hasHdri ? 1 : 0);
    let loaded = 0;

    const tick = (label) => {
      loaded += 1;
      if (onProgress) onProgress(Math.min(1, loaded / Math.max(1, total)), label);
    };

    await Promise.all(
      texEntries.map(async ([key, relPath]) => {
        const isRepeat = key !== 'matcapClay' && key !== 'foliageAtlas';
        await this._loadTextureSafe(key, relPath, isRepeat);
        tick(key);
      })
    );

    if (hasHdri) {
      this.envMap = await this._loadHdriSafe(ASSET_MANIFEST.hdri.goldenHour);
      tick('goldenHour');
    } else {
      this.envMap = null;
    }

    await Promise.all(
      modelKeys.map(async (key) => {
        const res = await this._loadGlbSafe(MODEL_MANIFEST[key]);
        this.models[key] = res?.scene || null;
        this.animations[key] = res?.animations || [];
        tick(key);
      })
    );

    return this;
  }

  async loadModel(key) {
    if (this.models[key]) return { scene: this.models[key], animations: this.animations[key] || [] };
    const relPath = MODEL_MANIFEST[key];
    if (!relPath) return null;
    const res = await this._loadGlbSafe(relPath);
    this.models[key] = res?.scene || null;
    this.animations[key] = res?.animations || [];
    return res;
  }

  async _loadTextureSafe(key, relPath, repeat) {
    if (typeof relPath !== 'string' || !relPath.trim()) {
      this._createFallbackTexture(key, repeat);
      return;
    }
    const res = await fetchBinaryIfPresent(relPath);
    if (res) {
      try {
        const blob = await res.blob();
        const bmp = await createImageBitmap(blob);
        const tex = new THREE.Texture(bmp);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.anisotropy = Math.min(this.maxAnisotropy, 8);
        if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.needsUpdate = true;
        this.textures[key] = tex;
        this._buildSobelNormalFor(key, tex, null);
        return;
      } catch {
        // Fall through to procedural fallback
      }
    }
    this._createFallbackTexture(key, repeat);
  }

  _buildSobelNormalFor(key, tex, heightCanvas) {
    const aniso = Math.min(this.maxAnisotropy, 8);
    if (key === 'stoneWall') {
      this.normalMaps.stoneWall = heightCanvas
        ? heightCanvasToNormalTexture(heightCanvas, aniso, 2.0, 1, 1)
        : textureToSobelNormalMap(tex, aniso, 2.0, 1, 1);
    } else if (key === 'roofShingle') {
      tex.repeat.set(2.0, 1.8);
      this.normalMaps.roofShingle = heightCanvas
        ? heightCanvasToNormalTexture(heightCanvas, aniso, 2.3, 2.0, 1.8)
        : textureToSobelNormalMap(tex, aniso, 2.2, 2.0, 1.8);
    } else if (key === 'meadowGrass') {
      tex.repeat.set(14, 14);
      this.normalMaps.meadowGrass = textureToSobelNormalMap(tex, aniso, 1.2, 14, 14);
    }
  }

  _createFallbackTexture(key, repeat) {
    const aniso = Math.min(this.maxAnisotropy, 8);
    let canvas = null;
    let heightCanvas = null;

    if (key === 'stoneWall') {
      const pair = createCobblestoneCanvases();
      canvas = pair.colorCanvas;
      heightCanvas = pair.heightCanvas;
    } else if (key === 'roofShingle') {
      const pair = createShingleCanvases();
      canvas = pair.colorCanvas;
      heightCanvas = pair.heightCanvas;
    } else if (key === 'meadowGrass') {
      canvas = createMeadowGrassCanvas();
    } else if (key === 'foliageAtlas') {
      canvas = createFoliageAtlasCanvas();
    } else {
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createRadialGradient(92, 82, 14, 128, 128, 128);
      grad.addColorStop(0, '#fff4dc');
      grad.addColorStop(0.55, '#d9b38c');
      grad.addColorStop(1, '#5d6875');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
    }

    const tex = new THREE.CanvasTexture(canvas);
    if (repeat) {
      configureSmoothTexture(tex, aniso, 1, 1, true);
    } else {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = aniso;
      tex.needsUpdate = true;
    }
    this.textures[key] = tex;
    this._buildSobelNormalFor(key, tex, heightCanvas);
  }

  async _loadHdriSafe(relPath) {
    if (typeof relPath !== 'string' || !relPath.trim()) return null;
    const res = await fetchBinaryIfPresent(relPath);
    if (!res) return null;
    try {
      const buf = await res.arrayBuffer();
      const parsed = this.rgbeLoader.parse(buf);
      const tex = new THREE.DataTexture(parsed.data, parsed.width, parsed.height, THREE.RGBAFormat, parsed.type);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.needsUpdate = true;
      return tex;
    } catch {
      return null;
    }
  }

  async _loadGlbSafe(relPath) {
    if (!relPath) return null;
    const res = await fetchBinaryIfPresent(relPath);
    if (!res) return null;
    try {
      const buf = await res.arrayBuffer();
      const gltf = await new Promise((resolve, reject) => this.gltfLoader.parse(buf, '', resolve, reject));
      gltf.scene.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.userData.sharedGlb = true;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => { if (m && 'flatShading' in m) m.flatShading = false; });
      });
      return { scene: gltf.scene, animations: gltf.animations || [] };
    } catch {
      return null;
    }
  }

  /**
   * Returns a cloned sub-texture for one quadrant of foliage_ivy_atlas.png:
   * 0 = Ivy, 1 = Daisies, 2 = Lavender, 3 = Clover/Grass.
   */
  getFoliageSubTexture(quadrantIndex = 0) {
    const base = this.textures.foliageAtlas;
    if (!base) return null;
    const sub = base.clone();
    sub.colorSpace = THREE.SRGBColorSpace;
    sub.repeat.set(0.5, 0.5);
    const col = quadrantIndex % 2;
    const row = quadrantIndex < 2 ? 1 : 0;
    sub.offset.set(col * 0.5, row * 0.5);
    sub.needsUpdate = true;
    return sub;
  }
}
