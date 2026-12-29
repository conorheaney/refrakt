import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { HDR_FORMAT } from './hdrFormat';

/** The blur's two passes' directions (UnrealBloomPass.BlurDirectionX and Y, which three's types leave out). */
const ACROSS = new THREE.Vector2(1, 0);
const DOWN = new THREE.Vector2(0, 1);

/**
 * three.js's soft bloom, made into a texture rather than blended over its input. UnrealBloomPass ends by adding
 * the bloom back onto the frame it read, in place; drawn into the scene's multisampled target, that costs a draw
 * and a second full-screen resolve. The renderer's final pass adds this texture as it reads the frame instead.
 *
 * `renderBloom` follows UnrealBloomPass.render (three r0.187) up to its blend: keep the two in step when three changes.
 */
export class Bloom extends UnrealBloomPass {
  private readonly quad = new FullScreenQuad();
  private readonly clearWas = new THREE.Color();

  constructor(resolution: THREE.Vector2, strength: number, radius: number, threshold: number) {
    super(resolution, strength, radius, threshold);
    // UnrealBloomPass always makes its targets half float. Nothing has been drawn yet, so they can still change.
    for (const target of [this.renderTargetBright, ...this.renderTargetsHorizontal, ...this.renderTargetsVertical]) {
      target.texture.type = HDR_FORMAT.type;
      target.texture.format = HDR_FORMAT.format;
    }
  }

  /** The bloom of `input` (the frame, linear HDR): half its size, to be added to it. */
  renderBloom(gl: THREE.WebGLRenderer, input: THREE.Texture): THREE.Texture {
    gl.getClearColor(this.clearWas);
    const clearAlphaWas = gl.getClearAlpha();
    const autoClearWas = gl.autoClear;
    gl.autoClear = false;
    gl.setClearColor(this.clearColor, 0);

    // The bright parts.
    const highPass = this.highPassUniforms as Record<string, THREE.IUniform>;
    highPass.tDiffuse.value = input;
    highPass.luminosityThreshold.value = this.threshold;
    this.quad.material = this.materialHighPassFilter;
    gl.setRenderTarget(this.renderTargetBright);
    gl.clear();
    this.quad.render(gl);

    // Blurred down the mips, each from the last.
    let from = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const blur = this.separableBlurMaterials[i];
      this.quad.material = blur;
      blur.uniforms.colorTexture.value = from.texture;
      blur.uniforms.direction.value = ACROSS;
      gl.setRenderTarget(this.renderTargetsHorizontal[i]);
      gl.clear();
      this.quad.render(gl);
      blur.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      blur.uniforms.direction.value = DOWN;
      gl.setRenderTarget(this.renderTargetsVertical[i]);
      gl.clear();
      this.quad.render(gl);
      from = this.renderTargetsVertical[i];
    }

    // The mips combined.
    const composite = this.compositeMaterial;
    composite.uniforms.bloomStrength.value = this.strength;
    composite.uniforms.bloomRadius.value = this.radius;
    composite.uniforms.bloomTintColors.value = this.bloomTintColors;
    this.quad.material = composite;
    const out = this.renderTargetsHorizontal[0];
    gl.setRenderTarget(out);
    gl.clear();
    this.quad.render(gl);

    gl.setClearColor(this.clearWas, clearAlphaWas);
    gl.autoClear = autoClearWas;
    return out.texture;
  }

  override dispose(): void {
    super.dispose();
    this.quad.dispose();
  }
}
