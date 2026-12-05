import { describe, expect, it } from 'vitest';
import jungle from '../public/worlds/jungle-ruins.json';
import { authoredEntry, createWorld, validateWorld } from '../src/content/authoredWorlds';
import { accentsFor, BUILT_IN_ACCENTS, MAX_ACCENTS, validateAccents } from '../src/content/backdropAccents';

describe('backdrop accents', () => {
  it('gives Jungle Ruins its four red plants, built in, and other worlds none', () => {
    const entry = authoredEntry(validateWorld(jungle));
    expect(entry.accents).toHaveLength(4);
    for (const a of entry.accents!) expect(a).toMatchObject({ color: '#ff2a3c', breathe: true, pollen: true });
    expect(accentsFor('somewhere-else', undefined)).toEqual([]);
  });

  it("uses a world's own accents over any built in", () => {
    const own = [{ x: 0.5, y: 0.5, size: 0.1, color: '#00ff00', breathe: true }];
    expect(accentsFor('jungle-ruins', own)).toBe(own);
    // Saved as none: none, even where some are built in.
    expect(accentsFor('jungle-ruins', [])).toEqual([]);
  });

  it('is saved with the world and reaches the game', () => {
    const world = createWorld('accented');
    const [first, ...rest] = world.levels[0].rows;
    world.levels[0] = { ...world.levels[0], rows: ['1'.repeat(first.length), ...rest] };
    const accents = [{ x: 0.2, y: 0.3, size: 0.05, color: '#ff0000', pollen: true }];
    const read = validateWorld(JSON.parse(JSON.stringify({ ...world, accents })));
    expect(read.accents).toEqual(accents);
    expect(authoredEntry(read).accents).toEqual(accents);
  });

  it('checks where accents are, their look, and how many', () => {
    const a = { x: 0.5, y: 0.5, size: 0.1, color: '#ABCDEF', breathe: false };
    expect(validateAccents(undefined)).toBeUndefined();
    expect(validateAccents([a])).toEqual([{ ...a, color: '#abcdef' }]);
    const bad = (value: unknown) => () => validateAccents(value);
    expect(bad([{ ...a, x: 1.5 }])).toThrow("Backdrop accent 1's x must be between 0 and 1.");
    expect(bad([{ ...a, color: 'red' }])).toThrow('colour');
    expect(bad([{ ...a, pollen: 'yes' }])).toThrow('true or false');
    expect(bad(Array.from({ length: MAX_ACCENTS + 1 }, () => a))).toThrow(`at most ${MAX_ACCENTS}`);
  });

  it('keeps every built-in accent valid', () => {
    for (const accents of Object.values(BUILT_IN_ACCENTS)) expect(validateAccents(accents)).toEqual(accents);
  });
});
