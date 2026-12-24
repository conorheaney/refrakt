import { expect, it } from 'vitest';
import { accentsFor } from '../src/content/backdropAccents';
import { CAMERA_HOME } from '../src/gameplay/CameraRig';
import { KINDS } from '../src/gameplay/ambience/undersea/FishSchools';
import { UNDERSEA } from '../src/gameplay/ambience/undersea/underseaInfo';
import { ambienceHarness, settings } from './support/ambience';

function undersea(options: Record<string, number> = {}) {
  const h = ambienceHarness('undersea');
  h.ambience.start({ ...settings('undersea', UNDERSEA.defaultPaths(undefined as never)), options });
  return h;
}

it('fills the water with motes and bubbles, over a quiet bed', () => {
  const { ambience, audio, state, run } = undersea();
  run(1);
  expect(ambience.specks).toBeGreaterThan(200);
  const bed = audio.loops.get('underseaBed')!;
  expect(bed).toBeGreaterThan(0);
  ambience.action(6);
  expect(audio.loops.get('underseaBed')).toBeGreaterThan(bed);
  ambience.exit();
  expect(audio.loops.get('underseaBed')).toBe(bed);
  state.soundOn = false;
  run(0.1);
  expect(audio.loops.get('underseaBed')).toBe(0);
});

it('surges on the action until its exit, waiting while paused, then falls still', () => {
  const { ambience, run } = undersea();
  ambience.action(5);
  run(3);
  expect(ambience.surge).toBe(1);
  run(20, false);
  expect(ambience.surge).toBe(1);
  // The cycle may wait far longer than its action (a lost life, with the ball on the paddle).
  run(30);
  expect(ambience.surge).toBe(1);
  ambience.exit();
  run(8);
  expect(ambience.surge).toBe(0);
});

it('has a current that gathers with the warning, flows through the surge and ebbs, carrying what drifts', () => {
  const { ambience, audio, run } = undersea();
  const carried = (playing = true) => {
    const from = ambience.drift;
    run(1, playing);
    return ambience.drift - from;
  };
  const still = carried();
  ambience.warning(3);
  run(2);
  expect([ambience.water.flow, ambience.water.light > 0]).toEqual([0, true]);
  const gathering = audio.loops.get('currentRush')!;
  expect(gathering).toBeGreaterThan(0);
  expect(Math.sign(audio.pans.get('currentRush')!)).toBe(-ambience.water.dir);
  ambience.action(20);
  run(1.5);
  expect(audio.loops.get('currentRush')).toBeGreaterThan(gathering);
  expect(carried() * ambience.water.dir).toBeGreaterThan(3);
  expect(carried(false)).toBeCloseTo(still);
  ambience.exit();
  run(3);
  expect(Math.abs(ambience.water.flow)).toBe(0);
  expect(audio.loops.get('currentRush')).toBe(0);
});

it('has fish that come and go, and bolt at the warning; none when asked for none', () => {
  const { ambience, run } = undersea({ fish: 1 });
  let seen = 0;
  let most = 0;
  run(60, true, () => {
    seen = Math.max(seen, ambience.schools.schools.length);
    most = Math.max(most, ambience.schools.mesh.count);
  });
  expect(seen).toBeGreaterThan(0);
  expect(most).toBeLessThanOrEqual(80);
  while (!ambience.schools.schools.length) run(0.5);
  const school = ambience.schools.schools[0];
  const pace = school.speed;
  ambience.warning(3);
  run(1);
  expect(school.speed).toBeGreaterThan(pace * 2);
  ambience.stop();
  expect(ambience.schools.mesh.count).toBe(0);

  const none = undersea({ fish: 0 });
  none.run(30);
  expect(none.ambience.schools.schools).toEqual([]);
});

it('lights the two crystals painted in Sunken Citadel', () => {
  expect(accentsFor('sunken-citadel', undefined).map((a) => a.preset)).toEqual(['crystal', 'crystal']);
});

/** A lone school of `kind` part of the way across, with no others to come. */
function school(kind: number) {
  const h = undersea({ fish: 0 });
  h.ambience.schools.arrive(h.world.boundary.bounds, KINDS[kind]);
  h.run(6);
  return { ...h, school: h.ambience.schools.schools[0] };
}

it('has schools whose fish keep together, face the way they go, and leave at the far side', () => {
  for (const kind of KINDS.keys()) {
    const { school: s, ambience, run } = school(kind);
    expect(s.fish.length).toBeGreaterThanOrEqual(KINDS[kind].count[0]);
    for (const f of s.fish) {
      expect(f.at.distanceTo(s.centre)).toBeLessThan(s.span + 3);
      expect(f.face.x * s.dir).toBeGreaterThan(0);
      expect(f.face.length()).toBeCloseTo(1);
      // Always behind the bricks.
      expect(f.at.z).toBeLessThan(-1.5);
    }
    run(60);
    expect(ambience.schools.schools).toEqual([]);
  }
});

it('has fish that part around the ball', () => {
  const { school: s, frame, run } = school(0);
  const seen = () => {
    const k = (CAMERA_HOME.z - s.centre.z) / CAMERA_HOME.z;
    return { x: s.centre.x / k, y: CAMERA_HOME.y + (s.centre.y - CAMERA_HOME.y) / k };
  };
  const near = () => s.fish.filter((f) => Math.hypot(f.at.x - s.centre.x, f.at.y - s.centre.y) < 1).length;
  let before = 0;
  let after = 0;
  run(1, true, () => (before += near()));
  run(1, true, () => (frame.ball = seen()));
  run(1, true, () => {
    frame.ball = seen();
    after += near();
  });
  expect(after).toBeLessThan(before);
});

it('has bubbles from the start, that rise and pop, never too many, and small in front of the ball', () => {
  const { ambience, run } = undersea({ density: 1 });
  run(0.1);
  const { items } = ambience.bubbles;
  expect(items.length).toBeGreaterThan(10);
  const [one] = items.filter((b) => b.popped < 0);
  const from = one.y;
  run(0.5);
  expect(one.y).toBeGreaterThan(from);
  ambience.action(20);
  run(20, true, () => {
    expect(items.length).toBeLessThanOrEqual(220);
    for (const b of items) if (b.z > 0) expect(b.size).toBeLessThan(0.3);
  });
  expect(items).not.toContain(one);
  ambience.stop();
  expect(items).toEqual([]);
});
