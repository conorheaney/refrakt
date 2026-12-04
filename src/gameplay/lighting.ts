import type { LightBudget, LightKind, LightSpec } from '../engine/core/lightSpec';
import { WALL_Z } from './config';

/**
 * The scene's own lighting, the same in every world: a soft key light from above the camera, a warm key from the
 * left and a cool fill from the right, and a warm and a cool pool of light low either side. (Under them all, a faint
 * sky light: themes/scenery/Environment.ts.)
 */
export const STUDIO_LIGHTS = {
  /** High enough that its highlight on the bricks' upper facets lands above the brick field. */
  key: { kind: 'directional', color: 0xfff4ea, intensity: 1.25, position: [-3.5, 22, 34], target: [0, 0, WALL_Z] },
  warmKey: { kind: 'directional', color: 0xff8a3c, intensity: 2.2, position: [-30, 6, 12] },
  coolFill: { kind: 'directional', color: 0x6f9dff, intensity: 1.2, position: [30, 4, 14] },
  warmPool: { kind: 'point', color: 0xff8a3c, intensity: 700, position: [-24, 0, 6], distance: 34, decay: 2 },
  coolPool: { kind: 'point', color: 0x3f7dff, intensity: 420, position: [24, -2, 6], distance: 30, decay: 2 },
} as const satisfies Record<string, LightSpec>;

/** The ball's fire or Refrakt glow (GameView moves it with the ball and sets its colour and brightness). */
export const BALL_LIGHT = {
  kind: 'point',
  color: 0xff7a2a,
  intensity: 0,
  position: [0, 0, 0],
  distance: 12,
  decay: 2,
} as const satisfies LightSpec;

/**
 * The most lights of each kind any one ambience borrows while it is the level's (dust: its two torches; rain: its
 * lightning). Only one ambience plays at a time, so they share these slots. Checked by tests/lightRig.test.ts.
 */
export const AMBIENCE_LIGHTS: LightBudget = { point: 2, directional: 1 };

/** Lights a world places itself (content/worldLighting.ts, set in the editor's Lighting mode): point lights. */
export const WORLD_LIGHT_SLOTS = 3;

function count(specs: readonly LightSpec[], kind: LightKind): number {
  return specs.filter((spec) => spec.kind === kind).length;
}

const ALWAYS: readonly LightSpec[] = [...Object.values(STUDIO_LIGHTS), BALL_LIGHT];

/**
 * Every light the scene holds (the LightRig's slots): the studio lights, the ball's, the ambience's share and the
 * world's placed lights. Every
 * lit material is shaded for each of these, lit or not, in every world, so this is what lighting costs; raise it
 * on purpose when a new light needs a slot. Measured in review 003 (P1): the ambience's three cost under 0.2 ms.
 */
export const LIGHT_BUDGET: LightBudget = {
  point: count(ALWAYS, 'point') + AMBIENCE_LIGHTS.point + WORLD_LIGHT_SLOTS,
  directional: count(ALWAYS, 'directional') + AMBIENCE_LIGHTS.directional,
};
