export const QUALITY_PROFILES = {
  HIGH: {
    mode: 'HIGH',
    maxPixelRatio: 1.75,
    usePostFX: true,
    msaaSamples: 4,
    shadowMapSize: 2048,
    bloomEnabled: true
  },
  LOW: {
    mode: 'LOW',
    maxPixelRatio: 1.0,
    usePostFX: false,
    msaaSamples: 0,
    shadowMapSize: 1024,
    bloomEnabled: false
  }
};

function detectDefaultMode() {
  if (typeof navigator === 'undefined') return 'HIGH';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  const lowCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  const lowMem = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4;
  return isMobile || lowCores || lowMem ? 'LOW' : 'HIGH';
}

/**
 * Manages rendering quality presets (HIGH vs LOW) and notifies subscribers.
 */
export class QualityManager {
  constructor(initialMode = detectDefaultMode()) {
    this._mode = initialMode === 'LOW' ? 'LOW' : 'HIGH';
    this._listeners = new Set();
  }

  get tier() {
    return this._mode;
  }

  getMode() {
    return this._mode;
  }

  getProfile() {
    return QUALITY_PROFILES[this._mode];
  }

  getPixelRatio() {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(dpr, this.getProfile().maxPixelRatio);
  }

  setMode(mode) {
    const next = mode === 'LOW' ? 'LOW' : 'HIGH';
    if (next === this._mode) return;
    this._mode = next;
    const profile = this.getProfile();
    this._listeners.forEach((fn) => fn(profile, this._mode));
  }

  toggleMode() {
    this.setMode(this._mode === 'HIGH' ? 'LOW' : 'HIGH');
    return this._mode;
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }
}
