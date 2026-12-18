import { keyOf, parseKey } from '../world/GridStore.js';

const PROMPT_KEY = 'citadel_prompts_v1';
const ONBOARD_KEY = 'citadel_onboarded_v1';

const PROMPTS = [
  {
    id: 'arch',
    text: 'Tạo 1 cổng vòm đá nối liền',
    check(store) {
      for (const [key] of store.entries()) {
        const { x, y, z } = parseKey(key);
        if (y < 1 || store.hasStructure(x, y - 1, z)) continue;
        const spanX = store.hasStructure(x - 1, y, z) && store.hasStructure(x + 1, y, z);
        const spanZ = store.hasStructure(x, y, z - 1) && store.hasStructure(x, y, z + 1);
        if (spanX || spanZ) return true;
      }
      return false;
    }
  },
  {
    id: 'spire4',
    text: 'Xây tháp canh cao 4 tầng',
    check(store) {
      for (const [key] of store.entries()) {
        if (parseKey(key).y >= 3) return true;
      }
      return false;
    }
  },
  {
    id: 'wall6',
    text: 'Dựng 6 khối tường thành',
    check(store) {
      let walls = 0;
      for (const [, data] of store.entries()) {
        if (data.mode === 'wall') walls += 1;
      }
      return walls >= 6;
    }
  },
  {
    id: 'palette4',
    text: 'Phối ít nhất 4 màu Pastel',
    check(store) {
      const colors = new Set();
      for (const [, data] of store.entries()) colors.add(data.colorId ?? 0);
      return colors.size >= 4;
    }
  }
];

function toBase64Url(str) {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64) {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  return atob(padded);
}

/**
 * Attempts to restore a shared citadel layout from window.location.hash (`#citadel=...`).
 */
export function tryLoadSharedUrl(store) {
  try {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#citadel=')) return false;
    const raw = fromBase64Url(hash.slice('#citadel='.length));
    const entries = [];
    for (const item of raw.split(';')) {
      if (!item) continue;
      const [x, y, z, c, m] = item.split(',');
      const gx = Number(x), gy = Number(y), gz = Number(z), colorId = Number(c);
      if (!Number.isInteger(gx) || !Number.isInteger(gy) || !Number.isInteger(gz)) continue;
      entries.push([keyOf(gx, gy, gz), { colorId: Number.isInteger(colorId) ? colorId : 0, mode: m === 'w' ? 'wall' : 'auto', propType: null, rot: 0 }]);
    }
    if (entries.length === 0) return false;
    store.loadEntries(entries, { recordUndo: false, persist: false });
    return store.size > 0;
  } catch {
    return false;
  }
}

/**
 * Handles Postcard Photo Mode (PNG capture), URL Share links, Cozy Inspiration Prompts, and first-time onboarding pill.
 */
export class PhotoAndShare {
  constructor({ engine, store, sound, onToast, onCloseSettings }) {
    this.engine = engine;
    this.store = store;
    this.sound = sound;
    this.onToast = onToast || (() => {});
    this.onCloseSettings = onCloseSettings || (() => {});
    this.inPhotoMode = false;

    this._unlocked = this._loadUnlocked();
    this._bindDom();
    this._initOnboarding();

    this._syncPrompts(false);
    this._unsubStore = this.store.onChange(() => this._syncPrompts(true));
  }

  _bindDom() {
    const q = (id) => document.getElementById(id);
    this.el = {
      hudRoot: q('hud-root'),
      btnPhotoMode: q('btn-photo-mode'),
      btnShareUrl: q('btn-share-url'),
      photoBar: q('photo-bar'),
      btnCapturePng: q('btn-capture-png'),
      btnExitPhoto: q('btn-exit-photo'),
      questCount: q('cozy-quest-count'),
      questText: q('cozy-quest-text'),
      onboardingPill: q('onboarding-pill'),
      btnDismissOnboarding: q('btn-dismiss-onboarding')
    };

    this.el.btnPhotoMode?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.enterPhotoMode();
    });
    this.el.btnShareUrl?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.shareIsland();
    });
    this.el.btnCapturePng?.addEventListener('click', () => this.capturePostcard());
    this.el.btnExitPhoto?.addEventListener('click', () => {
      this.sound?.playUiClick();
      this.exitPhotoMode();
    });
    this.el.btnDismissOnboarding?.addEventListener('click', () => this.markUserInteracted());

    this._onEsc = (e) => {
      if (e.key === 'Escape' && this.inPhotoMode) this.exitPhotoMode();
    };
    window.addEventListener('keydown', this._onEsc);
  }

  _loadUnlocked() {
    try {
      const raw = localStorage.getItem(PROMPT_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  _saveUnlocked() {
    try {
      localStorage.setItem(PROMPT_KEY, JSON.stringify([...this._unlocked]));
    } catch { /* ignore */ }
  }

  _initOnboarding() {
    let seen = false;
    try { seen = localStorage.getItem(ONBOARD_KEY) === '1'; } catch { /* ignore */ }
    if (seen) this.el.onboardingPill?.classList.add('hidden');
    else this.el.onboardingPill?.classList.remove('hidden');
  }

  markUserInteracted() {
    if (!this.el.onboardingPill || this.el.onboardingPill.classList.contains('hidden')) return;
    this.el.onboardingPill.classList.add('hidden');
    try { localStorage.setItem(ONBOARD_KEY, '1'); } catch { /* ignore */ }
  }

  _syncPrompts(notifyNew) {
    let newlyUnlocked = null;
    for (const prompt of PROMPTS) {
      if (!this._unlocked.has(prompt.id) && prompt.check(this.store)) {
        this._unlocked.add(prompt.id);
        newlyUnlocked = prompt;
      }
    }
    this._saveUnlocked();

    const nextPrompt = PROMPTS.find((p) => !this._unlocked.has(p.id));
    if (this.el.questCount) this.el.questCount.textContent = `${this._unlocked.size}/${PROMPTS.length}`;
    if (this.el.questText) {
      this.el.questText.textContent = nextPrompt
        ? `Gợi ý: ${nextPrompt.text}`
        : '✨ Tuyệt vời! Đã mở khóa hết gợi ý';
    }
    if (notifyNew && newlyUnlocked) {
      this.sound?.playBuild(4, 'auto');
      this.onToast(`🌟 Hoàn thành gợi ý: ${newlyUnlocked.text}`);
    }
  }

  enterPhotoMode() {
    this.inPhotoMode = true;
    this.onCloseSettings();
    this.el.hudRoot?.classList.add('photo-mode');
    this.el.photoBar?.classList.remove('hidden');
  }

  exitPhotoMode() {
    this.inPhotoMode = false;
    this.el.hudRoot?.classList.remove('photo-mode');
    this.el.photoBar?.classList.add('hidden');
  }

  capturePostcard() {
    this.sound?.playUiClick();
    this.engine.renderNow();
    const src = this.engine.renderer.domElement;
    const pad = 24;
    const out = document.createElement('canvas');
    out.width = src.width + pad * 2;
    out.height = src.height + pad * 2 + 26;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#faf3e6';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, pad, pad);
    ctx.fillStyle = '#5d4a3a';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Thành Trì Tí Hon • Cozy Citadel', out.width - pad, out.height - 14);

    const link = document.createElement('a');
    link.download = 'thanh-tri-ti-hon.png';
    link.href = out.toDataURL('image/png');
    link.click();
    this.onToast('📸 Đã lưu bưu thiếp PNG!');
  }

  async shareIsland() {
    const serialized = [];
    for (const [key, data] of this.store.entries()) {
      const { x, y, z } = parseKey(key);
      serialized.push(`${x},${y},${z},${data.colorId ?? 0},${data.mode === 'wall' ? 'w' : 'a'}`);
    }
    const hash = `#citadel=${toBase64Url(serialized.join(';'))}`;
    window.history.replaceState(null, '', hash);
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(window.location.href);
    } catch { /* clipboard may be blocked in automated/insecure context */ }
    this.onToast('🔗 Đã tạo & sao chép link chia sẻ hòn đảo!');
  }

  dispose() {
    this._unsubStore?.();
    window.removeEventListener('keydown', this._onEsc);
  }
}
