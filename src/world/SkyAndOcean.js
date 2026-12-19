import * as THREE from 'three';
import { WATER_LEVEL } from '../core/constants.js';
import { safeMergeGeometries } from '../mesher/OrganicDeformer.js';
import { createSoftGlowCanvas } from '../textures/DetailTextures.js';

const SKY_VERT = `varying vec3 vWorldDir; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWorldDir = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const SKY_FRAG = `uniform vec3 uZenith, uHorizon, uSunDir, uSunColor; uniform float uSunGlow, uSunSize; varying vec3 vWorldDir;
void main(){
  vec3 dir = normalize(vWorldDir);
  vec3 col = mix(uZenith, uHorizon, pow(1.0 - clamp(dir.y, 0.0, 1.0), 2.25));
  col += uSunColor * exp(-pow(abs(dir.y - 0.03) * 8.5, 2.0)) * (uSunGlow * 0.24);
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  col += uSunColor * pow(sunAmt, uSunSize) * uSunGlow + uSunColor * smoothstep(0.9965, 0.9994, sunAmt) * (uSunGlow * 1.15);
  gl_FragColor = vec4(col, 1.0);
}`;
const OCEAN_VERT = `varying vec3 vWorldPos; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWorldPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const OCEAN_FRAG = `uniform float uTime, uSunGlint, uFoamOpacity, uIslandRadius; uniform vec3 uDeepColor, uShallowColor, uHorizonColor, uSunDir, uSunColor; varying vec3 vWorldPos;
void main(){
  vec2 p = vWorldPos.xz; float dist = length(p), ang = atan(p.y, p.x);
  float camDist = length(cameraPosition.xz - p);
  float waveFade = 1.0 - smoothstep(22.0, 120.0, camDist);
  float effDist = dist + sin(ang * 3.0) * 0.38 + cos(ang * 5.0 + 0.7) * 0.22;
  float w1 = sin(p.x * 0.42 + uTime * 1.25) * cos(p.y * 0.36 - uTime * 0.95);
  float w2 = sin((p.x + p.y) * 0.72 - uTime * 1.55);
  float w3 = sin(p.x * 1.35 - p.y * 1.1 + uTime * 2.1);
  vec3 N = normalize(vec3((w1 * 0.055 + w2 * 0.03 + w3 * 0.014) * waveFade, 1.0, (w1 * 0.045 - w2 * 0.035 + w3 * 0.012) * waveFade));
  vec3 V = normalize(cameraPosition - vWorldPos), L = normalize(uSunDir);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 col = mix(mix(uShallowColor, uDeepColor, smoothstep(uIslandRadius - 1.8, 38.0, effDist)), uHorizonColor, fresnel * 0.36);
  float caustic = pow(max(0.0, sin(p.x * 1.1 + uTime * 0.9) * cos(p.y * 1.1 - uTime * 0.8)), 3.0);
  col += uShallowColor * caustic * (1.0 - smoothstep(uIslandRadius - 1.2, uIslandRadius + 4.5, effDist)) * 0.16;
  col += uSunColor * pow(max(dot(reflect(-L, N), V), 0.0), 42.0) * uSunGlint * waveFade;
  float foamWave = sin(uTime * 1.65 - effDist * 3.4 + ang * 6.0) * 0.5 + 0.5;
  float shoreBand = 1.0 - smoothstep(0.0, 0.82, abs(effDist - uIslandRadius - foamWave * 0.24));
  float innerRing = (1.0 - smoothstep(0.0, 0.52, abs(effDist - (uIslandRadius - 0.52)))) * (0.45 + 0.55 * foamWave);
  float outerRipple = (1.0 - smoothstep(0.0, 0.38, abs(effDist - (uIslandRadius + 1.15 - foamWave * 0.18)))) * 0.36;
  col = mix(col, vec3(0.99, 0.97, 0.93), clamp(max(max(shoreBand, innerRing), outerRipple) * uFoamOpacity, 0.0, 0.85));
  gl_FragColor = vec4(mix(col, uHorizonColor, smoothstep(140.0, 960.0, camDist)), 1.0);
}`;

const ZENITH_DAY = new THREE.Color('#479be6');
const ZENITH_DUSK = new THREE.Color('#4d5e91');
const ZENITH_NIGHT = new THREE.Color('#070d20');
const SHALLOW_DAY = new THREE.Color('#4bc4cc');
const SHALLOW_DUSK = new THREE.Color('#2c94a8');
const SHALLOW_NIGHT = new THREE.Color('#14476e');
const CLOUD_DAY = new THREE.Color('#ffffff');
const CLOUD_DUSK = new THREE.Color('#ffebd8');
const CLOUD_NIGHT = new THREE.Color('#354c78');
const SUN_GLOW_DAY = new THREE.Color('#fff5cc');
const SUN_GLOW_DUSK = new THREE.Color('#ffaa5e');
const MOON_GLOW_NIGHT = new THREE.Color('#b6d6ff');

function buildSweptWingGeometry(side) {
  const s = side;
  const verts = new Float32Array([
    0, 0, -0.09,   s * 0.26, 0.03, -0.06,  s * 0.24, 0.02, 0.08,
    0, 0, -0.09,   s * 0.24, 0.02, 0.08,   0, 0, 0.07,
    s * 0.26, 0.03, -0.06,  s * 0.56, -0.02, 0.08,  s * 0.24, 0.02, 0.08
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Renders the gradient sky dome, soft twinkling stars, merged gradient clouds, gliding gulls,
 * and undulating infinite ocean shader around the island.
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
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      side: THREE.BackSide, depthWrite: false, fog: false,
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
    this.skyMesh.renderOrder = -3;
    this.group.add(this.skyMesh);
  }

  _buildStars() {
    const count = 260;
    const pos = new Float32Array(count * 3);
    const cols = new Float32Array(count * 3);
    const tmp = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const u = ((i * 73) % 1000) / 1000;
      const v = ((i * 197 + 31) % 1000) / 1000;
      const theta = u * Math.PI * 2, phi = Math.acos(0.14 + v * 0.86), r = 1520;
      pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      pos[i * 3 + 1] = Math.cos(phi) * r;
      pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
      tmp.set(i % 4 === 0 ? '#fff1d0' : i % 3 === 0 ? '#cfe3ff' : '#f8fafc');
      cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
    }
    const geo = this._track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const starCanvas = createSoftGlowCanvas('#ffffff', 'rgba(235,244,255,0.65)', 'rgba(200,220,255,0)');
    const starTex = starCanvas ? this._track(new THREE.CanvasTexture(starCanvas)) : null;
    this.starMat = this._track(new THREE.PointsMaterial({
      color: '#ffffff', map: starTex, vertexColors: true, size: 14.0,
      transparent: true, opacity: 0, depthWrite: false, fog: false
    }));
    this.stars = new THREE.Points(geo, this.starMat);
    this.stars.renderOrder = -2;
    this.stars.visible = false;
    this.group.add(this.stars);
  }

  _buildClouds() {
    this.cloudMat = this._track(new THREE.MeshBasicMaterial({
      color: '#ffebd8', vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false, fog: false
    }));
    // Flat-bottomed asymmetric cumulus silhouette (local +X faces broadside along horizon)
    const puffPresets = [
      [-4.6, -0.32, 0.12, 1.55], [-2.3, -0.24, -0.18, 2.05], [0.2, -0.2, 0.14, 2.35],
      [2.6, -0.25, -0.14, 1.95], [4.7, -0.34, 0.1, 1.45],
      [-1.2, 0.78, 0.08, 1.85], [1.15, 0.58, -0.08, 1.55]
    ];
    for (let i = 0; i < 10; i++) {
      const flip = i % 2 === 0 ? 1 : -1;
      const parts = puffPresets.map(([px, py, pz, r], idx) => {
        const g = new THREE.IcosahedronGeometry(1.0, 2);
        const squash = idx >= 5 ? 0.64 : 0.44;
        g.scale(r * 1.28, r * squash, r * 0.72);
        g.translate(px * flip, py, pz);
        return g;
      });
      const merged = safeMergeGeometries(parts);
      if (!merged) continue;
      // Gently flatten cumulus base & apply cool-shaded bottom -> bright sunlit top gradient
      const pos = merged.getAttribute('position');
      const vcols = new Float32Array(pos.count * 3);
      for (let v = 0; v < pos.count; v++) {
        let py = pos.getY(v);
        if (py < -0.55) {
          py = -0.55 + (py + 0.55) * 0.32;
          pos.setY(v, py);
        }
        const t = THREE.MathUtils.clamp((py + 0.8) / 2.6, 0, 1);
        vcols[v * 3] = THREE.MathUtils.lerp(0.84, 1.0, t);
        vcols[v * 3 + 1] = THREE.MathUtils.lerp(0.88, 1.0, t);
        vcols[v * 3 + 2] = THREE.MathUtils.lerp(0.95, 1.0, t);
      }
      pos.needsUpdate = true;
      merged.setAttribute('color', new THREE.BufferAttribute(vcols, 3));
      this._track(merged);

      const mesh = new THREE.Mesh(merged, this.cloudMat);
      mesh.renderOrder = -1;
      const angle = (i / 10) * Math.PI * 2;
      const radius = 54 + (i % 4) * 18;
      const y = 24 + (i % 3) * 4.5;
      mesh.scale.setScalar(0.85 + (i % 3) * 0.28);
      this.group.add(mesh);
      this._clouds.push({ group: mesh, angle, radius, y, speed: 0.014 + (i % 3) * 0.005 });
    }
  }

  _buildBirds() {
    this.birdMat = this._track(new THREE.MeshBasicMaterial({ color: '#fbfaf6', side: THREE.DoubleSide }));
    const leftGeo = this._track(buildSweptWingGeometry(-1));
    const rightGeo = this._track(buildSweptWingGeometry(1));
    const bodyGeo = this._track(new THREE.ConeGeometry(0.055, 0.28, 6));
    bodyGeo.rotateX(Math.PI * 0.5);
    const flock = [
      [0.15, 13.5, 12.6, 0.19], [0.42, 15.2, 13.9, 0.19], [0.71, 17.0, 13.2, 0.18],
      [1.02, 14.8, 15.4, 0.17], [1.34, 19.6, 16.2, 0.16],
      [3.35, 16.4, 14.8, 0.2], [3.68, 18.8, 16.8, 0.18], [4.05, 22.0, 17.9, 0.15],
      [4.42, 24.4, 18.4, 0.14]
    ];
    for (let i = 0; i < flock.length; i++) {
      const [angle, radius, y, speed] = flock[i];
      const bird = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, this.birdMat);
      const left = new THREE.Mesh(leftGeo, this.birdMat);
      const right = new THREE.Mesh(rightGeo, this.birdMat);
      bird.add(body, left, right);
      this.group.add(bird);
      this._birds.push({ group: bird, left, right, angle, radius, y, speed, phase: i * 1.17 });
    }
  }

  _buildOcean() {
    const geo = this._track(new THREE.CircleGeometry(2200, 72));
    geo.rotateX(-Math.PI / 2);
    this.oceanMat = this._track(new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG, fog: false,
      uniforms: {
        uTime: { value: 0 },
        uDeepColor: { value: new THREE.Color('#227cb8') },
        uShallowColor: { value: SHALLOW_DUSK.clone() },
        uHorizonColor: { value: new THREE.Color('#f0b692') },
        uSunDir: { value: new THREE.Vector3(0.6, 0.4, 0.6) },
        uSunColor: { value: SUN_GLOW_DUSK.clone() },
        uSunGlint: { value: 0.55 },
        uFoamOpacity: { value: 0.34 },
        uIslandRadius: { value: 15.16 }
      }
    }));
    this.waterMesh = new THREE.Mesh(geo, this.oceanMat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.group.add(this.waterMesh);
  }

  setTimeOfDay(t, sunPosition, horizonColor, deepWaterColor, foamOpacity) {
    const low = t <= 0.5, a = low ? t / 0.5 : (t - 0.5) / 0.5;
    const z0 = low ? ZENITH_DAY : ZENITH_DUSK, z1 = low ? ZENITH_DUSK : ZENITH_NIGHT;
    const s0 = low ? SHALLOW_DAY : SHALLOW_DUSK, s1 = low ? SHALLOW_DUSK : SHALLOW_NIGHT;
    const c0 = low ? CLOUD_DAY : CLOUD_DUSK, c1 = low ? CLOUD_DUSK : CLOUD_NIGHT;
    const g0 = low ? SUN_GLOW_DAY : SUN_GLOW_DUSK, g1 = low ? SUN_GLOW_DUSK : MOON_GLOW_NIGHT;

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
    this.cloudMat.opacity = low ? THREE.MathUtils.lerp(0.78, 0.70, a) : THREE.MathUtils.lerp(0.70, 0.40, a);
    const nightAlpha = THREE.MathUtils.smoothstep(t, 0.58, 0.92);
    this.starMat.opacity = nightAlpha * 0.92;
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
      const c = this._clouds[i], ang = c.angle + elapsed * c.speed;
      c.group.position.set(Math.cos(ang) * c.radius, c.y + Math.sin(elapsed * 0.3 + i) * 0.4, Math.sin(ang) * c.radius);
      // Tangential alignment keeps every cloud's wide +X axis facing broadside around 360 deg
      c.group.rotation.y = Math.PI * 0.5 - ang;
    }
    for (let i = 0; i < this._birds.length; i++) {
      const b = this._birds[i];
      if (!b.group.visible) continue;
      const ang = b.angle + elapsed * b.speed;
      b.group.position.set(Math.cos(ang) * b.radius, b.y + Math.sin(elapsed * 0.9 + b.phase) * 0.6, Math.sin(ang) * b.radius);
      b.group.rotation.y = Math.atan2(-(-Math.sin(ang)), -Math.cos(ang));
      const flap = Math.sin(elapsed * 5.2 + b.phase) * 0.45;
      b.left.rotation.z = flap; b.right.rotation.z = -flap;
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
