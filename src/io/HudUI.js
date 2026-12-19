import { PALETTES } from '../core/constants.js';

/**
 * Minimal Zen HUD: keeps only the 5 pastel color swatches, top-right sound toggle, and Settings button visible,
 * supporting both Roofed House ('auto') and Rampart Wall ('wall') build modes inside Settings.
 */
export class HudUI {
  constructor({ engine, environment, qualityManager, materials, store, mesher, juice, sound, onExportGlb }) {
    Object.assign(this, { engine, environment, qualityManager, materials, store, mesher, juice, sound });
    this.onExportGlb = onExportGlb || (() => {});

    this.state = {
      toolMode: 'auto', // 'auto' | 'wall' | 'demolish'
      lastBuildMode: 'auto',
      colorId: 0,
      settingsOpen: false,
      helpOpen: false,
      helpTab: window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'mouse'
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
      hudRoot: q('hud-root'), hudBackdrop: q('hud-backdrop'), btnTopSound: q('btn-top-sound'), btnSettings: q('btn-settings'),
      settingsPanel: q('settings-panel'), btnHelp: q('btn-help'), helpPanel: q('help-panel'),
      btnCloseHelp: q('btn-close-help'), helpTabs: [q('help-tab-mouse'), q('help-tab-touch')],
      helpPanes: [q('help-pane-mouse'), q('help-pane-touch')], onboardingPill: q('onboarding-pill'),
      btnOpenHelpFromPill: q('btn-open-help-from-pill'), btnDismissOnboarding: q('btn-dismiss-onboarding'),
      btnQuality: q('btn-quality'), gpuStatus: q('gpu-status'), statInfo: q('stat-info'),
      timeIcon: q('time-icon'), timeLabel: q('time-label'), timeSlider: q('time-slider'),
      btnExport: q('btn-export-glb'), btnStarter: q('btn-starter'), btnAudio: q('btn-audio'),
      toast: q('toast-msg'), paletteBar: q('palette-bar'), btnModeAuto: q('btn-mode-auto'),
      btnModeWall: q('btn-mode-wall'), btnModeDemolish: q('btn-mode-demolish'),
      btnUndo: q('btn-undo'), slotBtns: [q('slot-0'), q('slot-1'), q('slot-2')]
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
    this._unsubMesher = this.mesher.onUpdate((count) => { if (this.el.statInfo) this.el.statInfo.textContent = `Khối: ${count}`; });
    this._unsubPreview = this.store.onPreviewChange?.(() => this._syncSlots());

    this.el.btnTopSound?.addEventListener('click', () => this._toggleSound());
    this.el.btnAudio?.addEventListener('click', () => this._toggleSound());

    this.el.btnSettings?.addEventListener('click', (e) => { e.stopPropagation(); this.sound?.playUiClick(); this.setSettingsOpen(!this.state.settingsOpen); });
    this.el.btnHelp?.addEventListener('click', (e) => { e.stopPropagation(); this.sound?.playUiClick(); this.setHelpOpen(!this.state.helpOpen, true); });
    this.el.btnCloseHelp?.addEventListener('click', () => { this.sound?.playUiClick(); this.setHelpOpen(false, true); });
    this.el.btnOpenHelpFromPill?.addEventListener('click', (e) => { e.stopPropagation(); this.el.btnDismissOnboarding?.click(); this.setHelpOpen(true, true); });
    this.el.btnDismissOnboarding?.addEventListener('click', () => this.sound?.playUiClick());
    this.el.helpTabs?.forEach((tabEl) => {
      const tab = tabEl?.dataset.helpTab;
      tabEl?.addEventListener('click', () => { this.sound?.playUiClick(); this.setHelpTab(tab); });
      tabEl?.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const next = e.key === 'Home' ? 'mouse' : e.key === 'End' ? 'touch' : tab === 'mouse' ? 'touch' : 'mouse';
        this.sound?.playUiClick();
        this.setHelpTab(next, true);
      });
    });

    this.el.hudBackdrop?.addEventListener('pointerdown', (e) => e.preventDefault());
    this.el.hudBackdrop?.addEventListener('contextmenu', (e) => e.preventDefault());
    this._onDocPointerDown = (e) => {
      if (this.state.settingsOpen && !this.el.settingsPanel?.contains(e.target) && !this.el.btnSettings?.contains(e.target)) {
        this.setSettingsOpen(false);
      }
      if (this.state.helpOpen && !this.el.helpPanel?.contains(e.target) && !this.el.btnHelp?.contains(e.target) && !this.el.btnOpenHelpFromPill?.contains(e.target)) {
        this.setHelpOpen(false);
      }
    };
    window.addEventListener('pointerdown', this._onDocPointerDown);

    this.el.btnQuality?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.showToast(this.qualityManager.toggleMode() === 'HIGH' ? '✨ Chế độ Ultra MSAA 4x' : '⚡ Chế độ Máy Yếu (MatCap)');
    });
    this.el.btnExport?.addEventListener('click', () => { this.sound?.playUiClick(); this.onExportGlb(); this.setSettingsOpen(false); });
    this.el.btnStarter?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.mesher.resetToStarter();
      this.showToast('🏰 Đã khôi phục tòa thành mẫu!');
      this.setSettingsOpen(false);
    });
    this.el.timeSlider?.addEventListener('input', (e) => this.applyTimeOfDay(Number(e.target.value) / 100));
    const bindMode = (btn, mode, msg) => btn?.addEventListener('click', () => {
      this.sound?.playUiClick(); this.setToolMode(mode); this.showToast(msg); this.setSettingsOpen(false);
    });
    bindMode(this.el.btnModeAuto, 'auto', '🏠 Chế độ Xây Nhà (tự nối mái ngói)');
    bindMode(this.el.btnModeWall, 'wall', '🧱 Chế độ Xây Tường thành (không mái)');
    bindMode(this.el.btnModeDemolish, 'demolish', '🔨 Chế độ Phá khối (chọn màu để quay lại Xây)');
    this.el.btnUndo?.addEventListener('click', () => { this.sound?.playUiClick(); if (this.store.undo()) this.showToast('↩️ Đã hoàn tác'); });

    this.el.slotBtns?.forEach((btn, idx) => {
      btn?.addEventListener('click', () => {
        this.sound?.playUiClick();
        const wasPreview = Boolean(this.store.isPreview?.());
        const prevSlot = this.store.getSlot();
        if (!wasPreview && prevSlot === idx) return;
        const hadData = this.store.switchSlot(idx);
        if (!hadData) this.mesher.resetToStarter({ recordUndo: false });
        this._syncSlots();
        this.showToast(wasPreview && prevSlot === idx ? `↩️ Đã trở về Đảo ${idx + 1} đã lưu` : `🏝️ Đã chuyển sang Đảo ${idx + 1}`);
      });
    });

    this._onKeyDown = (e) => {
      const isUndo = (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key?.toLowerCase() === 'z';
      if (this._isPhotoMode()) {
        if (isUndo) e.preventDefault();
        return;
      }
      const tag = e.target?.tagName;
      const typing = tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable || (tag === 'INPUT' && e.target.type !== 'range');
      if (e.key === 'Escape') {
        if (this.state.helpOpen) this.setHelpOpen(false, true);
        else if (this.state.settingsOpen) this.setSettingsOpen(false, true);
        else if (this.el.onboardingPill && !this.el.onboardingPill.classList.contains('hidden')) {
          this.el.btnDismissOnboarding?.click();
        }
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
        e.preventDefault();
        this.sound?.playUiClick();
        this.setHelpOpen(!this.state.helpOpen, true);
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '1') {
        this.setToolMode('auto');
        this.showToast('🏠 Chế độ Xây Nhà');
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '2') {
        this.setToolMode('wall');
        this.showToast('🧱 Chế độ Xây Tường');
      } else if (isUndo) {
        e.preventDefault();
        if (this.store.undo()) {
          this.sound?.playUiClick();
          this.showToast('↩️ Đã hoàn tác');
        }
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  _isPhotoMode() {
    return Boolean(this.engine?.scene?.userData?.photoMode || this.el.hudRoot?.classList.contains('photo-mode'));
  }

  _syncPanelState() {
    this.el.hudRoot?.classList.toggle('has-panel-open', this.state.settingsOpen || this.state.helpOpen);
  }

  setSettingsOpen(open, restoreFocus = false) {
    this.state.settingsOpen = Boolean(open);
    if (this.state.settingsOpen && this.state.helpOpen) this.setHelpOpen(false);
    this.el.settingsPanel?.classList.toggle('hidden', !this.state.settingsOpen);
    this.el.btnSettings?.setAttribute('aria-expanded', String(this.state.settingsOpen));
    this._syncPanelState();
    if (!this.state.settingsOpen && restoreFocus) this.el.btnSettings?.focus({ preventScroll: true });
  }

  setHelpOpen(open, manageFocus = false) {
    this.state.helpOpen = Boolean(open);
    if (this.state.helpOpen && this.state.settingsOpen) this.setSettingsOpen(false);
    this.el.helpPanel?.classList.toggle('hidden', !this.state.helpOpen);
    this.el.btnHelp?.setAttribute('aria-expanded', String(this.state.helpOpen));
    this._syncPanelState();
    if (manageFocus) {
      const target = this.state.helpOpen ? this.el.helpPanel : this.el.btnHelp;
      target?.focus({ preventScroll: true });
    }
  }

  setHelpTab(tab, moveFocus = false) {
    this.state.helpTab = tab === 'touch' ? 'touch' : 'mouse';
    this.el.helpTabs?.forEach((btn) => {
      const active = btn?.dataset.helpTab === this.state.helpTab;
      btn?.setAttribute('aria-selected', String(active));
      if (btn) btn.tabIndex = active ? 0 : -1;
      if (active && moveFocus) btn?.focus({ preventScroll: true });
    });
    this.el.helpPanes?.forEach((pane, idx) => {
      pane?.classList.toggle('hidden', (idx === 0 ? 'mouse' : 'touch') !== this.state.helpTab);
    });
  }

  _syncAll() {
    this._syncQuality(this.qualityManager.getMode());
    this._syncGpuStatus(!this.engine.isActive());
    this._syncAudioButtons(Boolean(this.sound?.isMuted()));
    this._syncToolMode();
    this._syncSlots();
    this.setSettingsOpen(false);
    this.setHelpOpen(false);
    this.setHelpTab(this.state.helpTab);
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
    const preview = Boolean(this.store.isPreview?.());
    this.el.slotBtns?.forEach((btn, idx) => btn?.classList.toggle('active', !preview && idx === active));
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
    this._unsubPreview?.();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('pointerdown', this._onDocPointerDown);
    if (this._toastTimer) clearTimeout(this._toastTimer);
  }
}
