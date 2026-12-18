import { MAX_HEIGHT, PALETTES, isBuildableCell } from '../core/constants.js';

export const STORAGE_KEY = 'citadel_v2_save';
const SLOT_KEYS = [STORAGE_KEY, 'citadel_v2_save_slot1', 'citadel_v2_save_slot2'];
const SAVE_VERSION = 2;
const MAX_UNDO = 30;

export function keyOf(x, y, z) {
  return `${x},${y},${z}`;
}

export function parseKey(key) {
  const parts = key.split(',');
  return { x: Number(parts[0]), y: Number(parts[1]), z: Number(parts[2]) };
}

function sanitizeEntry(raw) {
  const colorCount = PALETTES.length;
  const colorId = Number.isInteger(raw?.colorId) ? ((raw.colorId % colorCount) + colorCount) % colorCount : 0;
  const mode = raw?.mode === 'wall' || raw?.mode === 'modular' || raw?.mode === 'prop' ? raw.mode : 'auto';
  const propType = typeof raw?.propType === 'string' ? raw.propType : null;
  const rot = Number.isFinite(raw?.rot) ? raw.rot : 0;
  return { colorId, mode, propType, rot };
}

function collectWithNeighbors(keys) {
  const dirty = new Set();
  keys.forEach((key) => {
    dirty.add(key);
    const { x, y, z } = parseKey(key);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        dirty.add(keyOf(x + dx, y, z + dz));
      }
    }
    dirty.add(keyOf(x, y + 1, z));
    dirty.add(keyOf(x, y - 1, z));
    // Also mark columns above/below in case a vertical support column needs updating
    for (let dy = 1; dy < MAX_HEIGHT; dy++) {
      if (y + dy < MAX_HEIGHT) dirty.add(keyOf(x, y + dy, z));
    }
  });
  return dirty;
}

/**
 * Pure data store for citadel grid cells with Undo history and safe versioned localStorage persistence.
 */
export class GridStore {
  constructor(storageKey = STORAGE_KEY) {
    this.slotIndex = Math.max(0, SLOT_KEYS.indexOf(storageKey));
    this.storageKey = storageKey;
    this._cells = new Map();
    this._undoStack = [];
    this._listeners = new Set();
  }

  getSlot() {
    return this.slotIndex;
  }

  switchSlot(slotIndex) {
    const nextIdx = Math.max(0, Math.min(SLOT_KEYS.length - 1, slotIndex));
    if (nextIdx === this.slotIndex) return true;
    this.save();
    this.slotIndex = nextIdx;
    this.storageKey = SLOT_KEYS[nextIdx];
    this._undoStack = [];
    return this.load();
  }

  get size() {
    return this._cells.size;
  }

  has(x, y, z) {
    return this._cells.has(keyOf(x, y, z));
  }

  get(x, y, z) {
    return this._cells.get(keyOf(x, y, z)) || null;
  }

  getByKey(key) {
    return this._cells.get(key) || null;
  }

  entries() {
    return this._cells.entries();
  }

  keys() {
    return this._cells.keys();
  }

  hasStructure(x, y, z) {
    const cell = this._cells.get(keyOf(x, y, z));
    return Boolean(cell && cell.mode !== 'prop');
  }

  hasRoofed(x, y, z) {
    const cell = this._cells.get(keyOf(x, y, z));
    return Boolean(cell && cell.mode !== 'prop' && cell.mode !== 'wall');
  }

  /**
   * Returns 6-directional structural adjacency flags (-Z is North/front per RULES.md).
   */
  getNeighbors(x, y, z) {
    return {
      hasN: this.hasStructure(x, y, z - 1),
      hasS: this.hasStructure(x, y, z + 1),
      hasE: this.hasStructure(x + 1, y, z),
      hasW: this.hasStructure(x - 1, y, z),
      hasTop: this.hasStructure(x, y + 1, z),
      hasBottom: this.hasStructure(x, y - 1, z)
    };
  }

  canUndo() {
    return this._undoStack.length > 0;
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(dirtyKeys) {
    this._listeners.forEach((fn) => fn(dirtyKeys, this));
  }

  _snapshot() {
    const list = [];
    this._cells.forEach((val, key) => list.push([key, { ...val }]));
    return list;
  }

  _pushUndo() {
    this._undoStack.push(this._snapshot());
    if (this._undoStack.length > MAX_UNDO) {
      this._undoStack.shift();
    }
  }

  setCell(x, y, z, data = {}, { recordUndo = true, persist = true } = {}) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) return false;
    if (y < 0 || y >= MAX_HEIGHT || !isBuildableCell(x, z)) return false;

    if (recordUndo) this._pushUndo();
    const key = keyOf(x, y, z);
    this._cells.set(key, sanitizeEntry(data));
    if (persist) this.save();
    this._emit(collectWithNeighbors([key]));
    return true;
  }

  deleteCell(x, y, z, { recordUndo = true, persist = true } = {}) {
    const key = keyOf(x, y, z);
    if (!this._cells.has(key)) return false;

    if (recordUndo) this._pushUndo();
    this._cells.delete(key);
    if (persist) this.save();
    this._emit(collectWithNeighbors([key]));
    return true;
  }

  loadEntries(entries, { recordUndo = false, persist = true } = {}) {
    const affected = new Set(this._cells.keys());
    if (recordUndo) this._pushUndo();

    this._cells.clear();
    for (const [key, raw] of entries) {
      if (typeof key !== 'string') continue;
      const { x, y, z } = parseKey(key);
      if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) continue;
      if (y < 0 || y >= MAX_HEIGHT || !isBuildableCell(x, z)) continue;
      this._cells.set(keyOf(x, y, z), sanitizeEntry(raw));
      affected.add(keyOf(x, y, z));
    }
    if (persist) this.save();
    this._emit(collectWithNeighbors(affected));
  }

  clear({ recordUndo = true, persist = true } = {}) {
    if (this._cells.size === 0) return false;
    const affected = new Set(this._cells.keys());
    if (recordUndo) this._pushUndo();
    this._cells.clear();
    if (persist) this.save();
    this._emit(collectWithNeighbors(affected));
    return true;
  }

  undo() {
    if (this._undoStack.length === 0) return false;
    const prev = this._undoStack.pop();
    const affected = new Set(this._cells.keys());
    this._cells.clear();
    for (const [key, val] of prev) {
      this._cells.set(key, { ...val });
      affected.add(key);
    }
    this.save();
    this._emit(collectWithNeighbors(affected));
    return true;
  }

  save() {
    try {
      if (typeof localStorage === 'undefined') return false;
      const payload = JSON.stringify({ version: SAVE_VERSION, entries: this._snapshot() });
      localStorage.setItem(this.storageKey, payload);
      return true;
    } catch {
      return false;
    }
  }

  load() {
    try {
      if (typeof localStorage === 'undefined') return false;
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== SAVE_VERSION || !Array.isArray(parsed.entries)) {
        return false;
      }
      this.loadEntries(parsed.entries, { recordUndo: false, persist: false });
      return this._cells.size > 0;
    } catch {
      return false;
    }
  }
}
