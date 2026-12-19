import { MAX_HEIGHT, PALETTES, isBuildableCell } from '../core/constants.js';

export const STORAGE_KEY = 'citadel_v2_save';
export const SLOT_KEYS = [STORAGE_KEY, 'citadel_v2_save_slot1', 'citadel_v2_save_slot2'];
export const ACTIVE_SLOT_KEY = 'citadel_v2_active_slot';
export const SAVE_VERSION = 2;

export function keyOf(x, y, z) { return `${x},${y},${z}`; }

export function parseKey(key) {
  if (typeof key !== 'string') return { x: NaN, y: NaN, z: NaN };
  const parts = key.split(',');
  if (parts.length !== 3 || parts.some((p) => p.trim() === '')) return { x: NaN, y: NaN, z: NaN };
  return { x: Number(parts[0]), y: Number(parts[1]), z: Number(parts[2]) };
}

export function parseSlotIndex(raw) {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 0 && raw < SLOT_KEYS.length ? raw : null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const idx = Number(trimmed);
  return Number.isInteger(idx) && idx >= 0 && idx < SLOT_KEYS.length ? idx : null;
}

export function sanitizeEntry(raw) {
  const colorCount = PALETTES.length;
  const colorId = Number.isInteger(raw?.colorId) ? ((raw.colorId % colorCount) + colorCount) % colorCount : 0;
  const mode = raw?.mode === 'wall' || raw?.mode === 'modular' || raw?.mode === 'prop' ? raw.mode : 'auto';
  const propType = typeof raw?.propType === 'string' ? raw.propType : null;
  const rot = Number.isFinite(raw?.rot) ? raw.rot : 0;
  return { colorId, mode, propType, rot };
}

export function extractValidEntries(entries) {
  if (!entries || typeof entries === 'string' || typeof entries[Symbol.iterator] !== 'function') return [];
  const valid = [];
  for (const item of entries) {
    if (!Array.isArray(item) || item.length < 1) continue;
    const [key, raw] = item;
    if (typeof key !== 'string') continue;
    const { x, y, z } = parseKey(key);
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) continue;
    if (y < 0 || y >= MAX_HEIGHT || !isBuildableCell(x, z)) continue;
    if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) continue;
    valid.push([keyOf(x, y, z), sanitizeEntry(raw)]);
  }
  return valid;
}

export function parseSavePayload(raw) {
  if (raw === null || raw === undefined) return { status: 'missing', entries: [] };
  if (typeof raw !== 'string' || raw.trim() === '') return { status: 'corrupt', entries: [] };
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return { status: 'corrupt', entries: [] }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.version !== SAVE_VERSION || !Array.isArray(parsed.entries)) {
    return { status: 'corrupt', entries: [] };
  }
  const valid = extractValidEntries(parsed.entries);
  if (parsed.entries.length > 0 && valid.length === 0) return { status: 'corrupt', entries: [] };
  return { status: valid.length === 0 ? 'empty' : 'loaded', entries: valid };
}

export function collectWithNeighbors(keys) {
  const dirty = new Set();
  keys.forEach((key) => {
    dirty.add(key);
    const { x, y, z } = parseKey(key);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) dirty.add(keyOf(x + dx, y, z + dz));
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
