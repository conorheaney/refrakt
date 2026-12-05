import * as THREE from 'three';
import { expect, it } from 'vitest';
import space from '../public/worlds/outer-space.json';
import { validateWorld } from '../src/content/authoredWorlds';
import { STARDUST_SPREAD } from '../src/gameplay/ambience/stardust/stardustInfo';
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

it('blows a solar wind on each action, with meteors and a rush, then falls calm', () => {
  const { ambience, audio, run } = stardust();
  run(3);
  expect(ambience.wind).toBe(0);
  expect(ambience.meteorCount).toBe(0);
  ambience.action(6);
  let peak = 0;
  let meteors = 0;
  run(14, true, () => {
    peak = Math.max(peak, ambience.wind);
    meteors = Math.max(meteors, ambience.meteorCount);
  });
  expect(peak).toBe(1);
  expect(meteors).toBeGreaterThan(0);
  expect(audio.swells).toHaveLength(1);
  expect(audio.played.filter((s) => s === 'noise').length).toBeGreaterThan(0);
  expect(ambience.wind).toBe(0);
  expect(ambience.meteorCount).toBe(0);
});

it('stops calm, with no meteors left', () => {
  const { ambience, run } = stardust();
  ambience.action(6);
  run(3);
  ambience.stop();
  expect(ambience.wind).toBe(0);
  expect(ambience.meteorCount).toBe(0);
});
