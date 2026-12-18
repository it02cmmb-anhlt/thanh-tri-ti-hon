import * as THREE from 'three';
import { PostFX } from './PostFX.js';

/**
 * Core WebGL engine with on-demand rendering, manual shadow updates, and HIGH/LOW pipeline switching.
 */
export class Engine {
  constructor({ container, qualityManager }) {
    this.container = container;
    this.qualityManager = qualityManager;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 2500);
    this.camera.position.set(21.5, 16.5, 24.5);
    this.camera.lookAt(0, 1.5, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(qualityManager.getPixelRatio());
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    container.appendChild(this.renderer.domElement);

    this.postFX = new PostFX(this.renderer, this.scene, this.camera, qualityManager);

    this.frameCount = 0;
    this._rafId = null;
    this._needsRender = false;
    this._keepAliveUntil = 0;
    this._lastTime = 0;
    this._elapsed = 0;
    this._frameCallbacks = new Set();
    this._idleListeners = new Set();

    this._boundTick = this._tick.bind(this);
    this._boundResize = this._handleResize.bind(this);

    window.addEventListener('resize', this._boundResize);
    this._unsubQuality = this.qualityManager.onChange(() => this._applyQuality());
  }

  _applyQuality() {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const pr = this.qualityManager.getPixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);
    this.postFX.setSize(width, height, pr);
    this.requestShadowUpdate();
  }

  _handleResize() {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const pr = this.qualityManager.getPixelRatio();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);
    this.postFX.setSize(width, height, pr);
    this.requestRender();
  }

  requestShadowUpdate() {
    this.renderer.shadowMap.needsUpdate = true;
    this.requestRender();
  }

  onFrame(callback) {
    this._frameCallbacks.add(callback);
    return () => this._frameCallbacks.delete(callback);
  }

  onIdleChange(listener) {
    this._idleListeners.add(listener);
    return () => this._idleListeners.delete(listener);
  }

  requestRender(keepAliveMs = 0) {
    this._needsRender = true;
    if (keepAliveMs > 0) {
      this._keepAliveUntil = Math.max(this._keepAliveUntil, performance.now() + keepAliveMs);
    }
    if (this._rafId === null) {
      this._lastTime = performance.now();
      this._notifyIdle(false);
      this._rafId = requestAnimationFrame(this._boundTick);
    }
  }

  renderNow() {
    if (this.qualityManager.getProfile().usePostFX) {
      this.postFX.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  isActive() {
    return this._rafId !== null;
  }

  _notifyIdle(idle) {
    this._idleListeners.forEach((fn) => fn(idle));
  }

  _tick(now) {
    const dt = Math.min(Math.max((now - this._lastTime) / 1000, 0), 0.05);
    this._lastTime = now;
    this._elapsed += dt;

    let stillActive = false;
    this._frameCallbacks.forEach((cb) => {
      if (cb(dt, this._elapsed)) {
        stillActive = true;
      }
    });

    if (this.qualityManager.getProfile().usePostFX) {
      this.postFX.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.frameCount += 1;
    this._needsRender = false;

    if (this._needsRender || stillActive || now < this._keepAliveUntil) {
      this._rafId = requestAnimationFrame(this._boundTick);
    } else {
      this._rafId = null;
      this._notifyIdle(true);
    }
  }

  dispose() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    window.removeEventListener('resize', this._boundResize);
    this._unsubQuality?.();
    this.postFX.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
