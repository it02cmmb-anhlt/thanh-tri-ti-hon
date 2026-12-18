import * as THREE from 'three';
import { WATER_LEVEL } from '../core/constants.js';

const SKY_VERT = `
varying vec3 vWorldDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const SKY_FRAG = `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunGlow;
uniform float uSunSize;
varying vec3 vWorldDir;
void main() {
  vec3 dir = normalize(vWorldDir);
  float h = pow(1.0 - clamp(dir.y, 0.0, 1.0), 2.35);
  vec3 col = mix(uZenith, uHorizon, h);
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  col += uSunColor * pow(sunAmt, uSunSize) * uSunGlow;
  col += uSunColor * smoothstep(0.9965, 0.9994, sunAmt) * (uSunGlow * 1.15);
  gl_FragColor = vec4(col, 1.0);
}`;

const OCEAN_VERT = `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const OCEAN_FRAG = `
uniform float uTime;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunGlint;
uniform float uFoamOpacity;
uniform float uIslandRadius;
varying vec3 vWorldPos;
void main() {
  vec2 p = vWorldPos.xz;
  float dist = length(p);
  float w1 = sin(p.x * 0.42 + uTime * 1.25) * cos(p.y * 0.36 - uTime * 0.95);
  float w2 = sin((p.x + p.y) * 0.72 - uTime * 1.55);
  vec3 N = normalize(vec3((w1 * 0.055 + w2 * 0.03), 1.0, (w1 * 0.045 - w2 * 0.035)));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 baseWater = mix(uShallowColor, uDeepColor, smoothstep(13.0, 38.0, dist));
  vec3 col = mix(baseWater, uHorizonColor, fresnel * 0.36);

  float waveSpec = pow(max(dot(reflect(-L, N), V), 0.0), 42.0);
  col += uSunColor * waveSpec * uSunGlint;

  float ang = atan(p.y, p.x);
  float foamWave = sin(uTime * 1.65 - dist * 3.4 + ang * 6.0) * 0.5 + 0.5;
  float shoreBand = 1.0 - smoothstep(0.0, 0.85, abs(dist - uIslandRadius - foamWave * 0.25));
  float innerRing = (1.0 - smoothstep(0.0, 0.55, abs(dist - (uIslandRadius - 0.55)))) * (0.45 + 0.55 * foamWave);
  col = mix(col, vec3(0.99, 0.97, 0.93), clamp(max(shoreBand, innerRing) * uFoamOpacity, 0.0, 0.85));

  float camDist = length(cameraPosition.xz - vWorldPos.xz);
  col = mix(col, uHorizonColor, smoothstep(140.0, 960.0, camDist));
  gl_FragColor = vec4(col, 1.0);
}`;

const ZENITH_DAY = new THREE.Color('#479be6');
const ZENITH_DUSK = new THREE.Color('#4d5e91');
const ZENITH_NIGHT = new THREE.Color('#070d20');
const SHALLOW_DAY = new THREE.Color('#4bc4cc');
const SHALLOW_DUSK = new THREE.Color('#2c94a8');
const SHALLOW_NIGHT = new THREE.Color('#14476e');
const CLOUD_DAY = new THREE.Color('#ffffff');
const CLOUD_DUSK = new THREE.Color('#ffd9c0');
const CLOUD_NIGHT = new THREE.Color('#263759');
const SUN_GLOW_DAY = new THREE.Color('#fff5cc');
const SUN_GLOW_DUSK = new THREE.Color('#ffaa5e');
const MOON_GLOW_NIGHT = new THREE.Color('#b6d6ff');

/**
 * Renders the gradient sky dome, twinkling stars, drifting clouds, gliding seagulls,
 * and animated infinite ocean shader around the island.
 */
export class SkyAndOcean {
  constructor({ parentGroup }) {
    this.parentGroup = parentGroup;
    this.group = new THREE.Group();
    this.group.name = 'SkyAndOcean';
    this.parentGroup.add(this.group);

    this._disposables = [];
    this._clouds = [];
    this._birds = [];

    this._buildSkyDome();
    this._buildStars();
    this._buildClouds();
    this._buildBirds();
    this._buildOcean();
  }

  _track(res) { this._disposables.push(res); return res; }

  _buildSkyDome() {
    const geo = this._track(new THREE.SphereGeometry(1800, 32, 20));
    this.skyMat = this._track(new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: ZENITH_DUSK.clone() },
        uHorizon: { value: new THREE.Color('#f0b692') },
        uSunDir: { value: new THREE.Vector3(0.6, 0.4, 0.6) },
        uSunColor: { value: SUN_GLOW_DUSK.clone() },
        uSunGlow: { value: 0.72 },
        uSunSize: { value: 18.0 }
      }
    }));
    this.skyMesh = new THREE.Mesh(geo, this.skyMat);
    this.skyMesh.renderOrder = -2;
    this.group.add(this.skyMesh);
  }

  _buildStars() {
    const count = 260;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = ((i * 73) % 1000) / 1000;
      const v = ((i * 197 + 31) % 1000) / 1000;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(0.14 + v * 0.86);
      const r = 1520;
      pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      pos[i * 3 + 1] = Math.cos(phi) * r;
      pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    }
    const geo = this._track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = this._track(new THREE.PointsMaterial({
      color: '#f8fafc', size: 7.5, transparent: true, opacity: 0, depthWrite: false, fog: false
    }));
    this.stars = new THREE.Points(geo, this.starMat);
    this.stars.visible = false;
    this.group.add(this.stars);
  }

  _buildClouds() {
    this.cloudMat = this._track(new THREE.MeshLambertMaterial({ color: '#ffd9c0', flatShading: false, fog: false }));
    const puffGeo = this._track(new THREE.IcosahedronGeometry(1.0, 2));
    for (let i = 0; i < 10; i++) {
      const cluster = new THREE.Group();
      const puffs = [[0, 0, 0, 2.2], [-1.7, -0.35, 0.25, 1.5], [1.75, -0.25, -0.2, 1.65], [0.5, 0.45, 0.4, 1.4]];
      puffs.forEach(([px, py, pz, r]) => {
        const m = new THREE.Mesh(puffGeo, this.cloudMat);
        m.position.set(px, py, pz);
        m.scale.set(r * 1.25, r * 0.72, r * 0.95);
        cluster.add(m);
      });
      const angle = (i / 10) * Math.PI * 2;
      const radius = 54 + (i % 4) * 18;
      const y = 24 + (i % 3) * 4.5;
      const sc = 0.85 + (i % 3) * 0.28;
      cluster.scale.setScalar(sc);
      this.group.add(cluster);
      this._clouds.push({ group: cluster, angle, radius, y, speed: 0.014 + (i % 3) * 0.005 });
    }
  }

  _buildBirds() {
    this.birdMat = this._track(new THREE.MeshBasicMaterial({ color: '#f8fafc', side: THREE.DoubleSide }));
    const wingGeo = this._track(new THREE.PlaneGeometry(0.42, 0.14));
    for (let i = 0; i < 5; i++) {
      const bird = new THREE.Group();
      const left = new THREE.Mesh(wingGeo, this.birdMat);
      left.position.x = -0.2;
      const right = new THREE.Mesh(wingGeo, this.birdMat);
      right.position.x = 0.2;
      bird.add(left, right);
      this.group.add(bird);
      this._birds.push({
        group: bird, left, right,
        angle: (i / 5) * Math.PI * 2,
        radius: 13.5 + (i % 3) * 3.6,
        y: 12.5 + (i % 3) * 2.1,
        speed: 0.22 + (i % 2) * 0.05,
        phase: i * 1.3
      });
    }
  }

  _buildOcean() {
    const geo = this._track(new THREE.CircleGeometry(2200, 72));
    geo.rotateX(-Math.PI / 2);
    this.oceanMat = this._track(new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uDeepColor: { value: new THREE.Color('#227cb8') },
        uShallowColor: { value: SHALLOW_DUSK.clone() },
        uHorizonColor: { value: new THREE.Color('#f0b692') },
        uSunDir: { value: new THREE.Vector3(0.6, 0.4, 0.6) },
        uSunColor: { value: SUN_GLOW_DUSK.clone() },
        uSunGlint: { value: 0.55 },
        uFoamOpacity: { value: 0.34 },
        uIslandRadius: { value: 15.4 }
      }
    }));
    this.waterMesh = new THREE.Mesh(geo, this.oceanMat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.group.add(this.waterMesh);
  }

  setTimeOfDay(t, sunPosition, horizonColor, deepWaterColor, foamOpacity) {
    const low = t <= 0.5;
    const a = low ? t / 0.5 : (t - 0.5) / 0.5;
    const z0 = low ? ZENITH_DAY : ZENITH_DUSK;
    const z1 = low ? ZENITH_DUSK : ZENITH_NIGHT;
    const s0 = low ? SHALLOW_DAY : SHALLOW_DUSK;
    const s1 = low ? SHALLOW_DUSK : SHALLOW_NIGHT;
    const c0 = low ? CLOUD_DAY : CLOUD_DUSK;
    const c1 = low ? CLOUD_DUSK : CLOUD_NIGHT;
    const g0 = low ? SUN_GLOW_DAY : SUN_GLOW_DUSK;
    const g1 = low ? SUN_GLOW_DUSK : MOON_GLOW_NIGHT;

    this.skyMat.uniforms.uZenith.value.copy(z0).lerp(z1, a);
    this.skyMat.uniforms.uHorizon.value.copy(horizonColor);
    this.skyMat.uniforms.uSunDir.value.copy(sunPosition).normalize();
    this.skyMat.uniforms.uSunColor.value.copy(g0).lerp(g1, a);
    this.skyMat.uniforms.uSunGlow.value = THREE.MathUtils.lerp(0.65, 0.42, t);
    this.skyMat.uniforms.uSunSize.value = THREE.MathUtils.lerp(24.0, 14.0, Math.sin(t * Math.PI));

    this.oceanMat.uniforms.uDeepColor.value.copy(deepWaterColor);
    this.oceanMat.uniforms.uShallowColor.value.copy(s0).lerp(s1, a);
    this.oceanMat.uniforms.uHorizonColor.value.copy(horizonColor);
    this.oceanMat.uniforms.uSunDir.value.copy(sunPosition).normalize();
    this.oceanMat.uniforms.uSunColor.value.copy(g0).lerp(g1, a);
    this.oceanMat.uniforms.uSunGlint.value = THREE.MathUtils.lerp(0.68, 0.25, t);
    this.oceanMat.uniforms.uFoamOpacity.value = foamOpacity;

    this.cloudMat.color.copy(c0).lerp(c1, a);
    const nightAlpha = THREE.MathUtils.smoothstep(t, 0.58, 0.92);
    this.starMat.opacity = nightAlpha * 0.9;
    this.stars.visible = nightAlpha > 0.02;
    this._birds.forEach((b) => { b.group.visible = nightAlpha < 0.65; });
  }

  update(_dt, elapsed, cameraPos) {
    this.oceanMat.uniforms.uTime.value = elapsed;
    if (cameraPos) {
      this.skyMesh.position.copy(cameraPos);
      this.stars.position.copy(cameraPos);
      this.waterMesh.position.set(cameraPos.x, WATER_LEVEL, cameraPos.z);
    }
    for (let i = 0; i < this._clouds.length; i++) {
      const c = this._clouds[i];
      const ang = c.angle + elapsed * c.speed;
      c.group.position.set(Math.cos(ang) * c.radius, c.y + Math.sin(elapsed * 0.3 + i) * 0.4, Math.sin(ang) * c.radius);
      c.group.rotation.y = -ang;
    }
    for (let i = 0; i < this._birds.length; i++) {
      const b = this._birds[i];
      if (!b.group.visible) continue;
      const ang = b.angle + elapsed * b.speed;
      const x = Math.cos(ang) * b.radius, z = Math.sin(ang) * b.radius;
      b.group.position.set(x, b.y + Math.sin(elapsed * 0.9 + b.phase) * 0.6, z);
      b.group.rotation.y = Math.atan2(-(-Math.sin(ang)), -Math.cos(ang));
      const flap = Math.sin(elapsed * 5.2 + b.phase) * 0.45;
      b.left.rotation.z = flap;
      b.right.rotation.z = -flap;
    }
  }

  dispose() {
    this.parentGroup.remove(this.group);
    this._disposables.forEach((item) => item.dispose());
    this._disposables.length = 0;
    this._clouds.length = 0;
    this._birds.length = 0;
  }
}
