import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import jungle from '../public/worlds/jungle-ruins.json';
import { authoredEntry, createWorld, validateWorld } from '../src/content/authoredWorlds';
import {
  ACCENT_PRESETS,
  accentsFor,
  BUILT_IN_ACCENTS,
  GLOW_RHYTHMS,
  MAX_ACCENTS,
  resolveAccent,
  validateAccents,
  type BackdropAccent,
} from '../src/content/backdropAccents';
import { BackdropLights } from '../src/engine/render/BackdropLights';
import { BackdropAccentsView, glowLevel } from '../src/themes/scenery/BackdropAccentsView';

describe('backdrop accents', () => {
  it('gives Jungle Ruins its four blooms, built in, and other worlds none', () => {
    const entry = authoredEntry(validateWorld(jungle));
    expect(entry.accents).toHaveLength(4);
    for (const a of entry.accents!) expect(a.preset).toBe('bloom');
    expect(accentsFor('somewhere-else', undefined)).toEqual([]);
  });

  it("uses a world's own accents over any built in", () => {
    const own: BackdropAccent[] = [{ preset: 'flame', x: 0.5, y: 0.5 }];
    expect(accentsFor('jungle-ruins', own)).toBe(own);
    // Saved as none: none, even where some are built in.
    expect(accentsFor('jungle-ruins', [])).toEqual([]);
  });

  it('takes its look from its preset, unless it has its own colour or size', () => {
    expect(resolveAccent({ preset: 'bloom', x: 0.1, y: 0.2 })).toEqual({
      x: 0.1,
      y: 0.2,
      size: ACCENT_PRESETS.bloom.size,
      color: ACCENT_PRESETS.bloom.color,
      effects: ACCENT_PRESETS.bloom.effects,
    });
    expect(resolveAccent({ preset: 'bloom', x: 0, y: 0, size: 0.2, color: '#0000ff' })).toMatchObject({
      size: 0.2,
      color: '#0000ff',
    });
  });

  it('has presets the accent layer can draw: at most one effect of each kind, settings in range', () => {
    for (const [name, preset] of Object.entries(ACCENT_PRESETS)) {
      const kinds = preset.effects.map((e) => e.kind);
      expect(new Set(kinds).size, name).toBe(kinds.length);
      for (const e of preset.effects) {
        if (e.kind === 'glow') expect(e.strength, name).toBeGreaterThan(0);
        else expect(e.count, name).toBeLessThanOrEqual(24);
      }
    }
  });

  it('is saved with the world and reaches the game', () => {
    const world = createWorld('accented');
    const [first, ...rest] = world.levels[0].rows;
    world.levels[0] = { ...world.levels[0], rows: ['1'.repeat(first.length), ...rest] };
    const accents = [{ preset: 'signal-light', x: 0.2, y: 0.3, color: '#ff0000' }];
    const read = validateWorld(JSON.parse(JSON.stringify({ ...world, accents })));
    expect(read.accents).toEqual(accents);
    expect(authoredEntry(read).accents).toEqual(accents);
  });

  it('checks which preset, where, its own look, and how many', () => {
    const a = { y: 0.5, preset: 'sparkle', x: 0.5, color: '#ABCDEF' };
    expect(validateAccents(undefined)).toBeUndefined();
    expect(JSON.stringify(validateAccents([a]))).toBe(JSON.stringify([{ ...a, color: '#abcdef' }]));
    const bad = (value: unknown) => () => validateAccents(value);
    expect(bad([{ ...a, preset: 'volcano' }])).toThrow("Backdrop accent 1's preset must be one of: bloom");
    expect(bad([{ ...a, x: 1.5 }])).toThrow("Backdrop accent 1's x must be between 0 and 1.");
    expect(bad([{ ...a, size: 2 }])).toThrow('size must be between');
    expect(bad([{ ...a, color: 'red' }])).toThrow('colour');
    expect(bad([{ ...a, glow: true }])).toThrow('Backdrop accent 1 has no setting "glow".');
    expect(bad(Array.from({ length: MAX_ACCENTS + 1 }, () => a))).toThrow(`at most ${MAX_ACCENTS}`);
  });

  it('keeps every built-in accent valid', () => {
    for (const accents of Object.values(BUILT_IN_ACCENTS)) expect(validateAccents(accents)).toEqual(accents);
  });
});

describe('backdrop light', () => {
  it('keeps every glow rhythm between 0 and 1', () => {
    for (const rhythm of GLOW_RHYTHMS)
      for (let t = 0; t < 30; t += 0.05) {
        const level = glowLevel(rhythm, t, 3);
        expect(level, rhythm).toBeGreaterThanOrEqual(0);
        expect(level, rhythm).toBeLessThanOrEqual(1);
      }
  });

  it("is the world's glows while its painting shows, and none while it does not", () => {
    const fit = { repeat: new THREE.Vector2(1, 1), offset: new THREE.Vector2(0, 0) };
    const light = new BackdropLights(fit);
    const accents = new BackdropAccentsView(fit, light);
    const space = BUILT_IN_ACCENTS['outer-space'];
    accents.set(space, 16 / 9);
    accents.overBackdrop = true;
    accents.update(0.5);
    // Every one of Outer Space's accents glows: each is a light, where it is.
    expect(light.count).toBe(space.length);
    space.forEach((a, i) => {
      expect(light.light(i)).toMatchObject({ x: a.x, y: a.y });
      expect(light.light(i).brightness).toBeGreaterThan(0);
    });
    accents.overBackdrop = false;
    expect(light.count).toBe(0);
    // A world whose accents do not glow gives off no light.
    accents.set([{ preset: 'fireflies', x: 0.5, y: 0.5 }], 16 / 9);
    accents.overBackdrop = true;
    accents.update(0.5);
    expect(light.count).toBe(0);
  });
});
