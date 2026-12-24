import * as THREE from 'three';

/** A colour lit up `gain` times over, so it reads as light (and past 1, blooms). */
export function hdr(hex: number, gain: number): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(gain);
}
