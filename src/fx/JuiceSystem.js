import * as THREE from 'three';
import { createSoftGlowCanvas } from '../textures/DetailTextures.js';

const BOUNCE_DURATION = 0.26;
const MAX_DUST = 96;
const FIREFLY_COUNT = 48;
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/**
 * Game-feel FX manager: 0.26s easeOutBack cell bounces, single-InstancedMesh dust pool,
 * nighttime fireflies, and windmill rotor spinning with On-Demand Rendering support.
 */
export class JuiceSystem {
  constructor(engine) {
    this.engine = engine;
    this.scene = engine.scene;

    this._bounces = new Map();
    this._windmillRotors = [];
    this._mixers = [];
    this._ambientUpdaters = [];
    this._dummy = new THREE.Object3D();
    this._activeDustCount = 0;
    this._fireflyOpacity = 0;

    this._initDustPool();
    this._initFireflies();

    this._unsubFrame = engine.onFrame((dt, elapsed) => this._update(dt, elapsed));
  }

  _initDustPool() {
    this._dustGeo = new THREE.IcosahedronGeometry(0.18, 1);
    this._dustMat = new THREE.MeshStandardMaterial({
      color: '#fbf4e4',
      roughness: 0.92,
      metalness: 0.0,
      flatShading: false
    });
    this.dustMesh = new THREE.InstancedMesh(this._dustGeo, this._dustMat, MAX_DUST);
    this.dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dustMesh.frustumCulled = false;

    this._dustPool = [];
    for (let i = 0; i < MAX_DUST; i++) {
      this.dustMesh.setMatrixAt(i, ZERO_MATRIX);
      this._dustPool.push({
        active: false,
        age: 0,
        life: 0.42,
        px: 0, py: 0, pz: 0,
        vx: 0, vy: 0, vz: 0,
        scale: 1
      });
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.dustMesh);
  }

  _initFireflies() {
    const positions = new Float32Array(FIREFLY_COUNT * 3);
    this._fireflySeeds = [];
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const ang = (i / FIREFLY_COUNT) * Math.PI * 2 + Math.sin(i * 19.3) * 0.6;
      const rad = 2.6 + ((i * 37) % 100) / 100 * 12.8;
      const bx = Math.cos(ang) * rad;
      const by = 0.7 + ((i * 53) % 100) / 100 * 5.2;
      const bz = Math.sin(ang) * rad;
      positions[i * 3] = bx;
      positions[i * 3 + 1] = by;
      positions[i * 3 + 2] = bz;
      this._fireflySeeds.push({
        bx, by, bz,
        phase: (i * 1.618) % (Math.PI * 2),
        speed: 0.65 + (i % 5) * 0.14
      });
    }

    this._fireflyGeo = new THREE.BufferGeometry();
    this._fireflyGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const glowCanvas = createSoftGlowCanvas('#fffbe0', 'rgba(255,216,86,0.58)', 'rgba(255,175,30,0)');
    this._fireflyTex = glowCanvas ? new THREE.CanvasTexture(glowCanvas) : null;
    this._fireflyMat = new THREE.PointsMaterial({
      color: '#ffdf5d',
      map: this._fireflyTex,
      size: 0.54,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.fireflies = new THREE.Points(this._fireflyGeo, this._fireflyMat);
    this.fireflies.visible = false;
    this.scene.add(this.fireflies);
  }

  triggerBounce(object3D) {
    if (!object3D) return;
    object3D.scale.set(0.32, 0.24, 0.32);
    this._bounces.set(object3D, 0);
    this.engine.requestRender();
  }

  spawnDustBurst(worldPos, isRemove = false) {
    const count = isRemove ? 14 : 11;
    let spawned = 0;
    for (let i = 0; i < MAX_DUST && spawned < count; i++) {
      const p = this._dustPool[i];
      if (p.active) continue;
      const ang = (spawned / count) * Math.PI * 2 + Math.random() * 0.28;
      const speed = (isRemove ? 1.95 : 1.55) + Math.random() * 0.9;
      p.active = true;
      p.age = 0;
      p.life = 0.36 + Math.random() * 0.16;
      p.px = worldPos.x + Math.cos(ang) * 0.68;
      p.py = worldPos.y + (isRemove ? 0.55 : 0.16);
      p.pz = worldPos.z + Math.sin(ang) * 0.68;
      p.vx = Math.cos(ang) * speed;
      p.vy = (isRemove ? 1.15 : 0.72) + Math.random() * 0.65;
      p.vz = Math.sin(ang) * speed;
      p.scale = (isRemove ? 0.92 : 0.78) + Math.random() * 0.42;
      spawned += 1;
      this._activeDustCount += 1;
    }
    if (spawned > 0) this.engine.requestRender();
  }

  setWindmillRotors(rotors) {
    this._windmillRotors = rotors || [];
    if (this._windmillRotors.length > 0) this.engine.requestRender();
  }

  setAnimationMixers(mixers) {
    this._mixers = mixers || [];
    if (this._mixers.length > 0) this.engine.requestRender();
  }

  setAmbientUpdaters(updaters) {
    this._ambientUpdaters = updaters || [];
    if (this._ambientUpdaters.length > 0) this.engine.requestRender();
  }

  setTimeOfDay(t) {
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    const nightAlpha = THREE.MathUtils.smoothstep(clamped, 0.62, 0.96);
    this._fireflyOpacity = nightAlpha * 0.78;
    this._fireflyMat.opacity = this._fireflyOpacity;
    this.fireflies.visible = this._fireflyOpacity > 0.01;
    if (this.fireflies.visible) this.engine.requestRender();
  }

  _update(dt, elapsed) {
    let busy = false;

    if (this._bounces.size > 0) {
      busy = true;
      const done = [];
      this._bounces.forEach((age, obj) => {
        const nextAge = age + dt;
        const u = Math.min(1, nextAge / BOUNCE_DURATION);
        if (u >= 1) {
          obj.scale.set(1, 1, 1);
          done.push(obj);
        } else {
          const eased = easeOutBack(u);
          const sXZ = 0.32 + 0.68 * eased;
          const sY = 0.24 + 0.76 * eased;
          obj.scale.set(sXZ, sY, sXZ);
          this._bounces.set(obj, nextAge);
        }
      });
      done.forEach((obj) => this._bounces.delete(obj));
    }

    if (this._activeDustCount > 0) {
      busy = true;
      let dirty = false;
      for (let i = 0; i < MAX_DUST; i++) {
        const p = this._dustPool[i];
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          this._activeDustCount = Math.max(0, this._activeDustCount - 1);
          this.dustMesh.setMatrixAt(i, ZERO_MATRIX);
          dirty = true;
          continue;
        }
        const ratio = p.age / p.life;
        const drag = Math.max(0, 1 - dt * 3.4);
        p.vx *= drag;
        p.vz *= drag;
        p.vy -= dt * 1.45;
        p.px += p.vx * dt;
        p.py = Math.max(0.05, p.py + p.vy * dt);
        p.pz += p.vz * dt;

        const sc = p.scale * Math.sin((1 - ratio) * Math.PI * 0.5);
        this._dummy.position.set(p.px, p.py, p.pz);
        this._dummy.scale.setScalar(Math.max(0.001, sc));
        this._dummy.updateMatrix();
        this.dustMesh.setMatrixAt(i, this._dummy.matrix);
        dirty = true;
      }
      if (dirty) this.dustMesh.instanceMatrix.needsUpdate = true;
    }

    if (this._fireflyOpacity > 0.01) {
      busy = true;
      const attr = this._fireflyGeo.getAttribute('position');
      for (let i = 0; i < FIREFLY_COUNT; i++) {
        const s = this._fireflySeeds[i];
        const t = elapsed * s.speed + s.phase;
        attr.setXYZ(i, s.bx + Math.sin(t * 0.9) * 0.65, s.by + Math.sin(t * 1.4) * 0.42, s.bz + Math.cos(t * 0.8) * 0.65);
      }
      attr.needsUpdate = true;
    }

    if (this._windmillRotors.length > 0) {
      busy = true;
      const spin = dt * 1.15;
      for (let i = 0; i < this._windmillRotors.length; i++) {
        this._windmillRotors[i].rotation.z -= spin;
      }
    }

    if (this._mixers.length > 0) {
      busy = true;
      for (let i = 0; i < this._mixers.length; i++) {
        this._mixers[i].update(dt);
      }
    }

    if (this._ambientUpdaters.length > 0) {
      busy = true;
      for (let i = 0; i < this._ambientUpdaters.length; i++) {
        this._ambientUpdaters[i](dt, elapsed);
      }
    }

    return busy;
  }

  dispose() {
    this._unsubFrame?.();
    this.scene.remove(this.dustMesh, this.fireflies);
    this._dustGeo.dispose();
    this._dustMat.dispose();
    this._fireflyGeo.dispose();
    this._fireflyTex?.dispose();
    this._fireflyMat.dispose();
    this._bounces.clear();
    this._windmillRotors = [];
    this._mixers = [];
    this._ambientUpdaters = [];
  }
}
