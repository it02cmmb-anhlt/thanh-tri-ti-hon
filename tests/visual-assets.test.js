import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { PALETTES } from '../src/core/constants.js';
import {
  createCobblestoneCanvases,
  createFoliageAtlasCanvas,
  createMeadowGrassCanvas,
  createShingleCanvases
} from '../src/textures/ProceduralTextures.js';
import {
  createBannerClothCanvas,
  createPavingCanvases,
  createSoftGlowCanvas,
  createTrimStoneCanvases,
  createWindowPaneCanvas,
  createWoodGrainCanvases
} from '../src/textures/DetailTextures.js';
import { MaterialLibrary } from '../src/textures/MaterialLibrary.js';
import { GridStore } from '../src/world/GridStore.js';
import { CitadelMesher, createStarterCitadelEntries } from '../src/mesher/CitadelMesher.js';
import { disposeCellGroup } from '../src/mesher/OrganicWallBuilder.js';
import { cloneGlbAsset, createPropInstance } from '../src/props/PropFactory.js';
import { Environment, getTerrainHeight } from '../src/world/Environment.js';
import { SkyAndOcean } from '../src/world/SkyAndOcean.js';
import { NatureFoliage } from '../src/world/NatureFoliage.js';
import { AutoDecorations } from '../src/world/AutoDecorations.js';
import { JuiceSystem } from '../src/fx/JuiceSystem.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function createMockQuality(initial = 'HIGH') {
  let mode = initial;
  const listeners = new Set();
  return {
    get tier() { return mode; },
    getMode() { return mode; },
    getProfile() {
      return mode === 'HIGH'
        ? { mode: 'HIGH', maxPixelRatio: 1.75, usePostFX: true, msaaSamples: 4, shadowMapSize: 2048, bloomEnabled: true }
        : { mode: 'LOW', maxPixelRatio: 1.0, usePostFX: false, msaaSamples: 0, shadowMapSize: 1024, bloomEnabled: false };
    },
    setMode(next) {
      if (next === mode) return;
      mode = next;
      const p = this.getProfile();
      listeners.forEach((fn) => fn(p, mode));
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}

function createMockEngine(tier = 'HIGH') {
  const qualityManager = createMockQuality(tier);
  const frameListeners = new Set();
  return {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(40, 1.5, 0.5, 2500),
    qualityManager,
    renderer: { toneMappingExposure: 1.0 },
    postFX: { setBloomStrength() {} },
    _elapsed: 0,
    requestRender() {},
    requestShadowUpdate() {},
    onFrame(fn) {
      frameListeners.add(fn);
      return () => frameListeners.delete(fn);
    }
  };
}

function createMockStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); }
  };
}

function assertCleanGeometry(geo, label) {
  assert.equal(geo.index, null, `${label} must be non-indexed`);
  assert.deepEqual(Object.keys(geo.attributes).sort(), ['normal', 'position', 'uv'], `${label} attributes`);
  for (const name of ['position', 'normal', 'uv']) {
    const arr = geo.getAttribute(name).array;
    for (let i = 0; i < arr.length; i++) {
      assert.equal(Number.isFinite(arr[i]), true, `${label}.${name}[${i}] must be finite`);
    }
  }
}

test('MaterialLibrary builds all expected keys, switches HIGH/LOW, updates time of day, and disposes cleanly', () => {
  const engine = createMockEngine('HIGH');
  const lib = new MaterialLibrary(engine, engine.qualityManager, null);

  for (let i = 0; i < PALETTES.length; i++) {
    assert.ok(lib.getWall(i));
    assert.ok(lib.getTrim(i));
    assert.ok(lib.getRoof(i));
  }
  for (const k of ['foundation', 'paving', 'oak', 'darkWood', 'iron', 'copper', 'foliage', 'foliageLight', 'flowerPink', 'flowerGold', 'banner', 'sailCloth', 'wellWater', 'ivy', 'windowGlow', 'lanternGlow', 'lanternHalo']) {
    assert.ok(lib.get(k), `missing material ${k}`);
  }
  assert.equal(lib.get('lanternHalo').isSpriteMaterial, true);

  const sprite = new THREE.Sprite(lib.get('lanternHalo'));
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lib.get('oak'));
  const root = new THREE.Group();
  root.add(sprite, mesh);
  lib.registerRoot(root);

  lib.setTimeOfDay(0.0);
  const dayHalo = lib.get('lanternHalo').opacity;
  const dayWin = lib.get('windowGlow').emissiveIntensity;
  lib.setTimeOfDay(1.0);
  const nightHalo = lib.get('lanternHalo').opacity;
  const nightWin = lib.get('windowGlow').emissiveIntensity;
  assert.ok(nightHalo > dayHalo);
  assert.ok(nightWin > dayWin);

  engine.qualityManager.setMode('LOW');
  assert.equal(lib.getMode(), 'LOW');
  assert.equal(mesh.material, lib.get('oak'));
  assert.equal(sprite.material, lib.get('lanternHalo'));

  lib.dispose();
  assert.equal(lib._ownedTextures.length, 0);
  mesh.geometry.dispose();
});

test('CitadelMesher builds clean geometries for starter citadel, all 5 palettes, arches, ramparts, spires, and keeps raycast separation', () => {
  const engine = createMockEngine('HIGH');
  const lib = new MaterialLibrary(engine, engine.qualityManager, null);
  const store = new GridStore({ storage: createMockStorage() });
  const mesher = new CitadelMesher({ engine, store, materials: lib, getTerrainHeight });

  // Build starter citadel + one extra block of every palette + extra arch/rampart coverage
  const entries = createStarterCitadelEntries();
  for (let p = 0; p < PALETTES.length; p++) {
    entries.push([`${4 + p},0,-4`, { colorId: p, mode: 'auto', propType: null, rot: 0 }]);
    entries.push([`${4 + p},1,-4`, { colorId: p, mode: 'wall', propType: null, rot: 0 }]);
  }
  store.loadEntries(entries, { recordUndo: false, persist: false });

  const hitMeshes = mesher.getHitMeshes();
  assert.ok(hitMeshes.length > 0);
  for (const hm of hitMeshes) {
    assert.ok(hm.userData && Number.isInteger(hm.userData.gx), 'hit mesh must preserve grid coords');
    assert.notEqual(hm.userData.ignoreRaycast, true);
  }

  let totalMeshes = 0;
  let decorCount = 0;
  mesher.group.traverse((obj) => {
    if (!obj.isMesh) return;
    totalMeshes += 1;
    assertCleanGeometry(obj.geometry, obj.material?.userData?.libKey || 'mesh');
    if (obj.userData?.ignoreRaycast) decorCount += 1;
  });
  assert.ok(totalMeshes > hitMeshes.length);
  assert.ok(decorCount > 0, 'expected decorative meshes with ignoreRaycast: true');

  // Verify disposeCellGroup protects sharedGlb geometries
  const testGroup = new THREE.Group();
  let procDisposed = 0;
  let glbDisposed = 0;
  const procGeo = new THREE.BoxGeometry(1, 1, 1);
  const origProcDispose = procGeo.dispose.bind(procGeo);
  procGeo.dispose = () => { procDisposed += 1; origProcDispose(); };
  const glbGeo = new THREE.BoxGeometry(1, 1, 1);
  glbGeo.dispose = () => { glbDisposed += 1; };
  const glbMesh = new THREE.Mesh(glbGeo, lib.get('oak'));
  glbMesh.userData.sharedGlb = true;
  testGroup.add(new THREE.Mesh(procGeo, lib.get('oak')), glbMesh);
  disposeCellGroup(testGroup);
  assert.equal(procDisposed, 1);
  assert.equal(glbDisposed, 0);

  mesher.dispose();
  lib.dispose();
});

test('PropFactory builds woodenJetty (with bobbing boat & halo) and lantern GLB clone (with bulb & halo)', () => {
  const engine = createMockEngine('HIGH');
  const lib = new MaterialLibrary(engine, engine.qualityManager, null);

  const jetty = createPropInstance('woodenJetty', 0, lib, 0, null, { scale: 1.0, rotY: 0.4 });
  let foundBoat = false;
  let foundHalo = false;
  jetty.traverse((obj) => {
    if (obj.userData?.isBobbingBoat) foundBoat = true;
    if (obj.isSprite && obj.material?.userData?.libKey === 'lanternHalo') foundHalo = true;
    if (obj.isMesh || obj.isSprite) assert.equal(obj.userData.ignoreRaycast, true);
  });
  assert.equal(foundBoat, true, 'woodenJetty must include bobbing rowboat subgroup');
  assert.equal(foundHalo, true, 'woodenJetty must include lanternHalo sprite');

  const fakeLantern = new THREE.Group();
  fakeLantern.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1, 6), new THREE.MeshStandardMaterial()));
  const clonedLantern = cloneGlbAsset(fakeLantern, [], lib, 'lantern', { scale: 0.95 });
  let lanternBulb = false;
  let lanternHalo = false;
  clonedLantern.traverse((obj) => {
    if (obj.isMesh && obj.material?.userData?.libKey === 'lanternGlow') lanternBulb = true;
    if (obj.isSprite && obj.material?.userData?.libKey === 'lanternHalo') lanternHalo = true;
  });
  assert.equal(lanternBulb, true);
  assert.equal(lanternHalo, true);

  disposeCellGroup(jetty);
  lib.dispose();
});

test('Environment, SkyAndOcean, NatureFoliage, AutoDecorations, and JuiceSystem construct and dispose cleanly', () => {
  const engine = createMockEngine('HIGH');
  const env = new Environment(engine, null);
  env.setTimeOfDay(0.0);
  env.setTimeOfDay(0.5);
  env.setTimeOfDay(1.0);
  assert.ok(env.skyOcean instanceof SkyAndOcean);
  assert.ok(env.foliage instanceof NatureFoliage);

  const lib = new MaterialLibrary(engine, engine.qualityManager, null);
  const store = new GridStore({ storage: createMockStorage() });
  store.loadEntries(createStarterCitadelEntries(), { recordUndo: false, persist: false });
  const juice = new JuiceSystem(engine);
  const decorations = new AutoDecorations({ engine, store, materials: lib, juice, getTerrainHeight, assets: null });

  env.syncWithStore(store);
  assert.ok(juice._ambientUpdaters.length >= 1, 'expected bobbing boat ambient updater from woodenJetty');
  assert.doesNotThrow(() => {
    juice._ambientUpdaters.forEach((fn) => fn(0.016, 1.2));
  });

  // Verify every InstancedMesh in NatureFoliage ignores raycasts
  env.foliage.group.traverse((obj) => {
    if (obj.isInstancedMesh) assert.equal(obj.userData.ignoreRaycast, true);
  });

  // Verify SkyAndOcean merged clouds have vertexColors attribute and finite positions
  assert.equal(env.skyOcean._clouds.length, 10);
  for (const c of env.skyOcean._clouds) {
    assert.ok(c.group.geometry.getAttribute('color'), 'merged cloud must have vertical gradient color attr');
  }

  decorations.dispose();
  juice.dispose();
  env.dispose();
  lib.dispose();
});

test('All modified and newly added src/*.js files comply with RULES.md #1 (<= 300 lines)', () => {
  const srcFiles = [
    'src/textures/ProceduralTextures.js',
    'src/textures/DetailTextures.js',
    'src/textures/MaterialLibrary.js',
    'src/mesher/WallDetailBuilder.js',
    'src/mesher/OrganicWallBuilder.js',
    'src/mesher/RoofDetailBuilder.js',
    'src/mesher/RoofConnectorBuilder.js',
    'src/mesher/CitadelMesher.js',
    'src/world/Environment.js',
    'src/world/SkyAndOcean.js',
    'src/world/NatureFoliage.js',
    'src/props/PropFactory.js',
    'src/world/AutoDecorations.js',
    'src/fx/JuiceSystem.js'
  ];
  for (const rel of srcFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    const lines = content.split(/\r?\n/).length;
    assert.ok(lines <= 300, `${rel} has ${lines} lines (limit is 300)`);
  }
});

function createFake2dCanvasDocument() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const makeCtx = (canvas) => ({
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    fillRect: noop,
    clearRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    ellipse: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    save: noop,
    restore: noop,
    clip: noop,
    translate: noop,
    rotate: noop,
    drawImage: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: noop
  });
  return {
    createElement(tag) {
      if (tag !== 'canvas') return {};
      const canvas = { width: 0, height: 0 };
      const ctx = makeCtx(canvas);
      canvas.getContext = () => ctx;
      return canvas;
    }
  };
}

test('PALETTES order, indices, and hex colors stay unchanged for save/share compatibility', () => {
  assert.equal(PALETTES.length, 5);
  assert.deepEqual(
    PALETTES.map((p) => ({ id: p.id, wall: p.wall, trim: p.trim, roof: p.roof })),
    [
      { id: 0, wall: '#efe2c6', trim: '#d7c5a3', roof: '#c85a3b' },
      { id: 1, wall: '#dfb09b', trim: '#c5927c', roof: '#4b715f' },
      { id: 2, wall: '#f4f1ea', trim: '#d3d9e2', roof: '#3c5c7e' },
      { id: 3, wall: '#c0cbb2', trim: '#9fad91', roof: '#85583f' },
      { id: 4, wall: '#cad5e3', trim: '#a6b6ca', roof: '#2c4c75' }
    ]
  );
});

test('ProceduralTextures, DetailTextures, and MaterialLibrary own and dispose all generated CanvasTextures', () => {
  const prevDoc = globalThis.document;
  globalThis.document = createFake2dCanvasDocument();
  try {
    assert.ok(createCobblestoneCanvases().colorCanvas.width === 512);
    assert.ok(createShingleCanvases().heightCanvas.height === 512);
    assert.ok(createMeadowGrassCanvas().width === 512);
    assert.ok(createFoliageAtlasCanvas().width === 512);
    assert.ok(createWoodGrainCanvases().colorCanvas.width === 256);
    assert.ok(createTrimStoneCanvases().colorCanvas.width === 256);
    assert.ok(createPavingCanvases().colorCanvas.width === 256);
    assert.ok(createWindowPaneCanvas().width === 128);
    assert.ok(createBannerClothCanvas().width === 128);
    assert.ok(createSoftGlowCanvas().width === 64);

    const engine = createMockEngine('HIGH');
    const lib = new MaterialLibrary(engine, engine.qualityManager, null);
    assert.ok(lib._ownedTextures.length >= 9, `expected >= 9 owned textures, got ${lib._ownedTextures.length}`);

    let disposedCount = 0;
    for (const t of lib._ownedTextures) {
      const orig = t.dispose.bind(t);
      t.dispose = () => { disposedCount += 1; orig(); };
    }
    const expectedCount = lib._ownedTextures.length;
    lib.dispose();
    assert.equal(disposedCount, expectedCount);
    assert.equal(lib._ownedTextures.length, 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('Repeated HIGH -> LOW -> HIGH switches cleanly dispose InstancedMesh buffers and rebuild mesher/materials', () => {
  const engine = createMockEngine('HIGH');
  const lib = new MaterialLibrary(engine, engine.qualityManager, null);
  const env = new Environment(engine, null);
  const store = new GridStore({ storage: createMockStorage() });
  const mesher = new CitadelMesher({ engine, store, materials: lib, getTerrainHeight });
  store.loadEntries(createStarterCitadelEntries(), { recordUndo: false, persist: false });
  env.syncWithStore(store);

  const trackedDisposals = [];
  const spyInstanced = () => {
    env.foliage.group.traverse((obj) => {
      if (obj.isInstancedMesh && !obj.userData._spied) {
        obj.userData._spied = true;
        const entry = { count: 0 };
        trackedDisposals.push(entry);
        const orig = obj.dispose.bind(obj);
        obj.dispose = () => { entry.count += 1; orig(); };
      }
    });
  };

  spyInstanced();
  const firstBatch = trackedDisposals.length;
  assert.ok(firstBatch >= 2, 'expected coastal rocks and pebbles InstancedMeshes');

  engine.qualityManager.setMode('LOW');
  assert.equal(trackedDisposals.slice(0, firstBatch).every((e) => e.count === 1), true, 'LOW switch must dispose previous InstancedMeshes');
  assert.equal(lib.getMode(), 'LOW');

  spyInstanced();
  const secondBatch = trackedDisposals.length;
  engine.qualityManager.setMode('HIGH');
  assert.equal(trackedDisposals.slice(firstBatch, secondBatch).every((e) => e.count === 1), true, 'HIGH switch must dispose LOW InstancedMeshes');
  assert.equal(lib.getMode(), 'HIGH');

  mesher.dispose();
  env.dispose();
  lib.dispose();
});

test('End-to-end GridStore + CitadelMesher place, recolor (all 5 palettes), demolish, save, and reload preserves state and hitMeshes', () => {
  const storage = createMockStorage();
  const engine = createMockEngine('HIGH');
  const lib = new MaterialLibrary(engine, engine.qualityManager, null);
  const store = new GridStore({ storage });
  const mesher = new CitadelMesher({ engine, store, materials: lib, getTerrainHeight });

  mesher.ensureStarterCitadel();
  const startCount = store.size;
  assert.equal(startCount, 14);

  // Place 5 cells using all 5 palettes (0..4)
  for (let p = 0; p < PALETTES.length; p++) {
    assert.equal(store.setCell(3 + p, 0, 3, { colorId: p, mode: 'auto', propType: null, rot: 0 }), true);
  }
  assert.equal(store.size, startCount + 5);

  // Recolor one placed cell (palette 0 -> palette 4)
  assert.equal(store.setCell(3, 0, 3, { colorId: 4, mode: 'auto', propType: null, rot: 0 }), true);
  assert.equal(store.get(3, 0, 3).colorId, 4);

  // Demolish one cell
  assert.equal(store.deleteCell(7, 0, 3), true);
  assert.equal(store.size, startCount + 4);

  // Confirm all remaining hit meshes keep grid coords & exclude ignoreRaycast decor
  for (const hm of mesher.getHitMeshes()) {
    assert.ok(Number.isInteger(hm.userData?.gx));
    assert.notEqual(hm.userData?.ignoreRaycast, true);
  }

  // Reload into a fresh GridStore + CitadelMesher sharing the same storage
  mesher.dispose();
  const store2 = new GridStore({ storage });
  const mesher2 = new CitadelMesher({ engine, store: store2, materials: lib, getTerrainHeight });
  mesher2.ensureStarterCitadel();
  assert.equal(store2.size, startCount + 4);
  assert.equal(store2.get(3, 0, 3).colorId, 4);
  assert.equal(store2.get(4, 0, 3).colorId, 1);
  assert.equal(store2.get(5, 0, 3).colorId, 2);
  assert.equal(store2.get(6, 0, 3).colorId, 3);
  assert.equal(store2.has(7, 0, 3), false);

  mesher2.dispose();
  lib.dispose();
});

test('Global decor batching keeps draw-call budgets low for 14 and 50 cells in HIGH and LOW modes', () => {
  const countMeshes = (root) => {
    let n = 0;
    root.traverse((o) => { if (o.isMesh) n += 1; });
    return n;
  };
  const eng = createMockEngine('HIGH');
  const lib = new MaterialLibrary(eng, eng.qualityManager, null);
  const store = new GridStore({ storage: createMockStorage() });
  const mesher = new CitadelMesher({ engine: eng, store, materials: lib, getTerrainHeight });

  store.loadEntries(createStarterCitadelEntries(), { recordUndo: false, persist: false });
  const high14 = countMeshes(mesher.group);
  assert.ok(high14 < 80, `14-cell HIGH should be < 80 meshes (got ${high14})`);
  assert.ok(mesher._decorGroup.children.length <= 32, `decorGroup should be <= 32 unique material keys (got ${mesher._decorGroup.children.length})`);

  eng.qualityManager.setMode('LOW');
  const low14 = countMeshes(mesher.group);
  assert.ok(low14 < 65, `14-cell LOW should be < 65 meshes (got ${low14})`);
  assert.ok(mesher._decorGroup.children.length <= 15, `LOW decorGroup should be <= 15 meshes (got ${mesher._decorGroup.children.length})`);

  // Scale up to 50 cells across all 5 palettes
  eng.qualityManager.setMode('HIGH');
  const entries50 = createStarterCitadelEntries();
  for (let i = 0; i < 36; i++) {
    const x = -4 + (i % 9);
    const z = -4 + Math.floor(i / 9);
    if (entries50.some(([k]) => k === `${x},0,${z}`)) continue;
    entries50.push([`${x},0,${z}`, { colorId: i % PALETTES.length, mode: i % 5 === 0 ? 'wall' : 'auto', propType: null, rot: 0 }]);
  }
  store.loadEntries(entries50, { recordUndo: false, persist: false });
  const high50 = countMeshes(mesher.group);
  assert.ok(high50 < 220, `50-cell HIGH should be < 220 meshes (got ${high50})`);

  mesher.dispose();
  lib.dispose();
});

test('LOW mode keeps window emissiveMap, defers Sobel normal maps until HIGH, and enables mipmaps on window/banner', () => {
  const prevDoc = globalThis.document;
  globalThis.document = createFake2dCanvasDocument();
  try {
    const eng = createMockEngine('LOW');
    const lib = new MaterialLibrary(eng, eng.qualityManager, null);

    // LOW windowGlow must carry emissiveMap and window/banner textures must have mipmaps
    assert.ok(lib.get('windowGlow').emissiveMap, 'LOW windowGlow must have emissiveMap');
    assert.equal(lib.get('windowGlow').map.generateMipmaps, true);
    assert.equal(lib.get('banner').map.generateMipmaps, true);
    assert.equal(lib.get('lanternHalo').map.generateMipmaps, false);

    // Booting in LOW must defer Sobel normal map creation
    assert.ok(lib._pendingNormals, 'expected deferred Sobel specs when booting in LOW');
    assert.equal(lib._sets.HIGH.get('oak').normalMap, null);

    // Switching LOW -> HIGH builds & attaches lazy Sobel normal maps and clears pending specs
    eng.qualityManager.setMode('HIGH');
    assert.equal(lib._pendingNormals, null);
    assert.ok(lib._sets.HIGH.get('oak').normalMap);
    assert.ok(lib._sets.HIGH.get('paving').normalMap);
    assert.ok(lib._sets.HIGH.get('trim:0').normalMap);

    lib.dispose();
    assert.equal(lib._ownedTextures.length, 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('AutoDecorations.dispose() uncaches mixer.getRoot() and PropFactory attaches lantern bulb/halo to lantern node', () => {
  const eng = createMockEngine('HIGH');
  const lib = new MaterialLibrary(eng, eng.qualityManager, null);

  // Lantern node attachment check
  const lanternRoot = new THREE.Group();
  const bodyNode = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1), new THREE.MeshStandardMaterial());
  bodyNode.name = 'body';
  const lanternNode = new THREE.Group();
  lanternNode.name = 'lantern';
  lanternNode.position.set(0.38, 1.7, 0);
  lanternRoot.add(bodyNode, lanternNode);

  const cloned = cloneGlbAsset(lanternRoot, [], lib, 'lantern', { scale: 0.95 });
  const clonedLanternNode = cloned.getObjectByName('lantern');
  assert.ok(clonedLanternNode);
  let nodeBulb = null;
  let nodeHalo = null;
  clonedLanternNode.children.forEach((ch) => {
    if (ch.isMesh && ch.material?.userData?.libKey === 'lanternGlow') nodeBulb = ch;
    if (ch.isSprite && ch.material?.userData?.libKey === 'lanternHalo') nodeHalo = ch;
  });
  assert.ok(nodeBulb, 'bulb must be attached to lantern child node');
  assert.ok(nodeHalo, 'halo must be attached to lantern child node');
  assert.equal(nodeBulb.position.y, -0.24);
  assert.equal(nodeHalo.position.y, -0.24);

  // AutoDecorations uncacheRoot check
  const store = new GridStore({ storage: createMockStorage() });
  store.loadEntries(createStarterCitadelEntries(), { recordUndo: false, persist: false });
  const dec = new AutoDecorations({ engine: eng, store, materials: lib, juice: null, getTerrainHeight, assets: null });
  let uncachedTarget = null;
  const fakeRoot = new THREE.Group();
  const fakeMixer = {
    stopAllAction() {},
    getRoot: () => fakeRoot,
    uncacheRoot: (target) => { uncachedTarget = target; }
  };
  dec._items.push({ group: new THREE.Group(), mixer: fakeMixer });
  dec.dispose();
  assert.equal(uncachedTarget, fakeRoot, 'must call mixer.uncacheRoot(mixer.getRoot())');

  lib.dispose();
});
