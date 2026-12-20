import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LightRays } from '../src/gameplay/entities/LightRays';
import type { FxKit } from '../src/gameplay/fx/FxKit';
import { RefraktFx } from '../src/gameplay/refrakt/RefraktFx';

/** Any stand-in (the effect pools RefraktFx hands its bursts to): every property and call is another. */
function anything(): unknown {
  const own: Record<PropertyKey, unknown> = {};
  return new Proxy(() => {}, {
    get: (_t, p) => (p === Symbol.toPrimitive ? () => 0 : p in own ? own[p] : (own[p] = anything())),
    apply: () => anything(),
  });
}

function setup() {
  const scene = new THREE.Scene();
  const any = anything() as never;
  const kit = new Proxy(any as object, {
    get: (target, p) =>
      p === 'rays'
        ? (capacity: number, extra?: number) => new LightRays(scene, capacity, extra)
        : Reflect.get(target, p),
  }) as FxKit;
  const fx = new RefraktFx(scene, new THREE.DataTexture(new Uint8Array(4), 1, 1), kit);
  const mesh = scene.children.find((c) => c instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
  const step = (frames: number, active: boolean) => {
    let most = 0;
    for (let f = 0; f < frames; f++) {
      fx.update(1 / 60, 1 / 60, active, 0.5, () => null);
      most = Math.max(most, mesh.count);
    }
    return most;
  };
  return { fx, mesh, step };
}

describe('Refrakt rays', () => {
  it('hold at most 256 at once from their fixed pool, however many bricks shatter', () => {
    const { fx, step } = setup();
    // 40 shattered bricks of 11 rays each, far past the pool.
    for (let k = 0; k < 40; k++) fx.shatter(k * 0.5 - 10, 4, 0.6, 0.8);
    expect(step(30, true)).toBe(256);
  });

  it('all finish, and the pool serves the next Refrakt as before', () => {
    const { fx, mesh, step } = setup();
    for (let k = 0; k < 40; k++) fx.shatter(k * 0.5 - 10, 4, 0.6, 0.8);
    step(600, false);
    expect(mesh.count).toBe(0);
    for (let k = 0; k < 40; k++) fx.shatter(k * 0.5 - 10, 4, 0.6, 0.8);
    expect(step(30, true)).toBe(256);
    fx.clear();
    expect(step(1, false)).toBe(0);
  });
});
