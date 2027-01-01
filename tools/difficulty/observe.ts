import type { World } from '../../src/gameplay/World';
import { BALL, PADDLE } from '../../src/gameplay/config';

interface Flight {
  dx: number;
  dy: number;
  x: number;
  time: number;
  paddle: number;
}

/** Measure movement onset following a change of trajectory that requires a correction.
 * Time is measured in live game milliseconds, like the simulated player's delay. */
export class ResponseMonitor {
  private last?: Flight;
  private pending?: { start: number; x: number; direction: number };
  reset() {
    this.last = undefined;
    this.pending = undefined;
  }
  observe(frame: Flight, landing: number, seconds: number, reachable: boolean): number | undefined {
    const prev = this.last;
    this.last = frame;
    if (!prev || frame.time <= prev.time || frame.time - prev.time > 0.08 || frame.dy >= 0) {
      this.pending = undefined;
      return;
    }
    const turn = prev.dy >= 0 || (frame.dx * prev.dx < 0 && Math.abs(frame.dx - prev.dx) > 0.3);
    if (turn) {
      this.pending = undefined;
      const gap = landing - frame.paddle;
      const direction = Math.sign(gap);
      // Reject returns already covered, anticipated, or about to hit a wall.
      if (
        reachable &&
        seconds > 0.45 &&
        Math.abs(gap) > PADDLE.width / 2 + BALL.radius &&
        direction * (frame.paddle - prev.paddle) < 0.04
      ) {
        this.pending = { start: frame.time, x: frame.paddle, direction };
      }
      return;
    }
    if (!this.pending) return;
    const { start, x, direction } = this.pending;
    const ms = (frame.time - start) * 1000;
    if (ms > 650 || (landing - x) * direction < 1 || !reachable) this.pending = undefined;
    else if ((frame.paddle - x) * direction > 0.16) {
      this.pending = undefined;
      if (ms >= 75) return Math.round(ms);
    }
    return undefined;
  }
}

export function observe(world: World) {
  const endpoint = document.querySelector<HTMLMetaElement>('meta[name=calibration]')?.content;
  if (!endpoint || window !== window.top) return;
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;z-index:10000;bottom:6px;left:8px;color:#a5e7de;background:#06121ed9;padding:5px 10px;border-radius:6px;font:13px system-ui;pointer-events:none';
  const label = document.createElement('span');
  const stop = document.createElement('button');
  stop.textContent = 'Finish';
  stop.style.cssText =
    'margin-left:10px;color:white;background:#193347;border:1px solid #78bab0;border-radius:4px;padding:3px 8px;cursor:pointer;pointer-events:auto;font:inherit';
  panel.append(label, stop);
  document.body.append(panel);
  const monitor = new ResponseMonitor();
  const data = { elapsed: 0, stage: 0, returns: 0, misses: 0, clears: 0, delays: [] as number[], done: false };
  const playing = () => !data.done && !world.demo && world.worldDef.name === 'Verdant Hollow';
  let lastTime = 0;
  let lastFrame = 0;
  const reset = () => {
    monitor.reset();
    lastTime = 0;
  };
  world.events.on('levelLoaded', reset);
  world.events.on('ballPaddle', () => {
    if (playing()) data.returns++;
  });
  world.events.on('ballLost', () => {
    if (playing()) data.misses++;
  });
  world.events.on('levelCleared', () => {
    if (playing()) data.clears++;
  });
  function frame(now: number) {
    if (data.done) return;
    requestAnimationFrame(frame);
    if (!playing() || world.phase !== 'live' || document.hidden) {
      reset();
      return;
    }
    const time = world.levelTime;
    data.stage = world.campaign.stageOf(world.levelIndex) + 1;
    if (time > lastTime && time - lastTime <= 0.12) data.elapsed += time - lastTime;
    if (time === lastTime) return;
    lastTime = time;
    const balls = world.balls.items.filter((b) => b.active);
    const ball = balls[0];
    if (now - lastFrame > 100) monitor.reset();
    lastFrame = now;
    if (balls.length !== 1 || ball.stuck || ball.away) {
      monitor.reset();
      return;
    }
    const { x, y, dx, dy } = ball;
    const distance = y - world.paddle.y - PADDLE.halfH - BALL.radius;
    const landing = x - (distance * dx) / dy;
    const delay = monitor.observe(
      { x, dx, dy, paddle: world.paddle.x, time },
      landing,
      -distance / (world.ballSpeed * dy),
      landing >= world.shieldLeft && landing <= world.shieldRight,
    );
    if (delay && data.delays.length < 400) data.delays.push(delay);
  }
  let sending = false;
  const send = async () => {
    if (sending) return;
    sending = true;
    const final = data.done;
    try {
      const response = await fetch(endpoint, { method: 'POST', body: JSON.stringify(data), keepalive: true });
      if (!response.ok) throw Error();
      const result = await response.json();
      label.textContent = final
        ? result.message
        : 'Calibration · ' +
          data.returns +
          ' returns · ' +
          data.delays.length +
          ' reactions' +
          (result.ready ? ' · Ready' : '');
      if (final) stop.remove();
    } catch {
      label.textContent = 'Calibration offline · Keep this tab open to retry';
    } finally {
      sending = false;
    }
  };
  stop.addEventListener('pointerdown', (e) => e.stopPropagation());
  stop.addEventListener('click', (e) => {
    e.stopPropagation();
    data.done = true;
    void send();
  });
  label.textContent = 'Connecting to local calibration…';
  requestAnimationFrame(frame);
  void send();
  const timer = setInterval(() => {
    if (data.done && !stop.isConnected) {
      clearInterval(timer);
      return;
    }
    void send();
  }, 2000);
}
