import './style.css';
import { MAX_HEIGHT, gridToWorld, isBuildableCell } from './core/constants.js';
import { QualityManager } from './core/QualityManager.js';
import { Engine } from './core/Engine.js';
import { Environment, getTerrainHeight } from './world/Environment.js';
import { InputController } from './core/InputController.js';
import { AssetManager, CozySoundEngine } from './assets/AssetBundle.js';
import { MaterialLibrary } from './textures/MaterialLibrary.js';
import { GridStore } from './world/GridStore.js';
import { CitadelMesher } from './mesher/CitadelMesher.js';
import { AutoDecorations } from './world/AutoDecorations.js';
import { JuiceSystem } from './fx/JuiceSystem.js';
import { HudUI } from './io/HudUI.js';
import { GlbStudio } from './io/GlbStudio.js';
import { PhotoAndShare, tryLoadSharedUrl, clearSharedUrlHash } from './io/PhotoAndShare.js';
import { SharePreviewUI } from './io/SharePreviewUI.js';

function cardinalNormal(n) {
  const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
  if (ay >= ax && ay >= az) return { dx: 0, dy: n.y >= 0 ? 1 : -1, dz: 0 };
  if (ax >= ay && ax >= az) return { dx: n.x >= 0 ? 1 : -1, dy: 0, dz: 0 };
  return { dx: 0, dy: 0, dz: n.z >= 0 ? 1 : -1 };
}

function setLoadingProgress(pct, statusText) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const fillEl = document.getElementById('loading-bar-fill');
  const pctEl = document.getElementById('loading-pct');
  const statusEl = document.getElementById('loading-status');
  if (fillEl) fillEl.style.width = `${clamped}%`;
  if (pctEl) pctEl.textContent = `${clamped}%`;
  if (statusEl && statusText) statusEl.textContent = statusText;
}

function hideLoadingScreen() {
  const el = document.getElementById('loading-screen');
  if (!el) return;
  el.classList.add('fade-out');
  window.setTimeout(() => el.remove(), 480);
}

async function bootstrap() {
  const startTime = performance.now();
  setLoadingProgress(12, 'Đang khởi tạo đồ họa 3D...');

  const container = document.getElementById('canvas-container');
  const qualityManager = new QualityManager();
  const engine = new Engine({ container, qualityManager });
  const assets = new AssetManager(engine.renderer);
  const sound = new CozySoundEngine();

  // Mở khóa Web Audio & nạp trước sample .ogg ngay lần chạm/click đầu tiên (iOS / Android)
  window.addEventListener('pointerdown', () => {
    sound.unlockAndPreload();
  }, { once: true });

  await assets.loadAll(qualityManager.tier, (ratio) => {
    setLoadingProgress(15 + ratio * 57, 'Đang tải chất liệu & mô hình...');
  });

  setLoadingProgress(85, 'Đang dựng đảo thảo nguyên & thành trì...');

  const environment = new Environment(engine, assets);
  const materials = new MaterialLibrary(engine, qualityManager, assets);
  const juice = new JuiceSystem(engine);
  const store = new GridStore();
  const mesher = new CitadelMesher({ engine, store, materials, juice, getTerrainHeight, assets });
  const decorations = new AutoDecorations({ engine, store, materials, juice, getTerrainHeight, assets });

  store.onChange(() => environment.syncWithStore(store));

  let hud = null;
  let studio = null;
  let photoShare = null;

  function placeCell(gx, gy, gz) {
    if (gy < 0 || gy >= MAX_HEIGHT || !isBuildableCell(gx, gz) || store.has(gx, gy, gz)) return;
    const mode = hud.state.toolMode === 'wall' ? 'wall' : 'auto';
    const payload = { colorId: hud.state.colorId, mode, propType: null, rot: 0 };
    if (store.setCell(gx, gy, gz, payload)) {
      photoShare?.markUserInteracted();
      juice.spawnDustBurst(gridToWorld(gx, gy, gz), false);
      sound.playBuild(gy, 'stone');
    }
  }

  function removeCell(gx, gy, gz) {
    if (store.deleteCell(gx, gy, gz)) {
      photoShare?.markUserInteracted();
      juice.spawnDustBurst(gridToWorld(gx, gy, gz), true);
      sound.playDemolish();
    }
  }

  const input = new InputController(engine, {
    terrainMesh: environment.getTerrainMesh(),
    getBlockMeshes: () => mesher.getHitMeshes(),
    getDecorMeshes: () => mesher.getDecorPickMeshes(),
    isDemolishMode: () => hud?.state?.toolMode === 'demolish',
    getTerrainHeight,
    longPressRingEl: document.getElementById('longpress-ring'),
    longPressProgressEl: document.getElementById('longpress-progress'),
    onTap(hit) {
      if (hud.state.toolMode === 'demolish') {
        if (hit.type === 'block' && hit.userData) removeCell(hit.userData.gx, hit.userData.gy, hit.userData.gz);
        return;
      }
      if (hit.type === 'terrain') {
        placeCell(hit.gx, 0, hit.gz);
      } else if (hit.type === 'block' && hit.userData) {
        const { gx, gy, gz } = hit.userData;
        const { dx, dy, dz } = cardinalNormal(hit.normal);
        placeCell(gx + dx, gy + dy, gz + dz);
      }
    },
    onLongPress(hit) {
      if (hit?.type === 'block' && hit.userData) removeCell(hit.userData.gx, hit.userData.gy, hit.userData.gz);
    },
    onRightClick(hit) {
      if (hit?.type === 'block' && hit.userData) removeCell(hit.userData.gx, hit.userData.gy, hit.userData.gz);
    }
  });

  hud = new HudUI({
    engine, environment, qualityManager, materials, store, mesher, juice, sound,
    onExportGlb: () => studio?.exportCitadelGlb()
  });

  studio = new GlbStudio({
    mesher,
    onToast: (msg) => hud.showToast(msg)
  });

  const loadedFromShare = tryLoadSharedUrl(store);
  if (loadedFromShare) {
    mesher._animateChanges = true;
    hud.showToast('👁️ Đang xem bản chia sẻ (chưa lưu)!');
  } else {
    mesher.ensureStarterCitadel();
  }

  const sharePreview = new SharePreviewUI({
    store,
    mesher,
    sound,
    onToast: (msg) => hud.showToast(msg),
    onClearShareHash: () => clearSharedUrlHash()
  });

  photoShare = new PhotoAndShare({
    engine,
    store,
    sound,
    onToast: (msg) => hud.showToast(msg),
    onCloseSettings: () => hud.setSettingsOpen(false)
  });

  environment.syncWithStore(store);
  decorations.syncWithStore();
  engine.requestRender();

  setLoadingProgress(100, 'Sẵn sàng!');
  const elapsed = performance.now() - startTime;
  const minDelay = Math.max(0, 750 - elapsed);
  await new Promise((resolve) => window.setTimeout(resolve, minDelay));
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  hideLoadingScreen();

  window.__citadel = { engine, assets, environment, qualityManager, materials, store, mesher, decorations, juice, sound, hud, studio, photoShare, sharePreview, input };
}

bootstrap();
