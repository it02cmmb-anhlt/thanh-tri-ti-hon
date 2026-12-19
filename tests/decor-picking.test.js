import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { resolveDecorOwner, resolveSceneHit } from '../src/core/RaycastResolver.js';
import { MaterialLibrary } from '../src/textures/MaterialLibrary.js';
import { GridStore } from '../src/world/GridStore.js';
import { CitadelMesher, createStarterCitadelEntries } from '../src/mesher/CitadelMesher.js';
import { getTerrainHeight } from '../src/world/Environment.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function createMockEngine(tier = 'HIGH') {
  return {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(40, 1.2, 0.5, 2500),
    qualityManager: { tier, getProfile: () => ({ mode: tier }), onChange: () => () => {} },
    requestRender() {},
    requestShadowUpdate() {},
    onFrame: () => () => {}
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

test('resolveDecorOwner binary-searches sorted face ranges safely', () => {
  const mesh = {
    userData: {
      decorRanges: [
        { startFace: 0, endFace: 4, owner: { gx: 0, gy: 0, gz: 0, key: '0,0,0' } },
        { startFace: 4, endFace: 10, owner: { gx: 1, gy: 1, gz: 0, key: '1,1,0' } },
        { startFace: 10, endFace: 12, owner: { gx: -2, gy: 2, gz: 0, key: '-2,2,0' } }
      ]
    }
  };
  assert.equal(resolveDecorOwner(mesh, 0)?.key, '0,0,0');
  assert.equal(resolveDecorOwner(mesh, 3)?.key, '0,0,0');
  assert.equal(resolveDecorOwner(mesh, 4)?.key, '1,1,0');
  assert.equal(resolveDecorOwner(mesh, 9)?.key, '1,1,0');
  assert.equal(resolveDecorOwner(mesh, 10)?.key, '-2,2,0');
  assert.equal(resolveDecorOwner(mesh, 11)?.key, '-2,2,0');
  assert.equal(resolveDecorOwner(mesh, -1), null);
  assert.equal(resolveDecorOwner(mesh, 12), null);
  assert.equal(resolveDecorOwner({}, 0), null);
});

test('Demolish picking hits exact owner cell on all visible decor (chimneys, dormers, balconies, finials) with 0 misses and 0 wrong-cell hits', () => {
  const engine = createMockEngine('HIGH');
  const lib = new MaterialLibrary(engine, engine.qualityManager, null);
  const store = new GridStore({ storage: createMockStorage() });
  const mesher = new CitadelMesher({ engine, store, materials: lib, getTerrainHeight });

  // Starter citadel + extra rear/foreground blocks to maximize overlap chances
  const entries = createStarterCitadelEntries();
  entries.push(['3,0,2', { colorId: 4, mode: 'auto', propType: null, rot: 0 }]);
  entries.push(['3,1,2', { colorId: 4, mode: 'auto', propType: null, rot: 0 }]);
  entries.push(['4,0,2', { colorId: 4, mode: 'auto', propType: null, rot: 0 }]);
  store.loadEntries(entries, { recordUndo: false, persist: false });
  engine.scene.updateMatrixWorld(true);

  const blocks = mesher.getHitMeshes();
  const decorMeshes = mesher.getDecorPickMeshes();
  const rc = new THREE.Raycaster();
  const camPositions = [
    new THREE.Vector3(21.5, 16.5, 24.5),
    new THREE.Vector3(-18, 12, 22),
    new THREE.Vector3(6, 9, -24)
  ];

  const terrain = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial()
  );
  terrain.updateMatrixWorld(true);

  let checked = 0;
  let misses = 0;
  let wrongCell = 0;
  let buildThroughCount = 0;
  let sameCellBuildPass = 0;

  for (const camPos of camPositions) {
    mesher._cellDecorParts.forEach(({ owner, parts }) => {
      Object.values(parts).forEach((geo) => {
        const pos = geo.getAttribute('position');
        const step = Math.max(3, Math.floor(pos.count / 10));
        for (let i = 0; i < pos.count; i += step) {
          const pt = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
          const dir = pt.clone().sub(camPos).normalize();
          rc.set(camPos, dir);

          // Check whether this ray truly hits this owner's decor first (before any solid block)
          const dhList = rc.intersectObjects(decorMeshes, false);
          if (dhList.length === 0) continue;
          const dh0 = dhList[0];
          const trueOwner = resolveDecorOwner(dh0.object, dh0.faceIndex);
          if (!trueOwner || trueOwner.key !== owner.key) continue;

          const bhList = rc.intersectObjects(blocks, false);
          if (bhList.length > 0 && bhList[0].distance < dh0.distance - 1e-4) continue;

          checked += 1;

          // Demolish must ALWAYS resolve to trueOwner (never miss or hit rear cell/terrain)
          const demHit = resolveSceneHit({ raycaster: rc, blocks, decorMeshes, terrainMesh: terrain, forDemolish: true });
          if (!demHit || demHit.type !== 'block') {
            misses += 1;
          } else if (demHit.userData?.key !== trueOwner.key) {
            wrongCell += 1;
          }

          // Build must NEVER pierce protruding decor to hit terrain or a different rear cell
          const bldHit = resolveSceneHit({ raycaster: rc, blocks, decorMeshes, terrainMesh: terrain, forDemolish: false });
          if (bldHit !== null) {
            if (bldHit.type !== 'block' || bldHit.userData?.key !== trueOwner.key) {
              buildThroughCount += 1;
            } else {
              sameCellBuildPass += 1;
            }
          }
        }
      });
    });
  }

  assert.ok(checked > 200, `expected > 200 visible decor ray samples, got ${checked}`);
  assert.equal(misses, 0, 'demolish rays on visible decor must never miss');
  assert.equal(wrongCell, 0, 'demolish rays on visible decor must never hit a rear cell');
  assert.equal(buildThroughCount, 0, 'build rays on protruding decor must never pierce onto terrain or rear cell');
  assert.ok(sameCellBuildPass > 0, 'expected same-cell decor (windows/doors) to pass through cleanly in Build mode');

  // Open meadow ray still resolves to terrain
  rc.set(new THREE.Vector3(10, 12, 10), new THREE.Vector3(0, -1, 0));
  const tHit = resolveSceneHit({ raycaster: rc, blocks, decorMeshes, terrainMesh: terrain, forDemolish: false });
  assert.equal(tHit?.type, 'terrain');
  assert.equal(tHit.normal.y, 1);

  terrain.geometry.dispose();
  terrain.material.dispose();
  mesher.dispose();
  lib.dispose();
});

test('Files touched by picking fix remain <= 300 lines (RULES.md #1)', () => {
  for (const rel of [
    'src/core/RaycastResolver.js',
    'src/core/InputController.js',
    'src/mesher/CitadelMesher.js',
    'src/main.js'
  ]) {
    const lines = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 300, `${rel} has ${lines} lines (limit is 300)`);
  }
});
