import { describe, expect, it } from 'vitest';
import { authoredEntry, createWorld, validateWorld } from '../src/content/authoredWorlds';
import {
  MAX_WORLD_LIGHTS,
  newPlacedLight,
  STUDIO_FIELDS,
  studioSetting,
  validateLighting,
} from '../src/content/worldLighting';
import { LIGHT_BUDGET, STUDIO_LIGHTS, WORLD_LIGHT_SLOTS } from '../src/gameplay/lighting';

describe('world lighting', () => {
  it('defaults every studio light to the standard set', () => {
    expect(STUDIO_FIELDS).toHaveLength(Object.keys(STUDIO_LIGHTS).length * 2);
    expect(studioSetting(undefined, 'warmKeyColor')).toBe('#ff8a3c');
    expect(studioSetting(undefined, 'keyBrightness')).toBe(1);
    expect(studioSetting({ studio: { keyBrightness: 1.5 } }, 'keyBrightness')).toBe(1.5);
  });

  it('keeps only what differs from the standard, and nothing at all when nothing does', () => {
    expect(validateLighting(undefined)).toBeUndefined();
    expect(validateLighting({})).toBeUndefined();
    expect(validateLighting({ studio: { keyBrightness: 1, warmKeyColor: '#ff8a3c' }, lights: [] })).toBeUndefined();
    expect(
      validateLighting({ studio: { keyBrightness: 1.5, warmKeyColor: '#FF0000', coolFillBrightness: 1 } }),
    ).toEqual({ studio: { keyBrightness: 1.5, warmKeyColor: '#ff0000' } });
  });

  it('checks placed lights: where they are, their look, and how many', () => {
    const light = { x: -4, y: 2, color: '#FFAA00', brightness: 120, reach: 10, flicker: true };
    expect(validateLighting({ lights: [light] })).toEqual({ lights: [{ ...light, color: '#ffaa00' }] });
    // A light saved with only some of its look gets the rest from the defaults.
    expect(validateLighting({ lights: [{ x: 1, y: 1 }] })).toEqual({ lights: [newPlacedLight(1, 1)] });
    const bad = (lighting: unknown) => () => validateLighting(lighting);
    expect(bad({ lights: [{ ...light, x: 99 }] })).toThrow("Light 1's x must be between -30 and 30.");
    expect(bad({ lights: [{ ...light, y: 'up' }] })).toThrow("Light 1's y");
    expect(bad({ lights: [{ ...light, brightness: 9999 }] })).toThrow(
      "Light 1's brightness must be between 0 and 400.",
    );
    expect(bad({ lights: [{ ...light, flicker: 'yes' }] })).toThrow('true or false');
    expect(bad({ lights: Array.from({ length: MAX_WORLD_LIGHTS + 1 }, () => light) })).toThrow(
      `at most ${MAX_WORLD_LIGHTS} lights`,
    );
    expect(bad({ studio: { sunColor: '#ffffff' } })).toThrow('Lighting has no setting "sunColor".');
    expect(bad({ sun: true })).toThrow('Lighting has no setting "sun".');
  });

  it('keeps the order a file saved its keys in', () => {
    const saved = {
      lights: [{ flicker: false, y: 3, x: 2, reach: 9, color: '#123456', brightness: 50 }],
      studio: { keyBrightness: 2 },
    };
    expect(JSON.stringify(validateLighting(saved))).toBe(JSON.stringify(saved));
  });

  it('is saved with the world and reaches the game', () => {
    const world = createWorld('lit');
    const [first, ...rest] = world.levels[0].rows;
    world.levels[0] = { ...world.levels[0], rows: ['1'.repeat(first.length), ...rest] };
    const lighting = { studio: { warmPoolBrightness: 0 }, lights: [newPlacedLight(0, 5)] };
    const read = validateWorld(JSON.parse(JSON.stringify({ ...world, lighting })));
    expect(read.lighting).toEqual(lighting);
    expect(authoredEntry(read).lighting).toEqual(lighting);
    expect(validateWorld(JSON.parse(JSON.stringify(world))).lighting).toBeUndefined();
  });

  it('has a rig slot for every light a world can place', () => {
    expect(MAX_WORLD_LIGHTS).toBe(WORLD_LIGHT_SLOTS);
    expect(LIGHT_BUDGET.point).toBeGreaterThanOrEqual(WORLD_LIGHT_SLOTS);
  });
});
