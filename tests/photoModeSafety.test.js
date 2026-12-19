import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { InputController } from '../src/core/InputController.js';
import { PhotoAndShare } from '../src/io/PhotoAndShare.js';
import { GridStore } from '../src/world/GridStore.js';
import { CELL, LEVEL_H, cellCenterXZ } from '../src/core/constants.js';

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    contains: (name) => set.has(name),
    toggle: (name, force) => {
      const next = force === undefined ? !set.has(name) : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      return next;
    }
  };
}

function createEventTarget(parent = null) {
  const listeners = new Map();
  const target = {
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add({ fn, capture: Boolean(opts?.capture ?? (opts === true)) });
    },
    removeEventListener(type, fn) {
      const bucket = listeners.get(type);
      if (!bucket) return;
      for (const entry of bucket) {
        if (entry.fn === fn) bucket.delete(entry);
      }
    },
    dispatchEvent(event) {
      const ev = event;
      if (!ev.target) {
        Object.defineProperty(ev, 'target', { configurable: true, value: target });
      }
      if (typeof ev.preventDefault !== 'function') {
        ev.defaultPrevented = false;
        ev.preventDefault = () => { ev.defaultPrevented = true; };
      }
      if (typeof ev.stopPropagation !== 'function') ev.stopPropagation = () => {};
      const runBucket = (node) => {
        const bucket = listeners.get(ev.type);
        if (!bucket) return;
        for (const entry of [...bucket]) {
          Object.defineProperty(ev, 'currentTarget', { configurable: true, value: node });
          entry.fn(ev);
        }
      };
      runBucket(target);
      if (parent && ev.bubbles !== false) parent.dispatchEvent(ev);
      return !ev.defaultPrevented;
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    }
  };
  return target;
}

function createFakeElement(id = '', initialClasses = [], parent = null) {
  const et = createEventTarget(parent);
  return Object.assign(et, {
    id,
    classList: createClassList(initialClasses),
    style: {},
    textContent: '',
    click() {
      this.dispatchEvent({ type: 'click', bubbles: true });
    }
  });
}

function createFakeCanvas(windowTarget, docTarget) {
  const et = createEventTarget(windowTarget);
  return Object.assign(et, {
    width: 800,
    height: 600,
    clientWidth: 800,
    clientHeight: 600,
    style: {},
    getRootNode: () => docTarget,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }),
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    getContext: () => ({
      fillStyle: '',
      font: '',
      textAlign: '',
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      drawImage: () => {},
      fillText: () => {}
    }),
    toDataURL: () => 'data:image/png;base64,FAKE_PNG'
  });
}

function installDomEnv() {
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    navigator: globalThis.navigator
  };

  const storage = new Map();
  const fakeLocalStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k)
  };

  const win = createEventTarget(null);
  const doc = createEventTarget(win);
  const elements = {
    'hud-root': createFakeElement('hud-root', ['hud-root']),
    'btn-photo-mode': createFakeElement('btn-photo-mode'),
    'btn-share-url': createFakeElement('btn-share-url'),
    'photo-bar': createFakeElement('photo-bar', ['photo-bar', 'hidden']),
    'btn-capture-png': createFakeElement('btn-capture-png'),
    'btn-exit-photo': createFakeElement('btn-exit-photo'),
    'cozy-quest-count': createFakeElement('cozy-quest-count'),
    'cozy-quest-text': createFakeElement('cozy-quest-text'),
    'onboarding-pill': createFakeElement('onboarding-pill', ['hidden']),
    'btn-dismiss-onboarding': createFakeElement('btn-dismiss-onboarding'),
    'longpress-ring': createFakeElement('longpress-ring'),
    'longpress-progress': createFakeElement('longpress-progress')
  };

  const downloads = [];
  const drawnImages = [];
  const canvas = createFakeCanvas(win, doc);

  doc.getElementById = (id) => elements[id] || null;
  doc.createElement = (tag) => {
    if (tag === 'canvas') {
      const c = createFakeCanvas(win, doc);
      c.getContext = () => ({
        fillStyle: '',
        font: '',
        textAlign: '',
        createRadialGradient: () => ({ addColorStop: () => {} }),
        fillRect: () => {},
        drawImage: (img) => drawnImages.push(img),
        fillText: () => {}
      });
      return c;
    }
    if (tag === 'a') {
      return {
        download: '',
        href: '',
        click() { downloads.push({ download: this.download, href: this.href }); }
      };
    }
    return createFakeElement(tag);
  };

  win.setTimeout = (...args) => globalThis.setTimeout(...args);
  win.clearTimeout = (...args) => globalThis.clearTimeout(...args);
  win.history = { replaceState: () => {} };
  win.location = { hash: '', href: 'http://localhost/' };

  globalThis.window = win;
  globalThis.document = doc;
  globalThis.localStorage = fakeLocalStorage;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { vibrate: () => {}, clipboard: { writeText: async () => {} } }
  });

  return {
    win,
    doc,
    elements,
    canvas,
    downloads,
    drawnImages,
    restore() {
      globalThis.window = prev.window;
      globalThis.document = prev.document;
      globalThis.localStorage = prev.localStorage;
      if (prev.navigator === undefined) delete globalThis.navigator;
      else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prev.navigator });
    }
  };
}

function projectToClient(camera, worldPos) {
  camera.updateMatrixWorld(true);
  const v = worldPos.clone().project(camera);
  return {
    clientX: ((v.x + 1) / 2) * 800,
    clientY: ((1 - v.y) / 2) * 600
  };
}

function waitMs(ms) {
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

function createHarness({ wireInputExplicitly = false, photoBeforeInput = false } = {}) {
  const dom = installDomEnv();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 800 / 600, 0.5, 2500);
  camera.position.set(16, 12, 18);
  camera.lookAt(0, 1.5, 0);
  camera.updateMatrixWorld(true);

  const terrainGeo = new THREE.PlaneGeometry(40, 40);
  terrainGeo.rotateX(-Math.PI / 2);
  const terrainMesh = new THREE.Mesh(terrainGeo, new THREE.MeshBasicMaterial());
  terrainMesh.updateMatrixWorld(true);
  scene.add(terrainMesh);

  const blockGeo = new THREE.BoxGeometry(CELL, LEVEL_H, CELL);
  const blockMesh = new THREE.Mesh(blockGeo, new THREE.MeshBasicMaterial());
  const blockXZ = cellCenterXZ(0, 0);
  blockMesh.position.set(blockXZ.wx, LEVEL_H * 0.5, blockXZ.wz);
  blockMesh.userData = { gx: 0, gy: 0, gz: 0 };
  blockMesh.updateMatrixWorld(true);
  scene.add(blockMesh);

  const store = new GridStore('citadel_test_photo_mode');
  store.setCell(0, 0, 0, { colorId: 0, mode: 'auto' }, { recordUndo: false, persist: false });

  const frameCbs = new Set();
  const stats = { renderRequests: 0, renderNowCalls: 0, ghostVisibleAtRender: [], settingsClosed: 0, toasts: [], photoModeChanges: [] };
  let inputRef = null;

  const engine = {
    scene,
    camera,
    renderer: { domElement: dom.canvas },
    onFrame(cb) {
      frameCbs.add(cb);
      return () => frameCbs.delete(cb);
    },
    requestRender() { stats.renderRequests += 1; },
    renderNow() {
      stats.renderNowCalls += 1;
      stats.ghostVisibleAtRender.push(Boolean(inputRef?.ghostMesh?.visible));
    }
  };

  const sound = { playUiClick: () => {}, playBuild: () => {}, playDemolish: () => {} };

  const createInput = () => {
    const ic = new InputController(engine, {
      terrainMesh,
      getBlockMeshes: () => (store.has(0, 0, 0) ? [blockMesh] : []),
      getTerrainHeight: () => 0,
      longPressRingEl: dom.elements['longpress-ring'],
      longPressProgressEl: dom.elements['longpress-progress'],
      onTap(hit) {
        if (hit.type === 'terrain') store.setCell(hit.gx, 0, hit.gz, { colorId: 1, mode: 'auto' }, { persist: false });
        else if (hit.type === 'block') store.setCell(hit.userData.gx, hit.userData.gy + 1, hit.userData.gz, { colorId: 1, mode: 'auto' }, { persist: false });
      },
      onLongPress(hit) {
        if (hit?.type === 'block') store.deleteCell(hit.userData.gx, hit.userData.gy, hit.userData.gz, { persist: false });
      },
      onRightClick(hit) {
        if (hit?.type === 'block') store.deleteCell(hit.userData.gx, hit.userData.gy, hit.userData.gz, { persist: false });
      }
    });
    inputRef = ic;
    return ic;
  };

  const createPhoto = (inputArg) => new PhotoAndShare({
    engine,
    store,
    sound,
    input: inputArg,
    onToast: (msg) => stats.toasts.push(msg),
    onCloseSettings: () => { stats.settingsClosed += 1; },
    onPhotoModeChange: (active) => stats.photoModeChanges.push(active)
  });

  let input = null;
  let photo = null;
  if (photoBeforeInput) {
    photo = createPhoto(null);
    photo.enterPhotoMode();
    input = createInput();
  } else {
    input = createInput();
    photo = createPhoto(wireInputExplicitly ? input : null);
  }

  const terrainPt = cellCenterXZ(2, 0);
  const terrainScreen = projectToClient(camera, new THREE.Vector3(terrainPt.wx, 0, terrainPt.wz));
  const blockScreen = projectToClient(camera, new THREE.Vector3(blockXZ.wx, LEVEL_H * 0.5, blockXZ.wz));

  function pointerEvent(type, { x, y, id = 1, pointerType = 'mouse', button = 0, buttons = 1 }) {
    const ev = { type, pointerId: id, pointerType, button, buttons, clientX: x, clientY: y, target: dom.canvas, bubbles: true };
    dom.canvas.dispatchEvent(ev);
    return ev;
  }

  function stepFrames(count = 1, dt = 0.016) {
    for (let i = 0; i < count; i += 1) {
      input._updateFrame(dt);
    }
  }

  function cleanup() {
    photo.dispose();
    input.dispose();
    terrainGeo.dispose();
    terrainMesh.material.dispose();
    blockGeo.dispose();
    blockMesh.material.dispose();
    dom.restore();
  }

  return { dom, engine, store, input, photo, stats, terrainScreen, blockScreen, pointerEvent, stepFrames, cleanup };
}

test('normal mode baseline: hover ghost, left-click build, right-click & long-press demolish, orbit & zoom', async () => {
  const h = createHarness();
  try {
    h.pointerEvent('pointermove', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, buttons: 0 });
    assert.equal(h.input.ghostMesh.visible, true, 'ghost preview should show on hover outside Photo Mode');

    h.pointerEvent('pointerdown', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0 });
    h.pointerEvent('pointerup', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0, buttons: 0 });
    assert.equal(h.store.has(2, 0, 0), true, 'left-click on terrain should build a cell');

    h.pointerEvent('pointerdown', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 2, buttons: 2 });
    h.pointerEvent('pointerup', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 2, buttons: 0 });
    assert.equal(h.store.has(0, 0, 0), false, 'right-click on block should demolish it');

    h.store.setCell(0, 0, 0, { colorId: 0, mode: 'auto' }, { persist: false });
    h.pointerEvent('pointerdown', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0 });
    assert.equal(h.dom.elements['longpress-ring'].style.display, 'block', 'long-press ring should display during hold');
    await waitMs(420);
    assert.equal(h.store.has(0, 0, 0), false, 'long-press should demolish block');
    h.pointerEvent('pointerup', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0, buttons: 0 });

    const beforeDrag = h.engine.camera.position.clone();
    h.pointerEvent('pointerdown', { x: 400, y: 300, button: 0 });
    h.pointerEvent('pointermove', { x: 520, y: 260, button: 0 });
    h.pointerEvent('pointerup', { x: 520, y: 260, button: 0, buttons: 0 });
    h.stepFrames(5);
    assert.ok(h.engine.camera.position.distanceTo(beforeDrag) > 0.1, 'drag should orbit camera');

    const distBefore = h.engine.camera.position.distanceTo(h.input.controls.target);
    h.dom.canvas.dispatchEvent({ type: 'wheel', deltaY: -120, deltaMode: 0, bubbles: true });
    h.stepFrames(5);
    assert.ok(h.engine.camera.position.distanceTo(h.input.controls.target) < distBefore, 'wheel should zoom in');
  } finally {
    h.cleanup();
  }
});

test('entering Photo Mode via button without explicit input wiring locks edits and hides ghost', () => {
  const h = createHarness({ wireInputExplicitly: false });
  try {
    h.pointerEvent('pointermove', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, buttons: 0 });
    assert.equal(h.input.ghostMesh.visible, true);
    const reqBefore = h.stats.renderRequests;

    h.dom.elements['btn-photo-mode'].click();

    assert.equal(h.photo.inPhotoMode, true);
    assert.equal(h.input.isInteractionLocked(), true);
    assert.equal(h.input.ghostMesh.visible, false);
    assert.ok(h.stats.renderRequests > reqBefore, 'should request render when hiding ghost');
    assert.equal(h.dom.elements['hud-root'].classList.contains('photo-mode'), true);
    assert.equal(h.dom.elements['photo-bar'].classList.contains('hidden'), false);
    assert.equal(h.stats.settingsClosed, 1);
  } finally {
    h.cleanup();
  }
});

test('Photo Mode blocks hover ghost, click, touch tap, press-and-hold, and right-click edits', async () => {
  const h = createHarness();
  try {
    h.dom.elements['btn-photo-mode'].click();
    const initialSize = h.store.size;

    h.pointerEvent('pointermove', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, buttons: 0 });
    assert.equal(h.input.ghostMesh.visible, false);

    // Mouse left-click on terrain & block
    h.pointerEvent('pointerdown', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0 });
    h.pointerEvent('pointerup', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0, buttons: 0 });
    h.pointerEvent('pointerdown', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0 });
    h.pointerEvent('pointerup', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0, buttons: 0 });

    // Touch tap on terrain
    h.pointerEvent('pointerdown', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, id: 2, pointerType: 'touch', button: 0 });
    h.pointerEvent('pointerup', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, id: 2, pointerType: 'touch', button: 0, buttons: 0 });

    // Press-and-hold on block past 380ms
    h.pointerEvent('pointerdown', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, id: 3, pointerType: 'touch', button: 0 });
    await waitMs(420);
    assert.equal(h.dom.elements['longpress-ring'].style.display, 'none');
    h.pointerEvent('pointerup', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, id: 3, pointerType: 'touch', button: 0, buttons: 0 });

    // Right-click demolish + contextmenu suppression
    const ctxEv = { type: 'contextmenu', bubbles: true };
    h.dom.canvas.dispatchEvent(ctxEv);
    assert.equal(ctxEv.defaultPrevented, true, 'contextmenu should still be suppressed in Photo Mode');
    h.pointerEvent('pointerdown', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 2, buttons: 2 });
    h.pointerEvent('pointerup', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 2, buttons: 0 });

    assert.equal(h.store.size, initialSize);
    assert.equal(h.store.has(0, 0, 0), true);
    assert.equal(h.store.has(2, 0, 0), false);
    assert.equal(h.input.ghostMesh.visible, false);
  } finally {
    h.cleanup();
  }
});

test('camera orbit and zoom continue working inside Photo Mode without changing blocks', () => {
  const h = createHarness();
  try {
    h.dom.elements['btn-photo-mode'].click();
    const initialSize = h.store.size;
    const beforeDrag = h.engine.camera.position.clone();

    h.pointerEvent('pointerdown', { x: 400, y: 300, button: 0 });
    h.pointerEvent('pointermove', { x: 540, y: 250, button: 0 });
    h.pointerEvent('pointerup', { x: 540, y: 250, button: 0, buttons: 0 });
    h.stepFrames(5);
    assert.ok(h.engine.camera.position.distanceTo(beforeDrag) > 0.1, 'camera should rotate during Photo Mode');

    const distBefore = h.engine.camera.position.distanceTo(h.input.controls.target);
    h.dom.canvas.dispatchEvent({ type: 'wheel', deltaY: 180, deltaMode: 0, bubbles: true });
    h.stepFrames(5);
    assert.ok(h.engine.camera.position.distanceTo(h.input.controls.target) > distBefore, 'wheel should zoom out during Photo Mode');

    assert.equal(h.store.size, initialSize);
    assert.equal(h.input.ghostMesh.visible, false);
  } finally {
    h.cleanup();
  }
});

test('entering Photo Mode mid-long-press cancels timer, hides ring & ghost, and prevents edit', async () => {
  const h = createHarness();
  try {
    h.pointerEvent('pointerdown', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0 });
    assert.equal(h.dom.elements['longpress-ring'].style.display, 'block');
    assert.equal(h.input.ghostMesh.visible, true);

    h.dom.elements['btn-photo-mode'].click();
    assert.equal(h.dom.elements['longpress-ring'].style.display, 'none');
    assert.equal(h.input.ghostMesh.visible, false);

    await waitMs(420);
    h.pointerEvent('pointerup', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0, buttons: 0 });

    assert.equal(h.store.has(0, 0, 0), true, 'cancelled long-press must not delete block');
    assert.equal(h.store.has(0, 1, 0), false, 'cancelled press must not build on release');
  } finally {
    h.cleanup();
  }
});

test('capturePostcard hides ghost preview inside and outside Photo Mode', () => {
  const h = createHarness();
  try {
    // Inside Photo Mode (even if ghostMesh.visible was forced true)
    h.dom.elements['btn-photo-mode'].click();
    h.input.ghostMesh.visible = true;
    h.dom.elements['btn-capture-png'].click();

    assert.equal(h.stats.renderNowCalls, 1);
    assert.equal(h.stats.ghostVisibleAtRender[0], false, 'ghost must be hidden during Photo Mode capture');
    assert.equal(h.input.ghostMesh.visible, false, 'ghost must remain hidden while still in Photo Mode');
    assert.equal(h.photo.inPhotoMode, true);
    assert.equal(h.dom.downloads.length, 1);
    assert.equal(h.dom.downloads[0].download, 'thanh-tri-ti-hon.png');
    assert.equal(h.dom.drawnImages.length, 1);

    // Outside Photo Mode: hide for render, then restore visibility & request render
    h.dom.elements['btn-exit-photo'].click();
    h.pointerEvent('pointermove', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, buttons: 0 });
    assert.equal(h.input.ghostMesh.visible, true);
    const reqBefore = h.stats.renderRequests;
    h.photo.capturePostcard();

    assert.equal(h.stats.renderNowCalls, 2);
    assert.equal(h.stats.ghostVisibleAtRender[1], false, 'ghost must be hidden during normal-mode capture');
    assert.equal(h.input.ghostMesh.visible, true, 'ghost should be restored after normal-mode capture');
    assert.ok(h.stats.renderRequests > reqBefore, 'should request render after restoring ghost');
  } finally {
    h.cleanup();
  }
});

test('exit paths (button, Escape, Escape mid-press, dispose) safely restore interactions', () => {
  const h = createHarness({ wireInputExplicitly: true });
  try {
    // Escape outside Photo Mode is a no-op
    h.dom.win.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(h.stats.photoModeChanges.length, 0);

    // Idempotent enter/exit + button exit
    h.photo.enterPhotoMode();
    h.photo.enterPhotoMode();
    assert.deepEqual(h.stats.photoModeChanges, [true]);
    h.dom.elements['btn-exit-photo'].click();
    h.photo.exitPhotoMode();
    assert.deepEqual(h.stats.photoModeChanges, [true, false]);
    assert.equal(h.input.isInteractionLocked(), false);

    h.pointerEvent('pointermove', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, buttons: 0 });
    assert.equal(h.input.ghostMesh.visible, true);
    h.pointerEvent('pointerdown', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0 });
    h.pointerEvent('pointerup', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0, buttons: 0 });
    assert.equal(h.store.has(2, 0, 0), true, 'building must work after exiting Photo Mode via button');

    // Escape exit mid-pointer-press must NOT trigger tap on release
    h.photo.enterPhotoMode();
    h.pointerEvent('pointerdown', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0 });
    h.dom.win.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(h.photo.inPhotoMode, false);
    assert.equal(h.input.isInteractionLocked(), false);
    h.pointerEvent('pointerup', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0, buttons: 0 });
    assert.equal(h.store.has(0, 1, 0), false, 'pre-exit pointer release must not trigger build');

    // Fresh click after Escape builds normally
    h.pointerEvent('pointerdown', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0 });
    h.pointerEvent('pointerup', { x: h.blockScreen.clientX, y: h.blockScreen.clientY, button: 0, buttons: 0 });
    assert.equal(h.store.has(0, 1, 0), true, 'fresh click after Escape should build');

    // dispose() while in Photo Mode unlocks input and removes photo-mode class
    h.photo.enterPhotoMode();
    h.photo.dispose();
    assert.equal(h.input.isInteractionLocked(), false);
    assert.equal(h.dom.elements['hud-root'].classList.contains('photo-mode'), false);
  } finally {
    h.cleanup();
  }
});

test('order-independent init: InputController created after enterPhotoMode starts locked', () => {
  const h = createHarness({ photoBeforeInput: true });
  try {
    assert.equal(h.input.isInteractionLocked(), true);
    h.pointerEvent('pointermove', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, buttons: 0 });
    h.pointerEvent('pointerdown', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0 });
    h.pointerEvent('pointerup', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0, buttons: 0 });
    assert.equal(h.input.ghostMesh.visible, false);
    assert.equal(h.store.has(2, 0, 0), false);

    h.photo.exitPhotoMode();
    assert.equal(h.input.isInteractionLocked(), false);
    h.pointerEvent('pointerdown', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0 });
    h.pointerEvent('pointerup', { x: h.terrainScreen.clientX, y: h.terrainScreen.clientY, button: 0, buttons: 0 });
    assert.equal(h.store.has(2, 0, 0), true);
  } finally {
    h.cleanup();
  }
});
