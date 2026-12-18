import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Post-processing pipeline using EffectComposer with 4x MSAA WebGLRenderTarget and gentle UnrealBloomPass.
 */
export class PostFX {
  constructor(renderer, scene, camera, qualityManager) {
    const width = Math.max(1, renderer.domElement.clientWidth || window.innerWidth);
    const height = Math.max(1, renderer.domElement.clientHeight || window.innerHeight);
    const pixelRatio = qualityManager.getPixelRatio();
    const samples = renderer.capabilities.isWebGL2 ? 4 : 0;

    this.renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
      {
        samples,
        type: THREE.HalfFloatType
      }
    );

    this.composer = new EffectComposer(renderer, this.renderTarget);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.34,
      0.55,
      0.85
    );
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setSize(width, height, pixelRatio) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
  }

  setBloomStrength(strength) {
    this.bloomPass.strength = strength;
  }

  render() {
    this.composer.render();
  }

  dispose() {
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.renderTarget.dispose();
    this.composer.dispose();
  }
}
