import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GridStore,
  STORAGE_KEY,
  SLOT_KEYS,
  ACTIVE_SLOT_KEY,
  keyOf,
  parseKey
} from '../src/world/GridStore.js';

function createMemoryStorage(initial = {}, { failGet = null, failSet = null } = {}) {
  const data = new Map(Object.entries(initial));
  const writes = [];
  return {
    data,
    writes,
    getItem(key) {
      if (failGet && failGet(key)) throw new Error(`getItem failed for ${key}`);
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
    removeItem(key) {
      data.delete(key);
    }
  };
}

function withMockedGlobalLocalStorage(fakeStorage, fn) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    enumerable: true,
    value: fakeStorage
  });
  try {
    return fn();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
}

function withThrowingLocalStorageGetter(fn) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    enumerable: true,
    get() {
      throw new Error('SecurityError: localStorage denied');
    }
  });
  try {
    return fn();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
}

test('parseKey strictly rejects malformed and blank-segment keys', () => {
  assert.deepEqual(parseKey('1,2,-3'), { x: 1, y: 2, z: -3 });
  assert.deepEqual(parseKey(' 0 , 1 , 2 '), { x: 0, y: 1, z: 2 });
  for (const bad of ['', ',,', '0,,0', '1,2', '1,2,3,4', null, undefined, 123, ' , , ']) {
    const parsed = parseKey(bad);
    assert.ok(Number.isNaN(parsed.x) && Number.isNaN(parsed.y) && Number.isNaN(parsed.z), `expected NaN for ${String(bad)}`);
  }
});

test('valid empty save via deleteCell, clear, and undo is preserved on reload', () => {
  for (const action of ['deleteCell', 'clear', 'undo']) {
    const storage = createMemoryStorage();
    const s1 = new GridStore({ storage });
    s1.setCell(0, 0, 0, { colorId: 1, mode: 'auto' });
    assert.equal(s1.size, 1);

    if (action === 'deleteCell') assert.equal(s1.deleteCell(0, 0, 0), true);
    if (action === 'clear') assert.equal(s1.clear(), true);
    if (action === 'undo') assert.equal(s1.undo(), true);

    assert.equal(s1.size, 0);
    assert.equal(storage.data.get(STORAGE_KEY), JSON.stringify({ version: 2, entries: [] }));

    const s2 = new GridStore({ storage });
    assert.equal(s2.load(), true, `reload after ${action} should treat empty save as valid`);
    assert.equal(s2.lastLoadStatus, 'empty');
    assert.equal(s2.size, 0);
  }
});

test('missing storage key is distinguished from valid empty save', () => {
  const storage = createMemoryStorage();
  const store = new GridStore({ storage });
  assert.equal(store.load(), false);
  assert.equal(store.lastLoadStatus, 'missing');
  assert.equal(store.size, 0);
  assert.equal(storage.data.size, 0, 'constructor and missing load must not write storage');
});

test('corrupt saves return false, set status corrupt, and do not mutate existing cells', () => {
  const corruptPayloads = [
    '{not-json',
    '',
    '   ',
    'null',
    '[]',
    '{}',
    JSON.stringify({ entries: [] }),
    JSON.stringify({ version: 1, entries: [] }),
    JSON.stringify({ version: 99, entries: [] }),
    JSON.stringify({ version: '2', entries: [] }),
    JSON.stringify({ version: 2, entries: 'not-an-array' }),
    JSON.stringify({ version: 2, entries: ['bad-item'] }),
    JSON.stringify({ version: 2, entries: [['0,0,0', 'not-an-object']] }),
    JSON.stringify({ version: 2, entries: [['0,0,0', [1, 2, 3]]] }),
    JSON.stringify({ version: 2, entries: [[',,', { colorId: 0, mode: 'auto' }]] }),
    JSON.stringify({ version: 2, entries: [['999,0,999', { colorId: 0, mode: 'auto' }]] }),
    JSON.stringify({ version: 2, entries: [['0,-1,0', { colorId: 0, mode: 'auto' }]] }),
    JSON.stringify({ version: 2, entries: [['0,99,0', { colorId: 0, mode: 'auto' }]] })
  ];

  for (const payload of corruptPayloads) {
    const storage = createMemoryStorage({ [STORAGE_KEY]: payload });
    const store = new GridStore({ storage });
    store.setCell(1, 0, 1, { colorId: 2, mode: 'wall' }, { persist: false });
    const loaded = store.load();
    assert.equal(loaded, false, `payload should fail load: ${payload}`);
    assert.equal(store.lastLoadStatus, 'corrupt', `payload should be corrupt: ${payload}`);
    assert.equal(store.size, 1, 'existing in-memory cells must stay untouched on corrupt load');
    assert.equal(store.has(1, 0, 1), true);
  }
});

test('partial corruption recovers valid entries without crashing', () => {
  const payload = JSON.stringify({
    version: 2,
    entries: [
      'garbage',
      null,
      [',,', { colorId: 0, mode: 'auto' }],
      ['999,0,999', { colorId: 0, mode: 'auto' }],
      ['0,0,0', 'bad-raw'],
      ['0,0,0', { colorId: 3, mode: 'wall' }],
      ['1,0,0', { colorId: 1, mode: 'auto' }]
    ]
  });
  const storage = createMemoryStorage({ [STORAGE_KEY]: payload });
  const store = new GridStore({ storage });
  assert.equal(store.load(), true);
  assert.equal(store.lastLoadStatus, 'loaded');
  assert.equal(store.size, 2);
  assert.deepEqual(store.get(0, 0, 0), { colorId: 3, mode: 'wall', propType: null, rot: 0 });
  assert.deepEqual(store.get(1, 0, 0), { colorId: 1, mode: 'auto', propType: null, rot: 0 });
});

test('loadEntries ignores non-iterable input safely', () => {
  const store = new GridStore({ storage: createMemoryStorage() });
  store.loadEntries(null, { persist: false });
  assert.equal(store.size, 0);
  store.loadEntries('not-entries', { persist: false });
  assert.equal(store.size, 0);
  store.loadEntries([null, 42, [',,', {}], [keyOf(0, 0, 0), { colorId: 2 }]], { persist: false });
  assert.equal(store.size, 1);
  assert.equal(store.get(0, 0, 0).colorId, 2);
});

test('legacy v2 single-island and multi-slot saves remain compatible without overwriting user data', () => {
  const legacySlot0 = JSON.stringify({
    version: 2,
    entries: [
      ['0,0,0', { colorId: -1, mode: 'prop', propType: 'tree', rot: 1.5 }],
      ['1,0,0', { colorId: 7, mode: 'modular' }],
      ['-1,0,0', {}],
      ['2,0,0', null]
    ]
  });
  const legacySlot1 = JSON.stringify({ version: 2, entries: [['0,1,0', { colorId: 2, mode: 'wall' }]] });
  const legacySlot2 = JSON.stringify({ version: 2, entries: [] });

  const storage = createMemoryStorage({
    [SLOT_KEYS[0]]: legacySlot0,
    [SLOT_KEYS[1]]: legacySlot1,
    [SLOT_KEYS[2]]: legacySlot2
  });

  const store = new GridStore({ storage });
  assert.equal(store.getSlot(), 0, 'legacy save without ACTIVE_SLOT_KEY defaults to slot 0');
  assert.equal(store.load(), true);
  assert.equal(store.lastLoadStatus, 'loaded');
  assert.equal(store.size, 4);
  assert.deepEqual(store.get(0, 0, 0), { colorId: 4, mode: 'prop', propType: 'tree', rot: 1.5 });
  assert.deepEqual(store.get(1, 0, 0), { colorId: 2, mode: 'modular', propType: null, rot: 0 });
  assert.deepEqual(store.get(-1, 0, 0), { colorId: 0, mode: 'auto', propType: null, rot: 0 });
  assert.deepEqual(store.get(2, 0, 0), { colorId: 0, mode: 'auto', propType: null, rot: 0 });
  assert.equal(storage.writes.length, 0, 'loading legacy saves must not rewrite storage');
  assert.equal(storage.data.get(SLOT_KEYS[0]), legacySlot0);
  assert.equal(storage.data.get(SLOT_KEYS[1]), legacySlot1);
  assert.equal(storage.data.get(SLOT_KEYS[2]), legacySlot2);

  assert.equal(store.switchSlot(1), true);
  assert.equal(store.lastLoadStatus, 'loaded');
  assert.equal(store.size, 1);
  assert.equal(store.has(0, 1, 0), true);

  assert.equal(store.switchSlot(2), true);
  assert.equal(store.lastLoadStatus, 'empty');
  assert.equal(store.size, 0);
});

test('multi-island slots preserve data independently and restore active island on reload', () => {
  const storage = createMemoryStorage();
  const s1 = new GridStore({ storage });
  s1.setCell(0, 0, 0, { colorId: 0, mode: 'auto' });

  assert.equal(s1.switchSlot(1), false);
  assert.equal(s1.lastLoadStatus, 'missing');
  assert.equal(s1.size, 0);
  s1.setCell(1, 0, 0, { colorId: 1, mode: 'wall' });

  assert.equal(s1.switchSlot(2), false);
  s1.setCell(2, 0, 0, { colorId: 2, mode: 'auto' });

  // Reload while on Island 3
  const r3 = new GridStore({ storage });
  assert.equal(r3.getSlot(), 2);
  assert.equal(r3.load(), true);
  assert.equal(r3.size, 1);
  assert.equal(r3.has(2, 0, 0), true);

  // Switch to Island 2, empty it, switch to Island 1, reload, then check Island 2 stays empty
  assert.equal(r3.switchSlot(1), true);
  assert.equal(r3.has(1, 0, 0), true);
  r3.deleteCell(1, 0, 0);
  assert.equal(r3.size, 0);

  assert.equal(r3.switchSlot(0), true);
  assert.equal(r3.has(0, 0, 0), true);

  const r1 = new GridStore({ storage });
  assert.equal(r1.getSlot(), 0);
  assert.equal(r1.load(), true);
  assert.equal(r1.has(0, 0, 0), true);

  assert.equal(r1.switchSlot(1), true);
  assert.equal(r1.lastLoadStatus, 'empty');
  assert.equal(r1.size, 0);

  const r2 = new GridStore({ storage });
  assert.equal(r2.getSlot(), 1);
  assert.equal(r2.load(), true);
  assert.equal(r2.lastLoadStatus, 'empty');
  assert.equal(r2.size, 0);
});

test('switching from populated slot to missing or corrupt slot clears memory without clobbering target', () => {
  for (const targetSetup of [
    { name: 'missing', initial: {} },
    { name: 'corrupt', initial: { [SLOT_KEYS[1]]: '{broken' } }
  ]) {
    const storage = createMemoryStorage(targetSetup.initial);
    const store = new GridStore({ storage });
    store.setCell(0, 0, 0, { colorId: 0, mode: 'auto' });

    const emittedDirty = [];
    store.onChange((dirty) => emittedDirty.push(new Set(dirty)));

    const loaded = store.switchSlot(1);
    assert.equal(loaded, false, targetSetup.name);
    assert.equal(store.size, 0, `${targetSetup.name}: previous island cells must not leak`);
    assert.ok(emittedDirty.some((set) => set.has('0,0,0')), `${targetSetup.name}: listeners must receive dirty keys`);
    assert.equal(store.lastLoadStatus, targetSetup.name);
    assert.equal(storage.data.get(SLOT_KEYS[1]), targetSetup.initial[SLOT_KEYS[1]], `${targetSetup.name}: must not overwrite target storage`);
    assert.ok(storage.data.has(SLOT_KEYS[0]), `${targetSetup.name}: previous island save must stay intact`);
  }
});

test('switching away from unloaded store or persist:false preview does not overwrite previous slot', () => {
  const savedSlot0 = JSON.stringify({ version: 2, entries: [['0,0,0', { colorId: 0, mode: 'auto' }]] });
  const savedSlot1 = JSON.stringify({ version: 2, entries: [['2,0,0', { colorId: 2, mode: 'wall' }]] });

  // Unloaded store
  const unloadedStorage = createMemoryStorage({
    [SLOT_KEYS[0]]: savedSlot0,
    [SLOT_KEYS[1]]: savedSlot1
  });
  const unloadedStore = new GridStore({ storage: unloadedStorage });
  assert.equal(unloadedStore.switchSlot(1), true);
  assert.equal(unloadedStorage.data.get(SLOT_KEYS[0]), savedSlot0);
  assert.equal(unloadedStore.has(2, 0, 0), true);

  // Shared URL style preview (`persist: false`)
  const previewStorage = createMemoryStorage({
    [SLOT_KEYS[0]]: savedSlot0,
    [SLOT_KEYS[1]]: savedSlot1
  });
  const previewStore = new GridStore({ storage: previewStorage });
  previewStore.loadEntries([[keyOf(3, 0, 3), { colorId: 4, mode: 'auto' }]], { recordUndo: false, persist: false });
  assert.equal(previewStore.size, 1);
  assert.equal(previewStore.switchSlot(1), true);
  assert.equal(previewStorage.data.get(SLOT_KEYS[0]), savedSlot0, 'preview must not overwrite saved Island 1');
  assert.equal(previewStore.has(2, 0, 0), true);
});

test('invalid switchSlot inputs and corrupt ACTIVE_SLOT_KEY are handled safely', () => {
  const storage = createMemoryStorage({
    [SLOT_KEYS[0]]: JSON.stringify({ version: 2, entries: [['0,0,0', { colorId: 0, mode: 'auto' }]] })
  });
  const store = new GridStore({ storage });
  assert.equal(store.load(), true);

  for (const badSlot of [-1, 3, 99, NaN, 1.5, '1', null, undefined]) {
    assert.equal(store.switchSlot(badSlot), false, `expected false for ${String(badSlot)}`);
    assert.equal(store.getSlot(), 0);
    assert.equal(store.size, 1);
  }

  for (const badActive of ['99', '-1', 'abc', '', '1.5', '{}', ' 2x']) {
    const s = createMemoryStorage({
      [ACTIVE_SLOT_KEY]: badActive,
      [SLOT_KEYS[0]]: JSON.stringify({ version: 2, entries: [['0,0,0', { colorId: 0, mode: 'auto' }]] })
    });
    const inst = new GridStore({ storage: s });
    assert.equal(inst.getSlot(), 0, `expected fallback to 0 for ACTIVE_SLOT_KEY=${JSON.stringify(badActive)}`);
    assert.equal(inst.load(), true);
    assert.equal(inst.has(0, 0, 0), true);
  }
});

test('explicit storageKey constructor argument is respected', () => {
  const storage = createMemoryStorage({
    [ACTIVE_SLOT_KEY]: '1',
    [SLOT_KEYS[2]]: JSON.stringify({ version: 2, entries: [['2,1,0', { colorId: 3, mode: 'auto' }]] }),
    custom_key: JSON.stringify({ version: 2, entries: [['0,2,0', { colorId: 1, mode: 'wall' }]] })
  });

  const slot2Store = new GridStore(SLOT_KEYS[2], { storage });
  assert.equal(slot2Store.storageKey, SLOT_KEYS[2]);
  assert.equal(slot2Store.getSlot(), 2);
  assert.equal(slot2Store.load(), true);
  assert.equal(slot2Store.has(2, 1, 0), true);
  slot2Store.setCell(2, 2, 0, { colorId: 3, mode: 'auto' });
  assert.equal(storage.data.get(ACTIVE_SLOT_KEY), '1', 'custom storageKey save must not alter ACTIVE_SLOT_KEY');

  const customStore = new GridStore('custom_key', { storage });
  assert.equal(customStore.storageKey, 'custom_key');
  assert.equal(customStore.load(), true);
  assert.equal(customStore.has(0, 2, 0), true);
});

test('unavailable or throwing storage fails gracefully without losing in-memory state', () => {
  // Explicit null storage
  const noStorage = new GridStore({ storage: null });
  assert.equal(noStorage.setCell(0, 0, 0, { colorId: 1 }), true);
  assert.equal(noStorage.size, 1);
  assert.equal(noStorage.save(), false);
  assert.equal(noStorage.load(), false);
  assert.equal(noStorage.lastLoadStatus, 'error');
  assert.equal(noStorage.size, 1);

  // Throwing getItem
  const getFailStorage = createMemoryStorage({}, { failGet: () => true });
  const getFailStore = new GridStore({ storage: getFailStorage });
  assert.equal(getFailStore.getSlot(), 0);
  assert.equal(getFailStore.load(), false);
  assert.equal(getFailStore.lastLoadStatus, 'error');

  // Throwing setItem (QuotaExceededError)
  const setFailStorage = createMemoryStorage({}, { failSet: () => true });
  const setFailStore = new GridStore({ storage: setFailStorage });
  assert.equal(setFailStore.setCell(0, 0, 0, { colorId: 0 }), true);
  assert.equal(setFailStore.save(), false);
  assert.equal(setFailStore.size, 1);

  // Throwing globalThis.localStorage getter
  withThrowingLocalStorageGetter(() => {
    const store = new GridStore();
    assert.equal(store.getSlot(), 0);
    assert.equal(store.save(), false);
    assert.equal(store.load(), false);
    assert.equal(store.lastLoadStatus, 'error');
  });
});

test('default new GridStore() path matches main.js initialization with globalThis.localStorage', () => {
  const fake = createMemoryStorage();
  withMockedGlobalLocalStorage(fake, () => {
    const s1 = new GridStore();
    assert.equal(s1.getSlot(), 0);
    assert.equal(s1.load(), false);
    assert.equal(s1.switchSlot(2), false);
    s1.setCell(0, 0, 0, { colorId: 4, mode: 'wall' });

    const s2 = new GridStore();
    assert.equal(s2.getSlot(), 2);
    assert.equal(s2.load(), true);
    assert.equal(s2.lastLoadStatus, 'loaded');
    assert.deepEqual(s2.get(0, 0, 0), { colorId: 4, mode: 'wall', propType: null, rot: 0 });
  });
});

test('end-to-end lifecycle matching ensureStarterCitadel and HudUI slot switching', () => {
  const starterEntries = [
    [keyOf(0, 0, 0), { colorId: 0, mode: 'auto', propType: null, rot: 0 }],
    [keyOf(1, 0, 0), { colorId: 0, mode: 'wall', propType: null, rot: 0 }]
  ];
  const storage = createMemoryStorage();
  const ensureStarter = (store) => {
    if (!store.load()) store.loadEntries(starterEntries, { recordUndo: false, persist: true });
  };
  const uiSwitchSlot = (store, idx) => {
    if (store.getSlot() === idx) return;
    if (!store.switchSlot(idx)) store.loadEntries(starterEntries, { recordUndo: false, persist: true });
  };

  // Fresh boot loads starter, delete all, reload stays empty
  const boot1 = new GridStore({ storage });
  ensureStarter(boot1);
  assert.equal(boot1.size, 2);
  boot1.deleteCell(0, 0, 0);
  boot1.deleteCell(1, 0, 0);
  assert.equal(boot1.size, 0);

  const boot2 = new GridStore({ storage });
  ensureStarter(boot2);
  assert.equal(boot2.lastLoadStatus, 'empty');
  assert.equal(boot2.size, 0);

  // Switch to Island 2 -> starter -> build custom cell -> reload stays on Island 2
  uiSwitchSlot(boot2, 1);
  assert.equal(boot2.size, 2);
  boot2.setCell(2, 0, 2, { colorId: 3, mode: 'auto' });

  const boot3 = new GridStore({ storage });
  ensureStarter(boot3);
  assert.equal(boot3.getSlot(), 1);
  assert.equal(boot3.size, 3);
  assert.equal(boot3.has(2, 0, 2), true);

  // Switch back to Island 1 -> stays empty; back to Island 2 -> keeps custom cell
  uiSwitchSlot(boot3, 0);
  assert.equal(boot3.lastLoadStatus, 'empty');
  assert.equal(boot3.size, 0);

  uiSwitchSlot(boot3, 1);
  assert.equal(boot3.lastLoadStatus, 'loaded');
  assert.equal(boot3.size, 3);
  assert.equal(boot3.has(2, 0, 2), true);
});
