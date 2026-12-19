import { SLOT_KEYS } from '../world/GridStore.js';
import { clearSharedUrlHash } from './PhotoAndShare.js';

function formatSlotLabel(idx, info) {
  const num = idx + 1;
  if (!info || info.status === 'error') return `Đảo ${num} (lỗi đọc)`;
  if (info.status === 'missing') return `Đảo ${num} (chưa dùng)`;
  if (info.status === 'empty') return `Đảo ${num} (trống)`;
  if (info.status === 'corrupt') return `Đảo ${num} (lỗi cũ)`;
  return `Đảo ${num} (${info.count} khối)`;
}

/**
 * Minimal banner UI for `#citadel=...` share preview mode: shows unsaved status,
 * lets players return to their saved active slot, or explicitly save to a chosen slot
 * (with confirmation before overwriting any existing or corrupt slot data).
 */
export class SharePreviewUI {
  constructor({ store, mesher = null, sound = null, onToast = () => {}, onClearShareHash = () => clearSharedUrlHash() }) {
    this.store = store;
    this.mesher = mesher;
    this.sound = sound;
    this.onToast = onToast;
    this.onClearShareHash = onClearShareHash;

    this._saveOpen = false;
    this._pendingSlot = null;
    this._edited = false;

    this._bindDom();
    this._unsubPreview = this.store.onPreviewChange?.((inPreview) => {
      if (!inPreview) {
        this._saveOpen = false;
        this._pendingSlot = null;
        this._edited = false;
        this.onClearShareHash();
      }
      this._sync();
    });
    this._unsubStore = this.store.onChange?.(() => {
      if (this.store.isPreview?.()) {
        this._edited = true;
        this._sync();
      }
    });
    this._sync();
  }

  _bindDom() {
    const q = (id) => document.getElementById(id);
    this.el = {
      banner: q('preview-banner'),
      statusText: q('preview-status-text'),
      btnSave: q('btn-preview-save'),
      btnReturn: q('btn-preview-return'),
      saveBox: q('preview-save-box'),
      slotBtns: SLOT_KEYS.map((_, idx) => q(`preview-slot-${idx}`)),
      confirmRow: q('preview-confirm-row'),
      confirmText: q('preview-confirm-text'),
      btnConfirm: q('btn-preview-confirm'),
      btnCancel: q('btn-preview-cancel')
    };

    this.el.btnReturn?.addEventListener('click', () => {
      this.sound?.playUiClick?.();
      this.returnToSavedSlot();
    });
    this.el.btnSave?.addEventListener('click', () => {
      this.sound?.playUiClick?.();
      this._saveOpen = !this._saveOpen;
      if (!this._saveOpen) this._pendingSlot = null;
      this._sync();
    });
    this.el.slotBtns?.forEach((btn, idx) => {
      btn?.addEventListener('click', () => {
        this.sound?.playUiClick?.();
        this.selectSaveSlot(idx);
      });
    });
    this.el.btnConfirm?.addEventListener('click', () => {
      this.sound?.playUiClick?.();
      this.confirmOverwrite();
    });
    this.el.btnCancel?.addEventListener('click', () => {
      this.sound?.playUiClick?.();
      this.cancelOverwrite();
    });
  }

  returnToSavedSlot() {
    if (!this.store.isPreview?.()) return false;
    const hadData = this.store.exitPreview();
    if (!hadData) this.mesher?.resetToStarter?.({ recordUndo: false });
    this.onToast(`↩️ Đã trở về Đảo ${this.store.getSlot() + 1} đã lưu`);
    return hadData;
  }

  selectSaveSlot(idx) {
    if (!this.store.isPreview?.()) return { ok: false, reason: 'not_preview' };
    const res = this.store.commitPreviewToSlot(idx, { allowOverwrite: false });
    if (res.ok) {
      this.onToast(`💾 Đã lưu bản chia sẻ vào Đảo ${idx + 1}!`);
      return res;
    }
    if (res.reason === 'overwrite_required') {
      this._saveOpen = true;
      this._pendingSlot = idx;
      if (this.el.confirmText) {
        this.el.confirmText.textContent = res.existingStatus === 'corrupt'
          ? `Đảo ${idx + 1} có dữ liệu lỗi cũ. Ghi đè bằng bản chia sẻ?`
          : `Đảo ${idx + 1} đang có ${res.existingCount} khối. Ghi đè công trình cũ?`;
      }
      this._sync();
      return res;
    }
    this.onToast(`⚠️ Không thể lưu vào Đảo ${idx + 1} (lỗi bộ nhớ)`);
    return res;
  }

  confirmOverwrite() {
    if (this._pendingSlot === null) return { ok: false, reason: 'no_pending' };
    const target = this._pendingSlot;
    const res = this.store.commitPreviewToSlot(target, { allowOverwrite: true });
    if (res.ok) {
      this.onToast(`💾 Đã lưu bản chia sẻ vào Đảo ${res.slotIndex + 1}!`);
    } else {
      this.onToast(`⚠️ Không thể lưu vào Đảo ${target + 1} (lỗi bộ nhớ)`);
    }
    return res;
  }

  cancelOverwrite() {
    this._pendingSlot = null;
    this._sync();
  }

  _sync() {
    const inPreview = Boolean(this.store.isPreview?.());
    this.el.banner?.classList.toggle('hidden', !inPreview);
    if (!inPreview) {
      this.el.saveBox?.classList.add('hidden');
      this.el.confirmRow?.classList.add('hidden');
      this.el.btnSave?.setAttribute('aria-expanded', 'false');
      return;
    }
    if (this.el.statusText) {
      this.el.statusText.textContent = this._edited
        ? '👁️ Xem bản chia sẻ (chưa lưu • đã sửa)'
        : '👁️ Xem bản chia sẻ (chưa lưu)';
    }
    if (this.el.btnReturn) {
      this.el.btnReturn.textContent = `↩️ Về Đảo ${this.store.getSlot() + 1} đã lưu`;
    }
    this.el.saveBox?.classList.toggle('hidden', !this._saveOpen);
    this.el.btnSave?.setAttribute('aria-expanded', String(this._saveOpen));
    if (this._saveOpen) {
      this.el.slotBtns?.forEach((btn, idx) => {
        if (!btn) return;
        const info = this.store.inspectSlot?.(idx);
        btn.textContent = formatSlotLabel(idx, info);
      });
    }
    const showConfirm = this._pendingSlot !== null;
    this.el.confirmRow?.classList.toggle('hidden', !showConfirm);
  }

  dispose() {
    this._unsubPreview?.();
    this._unsubStore?.();
  }
}
