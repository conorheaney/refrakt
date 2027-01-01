import type { World } from '../gameplay/World';

export type Attempt = {
  stage: number;
  outcome: 'clear' | 'timeout' | 'lost';
  seconds: number;
  returns: number;
  losses: number;
};

/** End at the original deadline, just like the simulator. Extra time cannot count the same attempt twice. */
export function recordAttempts(world: World, send: (result: Attempt) => void) {
  let active = false,
    returns = 0,
    losses = 0;
  world.events.on('levelLoaded', () => {
    active = !world.demo;
    returns = losses = 0;
  });
  world.events.on('ballPaddle', () => returns++);
  world.events.on('ballLost', () => losses++);
  function finish(outcome: Attempt['outcome']) {
    if (!active || world.demo) return;
    active = false;
    send({ stage: world.levelIndex, outcome, seconds: Math.min(world.levelTime, world.timeLimit), returns, losses });
  }
  world.events.on('lifeLost', ({ cause }) => {
    if (cause === 'time') finish('timeout');
  });
  world.events.on('gameOver', () => finish('lost'));
  world.events.on('levelCleared', () => finish('clear'));
}
