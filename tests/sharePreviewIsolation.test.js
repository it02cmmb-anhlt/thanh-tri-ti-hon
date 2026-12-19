import test from 'node:test';
import assert from 'node:assert/strict';
import { GridStore, SLOT_KEYS, ACTIVE_SLOT_KEY, keyOf } from '../src/world/GridStore.js';
import { PhotoAndShare, tryLoadSharedUrl, clearSharedUrlHash } from '../src/io/PhotoAndShare.js';
import { SharePreviewUI } from '../src/io/SharePreviewUI.js';
import { HudUI } from '../src/io/HudUI.js';

const PROMPT_KEY = 'citadel_prompts_v1';

function encodeShare(spec) {
  const b64 = Buffer.from(spec, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `#citadel=${b64}`;
}

// Fulfills all 4 prompts: arch (span at y=1 over empty y=0), spire4 (y>=3), wall6 (6 walls), palette4 (4+ colors)
const FULL_PROMPT_SHARE_HASH = encodeShare(
  '-1,1,0,0,a;0,1,0,1,a;1,1,0,2,a;0,3,0,3,a;2,0,0,0,w;2,0,1,1,w;2,0,2,2,w;3,0,0,3,w;3,0,1,4,w;3,0,2,0,w'
);

function createMemoryStorage(initial = {}, { failGet = null, failSet = null } = {}) {
  const data = new Map(Object.entries(initial));
  const writes = [];
  return {
    data,
    writes,
    getItem(key) {
      if (failGet && failGet(key)) throw new Error(`getItem failed: ${key}`);
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      if (failSet && failSet(key, value)) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      const str = String(value);
      data.set(key, str);
      writes.push([key, str]);
    },
    removeItem(key) { data.delete(key); }
  };
}

class FakeClassList {
  constructor(initial = []) { this._set = new Set(initial); }
  add(...names) { names.forEach((n) => this._set.add(n)); }
  remove(...names) { names.forEach((n) => this._set.delete(n)); }
  toggle(name, force) {
    if (force === true) { this._set.add(name); return true; }
    if (force === false) { this._set.delete(name); return false; }
    if (this._set.has(name)) { this._set.delete(name); return false; }
    this._set.add(name);
    return true;
  }
  contains(name) { return this._set.has(name); }
}

class FakeElement {
  constructor(id = '', initialClasses = []) {
    this.id = id;
    this.textContent = '';
    this.innerHTML = '';
    this.title = '';
    this.className = '';
    this.dataset = {};
    this.attrs = new Map();
    this.children = [];
    this.listeners = new Map();
    this.classList = new FakeClassList(initialClasses);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners.get(type);
    if (arr) this.listeners.set(type, arr.filter((x) => x !== fn));
  }
  click() {
    for (const fn of this.listeners.get('click') || []) fn({ target: this, stopPropagation() {}, preventDefault() {} });
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  appendChild(child) { this.children.push(child); return child; }
  contains() { return false; }
  focus() {}
  querySelectorAll() { return []; }
}

function createFakeEnv({ hash = '', pathname = '/app/', search = '?lang=vi', replaceStateError = false, hashSetterError = false } = {}) {
  const elements = new Map();
  const makeEl = (id, cls = []) => {
    const el = new FakeElement(id, cls);
    elements.set(id, el);
    return el;
  };
  for (const id of [
    'preview-banner', 'preview-save-box', 'preview-confirm-row', 'onboarding-pill', 'photo-bar', 'settings-panel', 'help-panel'
  ]) makeEl(id, ['hidden']);
  for (const id of [
    'preview-status-text', 'btn-preview-save', 'btn-preview-return',
    'preview-slot-0', 'preview-slot-1', 'preview-slot-2',
    'preview-confirm-text', 'btn-preview-confirm', 'btn-preview-cancel',
    'cozy-quest-count', 'cozy-quest-text', 'hud-root', 'stat-info',
    'slot-0', 'slot-1', 'slot-2', 'toast-msg', 'palette-bar'
  ]) makeEl(id);

  let currentHash = hash;
  const location = {
    pathname,
    search,
    get hash() { return currentHash; },
    set hash(v) {
      if (hashSetterError) throw new Error('hash setter blocked');
      currentHash = String(v);
    },
    get href() { return `https://example.test${pathname}${search}${currentHash}`; }
  };
  const winListeners = new Map();
  const win = {
    location,
    history: {
      replaceState(_state, _title, url) {
        if (replaceStateError) throw new Error('replaceState blocked');
        const hashIdx = String(url).indexOf('#');
        currentHash = hashIdx >= 0 ? String(url).slice(hashIdx) : '';
      }
    },
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      const arr = winListeners.get(t);
      if (arr) winListeners.set(t, arr.filter((x) => x !== fn));
    },
    matchMedia: () => ({ matches: false }),
    setTimeout: () => 1,
    clearTimeout: () => {}
  };
  const doc = {
    getElementById: (id) => elements.get(id) || null,
    createElement: () => new FakeElement()
  };
  return { elements, win, doc, location, getHash: () => currentHash, setHash: (h) => { currentHash = h; } };
}

function withFakeGlobals(env, fn) {
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: env.win });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: env.doc });
  try {
    return fn();
  } finally {
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete globalThis.window;
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  }
}

function createFakeHudDeps(store) {
  const mesher = {
    resetCalls: 0,
    onUpdate: () => () => {},
    resetToStarter() { this.resetCalls += 1; }
  };
  return {
    engine: { isActive: () => false, onIdleChange: () => () => {}, scene: { userData: {} } },
    environment: { getTimeOfDay: () => 0.5, setTimeOfDay: () => {} },
    qualityManager: { getMode: () => 'HIGH', onChange: () => () => {}, toggleMode: () => 'HIGH' },
    materials: { setTimeOfDay: () => {} },
    store,
    mesher,
    juice: { setTimeOfDay: () => {} },
    sound: { isMuted: () => false, playUiClick: () => {}, updateTimeOfDayAmbience: () => {}, playBuild: () => {} }
  };
}

test('share preview blocks writes on edits, delete, clear, loadEntries, undo, and save for slots 1, 2, and 3', () => {
  for (const activeSlot of [0, 1, 2]) {
    const saved = JSON.stringify({
      version: 2,
      entries: [[keyOf(-3, 0, -3), { colorId: activeSlot, mode: 'auto', propType: null, rot: 0 }]]
    });
    const storage = createMemoryStorage({
      [SLOT_KEYS[activeSlot]]: saved,
      [ACTIVE_SLOT_KEY]: String(activeSlot)
    });
    const store = new GridStore({ storage });
    assert.equal(store.getSlot(), activeSlot);

    const loaded = tryLoadSharedUrl(store, { hash: FULL_PROMPT_SHARE_HASH });
    assert.equal(loaded, true);
    assert.equal(store.isPreview(), true);
    assert.equal(store.getSlot(), activeSlot);
    assert.equal(storage.writes.length, 0, `slot ${activeSlot}: entering preview must not write storage`);

    // Edit, delete, undo, direct save, clear, loadEntries
    assert.equal(store.setCell(4, 0, 0, { colorId: 2, mode: 'auto' }), true);
    assert.equal(store.has(4, 0, 0), true);
    assert.equal(store.undo(), true);
    assert.equal(store.has(4, 0, 0), false);
    assert.equal(store.deleteCell(2, 0, 0), true);
    assert.equal(store.save(), false);
    assert.equal(store.clear(), true);
    assert.equal(store.undo(), true);
    store.loadEntries([[keyOf(0, 0, 0), { colorId: 1, mode: 'wall' }]], { recordUndo: true, persist: true });
    assert.equal(store.undo(), true);

    assert.equal(storage.writes.length, 0, `slot ${activeSlot}: no writes allowed while in preview`);
    assert.equal(storage.data.get(SLOT_KEYS[activeSlot]), saved);
    assert.equal(storage.data.get(ACTIVE_SLOT_KEY), String(activeSlot));
  }
});

test('PhotoAndShare never unlocks or persists prompts while in share preview (slot 1 and slot 2)', () => {
  for (const activeSlot of [0, 1]) {
    const saved = JSON.stringify({
      version: 2,
      entries: [[keyOf(0, 0, 0), { colorId: 0, mode: 'auto', propType: null, rot: 0 }]]
    });
    const storage = createMemoryStorage({
      [SLOT_KEYS[activeSlot]]: saved,
      [ACTIVE_SLOT_KEY]: String(activeSlot)
    });
    const env = createFakeEnv({ hash: FULL_PROMPT_SHARE_HASH });

    withFakeGlobals(env, () => {
      const store = new GridStore({ storage });
      assert.equal(tryLoadSharedUrl(store), true);
      const ps = new PhotoAndShare({ engine: null, store, sound: null, storage });

      assert.equal(env.elements.get('cozy-quest-count').textContent, '0/4');
      assert.equal(storage.data.has(PROMPT_KEY), false);

      // Build another cell fulfilling prompts inside preview
      store.setCell(0, 4, 0, { colorId: 3, mode: 'auto' });
      assert.equal(env.elements.get('cozy-quest-count').textContent, '0/4');
      assert.equal(storage.data.has(PROMPT_KEY), false);
      assert.equal(storage.writes.length, 0);

      // Exit preview -> returns to saved island, prompts stay clean
      assert.equal(store.exitPreview(), true);
      assert.equal(store.isPreview(), false);
      assert.equal(store.has(0, 0, 0), true);
      assert.equal(store.size, 1);
      assert.equal(storage.data.has(PROMPT_KEY), false);
      ps.dispose();
    });
  }
});

test('returning to same saved slot (populated or valid empty) clears #citadel hash and prevents reload into preview', () => {
  // Populated Island 2
  const savedSlot1 = JSON.stringify({ version: 2, entries: [['-2,0,-2', { colorId: 2, mode: 'auto', propType: null, rot: 0 }]] });
  const storage = createMemoryStorage({
    [SLOT_KEYS[1]]: savedSlot1,
    [ACTIVE_SLOT_KEY]: '1'
  });
  const env = createFakeEnv({ hash: FULL_PROMPT_SHARE_HASH });
  withFakeGlobals(env, () => {
    const store = new GridStore({ storage });
    assert.equal(tryLoadSharedUrl(store), true);
    const ui = new SharePreviewUI({ store });
    assert.equal(env.elements.get('preview-banner').classList.contains('hidden'), false);
    assert.match(env.elements.get('preview-status-text').textContent, /chưa lưu/);
    assert.match(env.elements.get('btn-preview-return').textContent, /Đảo 2/);

    // Edit preview -> status reflects edited
    store.setCell(1, 0, 1, { colorId: 1, mode: 'wall' });
    assert.match(env.elements.get('preview-status-text').textContent, /đã sửa/);

    // Return via banner button -> same slot reloaded, hash cleared, banner hidden
    env.elements.get('btn-preview-return').click();
    assert.equal(store.isPreview(), false);
    assert.equal(store.getSlot(), 1);
    assert.equal(store.size, 1);
    assert.equal(store.has(-2, 0, -2), true);
    assert.equal(env.getHash(), '');
    assert.equal(env.elements.get('preview-banner').classList.contains('hidden'), true);

    // Simulated reload after exiting preview does NOT reopen share preview
    const reloaded = new GridStore({ storage });
    assert.equal(tryLoadSharedUrl(reloaded), false);
    assert.equal(reloaded.isPreview(), false);
    assert.equal(reloaded.getSlot(), 1);
    assert.equal(reloaded.load(), true);
    assert.equal(reloaded.has(-2, 0, -2), true);
    ui.dispose();
  });

  // Valid empty Island 3 (0 blocks) via HudUI clicking the SAME slot button
  const emptyStorage = createMemoryStorage({
    [SLOT_KEYS[2]]: JSON.stringify({ version: 2, entries: [] }),
    [ACTIVE_SLOT_KEY]: '2'
  });
  const env2 = createFakeEnv({ hash: FULL_PROMPT_SHARE_HASH });
  withFakeGlobals(env2, () => {
    const store = new GridStore({ storage: emptyStorage });
    assert.equal(tryLoadSharedUrl(store), true);
    const deps = createFakeHudDeps(store);
    const hud = new HudUI(deps);
    const ui = new SharePreviewUI({ store, mesher: deps.mesher });

    // During preview, no slot button should look active
    assert.equal(env2.elements.get('slot-2').classList.contains('active'), false);

    // Clicking Đảo 3 while previewing on Đảo 3 returns to saved empty Đảo 3 without starter reset
    env2.elements.get('slot-2').click();
    assert.equal(store.isPreview(), false);
    assert.equal(store.getSlot(), 2);
    assert.equal(store.lastLoadStatus, 'empty');
    assert.equal(store.size, 0);
    assert.equal(deps.mesher.resetCalls, 0);
    assert.equal(env2.getHash(), '');
    assert.equal(env2.elements.get('slot-2').classList.contains('active'), true);
    ui.dispose();
    hud.dispose();
  });
});

test('switching to another slot from preview preserves original slot, updates active slot, and clears hash', () => {
  const saved0 = JSON.stringify({ version: 2, entries: [['0,0,0', { colorId: 0, mode: 'auto', propType: null, rot: 0 }]] });
  const saved1 = JSON.stringify({ version: 2, entries: [['1,0,1', { colorId: 1, mode: 'wall', propType: null, rot: 0 }]] });
  const storage = createMemoryStorage({ [SLOT_KEYS[0]]: saved0, [SLOT_KEYS[1]]: saved1, [ACTIVE_SLOT_KEY]: '0' });
  const env = createFakeEnv({ hash: FULL_PROMPT_SHARE_HASH });

  withFakeGlobals(env, () => {
    const store = new GridStore({ storage });
    assert.equal(tryLoadSharedUrl(store), true);
    const ui = new SharePreviewUI({ store });

    store.setCell(4, 0, 0, { colorId: 4, mode: 'auto' });
    assert.equal(store.switchSlot(1), true);
    assert.equal(store.isPreview(), false);
    assert.equal(store.getSlot(), 1);
    assert.equal(store.has(1, 0, 1), true);
    assert.equal(storage.data.get(SLOT_KEYS[0]), saved0);
    assert.equal(storage.data.get(ACTIVE_SLOT_KEY), '1');
    assert.equal(env.getHash(), '');

    const reloaded = new GridStore({ storage });
    assert.equal(tryLoadSharedUrl(reloaded), false);
    assert.equal(reloaded.getSlot(), 1);
    assert.equal(reloaded.load(), true);
    assert.equal(reloaded.has(1, 0, 1), true);
    ui.dispose();
  });
});

test('explicit save to unused/empty slot succeeds; saving to populated/corrupt slot requires confirmation', () => {
  const saved0 = JSON.stringify({ version: 2, entries: [['0,0,0', { colorId: 0, mode: 'auto', propType: null, rot: 0 }]] });
  const corrupt2 = '{broken-json';

  // Case A: Save to unused slot 1 (missing)
  const storageA = createMemoryStorage({ [SLOT_KEYS[0]]: saved0, [SLOT_KEYS[2]]: corrupt2, [ACTIVE_SLOT_KEY]: '0' });
  const envA = createFakeEnv({ hash: encodeShare('0,0,0,1,a;1,0,0,2,w') });
  withFakeGlobals(envA, () => {
    const store = new GridStore({ storage: storageA });
    assert.equal(tryLoadSharedUrl(store), true);
    const ui = new SharePreviewUI({ store });
    store.setCell(2, 0, 0, { colorId: 3, mode: 'auto' });

    envA.elements.get('btn-preview-save').click();
    assert.match(envA.elements.get('preview-slot-0').textContent, /1 khối/);
    assert.match(envA.elements.get('preview-slot-1').textContent, /chưa dùng/);
    assert.match(envA.elements.get('preview-slot-2').textContent, /lỗi cũ/);

    envA.elements.get('preview-slot-1').click();
    assert.equal(store.isPreview(), false);
    assert.equal(store.getSlot(), 1);
    assert.equal(store.has(2, 0, 0), true);
    assert.equal(storageA.data.get(SLOT_KEYS[0]), saved0);
    assert.equal(storageA.data.get(ACTIVE_SLOT_KEY), '1');
    assert.equal(envA.getHash(), '');
    ui.dispose();
  });

  // Case B: Save to populated slot 0 requires confirmation; cancel leaves everything untouched
  const storageB = createMemoryStorage({ [SLOT_KEYS[0]]: saved0, [SLOT_KEYS[2]]: corrupt2, [ACTIVE_SLOT_KEY]: '0' });
  const envB = createFakeEnv({ hash: encodeShare('0,0,0,2,w;1,0,0,3,a') });
  withFakeGlobals(envB, () => {
    const store = new GridStore({ storage: storageB });
    assert.equal(tryLoadSharedUrl(store), true);
    const ui = new SharePreviewUI({ store });

    envB.elements.get('btn-preview-save').click();
    envB.elements.get('preview-slot-0').click();
    assert.equal(store.isPreview(), true);
    assert.equal(envB.elements.get('preview-confirm-row').classList.contains('hidden'), false);
    assert.match(envB.elements.get('preview-confirm-text').textContent, /1 khối/);
    assert.equal(storageB.writes.length, 0);

    // Cancel
    envB.elements.get('btn-preview-cancel').click();
    assert.equal(envB.elements.get('preview-confirm-row').classList.contains('hidden'), true);
    assert.equal(store.isPreview(), true);
    assert.equal(storageB.data.get(SLOT_KEYS[0]), saved0);

    // Attempt corrupt slot 2 -> requires confirmation too
    envB.elements.get('preview-slot-2').click();
    assert.equal(store.isPreview(), true);
    assert.match(envB.elements.get('preview-confirm-text').textContent, /lỗi cũ/);
    assert.equal(storageB.writes.length, 0);

    // Confirm overwrite on slot 2
    envB.elements.get('btn-preview-confirm').click();
    assert.equal(store.isPreview(), false);
    assert.equal(store.getSlot(), 2);
    assert.equal(storageB.data.get(SLOT_KEYS[0]), saved0);
    assert.equal(storageB.data.get(ACTIVE_SLOT_KEY), '2');
    assert.equal(envB.getHash(), '');

    const reload = new GridStore({ storage: storageB });
    assert.equal(reload.getSlot(), 2);
    assert.equal(reload.load(), true);
    assert.equal(reload.size, 2);
    ui.dispose();
  });
});

test('invalid share hashes, hash-clear fallbacks, invalid slots, and storage errors fail safely', () => {
  const saved = JSON.stringify({ version: 2, entries: [['0,0,0', { colorId: 0, mode: 'auto', propType: null, rot: 0 }]] });
  const storage = createMemoryStorage({ [SLOT_KEYS[1]]: saved, [ACTIVE_SLOT_KEY]: '1' });
  const store = new GridStore({ storage });

  // Invalid share hashes do NOT enter preview
  for (const badHash of ['#other=1', '#citadel=', '#citadel=!!!invalid!!!', encodeShare(''), encodeShare(',,,0,a'), encodeShare('999,0,999,0,a')]) {
    assert.equal(tryLoadSharedUrl(store, { hash: badHash }), false, `bad hash should fail: ${badHash}`);
    assert.equal(store.isPreview(), false);
  }
  assert.equal(store.load(), true);
  assert.equal(store.has(0, 0, 0), true);

  // clearSharedUrlHash ignores non-#citadel hashes and falls back when replaceState throws
  const otherEnv = createFakeEnv({ hash: '#section' });
  assert.equal(clearSharedUrlHash(otherEnv.win), false);
  assert.equal(otherEnv.getHash(), '#section');

  const fallbackEnv = createFakeEnv({ hash: '#citadel=abc', replaceStateError: true });
  assert.equal(clearSharedUrlHash(fallbackEnv.win), true);
  assert.equal(fallbackEnv.getHash(), '');

  const failAllEnv = createFakeEnv({ hash: '#citadel=abc', replaceStateError: true, hashSetterError: true });
  assert.equal(clearSharedUrlHash(failAllEnv.win), false);

  // Storage write failure during commitPreviewToSlot keeps preview active and does NOT clear hash
  const failSetStorage = createMemoryStorage({ [SLOT_KEYS[0]]: saved }, { failSet: () => true });
  const failEnv = createFakeEnv({ hash: encodeShare('1,0,1,2,w') });
  withFakeGlobals(failEnv, () => {
    const s = new GridStore({ storage: failSetStorage });
    assert.equal(tryLoadSharedUrl(s), true);
    const ui = new SharePreviewUI({ store: s });
    assert.equal(s.switchSlot(99), false);
    assert.equal(s.isPreview(), true, 'invalid switchSlot must not exit preview');
    assert.equal(s.inspectSlot(-1).valid, false);
    assert.equal(s.commitPreviewToSlot(1, { allowOverwrite: false }).reason, 'storage_error');
    assert.equal(s.isPreview(), true);
    assert.equal(s.has(1, 0, 1), true);
    assert.equal(failEnv.getHash(), encodeShare('1,0,1,2,w'));
    ui.dispose();
  });

  // Null storage during commitPreviewToSlot
  const nullStore = new GridStore({ storage: null });
  assert.equal(nullStore.enterPreview([[keyOf(0, 0, 0), { colorId: 0, mode: 'auto' }]]), true);
  assert.equal(nullStore.commitPreviewToSlot(0).reason, 'storage_error');
  assert.equal(nullStore.isPreview(), true);
});
