import * as THREE from 'three';
import { expect, it } from 'vitest';
import space from '../public/worlds/outer-space.json';
import { validateWorld } from '../src/content/authoredWorlds';
import { STARDUST_SPREAD } from '../src/gameplay/ambience/stardust/stardustInfo';
import { WORMHOLE_DEFAULTS } from '../src/gameplay/hazards/wormholes/wormholeInfo';
import { ambienceHarness, settings } from './support/ambience';

const LINE = [
  { x: -12, y: 2 },
  { x: 12, y: 2 },
];

function stardust() {
  const h = ambienceHarness('stardust');
  h.ambience.start(settings('stardust', [{ points: LINE }]));
  return h;
}

it('Outer Space has stardust', () => {
  expect(validateWorld(space).ambience?.kind).toBe('stardust');
});

it('drifts from its line, within a band a little wider than it', () => {
  const { ambience } = stardust();
  expect(ambience.specks).toBeGreaterThan(500);
  for (let i = 0; i < ambience.specks; i++) {
    const s = ambience.speck(i);
    expect(s.y).toBe(2);
    expect(s.x).toBeGreaterThanOrEqual(-12);
    expect(s.x).toBeLessThanOrEqual(12);
    expect(s.left).toBe(-15);
    expect(s.width).toBe(30);
  }
  expect(STARDUST_SPREAD).toBeGreaterThan(0);
});

it("glows in the backdrop's light: its specks read the light the world's painting gives off", () => {
  const { scene, backdropLights } = stardust();
  const specks = scene.getObjectsByProperty('type', 'Points')[0] as THREE.Points;
  const uniforms = (specks.material as THREE.ShaderMaterial).uniforms;
  expect(uniforms.uBackSpot).toBe(backdropLights.uniforms.uBackSpot);
  expect(uniforms.uBackCount).toBe(backdropLights.uniforms.uBackCount);
});

it('has a short calm, a warning long enough for its riser, and a long action', () => {
  const { calm, warning, action } = validateWorld(space).ambience!;
  expect(calm[1]).toBeLessThanOrEqual(20);
  expect(warning[0]).toBeGreaterThanOrEqual(5);
  expect(action[0]).toBeGreaterThan(warning[1]);
});

it('warns with a distant gust, a swell that peaks as the wind comes, and a faint aurora', () => {
  const { ambience, audio, run } = stardust();
  run(1);
  expect(ambience.auroraLight).toBe(0);
  ambience.warning(5);
  expect(audio.samples).toEqual(['solarGust', 'solarRise']);
  expect((audio.sampleOptions[1] as { offset?: number }).offset).toBeCloseTo(0.8);
  run(2);
  const early = ambience.auroraLight;
  run(2.9);
  expect(ambience.auroraLight).toBeGreaterThan(early);
  expect(ambience.auroraLight).toBeLessThan(0.25);
});

it('has a breeze in the calm; the wind picks up as the aurora appears, both surge in the action, and fade back', () => {
  const { ambience, audio, run } = stardust();
  const heard = () => audio.loops.get('solarWind') ?? 0;
  run(1);
  const breeze = heard();
  expect(breeze).toBeGreaterThan(0);
  run(5, true, () => expect([heard(), ambience.auroraLight]).toEqual([breeze, 0]));
  // Both are there well before the warning ends.
  ambience.warning(5);
  run(2.5);
  const [wind, light] = [heard(), ambience.auroraLight];
  expect(wind).toBeGreaterThan(breeze * 1.5);
  expect(light).toBeGreaterThan(0.1);
  run(2.5);
  // They pick up quickly, before the first wormhole may open.
  ambience.action(9);
  run(WORMHOLE_DEFAULTS.after);
  expect(ambience.wind).toBe(1);
  expect(heard()).toBeGreaterThan(wind * 1.5);
  expect(ambience.auroraLight).toBeGreaterThan(light * 1.5);
  run(7);
  ambience.exit();
  run(16, true, () => expect(heard()).toBeGreaterThanOrEqual(breeze));
  expect([heard(), ambience.wind, ambience.auroraLight]).toEqual([breeze, 0, 0]);
});

it('never shakes the camera or flashes the sky', () => {
  const { ambience, scene, shakes, run } = stardust();
  run(0.1);
  ambience.warning(5);
  run(5);
  ambience.action(9);
  run(9);
  ambience.exit();
  run(5, true, () => expect(scene.backgroundIntensity).toBe(1));
  expect(shakes).toEqual([]);
});

it('blows hard until its exit: a paused game hushes it, but does not run it down', () => {
  const { ambience, audio, run } = stardust();
  const heard = () => audio.loops.get('solarWind') ?? 0;
  run(0.1);
  ambience.action(9);
  run(3);
  const level = heard();
  expect(level).toBeGreaterThan(0.2);
  run(20, false);
  expect(ambience.wind).toBe(1);
  expect(heard()).toBe(0);
  run(1);
  expect(heard()).toBe(level);
  // However long the cycle waits (a lost life, with the ball on the paddle), it blows until the exit.
  run(40);
  expect([ambience.wind, heard()]).toEqual([1, level]);
  ambience.exit();
  run(10);
  expect(ambience.wind).toBe(0);
  expect(ambience.auroraLight).toBe(0);
  expect(heard()).toBeLessThan(level / 2);
});

it('blows a solar wind on each action, with silent meteors, then falls calm', () => {
  const { ambience, audio, scene, run } = stardust();
  let streaks: THREE.LineSegments | undefined;
  scene.traverse((o) => {
    if (o instanceof THREE.LineSegments) streaks = o;
  });
  run(3);
  expect(ambience.wind).toBe(0);
  expect(ambience.meteorCount).toBe(0);
  ambience.action(6);
  let peak = 0;
  let meteors = 0;
  const watch = () => {
    peak = Math.max(peak, ambience.wind);
    meteors = Math.max(meteors, ambience.meteorCount);
    // Drawn only while some are crossing.
    expect(streaks?.visible).toBe(ambience.meteorCount > 0);
  };
  run(6, true, watch);
  ambience.exit();
  run(8, true, watch);
  expect(peak).toBe(1);
  expect(meteors).toBeGreaterThan(0);
  // The meteors pass in silence: only the wind is heard.
  expect(audio.played).toEqual([]);
  expect(ambience.wind).toBe(0);
  expect(ambience.meteorCount).toBe(0);
});

it('stops calm, with no meteors left', () => {
  const { ambience, audio, run } = stardust();
  ambience.action(6);
  run(3);
  ambience.stop();
  expect(audio.loops.get('solarWind')).toBe(0);
  expect(ambience.wind).toBe(0);
  expect(ambience.meteorCount).toBe(0);
});
