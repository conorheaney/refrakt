import { expect, it } from 'vitest';
import { CORE_SAMPLES, SAMPLE_URLS, worldSamples, worldSounds } from '../src/app/audio/samples';
import { AMBIENCE_TYPES } from '../src/gameplay/ambience/ambienceTypes';
import { HAZARD_SOUNDS } from '../src/gameplay/hazards/hazardSounds';
import { SHIPPED_CAMPAIGN } from './support/worlds';

const WORMHOLES = ['wormholeCatch', 'wormholeClose', 'wormholeHum', 'wormholeOpen', 'wormholePull', 'wormholeSpit'];

const byWorld = Object.fromEntries(SHIPPED_CAMPAIGN.worlds.map((w) => [w.def.name, worldSamples(w).sort()]));

it("loads each world's hazard sounds with it, and only those", () => {
  expect(byWorld['Jungle Ruins']).toEqual(['snakeBite', 'snakeRattle', 'snakeStrike']);
  expect(byWorld['Pharoughs Tomb']).toEqual(['scarabCrunch']);
  expect(byWorld['Verdant Hollow']).toEqual(['wispWhispers']);
  expect(byWorld['Outer Space']).toEqual(WORMHOLES);
  expect(byWorld['Sunken Citadel']).toEqual(Object.keys(HAZARD_SOUNDS.kraken.samples));
  for (const name of ['Frozen Sanctuary', 'Volcanic Forge']) expect(byWorld[name]).toEqual([]);
});

it("keeps each hazard's recordings with the hazard: every one loads for a world with it", () => {
  expect(Object.keys(HAZARD_SOUNDS.snakes.samples).sort()).toEqual(['snakeBite', 'snakeRattle', 'snakeStrike']);
  expect(Object.keys(HAZARD_SOUNDS.scarabs.samples)).toEqual(['scarabCrunch']);
  expect(Object.keys(HAZARD_SOUNDS.wisps.samples)).toEqual(['wispWhispers']);
  expect(Object.keys(HAZARD_SOUNDS.wormholes.samples).sort()).toEqual(WORMHOLES);
  expect(Object.keys(HAZARD_SOUNDS.kraken.samples)).toHaveLength(8);
  expect(Object.keys(HAZARD_SOUNDS.icicles.samples)).toEqual([]);
  const world = {
    hazards: [{ kind: 'snake' }, { kind: 'scarabs' }, { kind: 'wisps' }, { kind: 'wormholes' }, { kind: 'kraken' }],
  } as unknown as Parameters<typeof worldSamples>[0];
  const hazardNames = Object.values(HAZARD_SOUNDS).flatMap((type) => Object.keys(type.samples));
  expect(worldSamples(world).sort()).toEqual(hazardNames.sort());
  expect([...CORE_SAMPLES].sort()).toEqual(Object.keys(SAMPLE_URLS).sort());
});

it('names every recording once: core, hazard and ambience names never clash', () => {
  const names = [
    ...Object.keys(SAMPLE_URLS),
    ...Object.values(HAZARD_SOUNDS).flatMap((type) => Object.keys(type.samples)),
    ...Object.values(AMBIENCE_TYPES).flatMap((type) => Object.keys(type.samples)),
  ];
  expect(new Set(names).size).toBe(names.length);
  expect(Object.keys(AMBIENCE_TYPES.rain.samples).sort()).toEqual(
    ['rainHeavy', 'thunderClose', 'thunderDistant1', 'thunderDistant2'].sort(),
  );
  expect(Object.keys(AMBIENCE_TYPES.snow.samples)).toEqual(['winterStorm']);
  expect(Object.keys(AMBIENCE_TYPES.dust.samples)).toEqual(['stoneGate']);
  expect(Object.keys(AMBIENCE_TYPES.fog.samples).sort()).toEqual(['fogDrone', 'foghornEcho', 'foghornFar'].sort());
});

it("keeps a world's core, hazard and ambience recordings while it is played, and no other world's", () => {
  const sounds = (name: string) => worldSounds(SHIPPED_CAMPAIGN.worlds.find((w) => w.def.name === name)!).sort();
  expect(sounds('Verdant Hollow')).toEqual(
    [...CORE_SAMPLES, ...byWorld['Verdant Hollow'], ...Object.keys(AMBIENCE_TYPES.fog.samples)].sort(),
  );
  expect(sounds('Outer Space')).toEqual(
    [...CORE_SAMPLES, ...WORMHOLES, ...Object.keys(AMBIENCE_TYPES.stardust.samples)].sort(),
  );
  expect(sounds('Jungle Ruins')).not.toContain('fogDrone');
});
