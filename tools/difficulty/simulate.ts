import { authoredEntry, validateWorld } from '../../src/content/authoredWorlds';
import { Campaign } from '../../src/content/campaign';
import { SIM } from '../../src/gameplay/config';
import { PowerUpKind } from '../../src/gameplay/types';
import { World } from '../../src/gameplay/World';
import { watchPlay, type Play } from './play';
import { Player, profiles, type Condition, type Skill, type Timing } from './player';

/** What the simulated player picks: as many as the level allows, in this order, so every attempt at it has the same. */
const PICKS = [PowerUpKind.Shield, PowerUpKind.Magnet, PowerUpKind.Multi, PowerUpKind.Fire];

export function trial(
  world: World,
  stage: number,
  condition: Condition,
  skill: Skill,
  index: number,
  personal?: Timing,
  stepped?: () => void,
) {
  const seed = Math.imul(747796405, index + 1) >>> 0;
  const player = new Player(skill, condition, seed, skill === 'intermediate' ? personal : undefined);
  world.newGame(seed, stage);
  world.setLoadout(world.picks ? PICKS.slice(0, world.picks) : null);
  for (let tick = 0; world.timeLeft > 0 && world.phase !== 'cleared' && world.phase !== 'over'; tick++) {
    if (tick * SIM.step > world.timeLimit + 60) throw new Error('Simulation stalled');
    world.step(SIM.step, player.step(world, tick));
    stepped?.();
  }
  return { seed, lapses: player.lapses };
}

export function simulate(
  file: unknown,
  condition: Condition,
  rounds: number,
  stages?: readonly number[],
  personal?: Timing,
  skills: readonly Skill[] = Object.keys(profiles) as Skill[],
  /** The attempt to start from: each has a seed of its own, so a run can be made in parts. */
  first = 0,
) {
  const data = validateWorld(file);
  // The historical noWisps control removes the selected world's hazard, keeping its ambience.
  const entry = authoredEntry(
    condition === 'noWisps' ? { ...data, hazard: undefined, hazards: undefined, hazardCues: undefined } : data,
  );
  const campaign = new Campaign([entry]);
  const selected = stages ?? entry.levels.map((_, stage) => stage);
  return selected.map((stage) => {
    const world = new World(campaign);
    let pulls = 0;
    world.events.on('wispPull', () => pulls++);
    let losses = 0;
    world.events.on('lifeLost', ({ cause }) => {
      if (cause === 'ball') losses++;
    });
    // The other conditions only have their clears compared.
    let watch: ReturnType<typeof watchPlay> | undefined;
    if (condition === 'fresh') world.events.on('levelLoaded', () => (watch = watchPlay(world)));
    const runs = skills.flatMap((skill) =>
      Array.from({ length: rounds }, (_, i) => {
        pulls = losses = 0;
        const { seed, lapses } = trial(world, stage, condition, skill, first + i, personal, () => watch?.step());
        const clear = world.phase === 'cleared';
        return {
          skill,
          seed,
          clear,
          time: clear ? world.levelTime : world.timeLimit,
          remaining: world.bricksRemaining,
          lapses,
          pulls,
          /** Lives lost to a dropped ball (not to the clock), and whether they ran out. */
          losses,
          out: world.phase === 'over' && world.timeLeft > 0,
          /** How it was played; Fresh only. */
          play: watch?.finish().play as Play | undefined,
        };
      }),
    );
    return runs;
  });
}
export type Batch = ReturnType<typeof simulate>;
