import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { uploadFirst } from '../src/engine/render/uploads';

describe('uploadFirst (review 004 P5)', () => {
  it('sends only the items in use', () => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(100 * 16), 16);
    const version = attr.version;
    uploadFirst(attr, 3);
    expect(attr.updateRanges).toEqual([{ start: 0, count: 48 }]);
    expect(attr.version).toBe(version + 1);
    uploadFirst(attr, 5); // a later call this frame replaces the range
    expect(attr.updateRanges).toEqual([{ start: 0, count: 80 }]);
  });

  it('sends nothing when none are in use (an empty range would send the whole buffer)', () => {
    const attr = new THREE.BufferAttribute(new Float32Array(300), 3);
    attr.addUpdateRange(0, 9);
    const version = attr.version;
    uploadFirst(attr, 0);
    expect(attr.updateRanges).toEqual([]);
    expect(attr.version).toBe(version);
  });
});
