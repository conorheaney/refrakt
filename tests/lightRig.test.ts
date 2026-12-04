import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LightRig, type LightBudget } from '../src/engine/render/LightRig';
import { AMBIENCE_TYPES } from '../src/gameplay/ambience/ambienceTypes';
import { AMBIENCE_LIGHTS, BALL_LIGHT, LIGHT_BUDGET, STUDIO_LIGHTS } from '../src/gameplay/lighting';
import { ambienceHarness, settings } from './support/ambience';
import type { AmbienceKind } from '../src/gameplay/ambience/ambiences';

const lightsIn = (scene: THREE.Scene) => scene.children.filter((o): o is THREE.Light => o instanceof THREE.Light);
const counts = (scene: THREE.Scene): LightBudget => ({
  point: lightsIn(scene).filter((l) => l instanceof THREE.PointLight).length,
  directional: lightsIn(scene).filter((l) => l instanceof THREE.DirectionalLight).length,
});

describe('the light rig', () => {
  it('holds its budget of lights in the scene from the start, all dark', () => {
    const scene = new THREE.Scene();
    new LightRig(scene, { point: 3, directional: 2 });
    expect(counts(scene)).toEqual({ point: 3, directional: 2 });
    expect(lightsIn(scene).every((l) => l.visible && l.intensity === 0)).toBe(true);
  });

  it('sets a claimed slot to its spec, and gives it back dark without the scene changing', () => {
    const scene = new THREE.Scene();
    const rig = new LightRig(scene, { point: 1, directional: 1 });
    const key = rig.claim(STUDIO_LIGHTS.key);
    expect(key).toBeInstanceOf(THREE.DirectionalLight);
    expect(key.color.getHex()).toBe(0xfff4ea);
    expect(key.intensity).toBe(1.25);
    expect(key.position.toArray()).toEqual([-3.5, 22, 34]);
    expect(key.target.position.toArray()).toEqual([...STUDIO_LIGHTS.key.target]);
    const pool = rig.claim(STUDIO_LIGHTS.warmPool);
    expect([pool.distance, pool.decay]).toEqual([34, 2]);
    expect(rig.available('point')).toBe(0);
    expect(() => rig.claim(BALL_LIGHT)).toThrow(/budget/);
    rig.release(pool);
    expect(pool.intensity).toBe(0);
    expect(rig.available('point')).toBe(1);
    expect(counts(scene)).toEqual({ point: 1, directional: 1 });
  });

  it('switches free slots off instead with ?debugLights, and claimed ones on', () => {
    const scene = new THREE.Scene();
    const rig = new LightRig(scene, { point: 2, directional: 0 }, true);
    expect(lightsIn(scene).some((l) => l.visible)).toBe(false);
    const ball = rig.claim(BALL_LIGHT);
    expect(lightsIn(scene).filter((l) => l.visible)).toEqual([ball]);
    rig.release(ball);
    expect(ball.visible).toBe(false);
  });

  it('holds 4 directional and 8 point lights: the 5 before the rig (review 003 P1) and 3 for a world to place', () => {
    expect(LIGHT_BUDGET).toEqual({ point: 8, directional: 4 });
  });
});

/** A drawn path for an ambience to start on. */
const PATHS = [
  {
    points: [
      { x: -8, y: 9 },
      { x: 8, y: 11 },
    ],
  },
];

describe('ambience lights', () => {
  const kinds = Object.keys(AMBIENCE_TYPES) as AmbienceKind[];

  it("fit the rig's ambience share, which is no bigger than the hungriest ambience needs", () => {
    const most = { point: 0, directional: 0 };
    for (const kind of kinds) {
      const specs = ambienceHarness(kind).ambience.lightSpecs;
      for (const k of ['point', 'directional'] as const)
        most[k] = Math.max(most[k], specs.filter((s) => s.kind === k).length);
    }
    expect(most).toEqual(AMBIENCE_LIGHTS);
  });

  it('are borrowed while the ambience plays and given back, dark, when it stops', () => {
    const { ambience, lights } = ambienceHarness('dust');
    const free = lights.available('point');
    ambience.start(settings('dust', PATHS));
    expect(lights.available('point')).toBe(free - 2);
    ambience.stop();
    expect(lights.available('point')).toBe(free);
  });

  it('can follow one another through the same slots, level after level', () => {
    const { ambience: rain, lights, ctx } = ambienceHarness('rain');
    const dust = new AMBIENCE_TYPES.dust(ctx);
    for (let i = 0; i < 3; i++) {
      rain.start(settings('rain', PATHS));
      rain.stop();
      dust.start(settings('dust', PATHS));
      dust.stop();
    }
    expect(lights.available('point')).toBe(AMBIENCE_LIGHTS.point);
    expect(lights.available('directional')).toBe(AMBIENCE_LIGHTS.directional);
  });
});
