import * as THREE from 'three';

/** A canvas painted pixel by pixel, through `img`. */
export interface PixelLayer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly img: ImageData;
}

export function pixelLayer(width: number, height: number): PixelLayer {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return { canvas, ctx, img: ctx.createImageData(width, height) };
}

/**
 * A texture to be painted later (showPixels). A material can have it from the start, so its shader is the one it will
 * be drawn with, but nothing may be drawn with it until it is painted.
 */
export function unpaintedTexture(options: {
  /** Colours as seen; otherwise plain numbers (relief, roughness). */
  srgb: boolean;
  anisotropy: number;
  /** Repeats along v as well as u. */
  repeatV?: boolean;
}): THREE.Texture {
  const texture = new THREE.Texture();
  if (options.srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  if (options.repeatV) texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = options.anisotropy;
  return texture;
}

/** Shows what has been painted in `layer` on `texture` (the same size each time). */
export function showPixels(texture: THREE.Texture, layer: PixelLayer): void {
  layer.ctx.putImageData(layer.img, 0, 0);
  texture.image = layer.canvas;
  texture.needsUpdate = true;
}
