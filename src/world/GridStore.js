import { MAX_HEIGHT, isBuildableCell } from '../core/constants.js';
import {
  STORAGE_KEY, SLOT_KEYS, ACTIVE_SLOT_KEY, SAVE_VERSION, keyOf, parseKey,
  parseSlotIndex, sanitizeEntry, extractValidEntries, parseSavePayload, collectWithNeighbors
} from './GridSaveCodec.js';

export { STORAGE_KEY, SLOT_KEYS, ACTIVE_SLOT_KEY, keyOf, parseKey };

const MAX_UNDO = 30;

/**
 * Pure data store for citadel grid cells with Undo history, safe versioned localStorage persistence,
 * and isolated share-preview mode that never overwrites real saves.
 */
export class GridStore {
  constructor(storageKey, options = {}) {
    if (storageKey && typeof storageKey === 'object') {
      options = storageKey;
      storageKey = options.storageKey;
    }
    this._storage = options.storage !== undefined ? options.storage : undefined;
    this._activeSlotKey = typeof options.activeSlotKey === 'string' ? options.activeSlotKey : ACTIVE_SLOT_KEY;
    this._customStorageKey = storageKey !== undefined;
    if (this._customStorageKey) {
      this.slotIndex = Math.max(0, SLOT_KEYS.indexOf(storageKey));
      this.storageKey = storageKey;
    } else {
      this.slotIndex = this._readSavedSlotIndex();
      this.storageKey = SLOT_KEYS[this.slotIndex];
    }
    this._cells = new Map();
    this._undoStack = [];
    this._listeners = new Set();
    this._previewListeners = new Set();
    this._hasState = false;
    this._preview = false;
    this.lastLoadStatus = 'idle';
  }

  _getStorage() {
    if (this._storage !== undefined) return this._storage;
    try {
      return typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
    } catch {
      return null;
    }
  }

  _readSavedSlotIndex() {
    const storage = this._getStorage();
    if (!storage) return 0;
    try {
      return parseSlotIndex(storage.getItem(this._activeSlotKey)) ?? 0;
    } catch {
      return 0;
    }
  }

  _saveActiveSlot(slotIndex) {
    const storage = this._getStorage();
    if (!storage) return false;
    try {
      storage.setItem(this._activeSlotKey, String(slotIndex));
      return true;
    } catch {
      return false;
    }
  }

  getSlot() { return this.slotIndex; }
  isPreview() { return this._preview; }
  get size() { return this._cells.size; }
  has(x, y, z) { return this._cells.has(keyOf(x, y, z)); }
  get(x, y, z) { return this._cells.get(keyOf(x, y, z)) || null; }
  getByKey(key) { return this._cells.get(key) || null; }
  entries() { return this._cells.entries(); }
  keys() { return this._cells.keys(); }
  canUndo() { return this._undoStack.length > 0; }
  onChange(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
  onPreviewChange(fn) { this._previewListeners.add(fn); return () => this._previewListeners.delete(fn); }
  _emit(dirtyKeys) { this._listeners.forEach((fn) => fn(dirtyKeys, this)); }
  _emitPreviewChange() { this._previewListeners.forEach((fn) => fn(this._preview, this)); }

  enterPreview(entries) {
    const valid = extractValidEntries(entries);
    if (valid.length === 0) return false;
    this._preview = true;
    this._hasState = false;
    this._undoStack = [];
    this.loadEntries(valid, { recordUndo: false, persist: false });
    this._emitPreviewChange();
    return true;
  }

  exitPreview() {
    if (!this._preview) return false;
    return this.switchSlot(this.slotIndex);
  }

  inspectSlot(slotIndex) {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= SLOT_KEYS.length) {
      return { valid: false, slotIndex, status: 'invalid', count: 0, hasExistingData: false };
    }
    const storage = this._getStorage();
    if (!storage) return { valid: true, slotIndex, status: 'error', count: 0, hasExistingData: false };
    let raw;
    try { raw = storage.getItem(SLOT_KEYS[slotIndex]); } catch {
      return { valid: true, slotIndex, status: 'error', count: 0, hasExistingData: false };
    }
    const parsed = parseSavePayload(raw);
    return { valid: true, slotIndex, status: parsed.status, count: parsed.entries.length, hasExistingData: parsed.status === 'loaded' || parsed.status === 'corrupt' };
  }

  commitPreviewToSlot(slotIndex, { allowOverwrite = false } = {}) {
    if (!this._preview) return { ok: false, reason: 'not_preview' };
    const info = this.inspectSlot(slotIndex);
    if (!info.valid) return { ok: false, reason: 'invalid_slot' };
    if (info.status === 'error') return { ok: false, reason: 'storage_error' };
    if (info.hasExistingData && !allowOverwrite) {
      return { ok: false, reason: 'overwrite_required', slotIndex, existingStatus: info.status, existingCount: info.count };
    }
    const storage = this._getStorage();
    if (!storage) return { ok: false, reason: 'storage_error' };
    try {
      storage.setItem(SLOT_KEYS[slotIndex], JSON.stringify({ version: SAVE_VERSION, entries: this._snapshot() }));
    } catch {
      return { ok: false, reason: 'storage_error' };
    }
    this._preview = false;
    this.slotIndex = slotIndex;
    this.storageKey = SLOT_KEYS[slotIndex];
    this._customStorageKey = false;
    this._hasState = true;
    this.lastLoadStatus = this._cells.size === 0 ? 'empty' : 'loaded';
    this._saveActiveSlot(slotIndex);
    this._emitPreviewChange();
    return { ok: true, slotIndex, count: this._cells.size };
  }

  switchSlot(slotIndex) {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= SLOT_KEYS.length) return false;
    const wasPreview = this._preview;
    const prevSlot = this.slotIndex;
    if (!wasPreview && slotIndex === prevSlot) return true;
    if (!wasPreview && this._hasState) this.save({ saveActiveSlot: false });
    this._preview = false;
    this.slotIndex = slotIndex;
    this.storageKey = SLOT_KEYS[slotIndex];
    this._customStorageKey = false;
    this._undoStack = [];
    this._hasState = false;
    if (slotIndex !== prevSlot) this._saveActiveSlot(slotIndex);
    const loaded = this.load();
    if (!loaded && this._cells.size > 0) {
      this.loadEntries([], { recordUndo: false, persist: false });
      this._hasState = false;
    }
    if (wasPreview) this._emitPreviewChange();
    return loaded;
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

  _snapshot() {
    const list = [];
    this._cells.forEach((val, key) => list.push([key, { ...val }]));
    return list;
  }

  _pushUndo() {
    this._undoStack.push(this._snapshot());
    if (this._undoStack.length > MAX_UNDO) this._undoStack.shift();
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
    for (const [key, entry] of extractValidEntries(entries)) {
      this._cells.set(key, entry);
      affected.add(key);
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

  save({ saveActiveSlot = true } = {}) {
    if (this._preview) return false;
    this._hasState = true;
    const storage = this._getStorage();
    if (!storage) return false;
    try {
      storage.setItem(this.storageKey, JSON.stringify({ version: SAVE_VERSION, entries: this._snapshot() }));
    } catch {
      return false;
    }
    if (saveActiveSlot && !this._customStorageKey) this._saveActiveSlot(this.slotIndex);
    return true;
  }

  load() {
    const storage = this._getStorage();
    if (!storage) { this.lastLoadStatus = 'error'; return false; }
    let raw;
    try { raw = storage.getItem(this.storageKey); } catch { this.lastLoadStatus = 'error'; return false; }
    const parsed = parseSavePayload(raw);
    if (parsed.status === 'missing' || parsed.status === 'corrupt') {
      this.lastLoadStatus = parsed.status;
      return false;
    }
    this.loadEntries(parsed.entries, { recordUndo: false, persist: false });
    this._hasState = true;
    this.lastLoadStatus = parsed.status;
    return true;
  }
}
