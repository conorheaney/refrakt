import { expect, it } from 'vitest';
import { Rain } from '../src/gameplay/ambience/rain/Rain';
import { DT, onLine, settings, ambienceHarness } from './support/ambience';

const LINE = [
  { x: -8, y: 9 },
  { x: 8, y: 11 },
];

function raining() {
  const h = ambienceHarness('rain');
  h.ambience.start(settings('rain', [{ points: LINE }]));
  return h;
}

it('falls from its lines, more of it from longer ones', () => {
  const { ambience } = raining();
  expect(ambience.drops).toBeGreaterThan(100);
  for (let i = 0; i < ambience.drops; i++) {
    const { x, y } = ambience.drop(i);
    expect(onLine(LINE, x, y)).toBe(true);
  }
  const short = ambienceHarness('rain').ambience;
  short.start(
    settings('rain', [
      {
        points: [
          { x: 0, y: 9 },
          { x: 4, y: 9 },
        ],
      },
    ]),
  );
  expect(short.drops).toBeLessThan(ambience.drops / 2);
});

it('starts from the top of the scene by default, and plays its loop while it may be heard', () => {
  const { ambience, audio, state, run } = ambienceHarness('rain');
  ambience.start(settings('rain', Rain.info.defaultPaths(undefined as never)));
  expect(audio.wanted).toEqual(new Set(Object.keys(Rain.samples)));
  run(DT);
  expect(audio.loops.get('rainHeavy')).toBeGreaterThan(0);
  state.soundOn = false;
  run(DT);
  expect(audio.loops.get('rainHeavy')).toBe(0);
  state.soundOn = true;
  run(DT);
  ambience.stop();
  expect(audio.loops.get('rainHeavy')).toBe(0);
});

it('strikes lightning on each pulse: a flash and a weaker one, then thunder', () => {
  const { ambience, audio, run } = raining();
  run(1);
  expect(ambience.flash).toBe(0);
  const before = audio.samples.length;
  ambience.action();
  const flashes: number[] = [0];
  run(3, true, () => flashes.push(ambience.flash));
  expect(Math.max(...flashes)).toBeGreaterThan(0.5);
  expect(Math.max(...flashes)).toBeLessThanOrEqual(1.6);
  // Two flashes, at least 0.35 s apart (well under three in any one second).
  const starts = flashes.flatMap((f, i) => (i > 0 && f - flashes[i - 1] > 0.1 ? [i * DT] : []));
  expect(starts).toHaveLength(2);
  expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(0.3);
  // Over within a couple of seconds.
  expect(flashes[flashes.length - 1]).toBe(0);
  expect(audio.samples.slice(before)).toContain('thunderClose');
});

it('lights nothing while clear, and stops a flash at once when the world changes', () => {
  const { ambience, run, scene } = ambienceHarness('rain');
  ambience.action();
  run(1);
  expect(ambience.flash).toBe(0);
  ambience.start(settings('rain', [{ points: LINE }]));
  ambience.action();
  run(0.1);
  expect(ambience.flash).toBeGreaterThan(0.3);
  expect(scene.backgroundIntensity).toBeGreaterThan(1);
  ambience.stop();
  expect(ambience.flash).toBe(0);
  expect(scene.backgroundIntensity).toBe(1);
});

it('strikes on the warning, its thunder over by the action, and the rain grows heavier until the exit', () => {
  const { ambience, audio, run } = raining();
  run(1);
  const usual = { loop: audio.loops.get('rainHeavy')!, drops: ambience.drops };
  const now = audio.context.currentTime;
  ambience.warning(6);
  const flashes: number[] = [];
  run(1, true, () => flashes.push(ambience.flash));
  expect(Math.max(...flashes)).toBeGreaterThan(0.5);
  expect(audio.samples).toContain('thunderClose');
  // Every part of the thunder has died away by the action, six seconds after the flash.
  for (const o of audio.sampleOptions) expect(o.when! + o.dur!).toBeLessThanOrEqual(now + 6 + 1e-6);
  for (const o of audio.swells) expect(o.when! + o.attack + o.hold + o.release).toBeLessThanOrEqual(now + 6 + 1e-6);
  expect(audio.swells.some((o) => o.when! + o.attack + o.hold + o.release > now + 5)).toBe(true);
  // Heavier by degrees: partway at first, at its heaviest by the action.
  expect(ambience.storm).toBeGreaterThan(0.1);
  expect(ambience.storm).toBeLessThan(0.3);
  expect(audio.loops.get('rainHeavy')).toBeGreaterThan(usual.loop);
  run(5);
  expect(ambience.storm).toBe(1);
  expect(ambience.drops).toBeGreaterThan(usual.drops * 1.5);
  // The action: the height of the storm, with a strike or two more through it, none at the action itself.
  const strikes = () => audio.samples.filter((n) => n === 'thunderClose').length;
  const warned = strikes();
  ambience.action(8);
  expect(strikes()).toBe(warned);
  run(8);
  expect(strikes() - warned).toBeGreaterThanOrEqual(1);
  expect(strikes() - warned).toBeLessThanOrEqual(2);
  expect(ambience.storm).toBe(1);
  // The exit: easing back, not all at once.
  ambience.exit();
  expect(audio.loops.get('rainHeavy')).toBe(usual.loop);
  run(3);
  expect(ambience.storm).toBeGreaterThan(0.3);
  expect(ambience.storm).toBeLessThan(0.7);
  run(4);
  expect(ambience.storm).toBe(0);
  expect(ambience.drops).toBe(usual.drops);
});

it('without a warning, strikes on the action, and a lasting one brings the storm in', () => {
  const { ambience, audio, run } = raining();
  run(1);
  const usual = audio.loops.get('rainHeavy')!;
  ambience.action(10);
  expect(audio.samples).toContain('thunderClose');
  expect(audio.loops.get('rainHeavy')).toBeGreaterThan(usual);
  run(3);
  expect(ambience.storm).toBe(1);
  ambience.exit();
  run(7);
  expect(ambience.storm).toBe(0);
  expect(audio.loops.get('rainHeavy')).toBe(usual);
});

it('storms with its sound off too', () => {
  const { ambience, audio, state, run } = raining();
  state.soundOn = false;
  run(1);
  ambience.warning(4);
  run(5);
  expect(ambience.storm).toBe(1);
  expect(audio.played).toHaveLength(0);
});

it('strikes now and then through the height of a storm, only in game time, and stops at the exit', () => {
  const { ambience, audio, run } = raining();
  run(1);
  const strikes = () => audio.samples.filter((n) => n === 'thunderClose').length;
  ambience.warning(4);
  run(4);
  const warned = strikes();
  ambience.action(60);
  // Paused: no more strikes, however long.
  run(20, false);
  expect(strikes()).toBe(warned);
  run(40);
  // About one every five seconds, never two within a flash of each other.
  expect(strikes() - warned).toBeGreaterThanOrEqual(5);
  expect(strikes() - warned).toBeLessThanOrEqual(11);
  ambience.exit();
  const ended = strikes();
  run(30);
  expect(strikes()).toBe(ended);
});
