import * as THREE from 'three';
import { CELL } from '../core/constants.js';
import { safeMergeGeometries } from '../mesher/OrganicDeformer.js';
import { createWitchHatSpireGeometry } from '../mesher/RoofConnectorBuilder.js';

const MODEL_KEY_MAP = {
  windmill: 'windmill', stone_well: 'well', well: 'well', fountain: 'fountain', cart: 'cart',
  barrels: 'barrels', lantern: 'lantern', banner: 'banner', curvedFence: 'curvedFence',
  stoneBridge: 'stoneBridge', oak_tree: 'oakTree', oakTree: 'oakTree', cypressTree: 'cypressTree',
  bushMeadow: 'bushMeadow', mossyBoulder: 'mossyBoulder', shorelineReeds: 'shorelineReeds',
  alpaca: 'alpaca', duckFamily: 'duckFamily', connectorGarden: 'connectorGarden',
  gateArchway: 'gateArchway', wallIvy: 'wallIvy'
};

const pushPart = (buckets, key, geo) => { (buckets[key] ||= []).push(geo); };
const placed = (geo, x, y, z) => { geo.translate(x, y, z); return geo; };

/**
 * Clones a loaded .glb model at its authored CELL = 2.0 scale (without force-squashing),
 * sets shadow/sharedGlb/ignoreRaycast flags, and binds any embedded AnimationMixer clips.
 */
export function cloneGlbAsset(template, animations = [], materials = null, modelKey = '', opts = {}) {
  const wrapper = new THREE.Group();
  const model = template.clone(true);
  const scale = opts.scale ?? 1.0;

  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(model);
  if (Math.abs(box.min.y) > 0.02) {
    model.position.y -= box.min.y;
  }

  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = opts.castShadow ?? true;
    obj.receiveShadow = opts.receiveShadow ?? true;
    obj.userData.sharedGlb = true;
    if (opts.ignoreRaycast !== false) obj.userData.ignoreRaycast = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((m) => { if (m && 'flatShading' in m) m.flatShading = false; });
  });

  if (animations && animations.length > 0) {
    const mixer = new THREE.AnimationMixer(model);
    animations.forEach((clip) => mixer.clipAction(clip).play());
    wrapper.userData.mixer = mixer;
  }

  if (modelKey === 'lantern' && materials) {
    const lanternNode = model.getObjectByName('lantern');
    const bulbGeo = new THREE.SphereGeometry(0.11, 10, 8);
    const bulb = new THREE.Mesh(bulbGeo, materials.get('lanternGlow'));
    bulb.userData.ignoreRaycast = true;
    const haloMat = materials.get('lanternHalo');
    const halo = haloMat?.isSpriteMaterial ? new THREE.Sprite(haloMat) : null;
    if (halo) halo.userData.ignoreRaycast = true;

    if (lanternNode) {
      bulb.position.set(0, -0.24, 0);
      lanternNode.add(bulb);
      if (halo) { halo.position.set(0, -0.24, 0); halo.scale.setScalar(1.05); lanternNode.add(halo); }
    } else {
      bulb.position.set(0.38 * scale, 1.46 * scale, 0);
      wrapper.add(bulb);
      if (halo) { halo.position.set(0.38 * scale, 1.46 * scale, 0); halo.scale.setScalar(1.05 * scale); wrapper.add(halo); }
    }
  }

  wrapper.add(model);
  if (opts.rotY !== undefined) {
    wrapper.rotation.y = opts.rotY;
  } else {
    const rotSteps = opts.rotSteps ?? 0;
    wrapper.rotation.y = ((rotSteps % 4) + 4) % 4 * (Math.PI / 2);
  }
  return wrapper;
}

function appendSymmetricGableRoof(buckets, roofKey, width, span, height, yBase) {
  const halfSpan = span * 0.5;
  const slopeLen = Math.hypot(halfSpan, height);
  const pitch = Math.atan2(height, halfSpan);
  const tilt = -(Math.PI * 0.5 - pitch);

  for (let side = 0; side < 2; side++) {
    const plate = new THREE.BoxGeometry(width, slopeLen, 0.09);
    plate.rotateX(tilt);
    plate.translate(0, height * 0.5, halfSpan * 0.5);
    if (side === 1) plate.rotateY(Math.PI);
    pushPart(buckets, roofKey, placed(plate, 0, yBase, 0));
  }
  const ridge = new THREE.CylinderGeometry(0.075, 0.075, width + 0.08, 12);
  ridge.rotateZ(Math.PI / 2);
  pushPart(buckets, 'darkWood', placed(ridge, 0, yBase + height + 0.02, 0));
}

function appendWindmillParts(buckets, rotorBuckets, colorId) {
  pushPart(buckets, 'foundation', placed(new THREE.CylinderGeometry(1.16, 1.28, 0.32, 24), 0, 0.12, 0));
  pushPart(buckets, `wall:${colorId}`, placed(new THREE.CylinderGeometry(0.84, 1.12, 1.56, 24), 0, 0.86, 0));
  pushPart(buckets, `trim:${colorId}`, placed(new THREE.CylinderGeometry(0.68, 0.84, 1.52, 24), 0, 2.38, 0));
  pushPart(buckets, `roof:${colorId}`, placed(createWitchHatSpireGeometry(0.96, 1.32), 0, 3.12, 0));
  pushPart(buckets, 'darkWood', placed(new THREE.BoxGeometry(0.46, 0.76, 0.14), 0, 0.56, 1.02));
  pushPart(buckets, 'windowGlow', placed(new THREE.BoxGeometry(0.28, 0.36, 0.12), 0, 1.98, 0.79));

  const axle = new THREE.CylinderGeometry(0.1, 0.1, 0.42, 12);
  axle.rotateX(Math.PI / 2);
  pushPart(rotorBuckets, 'darkWood', axle);

  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    const spar = new THREE.BoxGeometry(0.085, 2.02, 0.085);
    spar.translate(0, 1.02, 0); spar.rotateZ(angle);
    pushPart(rotorBuckets, 'darkWood', spar);
    const sail = new THREE.BoxGeometry(0.46, 1.48, 0.028);
    sail.rotateY(0.16); sail.translate(0.24, 1.18, 0.03); sail.rotateZ(angle);
    pushPart(rotorBuckets, 'sailCloth', sail);
  }
}

function appendStoneWellParts(buckets, colorId) {
  pushPart(buckets, `wall:${colorId}`, placed(new THREE.CylinderGeometry(0.66, 0.74, 0.68, 22), 0, 0.34, 0));
  const rim = new THREE.TorusGeometry(0.66, 0.08, 10, 24);
  rim.rotateX(Math.PI / 2);
  pushPart(buckets, `trim:${colorId}`, placed(rim, 0, 0.68, 0));
  const water = new THREE.CircleGeometry(0.59, 20);
  water.rotateX(-Math.PI / 2);
  pushPart(buckets, 'wellWater', placed(water, 0, 0.69, 0));

  [-0.56, 0.56].forEach((px) => pushPart(buckets, 'darkWood', placed(new THREE.CylinderGeometry(0.06, 0.072, 1.28, 10), px, 0.96, 0)));
  const roller = new THREE.CylinderGeometry(0.065, 0.065, 1.2, 10);
  roller.rotateZ(Math.PI / 2);
  pushPart(buckets, 'oak', placed(roller, 0, 1.32, 0));
  pushPart(buckets, 'iron', placed(new THREE.CylinderGeometry(0.015, 0.015, 0.32, 6), 0, 1.14, 0));
  pushPart(buckets, 'oak', placed(new THREE.CylinderGeometry(0.11, 0.085, 0.22, 12), 0, 0.94, 0));
  appendSymmetricGableRoof(buckets, `roof:${colorId}`, 1.54, 1.24, 0.56, 1.5);
}

function appendOakTreeParts(buckets) {
  pushPart(buckets, 'darkWood', placed(new THREE.CylinderGeometry(0.2, 0.38, 1.48, 14), 0, 0.72, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const root = new THREE.CylinderGeometry(0.07, 0.14, 0.52, 8);
    root.rotateZ(0.65); root.rotateY(a);
    pushPart(buckets, 'darkWood', placed(root, Math.cos(a) * 0.26, 0.14, Math.sin(a) * 0.26));
  }
  const puffs = [
    [0, 1.92, 0, 0.96, 'foliage'], [0.54, 1.62, 0.36, 0.7, 'foliageLight'],
    [-0.54, 1.66, -0.3, 0.74, 'foliageLight'], [0.24, 2.42, -0.22, 0.66, 'foliage'],
    [-0.24, 1.58, 0.52, 0.64, 'foliage'], [0.12, 2.68, 0.18, 0.46, 'foliageLight']
  ];
  puffs.forEach(([x, y, z, r, mat]) => {
    const crown = new THREE.SphereGeometry(r, 16, 14);
    crown.scale(1.04, 0.84, 1.04);
    pushPart(buckets, mat, placed(crown, x, y, z));
  });
}

function appendFountainParts(buckets, colorId) {
  pushPart(buckets, `trim:${colorId}`, placed(new THREE.CylinderGeometry(0.86, 0.92, 0.42, 22), 0, 0.21, 0));
  const basin = new THREE.CircleGeometry(0.76, 20);
  basin.rotateX(-Math.PI / 2);
  pushPart(buckets, 'wellWater', placed(basin, 0, 0.43, 0));
  pushPart(buckets, `trim:${colorId}`, placed(new THREE.CylinderGeometry(0.18, 0.26, 0.86, 14), 0, 0.62, 0));
  pushPart(buckets, `trim:${colorId}`, placed(new THREE.CylinderGeometry(0.46, 0.22, 0.18, 16), 0, 1.02, 0));
}

function appendCartParts(buckets) {
  pushPart(buckets, 'oak', placed(new THREE.BoxGeometry(1.16, 0.34, 0.72), 0, 0.52, 0));
  [-0.4, 0.4].forEach((wz) => {
    const wheel = new THREE.CylinderGeometry(0.28, 0.28, 0.08, 14);
    wheel.rotateX(Math.PI / 2);
    pushPart(buckets, 'darkWood', placed(wheel, 0, 0.28, wz));
  });
  [-0.24, 0.24].forEach((hz) => pushPart(buckets, 'darkWood', placed(new THREE.BoxGeometry(0.68, 0.07, 0.07), 0.84, 0.46, hz)));
}

function appendWoodenJettyParts(buckets, boatBuckets) {
  // Shore-to-sea planked pier deck extending along local +Z (z = -1.1 shore .. z = +1.45 sea)
  for (let i = 0; i < 9; i++) {
    const pz = -1.0 + i * 0.3;
    const pw = 1.18 + (i % 3 === 0 ? 0.04 : -0.02);
    pushPart(buckets, 'oak', placed(new THREE.BoxGeometry(pw, 0.08, 0.26), 0, 0.1, pz));
  }
  [-0.44, 0.44].forEach((sx) => {
    pushPart(buckets, 'darkWood', placed(new THREE.BoxGeometry(0.11, 0.12, 2.75), sx, 0.02, 0.18));
    [-0.85, 0.15, 1.2].forEach((pz) => {
      pushPart(buckets, 'darkWood', placed(new THREE.CylinderGeometry(0.085, 0.095, 1.35, 10), sx * 1.12, -0.28, pz));
    });
  });
  // Mooring bollards
  [[-0.5, 1.2], [0.5, -0.85]].forEach(([bx, bz]) => {
    pushPart(buckets, 'darkWood', placed(new THREE.CylinderGeometry(0.09, 0.1, 0.36, 10), bx, 0.32, bz));
  });
  // Pier lantern post
  pushPart(buckets, 'darkWood', placed(new THREE.CylinderGeometry(0.05, 0.065, 1.48, 8), 0.5, 0.84, 1.2));
  pushPart(buckets, 'iron', placed(new THREE.BoxGeometry(0.32, 0.04, 0.04), 0.36, 1.54, 1.2));
  pushPart(buckets, 'iron', placed(new THREE.ConeGeometry(0.1, 0.1, 6), 0.24, 1.48, 1.2));
  pushPart(buckets, 'lanternGlow', placed(new THREE.CylinderGeometry(0.065, 0.052, 0.14, 8), 0.24, 1.36, 1.2));

  // Moored wooden rowboat (separate group so AutoDecorations gently bobs it on waves)
  const hullOuter = new THREE.CylinderGeometry(0.46, 0.3, 0.32, 16);
  hullOuter.scale(0.86, 1.0, 1.75);
  pushPart(boatBuckets, 'oak', placed(hullOuter, 0, 0.04, 0));
  const gunwale = new THREE.TorusGeometry(0.41, 0.045, 8, 18);
  gunwale.rotateX(Math.PI / 2);
  gunwale.scale(0.86, 1.0, 1.75);
  pushPart(boatBuckets, 'darkWood', placed(gunwale, 0, 0.19, 0));
  [-0.24, 0.24].forEach((sz) => pushPart(boatBuckets, 'darkWood', placed(new THREE.BoxGeometry(0.66, 0.05, 0.16), 0, 0.13, sz)));
  const oar = new THREE.CylinderGeometry(0.018, 0.018, 0.88, 6);
  oar.rotateX(Math.PI / 2);
  oar.rotateY(0.18);
  pushPart(boatBuckets, 'oak', placed(oar, -0.14, 0.21, 0.06));
  const cushion = new THREE.BoxGeometry(0.42, 0.06, 0.24);
  pushPart(boatBuckets, 'sailCloth', placed(cushion, 0, 0.17, -0.34));
}

function mergeIntoGroup(group, buckets, materials) {
  Object.entries(buckets).forEach(([matKey, geos]) => {
    const merged = safeMergeGeometries(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, materials.get(matKey));
    mesh.castShadow = matKey !== 'windowGlow' && matKey !== 'lanternGlow' && matKey !== 'wellWater';
    mesh.receiveShadow = true;
    mesh.userData.ignoreRaycast = true;
    group.add(mesh);
  });
}

/**
 * Instantiates a prop: prioritizes loaded .glb from AssetManager at native authored scale,
 * falling back seamlessly to procedural geometry when the .glb file is absent.
 */
export function createPropInstance(propType, colorId, materials, rotSteps = 0, assets = null, opts = {}) {
  const modelKey = MODEL_KEY_MAP[propType] || propType;
  const loadedModel = assets?.models?.[modelKey] || null;
  if (loadedModel) {
    return cloneGlbAsset(
      loadedModel,
      assets?.animations?.[modelKey] || [],
      materials,
      modelKey,
      { rotSteps, ...opts }
    );
  }

  const buckets = {};
  const rotorBuckets = {};
  const boatBuckets = {};
  if (modelKey === 'windmill') appendWindmillParts(buckets, rotorBuckets, colorId);
  else if (modelKey === 'well') appendStoneWellParts(buckets, colorId);
  else if (modelKey === 'fountain') appendFountainParts(buckets, colorId);
  else if (modelKey === 'cart') appendCartParts(buckets);
  else if (modelKey === 'woodenJetty') appendWoodenJettyParts(buckets, boatBuckets);
  else appendOakTreeParts(buckets);

  const group = new THREE.Group();
  mergeIntoGroup(group, buckets, materials);

  if (modelKey === 'woodenJetty') {
    const boat = new THREE.Group();
    boat.name = 'moored_rowboat';
    boat.userData.isBobbingBoat = true;
    boat.position.set(1.12, -0.20, 0.82);
    boat.rotation.y = 0.24;
    mergeIntoGroup(boat, boatBuckets, materials);
    group.add(boat);

    const haloMat = materials.get('lanternHalo');
    if (haloMat?.isSpriteMaterial) {
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(0.24, 1.36, 1.2);
      halo.scale.setScalar(1.0);
      halo.userData.ignoreRaycast = true;
      group.add(halo);
    }
  }

  if (modelKey === 'windmill') {
    const rotor = new THREE.Group();
    rotor.name = 'windmill_rotor';
    rotor.userData.isWindmillRotor = true;
    rotor.position.set(0, 2.74, 0.8);
    mergeIntoGroup(rotor, rotorBuckets, materials);
    group.add(rotor);
  }

  group.rotation.y = opts.rotY ?? (((rotSteps % 4) + 4) % 4 * (Math.PI / 2));
  return group;
}
