import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createWorld,
  isPlayable,
  LIBRARY_KEY,
  missingAreas,
  playProblems,
  readLibrary,
  unfinishedLevels,
  validateWorld,
} from '../src/content/authoredWorlds';
import { buildCampaign } from '../src/content/fileWorlds';
import { validateAmbience, type AmbienceSettings } from '../src/gameplay/ambience/settings';
import tomb from '../public/worlds/pharoughs-tomb.json';
import { worldEntry } from '../src/content/campaign';
import { FIELD, GRID } from '../src/gameplay/config';
import { World } from '../src/gameplay/World';
import { CLASSIC_LEVELS as LEVELS } from './support/classicLevels';
import { SHIPPED_WORLDS } from './support/worlds';

/** Browser storage with `worlds` saved in it. */
function saved(worlds: unknown[]): Pick<Storage, 'getItem'> {
  return { getItem: (key) => (key === LIBRARY_KEY ? JSON.stringify(worlds) : null) };
}

describe('authored world files and persistence', () => {
  it('keeps scheduled pickup counts and rejects invalid requests', () => {
    const data = createWorld('drops');
    const withDrops = (powerUpDrops: unknown) => ({
      ...data,
      levels: data.levels.map((level, i) => (i === 0 ? { ...level, powerUpDrops } : level)),
    });
    expect(validateWorld(withDrops(4)).levels[0].powerUpDrops).toBe(4);
    expect(validateWorld(data).levels[0].powerUpDrops).toBeUndefined();
    for (const bad of [-1, 5, 1.5, '2', null]) expect(() => validateWorld(withDrops(bad))).toThrow('powerUpDrops');
    const withPicks = (simulationPicks: unknown) => ({
      ...data,
      levels: data.levels.map((level) => ({ ...level, simulationPicks })),
    });
    expect(validateWorld(withPicks(['magnet', 'bonusTime'])).levels[2].simulationPicks).toEqual([
      'magnet',
      'bonusTime',
    ]);
    for (const bad of ['magnet', ['slow'], ['magnet', 'magnet'], [3], ['toString'], null])
      expect(() => validateWorld(withPicks(bad))).toThrow('simulationPicks');
    for (const drop of ['extraLife', 'slow'] as const) {
      const withDrop = (on: unknown) => ({ ...data, levels: data.levels.map((level) => ({ ...level, [drop]: on })) });
      for (const on of [true, false]) expect(validateWorld(withDrop(on)).levels[4][drop]).toBe(on);
      expect(validateWorld(data).levels[4][drop]).toBeUndefined();
      for (const bad of [1, 'true', null]) expect(() => validateWorld(withDrop(bad))).toThrow(drop);
    }
  });

  it("keeps a level's time goal, and refuses one out of range", () => {
    const data = createWorld('test');
    const timed = (timeLimit: unknown) => ({
      ...data,
      levels: data.levels.map((level, i) => (i === 2 ? { ...level, timeLimit } : level)),
    });
    expect(validateWorld(timed(75)).levels.map((level) => level.timeLimit)[2]).toBe(75);
    for (const bad of [0, 4, 3600, 60.5, '60', null])
      expect(() => validateWorld(timed(bad))).toThrow('Level 3: the time goal');
  });

  it('creates fifteen independent blank levels in the existing row format', () => {
    const data = createWorld('test');
    expect(data.levels).toHaveLength(15);
    expect(unfinishedLevels(data)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(data.levels[0].rows).not.toBe(data.levels[1].rows);
    expect(
      data.levels.every(
        (level) => level.rows.length === GRID.rows && level.rows.every((row) => row === '.'.repeat(GRID.cols)),
      ),
    ).toBe(true);
    expect(validateWorld(JSON.parse(JSON.stringify(data)))).toEqual(data);
  });

  it('round-trips backgrounds and all brick kinds without changing game definitions', () => {
    const data = createWorld('roundtrip');
    data.world = { ...data.world, name: 'My forest', music: 'forest' };
    data.levels = structuredClone(LEVELS.slice(10, 20));
    data.levels[0] = { name: 'All kinds', rows: ['123SXPGroygbi', 'v............'] };
    data.backgroundImage = 'data:image/jpeg;base64,YQ==';
    const builtin = JSON.stringify(LEVELS);
    expect(readLibrary(saved([data])).worlds).toEqual([data]);
    expect(JSON.stringify(LEVELS)).toBe(builtin);
  });

  it('rejects invalid layout, area and image values', () => {
    const data = createWorld('validation');
    const badRows = ['?', '1'.repeat(GRID.cols + 1)];
    for (const row of badRows) {
      const bad = structuredClone(data);
      bad.levels[0] = { ...bad.levels[0], rows: [row] };
      expect(() => validateWorld(bad)).toThrow();
    }
    expect(() => validateWorld({ ...data, levels: data.levels.slice(1) })).toThrow();
    expect(() =>
      validateWorld({ ...data, playAreas: { ...data.playAreas, paddle: { radius: 0, points: [] } } }),
    ).toThrow();
    expect(() => validateWorld({ ...data, backgroundImage: 'https://example.com/image.png' })).toThrow();
  });

  it('drops settings older world files carry for things the game no longer has', () => {
    const data = createWorld('legacy');
    const legacy = JSON.parse(JSON.stringify(data));
    // A built-in scene (and the arena sizes that came with it), a campaign slot, level hues and a boss.
    Object.assign(legacy.world, { id: 'forest', field: FIELD, grid: GRID, paddleWidth: 4.2, serveLift: 0 });
    legacy.replaces = 'forest';
    for (const level of legacy.levels) level.hue = 0.4;
    legacy.levels[4].boss = { name: 'THE WARDEN', hp: 22 };
    expect(validateWorld(legacy)).toEqual(data);
  });

  it('returns hazards and areas as validated: upgraded, normalised, without stray keys', () => {
    // Review 002 Q2: the checked copies were thrown away and the raw input returned.
    const blank = createWorld('w');
    const world = validateWorld({
      ...blank,
      hazard: 'wisps',
      hazards: [{ kind: 'wisps', flameColor: '#CCFCFF', junk: 1 }],
      playAreas: {
        ball: {
          ...blank.playAreas!.ball!,
          note: 'x',
          points: blank.playAreas!.ball!.points.map((p) => ({ ...p, z: 1 })),
        },
        paddle: { ...blank.playAreas!.paddle!, drainEdge: 0, extra: true },
      },
    });
    expect(world.hazards).toEqual([{ kind: 'wisps', bodyColor: '#ccfcff' }]);
    expect(world.playAreas).toEqual(blank.playAreas);
    // Every shipped world reads back as it is stored.
    for (const shipped of SHIPPED_WORLDS) {
      const again = validateWorld(shipped);
      expect(again.hazards, shipped.key).toEqual(shipped.hazards);
      expect(again.playAreas, shipped.key).toEqual(shipped.playAreas);
    }
  });

  it('keeps only what the game reads: stray keys in the world, its name and music, and each level are dropped', () => {
    // Review 003 Q4: everything outside the hazards and areas was returned as given.
    const blank = createWorld('w');
    const stray = JSON.parse(JSON.stringify(blank));
    stray.junk = 1;
    stray.world.music = 'forest';
    stray.world.musc = 'typo';
    stray.levels[0].note = 'x';
    expect(validateWorld(stray)).toEqual({ ...blank, world: { name: blank.world.name, music: 'forest' } });
  });

  it("keeps a world's difficulty tier, and refuses one outside 1-4", () => {
    const world = createWorld('w');
    expect(validateWorld({ ...world, world: { ...world.world, tier: 3 } }).world.tier).toBe(3);
    for (const tier of [0, 5, 2.5, '2'])
      expect(() => validateWorld({ ...world, world: { ...world.world, tier } })).toThrow(/tier/);
  });

  it('reads every shipped world back exactly as stored, keys in the same order', () => {
    const folder = path.resolve('public/worlds');
    const files = JSON.parse(readFileSync(path.join(folder, 'index.json'), 'utf8')) as string[];
    for (const file of files) {
      const raw = readFileSync(path.join(folder, file), 'utf8').replace(/\r\n/g, '\n');
      expect(JSON.stringify(validateWorld(JSON.parse(raw)), null, 2) + '\n', file).toBe(raw);
    }
  });

  it('keeps good saved worlds readable beside damaged ones, and says so', () => {
    const data = createWorld('good');
    const storage = saved([data, { broken: true }]);
    expect(readLibrary(storage).worlds).toEqual([data]);
    expect(readLibrary(storage).warnings).toHaveLength(1);
  });

  it('does not publish empty or steel-only drafts', () => {
    const data = createWorld('draft');
    data.levels[0] = { ...data.levels[0], rows: ['SSSSSSSSSSSSS'] };
    const campaign = buildCampaign(SHIPPED_WORLDS, [data]);
    expect(campaign.worlds.length).toBe(SHIPPED_WORLDS.length);
    // Nothing playable at all is an error, not an empty game.
    expect(() => buildCampaign([data])).toThrow('No playable worlds');
  });

  it('counts a level of coloured glass alone as finished', () => {
    const data = createWorld('rainbow');
    data.levels = data.levels.map((level) => ({ ...level, rows: ['roygbiv......'] }));
    expect(unfinishedLevels(data)).toEqual([]);
    data.levels[3] = { ...data.levels[3], rows: ['S.S.S.S......'] };
    expect(unfinishedLevels(data)).toEqual([4]);
  });

  it('starts new worlds with both areas, and only plays worlds that have both', () => {
    const data = createWorld('areas');
    expect(missingAreas(data)).toEqual([]);
    data.levels = data.levels.map((level) => ({ ...level, rows: ['1............'] }));
    expect(isPlayable(data)).toBe(true);
    // An older draft without areas still loads (so it can be finished in the editor) but is not playable.
    const old = structuredClone(data);
    delete old.playAreas;
    expect(validateWorld(old).playAreas).toBeUndefined();
    expect(missingAreas(old)).toEqual(['ball', 'paddle']);
    expect(isPlayable(old)).toBe(false);
    expect(playProblems(old)).toBe('no ball area drawn; no paddle area drawn');
    expect(buildCampaign(SHIPPED_WORLDS, [old]).worlds).toHaveLength(SHIPPED_WORLDS.length);
    // Older files' built-in wall settings are dropped.
    const legacy = validateWorld({ ...data, world: { ...data.world, boundary: 'outline', outline: 'forest' } });
    expect(legacy.world).not.toHaveProperty('boundary');
    expect(legacy.world).not.toHaveProperty('outline');
  });

  it('loads saved worlds in the real simulation and keeps their ten-level run boundaries', () => {
    const data = createWorld('playable');
    data.world = { ...data.world, name: 'Authored' };
    data.levels = Array.from({ length: 10 }, (_, i) => ({ name: `Stage ${i}`, rows: ['123.XPG......'] }));
    data.backgroundImage = 'data:image/jpeg;base64,YQ==';
    const campaign = buildCampaign(SHIPPED_WORLDS, [data]);
    const index = campaign.worlds.length - 1;
    const first = campaign.firstLevel(index);
    // A browser save comes after every project file.
    expect(campaign.worlds[index].def).toEqual(data.world);
    expect(campaign.worlds[index].background).toBe(data.backgroundImage);
    expect(campaign.worlds[index].playAreas).toEqual(data.playAreas);
    expect(campaign.levelCells(first)).toHaveLength(6);
    const world = new World(campaign);
    world.newGame(123, first);
    expect(world.levelIndex).toBe(first);
    expect(world.bricksRemaining).toBe(6);
    world.loadLevel(first + 9);
    expect(world.levelIndex).toBe(first + 9);
    expect(campaign.runEndLevel(first)).toBe(first + 10);
    expect(campaign.runEndLevel(first + 9)).toBe(first + 10);
    // Every world is its own run, the first one included.
    expect(campaign.runEndLevel(0)).toBe(15);
    expect(campaign.runEndLevel(15)).toBe(15 + SHIPPED_WORLDS[1].levels.length);
  });

  it("needs its ambience's lines to be played, and validates them", () => {
    const data = createWorld('snowy');
    data.levels = data.levels.map((level) => ({ ...level, rows: ['1............'] }));
    expect(isPlayable(data)).toBe(true);
    const snow: AmbienceSettings = { kind: 'snow', paths: [], calm: [24, 40], warning: [0, 0], action: [0, 0] };
    data.ambience = snow;
    expect(isPlayable(data)).toBe(false);
    expect(playProblems(data)).toBe('no snow line drawn');
    expect(() => worldEntry(data.world, data.levels, data.playAreas as never, { ambience: data.ambience })).toThrow(
      'no snow line drawn',
    );
    const line = {
      points: [
        { x: -6, y: 11 },
        { x: 6, y: 11 },
      ],
    };
    data.ambience = { ...snow, paths: [line] };
    expect(isPlayable(data)).toBe(true);
    expect(validateWorld(data).ambience).toEqual(data.ambience);
    expect(buildCampaign([data]).worlds[0].ambience).toEqual(data.ambience);
    // A line is 2-8 points within the scene, curved by 0 to 3; pulses come every 3-300 seconds.
    const bad = (change: Record<string, unknown>) => () => validateAmbience({ ...data.ambience, ...change });
    expect(bad({ kind: 'hail' })).toThrow('Unsupported ambience');
    expect(bad({ paths: [{ points: [{ x: 0, y: 9 }] }] })).toThrow('2-8 points');
    expect(
      bad({
        paths: [
          {
            points: [
              { x: 0, y: 9 },
              { x: 40, y: 9 },
            ],
          },
        ],
      }),
    ).toThrow('within the scene');
    expect(bad({ paths: [{ ...line, radius: 5 }] })).toThrow('curve');
    expect(bad({ paths: Array.from({ length: 7 }, () => line) })).toThrow('at most 6');
    expect(bad({ calm: [30, 20] })).toThrow('calm');
    expect(bad({ calm: [1, 20] })).toThrow('calm');
    expect(() => validateWorld({ ...data, ambience: 'snow' })).toThrow('Invalid ambience');
  });

  it('reads ambience as older files saved it: as weather, a name on the world, and the dust line beside it', () => {
    const data = createWorld('old');
    const old = (world: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      validateWorld({ ...data, world: { ...data.world, ...world }, ...extra });
    const rain = old({ weather: 'rain' });
    expect(rain.ambience?.kind).toBe('rain');
    expect(rain.ambience?.paths.length).toBe(1);
    expect((rain.world as unknown as Record<string, unknown>).weather).toBeUndefined();
    expect(() => old({ weather: 'hail' })).toThrow('Unsupported ambience');
    const lintel = {
      points: [
        { x: -10, y: 11 },
        { x: 10, y: 11 },
      ],
    };
    const nest = { kind: 'scarabs', x: -16, y: -9.2 };
    const dust = old({ weather: 'dust' }, { dustLine: lintel, hazards: [nest] });
    expect(dust.ambience).toEqual({ kind: 'dust', paths: [lintel], calm: [14, 22], warning: [0, 0], action: [0, 0] });
    expect(dust.hazardCues).toEqual({ scarabs: { action: 'swarm' } });
    expect((dust as unknown as Record<string, unknown>).dustLine).toBeUndefined();
    // Without nests the tomb pulses on its own; without a line it gets the usual one.
    expect(old({ weather: 'dust' }).ambience).toMatchObject({ kind: 'dust', calm: [20, 40] });
    expect(old({ weather: 'dust' }).hazardCues).toBeUndefined();
    // Files that saved it as `weather`, listing the scarabs on it (`releases`), have them cued by its pulses.
    const listed = old(
      {},
      { hazards: [nest], weather: { kind: 'dust', paths: [lintel], every: [14, 22], releases: ['scarabs'] } },
    );
    expect(listed.ambience).toEqual({ kind: 'dust', paths: [lintel], calm: [14, 22], warning: [0, 0], action: [0, 0] });
    expect((listed as unknown as Record<string, unknown>).weather).toBeUndefined();
    expect(listed.hazardCues).toEqual({ scarabs: { action: 'swarm' } });
    // Cued by a "storm" or a "pulse", as older files saved it: the scarabs swarm on each action.
    expect(old({}, { hazards: [nest], hazardCues: { scarabs: 'storm' } }).hazardCues).toEqual({
      scarabs: { action: 'swarm' },
    });
    // The shipped tomb, as it is saved now, keeps its line and its scarabs swarm on each action.
    expect(validateWorld(tomb)).toMatchObject({
      ambience: { kind: 'dust' },
      hazardCues: { scarabs: { action: 'swarm' } },
    });
  });

  it('gives each world one hazard of its own, read from what older files placed', () => {
    const data = createWorld('hazard');
    const nest = { kind: 'scarabs', x: -16, y: -9.2 };
    const snake = { kind: 'snake', x: 20, y: 0, reach: 6 };
    expect(validateWorld(data).hazard).toBeUndefined();
    expect(validateWorld({ ...data, hazards: [nest] }).hazard).toBe('scarabs');
    expect(validateWorld({ ...data, hazard: 'icicles' }).hazard).toBe('icicles');
    expect(() => validateWorld({ ...data, hazard: 'bats' })).toThrow('Unsupported hazard');
    expect(() => validateWorld({ ...data, hazards: [nest, snake] })).toThrow('one kind of hazard');
    expect(() => validateWorld({ ...data, hazard: 'snakes', hazards: [nest] })).toThrow('one kind of hazard');
    // Only its own hazard can respond to the ambience cycle.
    expect(
      validateWorld({ ...data, hazard: 'snakes', hazardCues: { scarabs: { action: 'swarm' } } }).hazardCues,
    ).toBeUndefined();
    expect(validateWorld(tomb).hazard).toBe('scarabs');
  });

  it('checks what a world has its hazard do on each pulse of its ambience cycle', () => {
    const data = { ...createWorld('cues'), hazard: 'scarabs' };
    expect(validateWorld({ ...data, hazardCues: { scarabs: { action: 'swarm' } } }).hazardCues).toEqual({
      scarabs: { action: 'swarm' },
    });
    expect(validateWorld({ ...data, hazardCues: { scarabs: 'pulse' } }).hazardCues).toEqual({
      scarabs: { action: 'swarm' },
    });
    expect(() => validateWorld({ ...data, hazardCues: { snake: 'pulse' } })).toThrow('Unsupported hazard to cue');
    expect(() => validateWorld({ ...data, hazardCues: { scarabs: 'thunder' } })).toThrow('Unsupported hazard cue');
    expect(() => validateWorld({ ...data, hazardCues: { scarabs: { later: 'swarm' } } })).toThrow(
      'Unsupported hazard cue',
    );
    expect(() => validateWorld({ ...data, hazardCues: { scarabs: { action: 'appear' } } })).toThrow();
    expect(validateWorld({ ...data, hazardCues: {} }).hazardCues).toBeUndefined();
  });
});
