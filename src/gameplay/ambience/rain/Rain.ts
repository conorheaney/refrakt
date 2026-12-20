import * as THREE from 'three';
import { GRID, PADDLE } from '../../config';
import type { World } from '../../World';
import { PADDLE_HALF_D } from '../../entities/EntityViews';
import { reducedMotion } from '../../../engine/reducedMotion';
import {
  FRONT_FADE,
  PATH_GLSL,
  particleDepth,
  between,
  Ambience,
  type AmbienceContext,
  type AmbienceFrame,
} from '../Ambience';
import rainHeavy from './sfx/rain-heavy.mp3';
import thunderClose from './sfx/thunder-close.mp3';
import thunderDistant1 from './sfx/thunder-distant-1.mp3';
import thunderDistant2 from './sfx/thunder-distant-2.mp3';
import { ambienceOption } from '../settings';
import { RAIN, RAIN_HEAVIEST } from './rainInfo';
import { smooth01 } from '../../../engine/core/math';

/** Splashes per world unit of exposed top surface width per second (paddle and uncovered bricks), in the usual fall. */
const SPLASH_RATE = 5;

/** Drops fall both in front of the bricks and behind them (see particleDepth). */
const Z_MIN = -5;
const Z_MAX = 3;
/** Drops fall from their path to this far down (on the paths' plane; further at greater depths). */
const BOTTOM = -16;
/**
 * Drops per world unit of path in the usual fall, and the most there can be in it; the world's calm and storm rain
 * (its `calmRain` and `stormRain` settings, 1 the usual fall) are multiples of that.
 */
const DROPS_PER_UNIT = 50;
const USUAL_DROPS = 3000;
const MAX_DROPS = USUAL_DROPS * RAIN_HEAVIEST;
/** Fall speed in world units per second (each drop varies ±20%). */
const SPEED = 30;
/** Streak length in world units (each drop varies). */
const LENGTH = 2.2;
/** Sideways drift per unit of fall for a `wind` of 1 (the setting's -0.25 by default: a light wind from the right). */
const WIND_SLANT = 0.4;
/**
 * Overall strength in the usual fall, kept low so the ball always reads clearly through the rain, and how much
 * brighter each step heavier makes it (heavier rain: a little brighter as well as thicker).
 */
const OPACITY = 0.5;
const OPACITY_PER_STEP = 0.25;

/** Lightning: how fast each flash fades (seconds), and how bright the playfield light and backdrop get. */
const FLASH_DECAY = 0.2;
const FLASH_LIGHT = 3.8;
const FLASH_BACKDROP = 1.15;
/**
 * Gain of the rain loop (before the ambience slider) in the usual fall: a bed under the music, never over it. It
 * goes with the square root of how heavy the rain is (1.8 times the rain: about 1.15), and is silent with none.
 */
const RAIN_LEVEL = 0.85;
/**
 * A storm (from the cycle's warning until its exit): the rain grows from the world's calm rain to its storm rain
 * from the warning, full by the action, and eases back over EASE_BACK seconds after the exit. At its height the
 * wind blows it STORM_SLANT times as aslant.
 */
const STORM_SLANT = 2.2;
const EASE_BACK = 6;
/** Without a warning, a lasting action's storm comes in over this long. */
const STORM_UNWARNED = 2;
/**
 * More strikes through the height of a storm (from the action to the exit), in game seconds: the first this long
 * into it, then the world's lightning gap apart (`lightningMin` to `lightningMax`), none within `clear` of the
 * exit; each this strong (1: close overhead, the thunder almost with the flash; weaker: further off, dimmer, the
 * thunder a moment or two behind).
 */
const REPEAT = {
  first: [2, 3.5] as const,
  clear: 1.5,
  strength: [0.75, 1] as const,
};

/** The loop's gain for rain `heavy` times the usual fall. */
function rainLevel(heavy: number): number {
  return RAIN_LEVEL * Math.sqrt(heavy);
}

const VERTEX = /* glsl */ `
${PATH_GLSL}
uniform float uTime;
uniform float uSpeed;
uniform float uLength;
uniform float uSlant;
uniform float uBottom;
attribute float aTail;
attribute float aRand;
attribute float aSeed;
varying float vAlpha;

void main() {
  float speed = uSpeed * (0.8 + 0.4 * aRand);
  // Each drop leaves its path (position.xy) and falls to the bottom, then starts again from the path.
  float k = depthScale(position.z);
  vec3 start = fromPath(position.xy, position.z);
  float h = max(start.y - (uCam.y + (uBottom - uCam.y) * k), 1.0);
  float s = mod(aSeed * h + uTime * speed, h);
  float len = uLength * (0.6 + 0.8 * aRand);
  vec3 p = vec3(start.x + uSlant * s, start.y - s, position.z);
  // The tail trails up-wind of the head, back along the way it fell.
  p.xy += aTail * len * vec2(-uSlant, 1.0);
  // Fades in as it leaves the path and out at the bottom; drops in front of the bricks are a little fainter.
  float edge = smoothstep(0.0, 3.0, s) * smoothstep(h, h - 3.0, s);
  float front = position.z > 0.0 ? ${FRONT_FADE.toFixed(2)} : 1.0;
  vAlpha = (1.0 - aTail) * (0.45 + 0.55 * aRand) * edge * front;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;

void main() {
  float a = vAlpha * uOpacity;
  gl_FragColor = vec4(uColor * a, a);
}
`;

/**
 * Rain: thin, faint streaks falling from the rain's paths in one draw call, animated entirely on the GPU, drawn
 * additively without writing depth so bricks and the ball stay on top of the drops behind them and the backdrop
 * shows through. Drops splash on the paddle and on bricks under the paths. A loop of heavy rain plays under the
 * music. Its cycle is a storm: on the warning, lightning strikes (a bright flash and a weaker second one that light
 * the playfield from above and brighten the backdrop) and thunder rolls on until the action, while the rain grows
 * heavier, at its heaviest from the action to the exit, then easing back. Without a warning the strike comes on the
 * action.
 */
export class Rain extends Ambience {
  static readonly info = RAIN;
  static readonly samples = { rainHeavy, thunderClose, thunderDistant1, thunderDistant2 };

  private readonly lines: THREE.LineSegments;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly starts = new Float32Array(MAX_DROPS * 2 * 3);
  private readonly startAttr = new THREE.BufferAttribute(this.starts, 3);
  private readonly uniforms = {
    ...this.pathUniforms,
    uTime: { value: 0 },
    uSpeed: { value: SPEED },
    uLength: { value: LENGTH },
    uSlant: { value: WIND_SLANT * -0.25 },
    uBottom: { value: BOTTOM },
    uColor: { value: new THREE.Color() },
    uOpacity: { value: OPACITY },
  };
  /** Cold light from above for lightning, borrowed from the scene while this plays: dark until a strike. */
  private readonly lightning = this.borrowLight({
    kind: 'directional',
    color: 0xd8e6ff,
    intensity: 0,
    position: [-8, 20, 14],
  });
  private time = 0;
  /** How bright the current lightning flash is, 0 (none) to about 1. */
  flash = 0;
  /** Seconds since the current strike began; -1 between strikes. */
  private strikeAge = -1;
  /** How far into a storm the rain is, 0 (its usual fall) to 1 (at its heaviest), heading for stormTo at stormRate a second. */
  storm = 0;
  private stormTo = 0;
  private stormRate = 1;
  /** Drops in the usual fall from these paths. */
  private usualDrops = 0;
  /**
   * The world's settings: how heavy the rain is between storms and at a storm's height (1: the usual fall), how
   * aslant the wind blows it between storms, the gap between the storm's further strikes, and the splashes' tint.
   */
  private calmRain = 1;
  private stormRain = 1;
  private slant = 0;
  private lightningGap: [number, number] = [0, 0];
  private readonly splashTint = { r: 1, g: 1, b: 1 };
  private readonly pulses = [
    { at: 0, strength: 0 },
    { at: 0, strength: 0 },
  ];

  constructor(ctx: AmbienceContext) {
    super(ctx, RAIN, Rain.samples);
    const tail = new Float32Array(MAX_DROPS * 2);
    const rand = new Float32Array(MAX_DROPS * 2);
    const seed = new Float32Array(MAX_DROPS * 2);
    for (let i = 0; i < MAX_DROPS; i++) {
      const z = particleDepth(Z_MIN, Z_MAX);
      const r = Math.random();
      const s = Math.random();
      for (let v = 0; v < 2; v++) {
        const k = i * 2 + v;
        this.starts[k * 3 + 2] = z;
        tail[k] = v;
        rand[k] = r;
        seed[k] = s;
      }
    }
    const geometry = this.geometry;
    geometry.setAttribute('position', this.startAttr);
    geometry.setAttribute('aTail', new THREE.BufferAttribute(tail, 1));
    geometry.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lines = new THREE.LineSegments(geometry, material);
    // Drops are placed in the vertex shader, so the geometry's bounds say nothing about what is on screen.
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    this.group.add(this.lines);
  }

  /** How many drops are falling (more for longer paths). */
  get drops(): number {
    return this.geometry.drawRange.count / 2;
  }

  /** Where drop `i` leaves its path. */
  drop(i: number): { x: number; y: number } {
    return { x: this.starts[i * 6], y: this.starts[i * 6 + 1] };
  }

  protected onStart(): void {
    const settings = this.settings;
    const option = (key: string) => Number(ambienceOption(settings, key));
    this.calmRain = option('calmRain');
    this.stormRain = Math.max(this.calmRain, option('stormRain'));
    this.slant = WIND_SLANT * option('wind');
    this.lightningGap = [option('lightningMin'), option('lightningMax')];
    this.tint(String(ambienceOption(settings, 'color')));
    this.usualDrops = Math.min(USUAL_DROPS, Math.round(this.pathLength * DROPS_PER_UNIT));
    const count = Math.min(MAX_DROPS, Math.round(this.usualDrops * this.stormRain));
    for (let i = 0; i < count; i++) {
      const at = this.pointOnPaths();
      for (let v = 0; v < 2; v++) {
        this.starts[(i * 2 + v) * 3] = at.x;
        this.starts[(i * 2 + v) * 3 + 1] = at.y;
      }
    }
    this.showStorm();
    this.startAttr.needsUpdate = true;
    // New settings while it plays (the editor): the loop follows at once.
    if (this.sound) this.ctx.audio?.setLoop('rainHeavy', rainLevel(this.heavyAt(this.stormTo)), 0.3);
  }

  /**
   * The streaks' colour, and the splashes': the same hue at full brightness (drawn additively, their colour is
   * also their brightness), as the default #b8d4e6 gives the pale (0.8, 0.92, 1) of a catch of light.
   */
  private tint(color: string): void {
    this.uniforms.uColor.value.set(color);
    const hex = parseInt(color.slice(1), 16);
    const r = ((hex >> 16) & 255) / 255;
    const g = ((hex >> 8) & 255) / 255;
    const b = (hex & 255) / 255;
    const top = Math.max(r, g, b);
    const k = top > 0 ? 1 / top : 0;
    Object.assign(this.splashTint, { r: r * k, g: g * k, b: b * k });
  }

  /** How heavy the rain is `storm` of the way into a storm (0: its calm rain, 1: its storm rain). */
  private heavyAt(storm: number): number {
    return this.calmRain + (this.stormRain - this.calmRain) * storm;
  }

  /** Game seconds of the storm's height left for more strikes (0: none), and until the next. */
  private strikesFor = 0;
  private untilStrike = 0;

  /** The storm's further strikes, in game time (they wait while the game is paused). */
  private repeatStrikes(dt: number): void {
    if (this.strikesFor <= 0 || dt <= 0) return;
    this.strikesFor -= dt;
    this.untilStrike -= dt;
    if (this.untilStrike > 0 || this.strikesFor <= 0) return;
    this.untilStrike = between(...this.lightningGap);
    this.strike(undefined, between(...REPEAT.strength));
  }

  /** How heavy the rain is now, as a multiple of the usual fall. */
  private heavy = 1;

  /** The rain as heavy as the storm has it: how many drops fall (and splash), how bright and how aslant. */
  private showStorm(): void {
    const k = smooth01(this.storm);
    this.heavy = this.heavyAt(k);
    this.geometry.setDrawRange(0, Math.min(MAX_DROPS, Math.round(this.usualDrops * this.heavy)) * 2);
    this.uniforms.uOpacity.value = OPACITY * (1 + (this.heavy - 1) * OPACITY_PER_STEP);
    this.uniforms.uSlant.value = this.slant * (1 + (STORM_SLANT - 1) * k);
  }

  protected onStop(): void {
    this.strikeAge = -1;
    this.storm = this.stormTo = 0;
    this.strikesFor = 0;
    this.flash = 0;
    this.lightning.intensity = 0;
    this.brightenBackdrop(0);
  }

  protected override onSound(on: boolean): void {
    this.ctx.audio?.setLoop('rainHeavy', on ? rainLevel(this.heavyAt(this.stormTo)) : 0, on ? 2.5 : 1);
  }

  /**
   * The cycle's warning (its action in `seconds`): lightning strikes, its thunder rolling on until the action, and
   * the rain starts to grow heavier, at its heaviest by the action.
   */
  protected override onWarning(seconds: number): void {
    this.strike(Math.max(1.5, seconds));
    this.stormIn(Math.max(1.5, seconds));
  }

  /**
   * The cycle's action (its exit in `seconds`): the height of the storm. Without a warning, the lightning strikes
   * now (its thunder rolling on as long as thunder does), and an action that lasts brings the storm in quickly.
   */
  protected onAction(seconds: number): void {
    if (this.stormTo !== 1) {
      this.strike();
      if (seconds > 0) this.stormIn(STORM_UNWARNED);
    }
    // Through the heavy rain, more strikes now and then, stopping short of the exit.
    this.strikesFor = seconds - REPEAT.clear;
    this.untilStrike = between(...REPEAT.first);
  }

  /** The cycle's exit: the storm passes and the rain eases back to its usual fall. */
  protected override onExit(): void {
    this.strikesFor = 0;
    if (this.stormTo === 0) return;
    this.stormTo = 0;
    this.stormRate = 1 / EASE_BACK;
    if (this.sound) this.ctx.audio?.setLoop('rainHeavy', rainLevel(this.calmRain), EASE_BACK);
  }

  /** The rain grows heavier over `seconds` and stays so until the exit. */
  private stormIn(seconds: number): void {
    this.stormTo = 1;
    this.stormRate = 1 / seconds;
    if (this.sound) this.ctx.audio?.setLoop('rainHeavy', rainLevel(this.stormRain), seconds);
  }

  /**
   * A lightning strike: one bright flash and a slightly weaker second one, then thunder, over within `within`
   * seconds if given (else as long as the recordings run). Two flashes at least 0.35 s apart and strikes many
   * seconds apart stay well under the WCAG limit of three flashes in any one second. With reduced motion
   * requested, the flash is a single soft brightening.
   */
  private strike(within?: number, strength = between(0.92, 1)): void {
    if (this.strikeAge >= 0) return;
    const calm = reducedMotion();
    this.pulses[0].at = 0;
    this.pulses[0].strength = strength * (calm ? 0.25 : 1);
    this.pulses[1].at = 0.35 + Math.random() * 0.2;
    this.pulses[1].strength = calm ? 0 : strength * 0.75;
    this.strikeAge = 0;
    // Sound is slower than light (about 3 s per kilometre): the closest strikes crack almost with the flash, and
    // further ones (weaker) follow a moment or two behind.
    this.thunder(0.3 + Math.pow(1 - strength, 1.5) * 22, strength, within);
  }

  protected onFrame(frame: AmbienceFrame): void {
    // Wrap before float32 loses precision in the shader. The drops reshuffle once an hour, which reads as rain.
    this.time = (this.time + frame.realDt) % 3600;
    this.uniforms.uTime.value = this.time;
    // The storm comes and goes on the wall clock, like the rain itself.
    if (this.storm !== this.stormTo) {
      const step = frame.realDt * this.stormRate;
      this.storm =
        this.stormTo > this.storm
          ? Math.min(this.stormTo, this.storm + step)
          : Math.max(this.stormTo, this.storm - step);
      this.showStorm();
    }
    this.repeatStrikes(frame.simDt);
    this.splash(frame.simDt, frame.world);
    // A flash under way always plays out at normal speed.
    this.flash = 0;
    if (this.strikeAge >= 0) {
      this.strikeAge += frame.realDt;
      for (const pulse of this.pulses) {
        const t = this.strikeAge - pulse.at;
        if (t >= 0) this.flash += pulse.strength * Math.exp(-t / FLASH_DECAY);
      }
      if (this.strikeAge > 2) this.strikeAge = -1;
    }
    // Kept moderate so the ball still stands out at the peak of a flash.
    this.lightning.intensity = this.flash * FLASH_LIGHT;
    this.brightenBackdrop(this.flash * FLASH_BACKDROP);
  }

  /**
   * Rain landing on the paddle and on bricks with nothing above them, under the paths. The streaks live only on
   * the GPU, so splashes are spawned at the rate rain would hit each top surface rather than where a drawn drop
   * lands. Uses simulation time: splash particles freeze with everything else in pauses and hit-stop.
   */
  private splash(dt: number, world: World): void {
    if (dt <= 0) return;
    const grid = world.grid;
    for (const brick of world.bricks) {
      if (!brick.alive || !brick.solid || !this.underPaths(brick.x)) continue;
      const above = brick.row > 0 ? world.bricks[brick.index - GRID.cols] : null;
      if (above && above.alive && above.solid) continue;
      this.splashOn(brick.x, brick.y + grid.halfH, grid.halfW, grid.depth / 2, dt);
    }
    const paddle = world.paddle;
    if (this.underPaths(paddle.x))
      this.splashOn(paddle.x, paddle.y + PADDLE.halfH, paddle.width / 2, PADDLE_HALF_D, dt);
  }

  /** Splashes on one top surface centred on (x, y), `halfW` wide and `halfD` deep. */
  private splashOn(x: number, y: number, halfW: number, halfD: number, dt: number): void {
    const particles = this.ctx.particles;
    // Expected count this frame, rounded up or down at random so low rates still average out.
    const count = Math.floor(SPLASH_RATE * this.heavy * halfW * 2 * dt + Math.random());
    const { r, g, b } = this.splashTint;
    // Just above the surface, so the surface itself does not hide half of each point.
    const sy = y + 0.08;
    for (let n = 0; n < count; n++) {
      const sx = x + (Math.random() * 2 - 1) * halfW * 0.92;
      const sz = (Math.random() * 2 - 1) * halfD * 0.85;
      // A brief bright point where the drop lands...
      particles.emit(sx, sy, sz, 0, 0, 0, r, g, b, 0.42, 0.12, 0, 0);
      // ...and two or three droplets thrown up and out, falling back under gravity.
      const droplets = 2 + (Math.random() < 0.5 ? 1 : 0);
      for (let d = 0; d < droplets; d++) {
        particles.emit(
          sx,
          sy,
          sz,
          (Math.random() - 0.5) * 2.4 + this.slant * 4,
          2 + Math.random() * 2.2,
          (Math.random() - 0.5) * 1.2,
          r,
          g,
          b,
          0.16 + Math.random() * 0.1,
          0.24 + Math.random() * 0.14,
          1,
          14,
        );
      }
    }
  }

  /**
   * Thunder for a strike, starting `delay` seconds after the flash; `strength` 0-1 scales loudness. Every strike
   * is a sharp crack (the close recording) with a long rolling rumble (one of the distant recordings) laid in
   * just behind it, both slowed a little so they are deeper and longer, and a synthesised rumble swelling
   * underneath that carries on after them (or, until the recordings load, a synthesised crack and roll). The
   * crack and rumble together trip the master compressor, which ducks the music for a moment; that is accepted
   * as part of the pulse. Given `within` (seconds after the flash: a warning's thunder ends at its action), all of
   * it dies away by then, the rumble stretching to fill a long one.
   */
  private thunder(delay: number, strength: number, within?: number): void {
    const sound = this.sound;
    if (!sound) return;
    const audio = sound.audio;
    const t = sound.now + delay;
    // Seconds from the crack to when it must all be over (Infinity: as long as each part runs).
    const room = within === undefined ? Infinity : Math.max(1.2, within - delay);
    const fit = (at: number, natural: number): number => Math.max(0.3, Math.min(natural, room - at));
    /** A recording cut off by the end, fading out over its last stretch. */
    const cut = (at: number) =>
      room === Infinity ? {} : { dur: fit(at, Infinity), fadeOut: Math.min(2.5, fit(at, Infinity) * 0.45) };
    /** A swell of `attack`, `hold` and `release` starting `at`, its hold shortened or stretched to end by the end. */
    const shape = (at: number, attack: number, hold: number, release: number) => {
      if (room === Infinity) return { attack, hold, release };
      const span = fit(at, Infinity);
      const a = Math.min(attack, span * 0.3);
      const r = Math.min(release, span * 0.45);
      return { attack: a, hold: Math.max(0, span - a - r), release: r };
    };
    // Kept near the centre: thunder panned far to one side sounds further away.
    const pan = (Math.random() - 0.5) * 0.4;
    const rate = 0.86 + Math.random() * 0.06;
    const played = audio.sample('thunderClose', {
      vol: 1.5 * strength,
      pan,
      when: t,
      rate,
      bus: 'ambience',
      ...cut(0),
    });
    audio.sample(Math.random() < 0.5 ? 'thunderDistant1' : 'thunderDistant2', {
      vol: 1.1 * strength,
      pan: -pan,
      when: t + 0.5,
      rate: rate * 0.95,
      bus: 'ambience',
      ...cut(0.5),
    });
    // The long rolling tail, under the recordings or the synthesised fallback alike. Its top reaches about
    // 300 Hz so small speakers and headphones still carry it, not only a subwoofer.
    audio.swell({
      source: 'noise',
      filter: 320,
      endFilter: 60,
      vol: 0.5 * strength,
      ...shape(0.3, 0.8, 2.5, 5),
      pan: -pan,
      when: t + 0.3,
      bus: 'ambience',
    });
    if (room - 1.2 > 1.5)
      audio.swell({
        source: 'noise',
        filter: 220,
        endFilter: 50,
        vol: 0.4 * strength,
        ...shape(1.2, 1.5, 2, 6),
        tremolo: { rate: 2.3, depth: 0.5 },
        pan,
        when: t + 1.2,
        bus: 'ambience',
      });
    if (played) return;
    audio.noise({
      dur: fit(0, 0.6),
      vol: 0.34 * strength,
      filter: 2600,
      endFilter: 300,
      pan,
      when: t,
      bus: 'ambience',
    });
    audio.noise({
      dur: fit(0.05, 4.5),
      vol: 0.85 * strength,
      filter: 240,
      endFilter: 70,
      pan,
      when: t + 0.05,
      bus: 'ambience',
    });
    audio.noise({
      dur: fit(0.4, 3.8),
      vol: 0.6 * strength,
      filter: 170,
      endFilter: 55,
      pan: -pan,
      when: t + 0.4,
      bus: 'ambience',
    });
    audio.noise({
      dur: fit(1, 3.2),
      vol: 0.4 * strength,
      filter: 130,
      endFilter: 45,
      pan,
      when: t + 1,
      bus: 'ambience',
    });
  }
}
