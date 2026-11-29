import { expect, it } from 'vitest';
import { Fog } from '../src/gameplay/ambience/fog/Fog';
import { FOG_COLOR, FOG_THICKEST } from '../src/gameplay/ambience/fog/fogInfo';
import { validateAmbience, withAmbienceOption } from '../src/gameplay/ambience/settings';
import { DT, settings, ambienceHarness } from './support/ambience';

const FLOOR = [
  { x: -18, y: -10 },
  { x: 18, y: -10 },
];
const LEDGE = [
  { x: 4, y: 3 },
  { x: 10, y: 3 },
];

/** Fog at 35% between banks and 65% in one: thick enough to see what it does. */
const NORMAL = { minThickness: 0.35, maxThickness: 0.65 };

function foggy() {
  const h = ambienceHarness('fog');
  h.ambience.start({ ...settings('fog', [{ points: FLOOR }]), options: NORMAL });
  return h;
}

it('fills the space above each of its lines, and draws its slices clear of the play', () => {
  const { ambience } = ambienceHarness('fog');
  ambience.start(settings('fog', [{ points: FLOOR }, { points: LEDGE }]));
  expect(ambience.regions).toEqual([
    { left: -18, right: 18, y: -10 },
    { left: 4, right: 10, y: 3 },
  ]);
  // Two slices, the fewest that put fog both behind the bricks and in front of them, neither cutting through the
  // bricks (0.44 deep) or the paddle (1.15).
  const slices = ambience.slices;
  expect(slices).toHaveLength(2);
  expect(slices[0]).toBeLessThanOrEqual(-1.5);
  expect(slices[1]).toBeGreaterThanOrEqual(1.5);
});

it('veils the bricks and paddle about a third in the calm and two thirds in a fog bank', () => {
  const { ambience, run } = foggy();
  run(1);
  expect(ambience.cover).toBeCloseTo(0.35);
  ambience.pulse();
  let most = 0;
  run(25, true, () => (most = Math.max(most, ambience.cover)));
  expect(most).toBeGreaterThan(0.6);
  expect(most).toBeLessThanOrEqual(0.65);
  expect(ambience.cover).toBeCloseTo(0.35);
});

it('drifts in patches that grow thicker and faster in a fog bank, the way the bank blows', () => {
  const { ambience, run } = foggy();
  run(1);
  // Down by its line, where the fog lies thickest, a thick patch veils about four fifths in the calm and nearly
  // all in a full bank.
  expect(ambience.patchMax).toBeCloseTo(0.82, 2);
  ambience.pulse();
  let most = 0;
  run(10, true, () => (most = Math.max(most, ambience.patchMax)));
  expect(most).toBeGreaterThan(0.9);
  expect(most).toBeLessThanOrEqual(0.98);
  // The wind blows from the side the bank came in from, and keeps blowing that way after it.
  const wind = ambience.wind;
  run(20);
  expect(ambience.surge).toBe(0);
  expect(ambience.wind).toBe(wind);
  const winds = new Set<number>();
  for (let i = 0; i < 20; i++) {
    ambience.pulse();
    winds.add(ambience.wind);
    run(20);
  }
  expect(winds.size).toBe(2);
});

it("takes the world's colour, and its thickness in the calm and in a full bank", () => {
  const { ambience, run } = foggy();
  run(1);
  expect(ambience.color).toBe(FOG_COLOR);
  ambience.start({
    ...settings('fog', [{ points: FLOOR }]),
    options: { color: '#88aa66', minThickness: 0.2, maxThickness: 0.8 },
  });
  expect(ambience.color).toBe('#88aa66');
  expect(ambience.cover).toBeCloseTo(0.2);
  expect(ambience.regions).toEqual([{ left: -18, right: 18, y: -10 }]);
  ambience.pulse();
  let most = 0;
  run(25, true, () => (most = Math.max(most, ambience.cover)));
  expect(most).toBeGreaterThan(0.75);
  expect(most).toBeLessThanOrEqual(0.8);
  expect(ambience.cover).toBeCloseTo(0.2);
});

it('lies low when thin and reaches higher the thicker it is, filling the scene when thickest', () => {
  const { ambience, run } = foggy();
  const reach = (thickness: number) => {
    ambience.start({
      ...settings('fog', [{ points: FLOOR }]),
      options: { minThickness: thickness, maxThickness: thickness },
    });
    run(DT);
    return ambience.reach;
  };
  const mist = reach(0.05);
  expect(mist).toBeLessThan(15);
  expect(reach(0.35)).toBeGreaterThan(mist);
  expect(reach(0.65)).toBeGreaterThan(reach(0.35));
  // Thinning by e over hundreds of units: as good as even over the scene's two dozen.
  expect(reach(0.97)).toBeGreaterThan(500);
});

it('ranges from no fog at all to almost hiding the scene', () => {
  const { ambience, run } = foggy();
  ambience.start({ ...settings('fog', [{ points: FLOOR }]), options: { minThickness: 0, maxThickness: 0 } });
  ambience.pulse();
  run(25, true, () => {
    expect(ambience.cover).toBe(0);
    expect(ambience.patchMax).toBe(0);
  });
  ambience.start({
    ...settings('fog', [{ points: FLOOR }]),
    options: { minThickness: FOG_THICKEST, maxThickness: FOG_THICKEST },
  });
  run(1);
  expect(ambience.cover).toBeCloseTo(FOG_THICKEST);
  // Even the thickest patch leaves a trace of the play showing.
  expect(ambience.patchMax).toBeLessThan(1);
  expect(ambience.patchMax).toBeGreaterThanOrEqual(FOG_THICKEST);
});

it('saves only the settings fog has, within their ranges', () => {
  const fog = settings('fog', [{ points: FLOOR }]);
  expect(validateAmbience({ ...fog, options: { color: '#AABBCC', maxThickness: 0.5 } }).options).toEqual({
    color: '#aabbcc',
    maxThickness: 0.5,
  });
  expect(validateAmbience(fog)).not.toHaveProperty('options');
  expect(() => validateAmbience({ ...fog, options: { color: 'grey' } })).toThrow('colour');
  expect(() => validateAmbience({ ...fog, options: { maxThickness: 0.99 } })).toThrow('between');
  expect(() => validateAmbience({ ...fog, options: { minThickness: -0.1 } })).toThrow('between');
  expect(() => validateAmbience({ ...fog, options: { minThickness: 0.5, maxThickness: 0.4 } })).toThrow('more than');
  // Against the default max thickness (25%) when only the min is saved.
  expect(() => validateAmbience({ ...fog, options: { minThickness: 0.3 } })).toThrow('more than');
  expect(() => validateAmbience({ ...fog, options: { glow: 1 } })).toThrow('no setting');
  expect(() => validateAmbience({ ...settings('rain', [{ points: FLOOR }]), options: { maxThickness: 1 } })).toThrow(
    'no setting',
  );
});

it('turns the one thickness older worlds saved into a min and max thickness', () => {
  const fog = settings('fog', [{ points: FLOOR }]);
  // It scaled the density: 1 was normal (35% in the calm, 65% in a bank), 0.3 much thinner.
  expect(validateAmbience({ ...fog, options: { thickness: 1, color: '#f7f7f7' } }).options).toEqual({
    minThickness: 0.35,
    maxThickness: 0.65,
    color: '#f7f7f7',
  });
  expect(validateAmbience({ ...fog, options: { thickness: 0.3 } }).options).toEqual({
    minThickness: 0.12,
    maxThickness: 0.27,
  });
  expect(validateAmbience({ ...fog, options: { thickness: 1.8 } }).options).toEqual({
    minThickness: 0.54,
    maxThickness: 0.85,
  });
  expect(() => validateAmbience({ ...fog, options: { thickness: 'thick' } })).toThrow('no setting');
});

it('pushes the max thickness up with the min, and the min down with the max', () => {
  const fog = settings('fog', [{ points: FLOOR }]);
  expect(withAmbienceOption(fog, 'minThickness', 0.8).options).toEqual({ minThickness: 0.8, maxThickness: 0.8 });
  const set = { ...fog, options: { minThickness: 0.3, maxThickness: 0.6 } };
  expect(withAmbienceOption(set, 'maxThickness', 0.2).options).toEqual({ minThickness: 0.2, maxThickness: 0.2 });
  expect(withAmbienceOption(set, 'maxThickness', 0.9).options).toEqual({ minThickness: 0.3, maxThickness: 0.9 });
  expect(withAmbienceOption(set, 'color', '#000000').options).toEqual({ ...set.options, color: '#000000' });
});

it('starts along the floor by default, and plays its drone while it may be heard', () => {
  const { ambience, audio, state, run } = ambienceHarness('fog');
  ambience.start(settings('fog', Fog.info.defaultPaths(undefined as never)));
  expect(audio.wanted).toEqual(new Set(Object.keys(Fog.samples)));
  expect(ambience.regions[0].y).toBeLessThan(-9);
  run(DT);
  // A new world's fog is clear between banks (and a light mist in one).
  expect(ambience.cover).toBe(0);
  expect(audio.loops.get('fogDrone')).toBeGreaterThan(0);
  state.soundOn = false;
  run(DT);
  expect(audio.loops.get('fogDrone')).toBe(0);
  state.soundOn = true;
  run(DT);
  ambience.stop();
  expect(audio.loops.get('fogDrone')).toBe(0);
});

it('rolls a fog bank in on each pulse, with a foghorn and ghost lights, then clears', () => {
  const { ambience, audio, scene, run } = foggy();
  run(2);
  expect(ambience.surge).toBe(0);
  ambience.pulse();
  const surges: number[] = [];
  let ghosts = 0;
  let darkest = 1;
  run(30, true, () => {
    surges.push(ambience.surge);
    ghosts = Math.max(ghosts, ambience.ghostLights);
    darkest = Math.min(darkest, scene.backgroundIntensity);
  });
  expect(Math.max(...surges)).toBeGreaterThan(0.8);
  expect(surges[surges.length - 1]).toBe(0);
  expect(ghosts).toBeGreaterThanOrEqual(3);
  expect(darkest).toBeLessThan(0.8);
  expect(scene.backgroundIntensity).toBe(1);
  // The foghorn is its only sound beyond the drone (the whispers are the wisps').
  expect(audio.samples).toEqual([expect.stringMatching(/^foghorn/)]);
  expect(audio.played.filter((p) => p !== 'sample')).toEqual([]);
  // The drone swells with the bank and settles after it.
  expect(audio.loops.get('fogDrone')).toBeLessThan(1);
});

it('renews a bank still in when another pulse comes, smoothly, without a second foghorn', () => {
  const { ambience, audio, run } = foggy();
  run(1);
  ambience.pulse();
  // 13 s in, the bank is thinning (4 s in + at most 8 held).
  run(13);
  const thinning = ambience.surge;
  expect(thinning).toBeGreaterThan(0);
  expect(thinning).toBeLessThan(0.8);
  ambience.pulse();
  const surges: number[] = [];
  run(8, true, () => surges.push(ambience.surge));
  // No jump: it thickens again from where it was.
  expect(Math.abs(surges[0] - thinning)).toBeLessThan(0.05);
  for (let i = 1; i < surges.length; i++) expect(Math.abs(surges[i] - surges[i - 1])).toBeLessThan(0.05);
  expect(Math.max(...surges)).toBeGreaterThan(0.8);
  expect(audio.samples.filter((s) => s.startsWith('foghorn'))).toHaveLength(1);
  run(25);
  expect(ambience.surge).toBe(0);
});

it('sounds the foghorn at a warning, and the bank then comes from that side without another', () => {
  const { ambience, audio, run } = foggy();
  run(2);
  ambience.warn(4);
  expect(audio.samples).toEqual([expect.stringMatching(/^foghorn/)]);
  run(4);
  expect(ambience.surge).toBe(0);
  ambience.pulse();
  run(6);
  expect(ambience.surge).toBeGreaterThan(0.3);
  expect(audio.samples.filter((s) => s.startsWith('foghorn'))).toHaveLength(1);
});

it('is quiet in the calm apart from its drone', () => {
  const { ambience, audio, run } = foggy();
  run(120);
  expect(audio.samples).toEqual([]);
  expect(ambience.surge).toBe(0);
});

it('is silent while its sound is off, and calm again once stopped', () => {
  const { ambience, audio, state, scene, run } = foggy();
  state.soundOn = false;
  ambience.pulse();
  run(5);
  expect(ambience.surge).toBeGreaterThan(0);
  run(115);
  expect(audio.played).toHaveLength(0);
  ambience.pulse();
  run(5);
  ambience.stop();
  expect(ambience.surge).toBe(0);
  expect(ambience.ghostLights).toBe(0);
  expect(scene.backgroundIntensity).toBe(1);
});
