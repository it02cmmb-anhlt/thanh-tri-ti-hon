import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exports the entire procedural citadel mesh group to a binary .GLB file.
 */
export class GlbStudio {
  constructor({ mesher, onToast = () => {} }) {
    this.mesher = mesher;
    this.onToast = onToast;
    this._exporter = new GLTFExporter();
  }

  exportCitadelGlb(filename = 'thanh-tri-ti-hon.glb') {
    this._exporter.parse(
      this.mesher.group,
      (result) => {
        const blob = result instanceof ArrayBuffer
          ? new Blob([result], { type: 'model/gltf-binary' })
          : new Blob([JSON.stringify(result)], { type: 'application/json' });
        triggerDownload(blob, filename);
        this.onToast(`⬇️ Đã xuất ${filename}!`);
      },
      () => this.onToast('Xuất .GLB thất bại.'),
      { binary: true }
    );
  }
}
