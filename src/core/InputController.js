import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CELL, ISLAND_RADIUS, LEVEL_H, WATER_LEVEL, cellCenterXZ } from './constants.js';
import { resolveSceneHit } from './RaycastResolver.js';

const LONG_PRESS_MS = 380;
const RING_CIRC = 144.5;
const PHOTO_MODE_EVENT = 'citadel:photo-mode';
const PLANE_N = new THREE.Vector3(0, 0, 1);
const X_AXIS = new THREE.Vector3(1, 0, 0);

function createSoftRingTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 18, 64, 64, 60);
  [[0, 'rgba(255,248,225,0.08)'], [0.55, 'rgba(255,244,204,0.34)'], [0.76, 'rgba(255,250,230,0.88)'],
    [0.88, 'rgba(255,244,204,0.25)'], [1, 'rgba(255,244,204,0)']].forEach(([s, c]) => g.addColorStop(s, c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Coordinates OrbitControls, raycasting, tap vs drag vs long-press gestures, and soft Ghost Preview.
 */
export class InputController {
  constructor(engine, options) {
    this.engine = engine;
    this.terrainMesh = options.terrainMesh;
    this.getBlockMeshes = options.getBlockMeshes || (() => []);
    this.getDecorMeshes = options.getDecorMeshes || (() => []);
    this.isDemolishMode = options.isDemolishMode || (() => false);
    this.getTerrainHeight = options.getTerrainHeight;
    this.onTap = options.onTap || (() => {});
    this.onLongPress = options.onLongPress || (() => {});
    this.onRightClick = options.onRightClick || this.onLongPress;
    this.ringEl = options.longPressRingEl || null;
    this.progressEl = options.longPressProgressEl || null;
    this.domElement = engine.renderer.domElement;

    this.controls = new OrbitControls(engine.camera, this.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.085, rotateSpeed: 0.48, zoomSpeed: 0.58, panSpeed: 0.55,
      minDistance: 6.5, maxDistance: 58, maxPolarAngle: Math.PI * 0.47, enablePan: true, screenSpacePanning: false });
    this.controls.target.set(0, 1.5, 0);

    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._prevCamPos = engine.camera.position.clone();
    this._prevTarget = this.controls.target.clone();
    this._tmpVec = new THREE.Vector3();

    this._ghostTex = createSoftRingTexture();
    this._ghostMat = new THREE.MeshBasicMaterial({ map: this._ghostTex, color: '#fff4cc', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    this._ghostGeo = new THREE.PlaneGeometry(CELL * 0.96, CELL * 0.96);
    this.ghostMesh = Object.assign(new THREE.Mesh(this._ghostGeo, this._ghostMat), { name: 'ghost-preview', visible: false, renderOrder: 2 });
    this.ghostMesh.userData.isGhostPreview = true;
    engine.scene.add(this.ghostMesh);

    Object.assign(this, {
      interactionLocked: Boolean(options.interactionLocked || engine.scene?.userData?.photoMode),
      _ghostTargetPos: new THREE.Vector3(), _ghostTargetQuat: new THREE.Quaternion(),
      _ghostMoving: false, _activePointers: new Set(), _ps: null, _lpTimer: null
    });

    this._ctrlHandlers = {
      start: () => { this._cancelLongPress(); this.engine.requestRender(120); },
      change: () => this.engine.requestRender(),
      end: () => this.engine.requestRender(350)
    };
    Object.entries(this._ctrlHandlers).forEach(([ev, fn]) => this.controls.addEventListener(ev, fn));

    this._domHandlers = [
      [this.domElement, 'pointerdown', (e) => this._onDown(e)],
      [window, 'pointermove', (e) => this._onMove(e)],
      [window, 'pointerup', (e) => this._onUp(e)],
      [window, 'pointercancel', (e) => this._onCancel(e)],
      [this.domElement, 'contextmenu', (e) => e.preventDefault()],
      [this.domElement, PHOTO_MODE_EVENT, (e) => this.setInteractionLocked(Boolean(e?.detail?.active))]
    ];
    this._domHandlers.forEach(([t, ev, fn]) => t.addEventListener(ev, fn));
    this._unsubFrame = engine.onFrame((dt) => this._updateFrame(dt));
  }

  isInteractionLocked() { return this.interactionLocked; }
  hideGhost() { this._updateGhost(null); }

  setInteractionLocked(locked) {
    this.interactionLocked = Boolean(locked);
    if (this.interactionLocked) this._clearEditInteraction();
  }

  _clearEditInteraction() {
    const hadLp = this._lpTimer !== null || Boolean(this._ps?.lpPending);
    this._cancelLongPress();
    this._ps = null;
    this._updateGhost(null);
    if (hadLp) this.engine.requestRender();
  }

  _updateFrame(dt) {
    this._prevCamPos.copy(this.engine.camera.position);
    this._prevTarget.copy(this.controls.target);
    const ctrlChanged = this.controls.update();
    this._clampCameraAboveWater();

    const camMoved = ctrlChanged || this._prevCamPos.distanceToSquared(this.engine.camera.position) > 1e-7 ||
      this._prevTarget.distanceToSquared(this.controls.target) > 1e-7;

    if (this._ghostMoving && this.ghostMesh.visible) {
      const alpha = 1 - Math.exp(-dt * 20);
      this.ghostMesh.position.lerp(this._ghostTargetPos, alpha);
      this.ghostMesh.quaternion.slerp(this._ghostTargetQuat, alpha);
      if (this.ghostMesh.position.distanceToSquared(this._ghostTargetPos) < 1e-5) {
        this.ghostMesh.position.copy(this._ghostTargetPos);
        this.ghostMesh.quaternion.copy(this._ghostTargetQuat);
        this._ghostMoving = false;
      }
    }

    const ps = this._ps;
    const lpActive = Boolean(ps && ps.lpPending && !ps.moved && !ps.lpDone);
    if (lpActive && this.progressEl) {
      const progress = Math.min(1, (performance.now() - ps.downTime) / LONG_PRESS_MS);
      this.progressEl.style.strokeDashoffset = String(RING_CIRC * (1 - progress));
    }
    return camMoved || this._ghostMoving || lpActive;
  }

  _clampCameraAboveWater() {
    const t = this.controls.target;
    t.y = THREE.MathUtils.clamp(t.y, 0.2, 18);
    const distXZ = Math.hypot(t.x, t.z);
    if (distXZ > ISLAND_RADIUS) { t.x *= ISLAND_RADIUS / distXZ; t.z *= ISLAND_RADIUS / distXZ; }
    if (this.engine.camera.position.y < WATER_LEVEL + 0.85) this.engine.camera.position.y = WATER_LEVEL + 0.85;
  }

  _raycastAt(clientX, clientY, forDemolish = false) {
    const rect = this.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this._ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this._raycaster.setFromCamera(this._ndc, this.engine.camera);

    return resolveSceneHit({
      raycaster: this._raycaster,
      blocks: this.getBlockMeshes(),
      decorMeshes: this.getDecorMeshes(),
      terrainMesh: this.terrainMesh,
      forDemolish
    });
  }

  _updateGhost(hit, deleteTint = false) {
    if (!hit || this.interactionLocked) {
      if (this.ghostMesh.visible) { this.ghostMesh.visible = false; this._ghostMoving = false; this.engine.requestRender(); }
      return;
    }
    this._ghostMat.color.set(deleteTint ? '#fca5a5' : '#fff4cc');
    if (hit.type === 'terrain') {
      const { wx, wz } = cellCenterXZ(hit.gx, hit.gz);
      this._ghostTargetPos.set(wx, this.getTerrainHeight(wx, wz) + 0.05, wz);
      this._ghostTargetQuat.setFromAxisAngle(X_AXIS, -Math.PI / 2);
    } else {
      const ud = hit.userData;
      if (ud && Number.isInteger(ud.gx) && Number.isInteger(ud.gy) && Number.isInteger(ud.gz)) {
        const { wx, wz } = cellCenterXZ(ud.gx, ud.gz);
        this._tmpVec.set(wx, ud.gy * LEVEL_H + LEVEL_H * 0.5, wz);
      } else {
        hit.mesh.getWorldPosition(this._tmpVec);
      }
      const n = hit.normal;
      this._ghostTargetPos.set(this._tmpVec.x + n.x * (CELL * 0.48), this._tmpVec.y + n.y * (LEVEL_H * 0.5 + 0.04), this._tmpVec.z + n.z * (CELL * 0.48));
      this._ghostTargetQuat.setFromUnitVectors(PLANE_N, n);
    }
    if (!this.ghostMesh.visible) {
      this.ghostMesh.position.copy(this._ghostTargetPos);
      this.ghostMesh.quaternion.copy(this._ghostTargetQuat);
      this.ghostMesh.visible = true;
      this._ghostMoving = false;
    } else {
      this._ghostMoving = true;
    }
    this.engine.requestRender();
  }

  _startLongPress(clientX, clientY, hit) {
    this._cancelLongPress();
    if (!this._ps || this.interactionLocked) return;
    this._ps.lpPending = true;
    this._ps.downHit = hit;
    if (this.ringEl && this.progressEl) {
      Object.assign(this.ringEl.style, { left: `${clientX}px`, top: `${clientY}px`, display: 'block' });
      this.progressEl.style.strokeDashoffset = String(RING_CIRC);
    }
    this._lpTimer = window.setTimeout(() => {
      const ps = this._ps;
      if (!ps || this.interactionLocked || ps.moved || this._activePointers.size > 1) return;
      ps.lpDone = true;
      ps.lpPending = false;
      this._hideRing();
      navigator.vibrate?.(15);
      this.onLongPress(ps.downHit);
      this.ghostMesh.visible = false;
      this.engine.requestRender();
    }, LONG_PRESS_MS);
    this.engine.requestRender();
  }

  _hideRing() {
    if (this.ringEl) this.ringEl.style.display = 'none';
    if (this.progressEl) this.progressEl.style.strokeDashoffset = String(RING_CIRC);
  }

  _cancelLongPress() {
    if (this._lpTimer !== null) { clearTimeout(this._lpTimer); this._lpTimer = null; }
    if (this._ps) this._ps.lpPending = false;
    this._hideRing();
  }

  _onDown(e) {
    this._activePointers.add(e.pointerId);
    if (this.interactionLocked) return this._clearEditInteraction();
    if (this._activePointers.size > 1) {
      this._cancelLongPress();
      this._ps = null;
      return this._updateGhost(null);
    }
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;

    const isDem = this.isDemolishMode() || e.button === 2;
    const hit = this._raycastAt(e.clientX, e.clientY, isDem);
    const lpHit = isDem ? hit : this._raycastAt(e.clientX, e.clientY, true);
    this._ps = {
      id: e.pointerId, type: e.pointerType, button: e.button, x: e.clientX, y: e.clientY,
      downTime: performance.now(), moved: false, lpPending: false, lpDone: false, downHit: hit
    };
    this._updateGhost(hit, hit?.type === 'block');
    if (lpHit?.type === 'block' && e.button !== 2) this._startLongPress(e.clientX, e.clientY, lpHit);
  }

  _onMove(e) {
    if (this.interactionLocked) return this._updateGhost(null);
    const ps = this._ps;
    if (ps && ps.id === e.pointerId) {
      const maxMove = ps.type === 'mouse' ? 6 : 10;
      if (!ps.moved && Math.hypot(e.clientX - ps.x, e.clientY - ps.y) >= maxMove) {
        ps.moved = true;
        this._cancelLongPress();
        this._updateGhost(null);
      }
      return;
    }
    if (e.pointerType === 'mouse' && this._activePointers.size === 0 && e.target === this.domElement) {
      const isDem = this.isDemolishMode();
      this._updateGhost(this._raycastAt(e.clientX, e.clientY, isDem), isDem);
    }
  }

  _onUp(e) {
    this._activePointers.delete(e.pointerId);
    if (this.interactionLocked) return this._clearEditInteraction();
    const ps = this._ps;
    if (!ps || ps.id !== e.pointerId) return;
    this._cancelLongPress();
    this._ps = null;

    const dist = Math.hypot(e.clientX - ps.x, e.clientY - ps.y), elapsed = performance.now() - ps.downTime;
    const isTouch = ps.type !== 'mouse';
    if (!ps.lpDone && !ps.moved && (isTouch ? dist < 10 && elapsed < 220 : dist < 6)) {
      const isRight = !isTouch && ps.button === 2;
      const isDem = isRight || this.isDemolishMode();
      const hit = this._raycastAt(e.clientX, e.clientY, isDem);
      if (hit) isRight ? (hit.type === 'block' && this.onRightClick(hit)) : this.onTap(hit);
      this._updateGhost(isTouch ? null : this._raycastAt(e.clientX, e.clientY, this.isDemolishMode()), this.isDemolishMode());
    }
  }

  _onCancel(e) {
    this._activePointers.delete(e.pointerId);
    if (this._ps?.id === e.pointerId) { this._cancelLongPress(); this._ps = null; }
  }

  dispose() {
    this._cancelLongPress();
    this._unsubFrame?.();
    Object.entries(this._ctrlHandlers).forEach(([ev, fn]) => this.controls.removeEventListener(ev, fn));
    this._domHandlers.forEach(([t, ev, fn]) => t.removeEventListener(ev, fn));
    this.controls.dispose();
    this.engine.scene.remove(this.ghostMesh);
    this._ghostGeo.dispose(); this._ghostMat.dispose(); this._ghostTex.dispose();
  }
}
