import type * as THREE from 'three';

/**
 * Marks an attribute's first `items` items (vertices or instances) to be sent to the GPU this frame, and nothing
 * past them, which isn't drawn. With none in use nothing is sent at all: an empty update range would send the whole
 * buffer, as WebGL 2 reads a length of 0 as "to the end" (review 004 P5).
 */
export function uploadFirst(attr: THREE.BufferAttribute, items: number): void {
  attr.clearUpdateRanges();
  if (items <= 0) return;
  attr.addUpdateRange(0, items * attr.itemSize);
  attr.needsUpdate = true;
}
