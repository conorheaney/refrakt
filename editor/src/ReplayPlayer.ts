import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import { SIM } from '../../src/gameplay/config';
import type { Recording } from '../../src/gameplay/Replay';
import { button, el, input, make } from './dom';
import { outcomeName } from './assessment';
import { TAIL } from '../../tools/difficulty/play';
import { gapSeconds, tailSeconds, type Trace } from './runTrace';

const SVG = 'http://www.w3.org/2000/svg';
const SECOND = 1 / SIM.step;
/** A spell without a hit worth pointing out, in seconds. */
const LONG_GAP = 5;
/** How long before a moment to start watching, in seconds. */
const LEAD = 2;
const HEIGHT = 70;
/** The height left under the bricks for when low rebounds and wasted shots happened. */
const LANES = 18;
const seconds = (ticks: number): string => (ticks * SIM.step).toFixed(1);

/** The game on the Replays board, timeline and transport. It plays recordings in the game's own replay page. */
export class ReplayPlayer {
  private readonly frame = el<HTMLIFrameElement>('replay-game');
  private readonly message = el('replay-message');
  private readonly seekBar = input('replay-seek');
  private readonly track = el('replay-track');
  private file: AuthoredWorld | undefined;
  private tape: Recording | undefined;
  private trace: Trace | undefined;
  /** The world the page has loaded: another of its recordings plays at once. */
  private loaded: string | undefined;
  private ready = false;
  private playing = false;
  private done = false;
  private tick = 0;
  private speed = 1;
  private run = 0;

  constructor() {
    window.addEventListener('message', this.receive);
    new ResizeObserver(() => this.drawTrack()).observe(this.track);
    button('replay-play').onclick = () => this.toggle();
    button('replay-back').onclick = () => this.seek(this.tick - 5 * SECOND);
    button('replay-forward').onclick = () => this.seek(this.tick + 5 * SECOND);
    button('replay-moment').onclick = () => this.nextMoment();
    this.seekBar.oninput = () => this.seek(Number(this.seekBar.value));
    for (const choice of el('replay-speed').querySelectorAll('button')) {
      choice.setAttribute('aria-pressed', String(choice.dataset.speed === '1'));
      choice.onclick = () => {
        this.speed = Number(choice.dataset.speed);
        for (const other of el('replay-speed').querySelectorAll('button'))
          other.setAttribute('aria-pressed', String(other === choice));
        this.send({ speed: this.speed });
      };
    }
    this.clear('Choose an attempt to watch');
  }

  /** Stops the game, keeping the attempt and the place in it: Play carries on from there. */
  rest(): void {
    if (this.loaded === undefined) return;
    this.unload();
    this.playing = false;
    if (this.done) this.tick = 0;
    this.done = false;
    this.say('Press Play to watch this attempt');
    this.progress();
  }
  pause(): void {
    if (this.playing) this.toggle();
  }

  /** Empties the player. The page stays loaded unless another world's recording is played. */
  clear(message: string): void {
    this.unload();
    this.tape = this.trace = undefined;
    this.playing = this.done = false;
    this.tick = 0;
    this.say(message);
    this.describe();
  }

  /** Shows an attempt's timeline without playing it yet: Play starts it. `world` identifies `file`'s contents. */
  show(file: AuthoredWorld, world: string, tape: Recording, trace: Trace | undefined, play: boolean): void {
    if (this.loaded !== undefined && this.loaded !== world) this.unload();
    this.file = file;
    this.world = world;
    this.tape = tape;
    this.trace = trace;
    this.tick = 0;
    this.done = false;
    this.playing = false;
    this.describe();
    if (play) this.play();
    else {
      // Whatever was playing is no longer what the timeline shows.
      this.unload();
      this.say('Press Play to watch this attempt');
    }
  }
  private world = '';

  /** Fills in what happened in the attempt showing, once it is known. */
  explain(tape: Recording, trace: Trace): void {
    if (tape.ticks !== this.tape?.ticks || tape.seeds.join() !== this.tape.seeds.join()) return;
    this.trace = trace;
    this.describe();
  }

  toggle(): void {
    if (!this.tape) return;
    if (this.loaded === undefined) {
      this.play();
      return;
    }
    if (this.done) this.seek(0, true);
    else {
      this.playing = !this.playing;
      this.send({ playing: this.playing });
      this.buttons();
    }
  }

  seek(tick: number, play = this.playing): void {
    if (!this.tape || this.loaded === undefined) return;
    this.tick = Math.round(Math.max(0, Math.min(this.tape.ticks, tick)));
    this.done = false;
    this.playing = play;
    this.send({ seek: this.tick, playing: play });
    this.progress();
  }

  /** The moments worth jumping to: lost lives, low rebounds, the longest spell without a hit, and the end. */
  private moments(): number[] {
    if (!this.trace) return [];
    const { moments, gap, ticks, rebounds } = this.trace;
    const at = moments.filter((m) => m.kind === 'life').map((m) => m.tick);
    if (gapSeconds(this.trace) >= LONG_GAP) at.push(gap[0] + LEAD * SECOND);
    at.push(...rebounds.map(([from]) => from), ticks);
    return at.map((t) => Math.max(0, t - LEAD * SECOND)).sort((a, b) => a - b);
  }
  nextMoment(): void {
    const moments = this.moments();
    const next = moments.find((t) => t > this.tick + SECOND / 2) ?? moments[0];
    if (next !== undefined) this.seek(next);
  }

  private play(): void {
    this.playing = true;
    this.run++;
    if (this.loaded === this.world) {
      if (this.ready) this.send({ tape: this.tape, playing: true });
    } else {
      this.loaded = this.world;
      this.ready = false;
      this.say('Loading replay…');
      this.frame.src = '../?editorReplay=1';
    }
    this.progress();
  }
  private unload(): void {
    if (this.loaded !== undefined) this.frame.src = 'about:blank';
    this.loaded = undefined;
    this.ready = false;
  }
  private send(payload: object): void {
    if (this.ready)
      this.frame.contentWindow?.postMessage({ type: 'replay', run: this.run, ...payload }, location.origin);
  }
  private readonly receive = (event: MessageEvent): void => {
    const { data } = event;
    if (event.origin !== location.origin || event.source !== this.frame.contentWindow || data?.type !== 'replay')
      return;
    if (data.ready) {
      if (!this.tape) return;
      this.ready = true;
      const at = this.tick ? { seek: this.tick } : {};
      this.send({ playback: { file: this.file, tape: this.tape }, speed: this.speed, playing: this.playing, ...at });
      return;
    }
    if (data.error) {
      this.say(data.error);
      return;
    }
    if (data.run !== this.run) return;
    this.say('');
    this.done = data.done;
    if (data.done) this.playing = false;
    this.tick = data.tick;
    this.progress();
  };

  private say(message: string): void {
    this.message.textContent = message;
    this.message.hidden = !message;
  }
  private buttons(): void {
    const live = this.loaded !== undefined;
    button('replay-play').disabled = !this.tape;
    button('replay-play').textContent = this.playing ? '❚❚ Pause' : this.done ? '↻ Again' : '▶ Play';
    this.seekBar.disabled = !live;
    button('replay-back').disabled = button('replay-forward').disabled = !live;
    button('replay-moment').disabled = !live || !this.trace;
  }
  private progress(): void {
    this.buttons();
    const total = this.tape?.ticks ?? 0;
    this.seekBar.max = String(total);
    this.seekBar.value = String(this.tick);
    this.seekBar.setAttribute('aria-valuetext', `${seconds(this.tick)} of ${seconds(total)} seconds`);
    const { trace } = this;
    const left = trace?.bricks.filter(([t]) => t <= this.tick).at(-1)?.[1];
    // The legend shows which of these is happening: a longer status would wrap, and the game above change size.
    for (const name of ['rebounds', 'wasted'] as const)
      el(`track-${name}`).classList.toggle(
        'now',
        !!trace?.[name].some(([from, to]) => this.tick >= from && this.tick < to),
      );
    el('replay-status').textContent = this.tape
      ? `${seconds(this.tick)} / ${seconds(total)} s${left === undefined ? '' : ` · ${left} brick${left === 1 ? '' : 's'} left`}`
      : '';
    this.track.style.setProperty('--at', total ? String(this.tick / total) : '0');
  }

  private describe(): void {
    const facts = el('replay-facts');
    facts.replaceChildren();
    const { trace } = this;
    if (trace) {
      const fact = (name: string, value: string, title = '') => {
        const item = make('span', '', make('small', '', name), make('b', '', value));
        item.title = title;
        facts.append(item);
      };
      fact('Result', outcomeName(trace.outcome));
      fact('Level clock', `${trace.seconds.toFixed(1)} s`);
      fact('Bricks broken', `${trace.total - trace.left} of ${trace.total}`);
      fact(
        'Wasted shots',
        `${trace.play.wasted} of ${trace.play.shots}`,
        'Serves and returns that hit no breakable brick',
      );
      fact(
        'Low rebounds',
        String(trace.play.rebounds),
        'Falling balls a low wall sent back up before the paddle could play them',
      );
      fact('Lives lost', String(trace.moments.filter((m) => m.kind === 'life').length));
      fact(
        'Longest gap',
        `${gapSeconds(trace).toFixed(1)} s`,
        'The longest stretch without hitting a breakable brick (shaded below)',
      );
      const tail = tailSeconds(trace);
      fact(`Last ${TAIL} bricks`, tail === null ? '–' : `${tail.toFixed(1)} s`, 'How long the end of the level took');
    }
    this.drawTrack();
    this.progress();
  }

  /** The attempt at a glance, behind the seek bar: bricks left, the longest gap, pickups and lost lives. */
  private drawTrack(): void {
    const { trace, track } = this;
    track.replaceChildren();
    if (!trace) return;
    const width = track.clientWidth;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(HEIGHT));
    const x = (tick: number): number => (tick / Math.max(1, trace.ticks)) * width;
    const most = Math.max(...trace.bricks.map(([, left]) => left), 1);
    const y = (left: number): number => HEIGHT - LANES - 2 - (left / most) * (HEIGHT - LANES - 16);
    const node = (name: string, attrs: Record<string, string | number>, title = ''): void => {
      const element = document.createElementNS(SVG, name);
      for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
      if (title) element.append(Object.assign(document.createElementNS(SVG, 'title'), { textContent: title }));
      svg.append(element);
    };
    if (gapSeconds(trace) >= LONG_GAP)
      node('rect', {
        class: 'track-gap',
        x: x(trace.gap[0]),
        width: x(trace.gap[1]) - x(trace.gap[0]),
        y: 0,
        height: HEIGHT,
      });
    let line = `M0 ${y(trace.bricks[0][1])}`;
    for (const [tick, left] of trace.bricks.slice(1)) line += `H${x(tick).toFixed(1)}V${y(left).toFixed(1)}`;
    line += `H${width}`;
    node('path', { class: 'track-fill', d: `${line}V${HEIGHT - LANES}H0Z` });
    node('path', { class: 'track-line', d: line });
    for (const [name, spans, top] of [
      ['rebound', trace.rebounds, HEIGHT - LANES + 2],
      ['wasted', trace.wasted, HEIGHT - LANES + 10],
    ] as const)
      for (const [from, to] of spans)
        node('rect', { class: `track-${name}`, x: x(from), width: Math.max(2, x(to) - x(from)), y: top, height: 6 });
    for (const { tick, kind, label } of trace.moments) {
      if (kind === 'power') node('circle', { class: 'track-power', cx: x(tick), cy: 7, r: 4 }, label);
      else {
        node('line', { class: 'track-life', x1: x(tick), x2: x(tick), y1: 0, y2: HEIGHT });
        node('path', { class: 'track-life-tag', d: `M${x(tick) - 6} 0h12l-6 9z` }, label);
      }
    }
    track.append(svg);
  }
}
