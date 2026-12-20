import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ParticleSystem } from '../src/engine/render/ParticleSystem';
import { ComboFx } from '../src/gameplay/combo/ComboFx';
import { COMBO_PAYOUT } from '../src/gameplay/moments';
import type { ImpactFlashPool, ShockwavePool } from '../src/gameplay/entities/EntityViews';
import { LightRays } from '../src/gameplay/entities/LightRays';
import type { FxKit } from '../src/gameplay/fx/FxKit';

function setup() {
  const scene = new THREE.Scene();
  const impact = vi.fn();
  const kit = {
    shockwaves: { spawn: vi.fn() } as unknown as ShockwavePool,
    flashes: { spawn: vi.fn() } as unknown as ImpactFlashPool,
    particles: { burst: vi.fn() } as unknown as ParticleSystem,
    impact,
    rays: (capacity: number, extra?: number) => new LightRays(scene, capacity, extra),
  } as unknown as FxKit;
  const fx = new ComboFx(kit);
  const rays = scene.children.find((c) => c instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
  return { fx, rays, impact };
}

describe('Combo effects', () => {
  it('lands once on the number even when the scene slows, without overflowing the ray pool', () => {
    const { fx, rays, impact } = setup();
    for (let n = 1; n <= 80; n++) fx.hit(0, 0, n);
    fx.complete(0, 5, 80);
    fx.update({ fx: 0.01, present: COMBO_PAYOUT.countUp / 2 });
    expect(rays.count).toBeLessThanOrEqual(rays.instanceMatrix.count);
    expect(impact).not.toHaveBeenCalled();
    fx.update({ fx: 0.01, present: COMBO_PAYOUT.countUp / 2 });
    expect(impact).toHaveBeenCalledOnce();
    fx.update({ fx: 2, present: 2 });
    expect(impact).toHaveBeenCalledOnce();
    expect(rays.count).toBe(0);
  });

  it('drops a pending payout and its inward beams when the level resets', () => {
    const { fx, rays, impact } = setup();
    fx.complete(0, 5, 3);
    fx.update({ fx: 0.1, present: 0.1 });
    expect(rays.count).toBeGreaterThan(0);
    fx.clear();
    fx.update({ fx: COMBO_PAYOUT.countUp, present: COMBO_PAYOUT.countUp });
    expect(impact).not.toHaveBeenCalled();
    expect(rays.count).toBe(0);
  });
});

describe('Light rays', () => {
  it('share one beam geometry and material, however many pools there are', () => {
    const scene = new THREE.Scene();
    const a = new LightRays(scene, 4);
    const b = new LightRays(scene, 8, 2);
    const [ma, mb] = scene.children as THREE.InstancedMesh[];
    expect(a).not.toBe(b);
    expect(mb.geometry).toBe(ma.geometry);
    expect(mb.material).toBe(ma.material);
    expect(mb.instanceMatrix.count).toBe(10);
  });
});
