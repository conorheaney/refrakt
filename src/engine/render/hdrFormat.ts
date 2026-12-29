import * as THREE from 'three';

/**
 * The colour format of the frame while it is still HDR (the scene's target and the bloom's): R11F_G11F_B10F, 32 bits
 * a pixel rather than half float's 64. On an integrated GPU, which shares the CPU's memory, moving those pixels
 * about was the largest cost of a frame (review 007 P1). It has no alpha and holds nothing below zero: nothing may
 * blend by the target's alpha or rely on negative light.
 */
export const HDR_FORMAT = {
  type: THREE.UnsignedInt101111Type,
  format: THREE.RGBFormat,
} as const;
