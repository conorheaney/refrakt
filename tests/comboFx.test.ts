import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ParticleSystem } from '../src/engine/render/ParticleSystem';
import { ComboFx } from '../src/gameplay/combo/ComboFx';
import { COMBO_COUNT_UP } from '../src/gameplay/config';
import type { ImpactFlashPool, ShockwavePool } from '../src/gameplay/entities/EntityViews';

function setup() {
  const scene = new THREE.Scene();
  const impact = vi.fn();
  const fx = new ComboFx(
    scene,
    { spawn: vi.fn() } as unknown as ShockwavePool,
    { spawn: vi.fn() } as unknown as ImpactFlashPool,
    { burst: vi.fn() } as unknown as ParticleSystem,
    impact,
  );
  const rays = scene.children.find((c) => c instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
  return { fx, rays, impact };
}

describe('Combo effects', () => {
  it('lands once on the number even when the scene slows, without overflowing the ray pool', () => {
    const { fx, rays, impact } = setup();
    for (let n = 1; n <= 80; n++) fx.hit(0, 0, n);
    fx.complete(0, 5, 80);
    fx.update(0.01, COMBO_COUNT_UP / 2);
    expect(rays.count).toBeLessThanOrEqual(rays.instanceMatrix.count);
    expect(impact).not.toHaveBeenCalled();
    fx.update(0.01, COMBO_COUNT_UP / 2);
    expect(impact).toHaveBeenCalledOnce();
    fx.update(2, 2);
    expect(impact).toHaveBeenCalledOnce();
    expect(rays.count).toBe(0);
  });

  it('drops a pending payout and its inward beams when the level resets', () => {
    const { fx, rays, impact } = setup();
    fx.complete(0, 5, 3);
    fx.update(0.1, 0.1);
    expect(rays.count).toBeGreaterThan(0);
    fx.clear();
    fx.update(COMBO_COUNT_UP, COMBO_COUNT_UP);
    expect(impact).not.toHaveBeenCalled();
    expect(rays.count).toBe(0);
  });
});
