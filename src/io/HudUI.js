import { PALETTES } from '../core/constants.js';

/**
 * Minimal Zen HUD: keeps only the 5 pastel color swatches, top-right sound toggle, and Settings button visible,
 * supporting both Roofed House ('auto') and Rampart Wall ('wall') build modes inside Settings.
 */
export class HudUI {
  constructor({ engine, environment, qualityManager, materials, store, mesher, juice, sound, onExportGlb }) {
    this.engine = engine;
    this.environment = environment;
    this.qualityManager = qualityManager;
    this.materials = materials;
    this.store = store;
    this.mesher = mesher;
    this.juice = juice;
    this.sound = sound;
    this.onExportGlb = onExportGlb || (() => {});

    this.state = {
      toolMode: 'auto', // 'auto' | 'wall' | 'demolish'
      lastBuildMode: 'auto',
      colorId: 0,
      settingsOpen: false
    };

    this._toastTimer = null;
    this._bindElements();
    this._buildPalette();
    this._bindEvents();
    this._syncAll();
  }

  _bindElements() {
    const q = (id) => document.getElementById(id);
    this.el = {
      hudRoot: q('hud-root'),
      btnTopSound: q('btn-top-sound'),
      btnSettings: q('btn-settings'),
      settingsPanel: q('settings-panel'),
      btnQuality: q('btn-quality'),
      gpuStatus: q('gpu-status'),
      statInfo: q('stat-info'),
      timeIcon: q('time-icon'),
      timeLabel: q('time-label'),
      timeSlider: q('time-slider'),
      btnExport: q('btn-export-glb'),
      btnStarter: q('btn-starter'),
      btnAudio: q('btn-audio'),
      toast: q('toast-msg'),
      paletteBar: q('palette-bar'),
      btnModeAuto: q('btn-mode-auto'),
      btnModeWall: q('btn-mode-wall'),
      btnModeDemolish: q('btn-mode-demolish'),
      btnUndo: q('btn-undo'),
      slotBtns: [q('slot-0'), q('slot-1'), q('slot-2')]
    };
  }

  _buildPalette() {
    PALETTES.forEach((p, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `swatch-btn${idx === 0 ? ' active' : ''}`;
      btn.title = p.name;
      btn.setAttribute('aria-label', p.name);
      btn.innerHTML = `<span class="swatch-dot" style="background:linear-gradient(135deg, ${p.wall} 52%, ${p.roof} 52%)"></span>`;
      btn.addEventListener('click', () => {
        this.sound?.playUiClick();
        this.state.colorId = idx;
        this.setToolMode(this.state.lastBuildMode);
        this.el.paletteBar?.querySelectorAll('.swatch-btn').forEach((s, i) => s.classList.toggle('active', i === idx));
      });
      this.el.paletteBar?.appendChild(btn);
    });
  }

  _toggleSound() {
    const muted = this.sound?.toggleMute();
    this._syncAudioButtons(muted);
    if (!muted) this.sound?.playUiClick();
    this.showToast(muted ? '🔇 Đã tắt âm thanh' : '🔊 Đã bật âm thanh');
  }

  _syncAudioButtons(muted) {
    if (this.el.btnTopSound) this.el.btnTopSound.textContent = muted ? '🔇' : '🔊';
    if (this.el.btnAudio) this.el.btnAudio.textContent = muted ? '🔇 Đã tắt' : '🔊 Âm thanh';
  }

  _bindEvents() {
    this._unsubQuality = this.qualityManager.onChange((_, mode) => this._syncQuality(mode));
    this._unsubIdle = this.engine.onIdleChange((idle) => this._syncGpuStatus(idle));
    this._unsubMesher = this.mesher.onUpdate((count) => {
      if (this.el.statInfo) this.el.statInfo.textContent = `Khối: ${count}`;
    });

    this.el.btnTopSound?.addEventListener('click', () => this._toggleSound());
    this.el.btnAudio?.addEventListener('click', () => this._toggleSound());

    this.el.btnSettings?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound?.playUiClick();
      this.setSettingsOpen(!this.state.settingsOpen);
    });

    this._onDocPointerDown = (e) => {
      if (!this.state.settingsOpen) return;
      if (this.el.settingsPanel?.contains(e.target) || this.el.btnSettings?.contains(e.target)) return;
      this.setSettingsOpen(false);
    };
    window.addEventListener('pointerdown', this._onDocPointerDown);

    this.el.btnQuality?.addEventListener('click', () => {
      this.sound?.playUiClick();
      const next = this.qualityManager.toggleMode();
      this.showToast(next === 'HIGH' ? '✨ Chế độ Ultra MSAA 4x' : '⚡ Chế độ Máy Yếu (MatCap)');
    });
    this.el.btnExport?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.onExportGlb();
      this.setSettingsOpen(false);
    });
    this.el.btnStarter?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.mesher.resetToStarter();
      this.showToast('🏰 Đã khôi phục tòa thành mẫu!');
      this.setSettingsOpen(false);
    });

    this.el.timeSlider?.addEventListener('input', (e) => {
      this.applyTimeOfDay(Number(e.target.value) / 100);
    });

    this.el.btnModeAuto?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.setToolMode('auto');
      this.showToast('🏠 Chế độ Xây Nhà (tự nối mái ngói)');
      this.setSettingsOpen(false);
    });
    this.el.btnModeWall?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.setToolMode('wall');
      this.showToast('🧱 Chế độ Xây Tường thành (không mái)');
      this.setSettingsOpen(false);
    });
    this.el.btnModeDemolish?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.setToolMode('demolish');
      this.showToast('🔨 Chế độ Phá khối (chọn màu để quay lại Xây)');
      this.setSettingsOpen(false);
    });
    this.el.btnUndo?.addEventListener('click', () => {
      this.sound?.playUiClick();
      if (this.store.undo()) this.showToast('↩️ Đã hoàn tác');
    });

    this.el.slotBtns?.forEach((btn, idx) => {
      btn?.addEventListener('click', () => {
        this.sound?.playUiClick();
        if (this.store.getSlot() === idx) return;
        const hadData = this.store.switchSlot(idx);
        if (!hadData) this.mesher.resetToStarter({ recordUndo: false });
        this._syncSlots();
        this.showToast(`🏝️ Đã chuyển sang Đảo ${idx + 1}`);
      });
    });

    this._onKeyDown = (e) => {
      if (e.key === 'Escape' && this.state.settingsOpen) {
        this.setSettingsOpen(false);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '1') {
        this.setToolMode('auto');
        this.showToast('🏠 Chế độ Xây Nhà');
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '2') {
        this.setToolMode('wall');
        this.showToast('🧱 Chế độ Xây Tường');
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (this.store.undo()) {
          this.sound?.playUiClick();
          this.showToast('↩️ Đã hoàn tác');
        }
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  setSettingsOpen(open) {
    this.state.settingsOpen = Boolean(open);
    this.el.settingsPanel?.classList.toggle('hidden', !this.state.settingsOpen);
    this.el.btnSettings?.setAttribute('aria-expanded', String(this.state.settingsOpen));
  }

  _syncAll() {
    this._syncQuality(this.qualityManager.getMode());
    this._syncGpuStatus(!this.engine.isActive());
    this._syncAudioButtons(Boolean(this.sound?.isMuted()));
    this._syncToolMode();
    this._syncSlots();
    this.setSettingsOpen(false);
    this.applyTimeOfDay(this.environment.getTimeOfDay());
    if (this.el.statInfo) this.el.statInfo.textContent = `Khối: ${this.store.size}`;
  }

  _syncQuality(mode) {
    if (!this.el.btnQuality) return;
    this.el.btnQuality.textContent = mode === 'HIGH' ? '✨ Ultra MSAA' : '⚡ Máy Yếu';
  }

  _syncGpuStatus(isIdle) {
    if (!this.el.gpuStatus) return;
    this.el.gpuStatus.textContent = isIdle ? '💤 GPU Nghỉ' : '⚡ Đang vẽ';
    this.el.gpuStatus.classList.toggle('is-idle', isIdle);
  }

  _syncSlots() {
    const active = this.store.getSlot();
    this.el.slotBtns?.forEach((btn, idx) => btn?.classList.toggle('active', idx === active));
  }

  _syncToolMode() {
    const mode = this.state.toolMode;
    this.el.btnModeAuto?.classList.toggle('active-build', mode === 'auto');
    this.el.btnModeWall?.classList.toggle('active-build', mode === 'wall');
    this.el.btnModeDemolish?.classList.toggle('active-demolish', mode === 'demolish');
  }

  setToolMode(mode) {
    this.state.toolMode = mode;
    if (mode === 'auto' || mode === 'wall') this.state.lastBuildMode = mode;
    this._syncToolMode();
  }

  applyTimeOfDay(t) {
    this.environment.setTimeOfDay(t);
    this.materials.setTimeOfDay(t);
    this.juice.setTimeOfDay(t);
    this.sound?.updateTimeOfDayAmbience(t);
    if (this.el.timeLabel && this.el.timeIcon) {
      if (t < 0.25) { this.el.timeIcon.textContent = '☀️'; this.el.timeLabel.textContent = 'Ban ngày'; }
      else if (t < 0.72) { this.el.timeIcon.textContent = '🌅'; this.el.timeLabel.textContent = 'Hoàng hôn'; }
      else { this.el.timeIcon.textContent = '🌙'; this.el.timeLabel.textContent = 'Đêm trăng'; }
    }
    this.el.hudRoot?.classList.toggle('dark-hud', t >= 0.72);
  }

  showToast(message) {
    if (!this.el.toast) return;
    this.el.toast.textContent = message;
    this.el.toast.classList.add('visible');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = window.setTimeout(() => this.el.toast?.classList.remove('visible'), 2200);
  }

  dispose() {
    this._unsubQuality?.();
    this._unsubIdle?.();
    this._unsubMesher?.();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('pointerdown', this._onDocPointerDown);
    if (this._toastTimer) clearTimeout(this._toastTimer);
  }
}
