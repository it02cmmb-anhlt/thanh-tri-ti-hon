export const CELL = 2.0;
export const LEVEL_H = 1.8;

export const GRID_MIN = -8;
export const GRID_MAX = 7;
export const MAX_HEIGHT = 9;

export const ISLAND_RADIUS = 17.6;
export const WATER_LEVEL = -0.62;

export const PALETTES = [
  { id: 0, name: 'Đá vôi kem', wall: '#efe2c6', trim: '#d7c5a3', roof: '#c85a3b' },
  { id: 1, name: 'Đỏ đất nung nhạt', wall: '#dfb09b', trim: '#c5927c', roof: '#4b715f' },
  { id: 2, name: 'Trắng vôi cổ', wall: '#f4f1ea', trim: '#d3d9e2', roof: '#3c5c7e' },
  { id: 3, name: 'Xanh rêu đá', wall: '#c0cbb2', trim: '#9fad91', roof: '#85583f' },
  { id: 4, name: 'Lam xám', wall: '#cad5e3', trim: '#a6b6ca', roof: '#2c4c75' }
];

export function cellCenterXZ(gx, gz) {
  return {
    wx: (gx + 0.5) * CELL,
    wz: (gz + 0.5) * CELL
  };
}

export function gridToWorld(gx, gy, gz) {
  return {
    x: (gx + 0.5) * CELL,
    y: gy * LEVEL_H,
    z: (gz + 0.5) * CELL
  };
}

export function worldToGridXZ(wx, wz) {
  return {
    gx: Math.floor(wx / CELL),
    gz: Math.floor(wz / CELL)
  };
}

export function isBuildableCell(gx, gz) {
  if (gx < GRID_MIN || gx > GRID_MAX || gz < GRID_MIN || gz > GRID_MAX) {
    return false;
  }
  const { wx, wz } = cellCenterXZ(gx, gz);
  return Math.hypot(wx, wz) <= ISLAND_RADIUS - 0.8;
}
