import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Bloom } from '../src/engine/render/Bloom';
import { HDR_FORMAT } from '../src/engine/render/hdrFormat';

describe('the HDR colour format', () => {
  it('is used by every bloom target, at every size', () => {
    const bloom = new Bloom(new THREE.Vector2(1, 1), 1, 0.5, 1);
    bloom.setSize(1920, 1080);
    const targets = [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical];
    expect(targets).toHaveLength(11);
    for (const { texture } of targets) {
      expect(texture.type).toBe(HDR_FORMAT.type);
      expect(texture.format).toBe(HDR_FORMAT.format);
    }
  });
});
