import { validateSettings, type SettingField, type SettingValue } from '../engine/core/settings';
import { STUDIO_LIGHTS, WORLD_LIGHT_SLOTS } from '../gameplay/lighting';

/**
 * A world's own lighting (AuthoredWorld.lighting), set in the editor's Lighting mode: its mood (the studio lights'
 * colours and brightness, changed from the standard set in gameplay/lighting.ts) and up to MAX_WORLD_LIGHTS lights placed in
 * the scene (a lava glow, a lantern). Headless: the game (themes/scenery/Environment.ts) and the editor both read these tables
 * (engine/core/settings.ts), so a new setting is one more field.
 */
export interface WorldLighting {
  /** Studio settings that differ from the standard (STUDIO_FIELDS), by key. Absent: all standard. */
  readonly studio?: Readonly<Record<string, string | number>>;
  /** Lights placed in the scene. Absent: none. */
  readonly lights?: readonly PlacedLight[];
}

/** A light placed in the scene: where it hangs (world units, on the play plane at WORLD_LIGHT_Z) and its look. */
export interface PlacedLight {
  readonly x: number;
  readonly y: number;
  readonly color: string;
  /** Its brightness (a point light's intensity; the standard warm pool is 700 from much further away). */
  readonly brightness: number;
  /** How far it reaches (world units); it fades to nothing there. */
  readonly reach: number;
  /** Flickers like a flame. */
  readonly flicker: boolean;
}

export type StudioLightId = keyof typeof STUDIO_LIGHTS;

/** The studio lights in the order the editor lists them, with their names. */
export const STUDIO_LIGHT_NAMES: Readonly<Record<StudioLightId, string>> = {
  key: 'Key light',
  warmKey: 'Warm key',
  coolFill: 'Cool fill',
  warmPool: 'Warm pool',
  coolPool: 'Cool pool',
};

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Each studio light's colour (`<id>Color`) and brightness (`<id>Brightness`, 1: standard), defaulting to lighting.ts. */
export const STUDIO_FIELDS: readonly SettingField[] = (Object.keys(STUDIO_LIGHT_NAMES) as StudioLightId[]).flatMap(
  (id): SettingField[] => [
    {
      key: `${id}Color`,
      label: `${STUDIO_LIGHT_NAMES[id]} colour`,
      kind: 'colour',
      default: hex(STUDIO_LIGHTS[id].color),
    },
    {
      key: `${id}Brightness`,
      label: `${STUDIO_LIGHT_NAMES[id]} brightness`,
      kind: 'number',
      min: 0,
      max: 3,
      step: 0.05,
      default: 1,
      percent: true,
    },
  ],
);

/** The most lights a world can place (each holds a slot in the scene's light rig: LIGHT_BUDGET). */
export const MAX_WORLD_LIGHTS = WORLD_LIGHT_SLOTS;
/** How far in front of the play plane placed lights hang, so they light the bricks' faces. */
export const WORLD_LIGHT_Z = 4;
/** Where a light may be placed: the scene the camera sees, a little beyond the walls. */
export const WORLD_LIGHT_BOUNDS = { x: 30, yMin: -16, yMax: 18 } as const;

/** A placed light's look (its position is not a setting: it is dragged in the scene). */
export const PLACED_LIGHT_FIELDS = [
  { key: 'color', label: 'Colour', kind: 'colour', default: '#ffb066' },
  { key: 'brightness', label: 'Brightness', kind: 'number', min: 0, max: 400, step: 5, default: 150 },
  { key: 'reach', label: 'Reach', kind: 'number', min: 2, max: 40, step: 0.5, default: 14, unit: 'units' },
  { key: 'flicker', label: 'Flicker', kind: 'boolean', default: false },
] as const satisfies readonly (SettingField & { key: keyof PlacedLight })[];

/** A new light at `x`, `y` with the default look. */
export function newPlacedLight(x: number, y: number): PlacedLight {
  return { x, y, color: '#ffb066', brightness: 150, reach: 14, flicker: false };
}

/** A studio setting: as the world sets it, or standard. */
export function studioSetting(lighting: WorldLighting | undefined, key: string): SettingValue {
  const saved = lighting?.studio?.[key];
  if (saved !== undefined) return saved;
  return STUDIO_FIELDS.find((field) => field.key === key)!.default!;
}

/**
 * Checks a world's lighting and returns it as it should be saved: studio settings equal to the standard dropped, keys
 * in the order they were saved, and undefined when nothing differs from the standard.
 */
export function validateLighting(value: unknown): WorldLighting | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid lighting.');
  const saved = value as Record<string, unknown>;
  for (const key of Object.keys(saved))
    if (key !== 'studio' && key !== 'lights') throw new Error(`Lighting has no setting "${key}".`);
  let studio: Record<string, string | number> | undefined;
  if (saved.studio !== undefined) {
    if (!saved.studio || typeof saved.studio !== 'object' || Array.isArray(saved.studio))
      throw new Error('Invalid studio lighting.');
    const checked = validateSettings(STUDIO_FIELDS, saved.studio as Record<string, unknown>, 'Lighting', {
      strict: true,
    });
    studio = {};
    for (const [key, v] of Object.entries(checked))
      if (v !== STUDIO_FIELDS.find((field) => field.key === key)!.default) studio[key] = v as string | number;
    if (!Object.keys(studio).length) studio = undefined;
  }
  let lights: PlacedLight[] | undefined;
  if (saved.lights !== undefined) {
    if (!Array.isArray(saved.lights)) throw new Error('Invalid placed lights.');
    if (saved.lights.length > MAX_WORLD_LIGHTS) throw new Error(`A world has at most ${MAX_WORLD_LIGHTS} lights.`);
    lights = saved.lights.map((entry: unknown, i) => validatePlacedLight(entry, `Light ${i + 1}`));
    if (!lights.length) lights = undefined;
  }
  const out: { studio?: typeof studio; lights?: typeof lights } = {};
  for (const key of Object.keys(saved)) {
    if (key === 'studio' && studio) out.studio = studio;
    if (key === 'lights' && lights) out.lights = lights;
  }
  return Object.keys(out).length ? out : undefined;
}

function validatePlacedLight(value: unknown, where: string): PlacedLight {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${where} is invalid.`);
  const saved = value as Record<string, unknown>;
  const { x, y } = saved;
  const b = WORLD_LIGHT_BOUNDS;
  if (typeof x !== 'number' || !Number.isFinite(x) || Math.abs(x) > b.x)
    throw new Error(`${where}'s x must be between ${-b.x} and ${b.x}.`);
  if (typeof y !== 'number' || !Number.isFinite(y) || y < b.yMin || y > b.yMax)
    throw new Error(`${where}'s y must be between ${b.yMin} and ${b.yMax}.`);
  const look = { ...newPlacedLight(0, 0), ...validateSettings(PLACED_LIGHT_FIELDS, saved, where) };
  // Every key a light has, in the order saved (then any it lacked).
  const values: Record<string, unknown> = { ...look, x, y };
  const out: Record<string, unknown> = {};
  for (const key of [...Object.keys(saved), ...Object.keys(values)])
    if (key in values && !(key in out)) out[key] = values[key];
  return out as unknown as PlacedLight;
}
