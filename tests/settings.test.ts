import { describe, expect, it } from 'vitest';
import {
  describeSetting,
  fieldDefaults,
  validateSettings,
  withSetting,
  type SettingField,
} from '../src/engine/core/settings';
import { AMBIENCES } from '../src/gameplay/ambience/ambiences';
import { SNAKE_DEFAULTS, SNAKE_FIELDS, validateSnakeSettings } from '../src/gameplay/hazards/snakes/snakeInfo';
import { KRAKEN_DEFAULTS, KRAKEN_FIELDS } from '../src/gameplay/hazards/kraken/krakenInfo';
import { WISP_DEFAULTS, WISP_FIELDS, validateWispSettings } from '../src/gameplay/hazards/wisps/wispInfo';
import { WORMHOLE_DEFAULTS, WORMHOLE_FIELDS } from '../src/gameplay/hazards/wormholes/wormholeInfo';

const FIELDS: readonly SettingField[] = [
  { key: 'low', label: 'Low', kind: 'number', min: 0, max: 10, step: 1, default: 2, atMost: 'high' },
  { key: 'high', label: 'High', kind: 'number', min: 0, max: 10, step: 1, default: 5, unit: 's' },
  { key: 'count', label: 'Count', kind: 'number', min: 1, max: 5, step: 1, default: 1, integer: true },
  { key: 'share', label: 'Share', kind: 'number', min: 0, max: 1, step: 0.05, default: 0.5, percent: true },
  { key: 'tint', label: 'Tint', kind: 'colour', default: '#ffffff' },
  { key: 'on', label: 'On', kind: 'boolean', default: false },
  { key: 'mode', label: 'Mode', kind: 'choice', choices: ['a', 'b'], default: 'a' },
];

describe('settings', () => {
  it('returns only the settings given, checked, with colours in lower case', () => {
    expect(validateSettings(FIELDS, { low: 3, tint: '#ABCDEF', on: true, mode: 'b', other: 1 }, 'Thing')).toEqual({
      low: 3,
      tint: '#abcdef',
      on: true,
      mode: 'b',
    });
  });

  it('names the setting and its limits in every error', () => {
    const bad = (saved: Record<string, unknown>) => () => validateSettings(FIELDS, saved, 'Thing');
    expect(bad({ low: 11 })).toThrow("Thing's low must be between 0 and 10.");
    expect(bad({ low: '3' })).toThrow("Thing's low must be between 0 and 10.");
    expect(bad({ count: 1.5 })).toThrow("Thing's count must be a whole number.");
    expect(bad({ tint: 'red' })).toThrow("Thing's tint must be a colour like #c4cfd4.");
    expect(bad({ on: 1 })).toThrow("Thing's on must be true or false.");
    expect(bad({ mode: 'c' })).toThrow("Thing's mode must be one of a, b.");
    expect(() => validateSettings(FIELDS, { nope: 1 }, 'Thing', { strict: true })).toThrow(
      'Thing has no setting "nope".',
    );
  });

  it('keeps a minimum at or below its maximum, counting the defaults of the one left out', () => {
    expect(() => validateSettings(FIELDS, { low: 6 }, 'Thing')).toThrow("Thing's low can't be more than its high.");
    expect(validateSettings(FIELDS, { low: 6, high: 6 }, 'Thing')).toEqual({ low: 6, high: 6 });
    expect(() => validateSettings(FIELDS, { high: 1 }, 'Thing')).toThrow(/can't be more/);
    // The owner's defaults, where it keeps its own.
    expect(validateSettings(FIELDS, { low: 6 }, 'Thing', { defaults: { ...fieldDefaults(FIELDS), high: 8 } })).toEqual({
      low: 6,
    });
  });

  it('carries a maximum along with a minimum dragged past it, and the other way round', () => {
    const defaults = fieldDefaults(FIELDS);
    expect(withSetting(FIELDS, {}, defaults, 'low', 7)).toEqual({ low: 7, high: 7 });
    expect(withSetting(FIELDS, {}, defaults, 'high', 1)).toEqual({ high: 1, low: 1 });
    expect(withSetting(FIELDS, {}, defaults, 'low', 4)).toEqual({ low: 4 });
    expect(withSetting(FIELDS, { tint: '#000000' }, defaults, 'tint', '#ffffff')).toEqual({ tint: '#ffffff' });
  });

  it('writes a number as the editor shows it', () => {
    expect(describeSetting(FIELDS[1], 3)).toBe('3 s');
    expect(describeSetting(FIELDS[3], 0.45)).toBe('45%');
    expect(describeSetting(FIELDS[4], '#123456')).toBe('#123456');
  });
});

describe('every tunable thing', () => {
  it('has a field for each of its settings, and a valid default for each', () => {
    for (const [name, fields, defaults] of [
      ['Snakes', SNAKE_FIELDS, SNAKE_DEFAULTS],
      ['Wisps', WISP_FIELDS, WISP_DEFAULTS],
      ['Wormholes', WORMHOLE_FIELDS, WORMHOLE_DEFAULTS],
      ['Kraken', KRAKEN_FIELDS, KRAKEN_DEFAULTS],
    ] as const) {
      expect(fields.map((f) => f.key).sort(), name).toEqual(Object.keys(defaults).sort());
      expect(validateSettings(fields, defaults, name)).toEqual(defaults);
    }
    for (const info of Object.values(AMBIENCES)) {
      const options = info.options ?? [];
      expect(validateSettings(options, fieldDefaults(options), info.label, { strict: true })).toEqual(
        fieldDefaults(options),
      );
    }
  });

  it('checks snakes and wisps as before: limits, pairs, colours, choices, and the old wisp body colour', () => {
    expect(() => validateSnakeSettings({ waitMin: 0 }, 'Hazard 1')).toThrow(/between 1 and 30/);
    expect(() => validateSnakeSettings({ waitMin: 10 }, 'Hazard 1')).toThrow(/can't be more than/);
    expect(() => validateSnakeSettings({ together: 'yes' }, 'Hazard 1')).toThrow(/true or false/);
    expect(validateSnakeSettings({ kind: 'snakes', venomColor: '#AA00FF' }, 'Hazard 1')).toEqual({
      venomColor: '#aa00ff',
    });
    expect(() => validateWispSettings({ countMin: 2.5 }, 'Hazard 1')).toThrow(/whole number/);
    expect(() => validateWispSettings({ countMin: 4, countMax: 2 }, 'Hazard 1')).toThrow(/can't be more than/);
    expect(() => validateWispSettings({ quality: 'ultra' }, 'Hazard 1')).toThrow(/low, medium, high/);
    expect(validateWispSettings({ flameColor: '#112233' }, 'Hazard 1')).toEqual({ bodyColor: '#112233' });
  });
});
