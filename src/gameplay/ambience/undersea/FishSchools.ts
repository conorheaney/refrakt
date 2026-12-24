import * as THREE from 'three';
import { uploadFirst } from '../../../engine/render/uploads';
import type { ArenaBounds } from '../../arena/boundary';
import { CAMERA_HOME } from '../../CameraRig';
import { between } from '../Ambience';
import { fishGeometry } from './fishModel';

/** Fish swim between these depths, behind the bricks and in front of the light shafts. */
const Z_FAR = -7;
const Z_NEAR = -2.8;
const MAX_FISH = 80;
/** Swimming, and bolting (world units a second). */
const CRUISE = 1.7;
const BOLT = 9.5;
/** Seconds a fright takes to run through a school, and how far it bursts apart (its usual size: 1). */
const FRIGHT = 0.35;
const SCATTER = 1.7;
/** How much a full current carries them. */
const CARRIED = 3.5;
/** They come out of the murk over this much of the area's sides, as seen at the play. */
const FADE = 2;
/** They part around the ball within this distance, as it passes in front of them. */
const SHY = 2.4;

/** A kind of fish: its colours (as seen on screen, 0-1), build, and how it keeps company. */
interface Kind {
  readonly back: readonly [number, number, number];
  readonly side: readonly [number, number, number];
  readonly belly: readonly [number, number, number];
  readonly fin: readonly [number, number, number];
  /** How strongly banded it is, 0-1. */
  readonly bands: number;
  /** Half its length, shortest and longest; and how deep-bodied it is (1: as modelled). */
  readonly size: readonly [number, number];
  readonly deep: number;
  readonly count: readonly [number, number];
  readonly pace: number;
  /** How often it is the one that comes. */
  readonly odds: number;
}

export const KINDS: readonly Kind[] = [
  // Silver-blue shoaling fish, the most common and in the greatest numbers.
  {
    back: [0.02, 0.17, 0.34],
    side: [0.38, 0.7, 0.8],
    belly: [0.6, 0.88, 0.92],
    fin: [0.3, 0.62, 0.7],
    bands: 0,
    size: [0.52, 0.7],
    deep: 0.82,
    count: [16, 28],
    pace: 1,
    odds: 0.5,
  },
  // Coral-pink and gold, like the reef.
  {
    back: [0.5, 0.09, 0.14],
    side: [0.86, 0.3, 0.16],
    belly: [0.95, 0.62, 0.34],
    fin: [0.8, 0.26, 0.4],
    bands: 0,
    size: [0.48, 0.64],
    deep: 1.08,
    count: [9, 16],
    pace: 0.85,
    odds: 0.3,
  },
  // Big banded ones, a few together and in no hurry.
  {
    back: [0.03, 0.12, 0.2],
    side: [0.62, 0.62, 0.36],
    belly: [0.8, 0.78, 0.52],
    fin: [0.62, 0.46, 0.12],
    bands: 1,
    size: [0.8, 1.02],
    deep: 1.42,
    count: [2, 4],
    pace: 0.62,
    odds: 0.2,
  },
];

/** One of them, by their odds. */
function pickKind(): Kind {
  let left = Math.random();
  return KINDS.find((kind) => (left -= kind.odds) < 0) ?? KINDS[0];
}

interface Fish {
  readonly at: THREE.Vector3;
  /** How it swims, and (eased) which way it faces. */
  readonly v: THREE.Vector3;
  readonly face: THREE.Vector3;
  /** Its place in the school. */
  readonly slot: THREE.Vector3;
  readonly size: number;
  readonly seed: number;
  /** Where its tail is in its beat, how hard it is beating and how far it is leaning into a turn. */
  phase: number;
  effort: number;
  bank: number;
}

interface School {
  readonly kind: Kind;
  readonly centre: THREE.Vector3;
  readonly dir: 1 | -1;
  readonly pace: number;
  speed: number;
  bolting: boolean;
  /** Seconds since it took fright. */
  fright: number;
  /** Half its length: gone once all of it is out of sight. */
  readonly span: number;
  /** The heights and depths it wanders about. */
  readonly home: THREE.Vector3;
  readonly seed: number;
  readonly fish: Fish[];
}

const VERTEX = /* glsl */ `
/** The camera, and the sides of the area at the play's depth. */
uniform vec3 uEye;
uniform vec2 uSides;
attribute vec3 aPart;
/** Each fish: where its tail is in its beat, how hard it beats (0-1), its own variation (0-1), how banded it is. */
attribute vec4 aSwim;
attribute vec3 aBack;
attribute vec3 aSide;
attribute vec3 aBelly;
attribute vec3 aFin;
varying vec3 vNormal;
varying vec3 vRest;
varying vec3 vPart;
varying vec3 vAt;
varying vec4 vSwim;
varying vec3 vBack;
varying vec3 vSide;
varying vec3 vBelly;
varying vec3 vFin;
varying float vSeen;

void main() {
  vec3 p = position;
  vec3 n = normal;
  vRest = p;
  vPart = aPart;
  vSwim = aSwim;
  vBack = aBack;
  vSide = aSide;
  vBelly = aBelly;
  vFin = aFin;
  // The side fins scull, gently, against the tail's beat.
  if (aPart.z != 0.0) {
    float scull = sin(aSwim.x * 0.5 + aSwim.z * 6.0) * 0.5 + 0.5;
    p.z += aPart.z * aPart.y * scull * 0.12;
    p.y -= aPart.y * scull * 0.05;
  }
  // A wave runs down the body from just behind the head, growing towards the tail; fins trail a little behind it.
  float s = clamp((0.75 - p.x) / 1.75, 0.0, 1.0);
  float sweep = (0.05 + 0.17 * aSwim.y) * s * s + 0.012 * (1.0 - s);
  float wave = aSwim.x - s * 4.2 - aPart.x * aPart.y * 0.5;
  p.z += sin(wave) * sweep;
  float lean = cos(wave) * sweep * 2.4 + sin(wave) * 1.14 * (0.05 + 0.17 * aSwim.y) * -s;
  float c = 1.0 / sqrt(1.0 + lean * lean);
  n = vec3(n.x * c - n.z * lean * c, n.y, n.z * c + n.x * lean * c);

  mat4 place = modelMatrix * instanceMatrix;
  vec4 world = place * vec4(p, 1.0);
  vAt = world.xyz;
  vNormal = mat3(place) * n;
  vNormal /= max(length(vNormal), 0.0001);
  // Where it shows against the frame: its x along the line of sight to the play's depth.
  float x = uEye.x + (world.x - uEye.x) * uEye.z / (uEye.z - world.z);
  vSeen = smoothstep(uSides.x, uSides.x + ${FADE.toFixed(1)}, x) * (1.0 - smoothstep(uSides.y - ${FADE.toFixed(1)}, uSides.y, x));
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uEye;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vRest;
varying vec3 vPart;
varying vec3 vAt;
varying vec4 vSwim;
varying vec3 vBack;
varying vec3 vSide;
varying vec3 vBelly;
varying vec3 vFin;
varying float vSeen;

void main() {
  if (vSeen < 0.01) discard;
  vec3 eye = normalize(uEye - vAt);
  // Guarded throughout: one pixel that is not a number would be spread over the whole screen by the bloom.
  vec3 n = vNormal / max(length(vNormal), 0.0001);
  if (dot(n, eye) < 0.0) n = -n;
  float fin = vPart.x;

  // Dark above, pale below, with a soft edge that wanders a little from fish to fish.
  float up = vRest.y + 0.02 * sin(vRest.x * 9.0 + vSwim.z * 20.0);
  vec3 skin = mix(vBelly, vSide, smoothstep(-0.15, 0.0, up));
  skin = mix(skin, vBack, smoothstep(0.02, 0.15, up));
  // Bands down the body, for those that have them.
  float band = smoothstep(0.25, 0.7, sin(vRest.x * 8.6 + 1.1 + vRest.y * 1.4));
  skin = mix(skin, vBack * 0.7, band * vSwim.w * 0.9);
  // Overlapping scales, faint, on the flanks behind the head; and the gill's edge.
  vec2 g = vec2(vRest.x * 26.0, vRest.y * 34.0);
  g.x += 0.5 * mod(floor(g.y), 2.0);
  vec2 q = fract(g) - vec2(0.5);
  float scale = smoothstep(0.62, 0.3, length(q + vec2(0.18, 0.0))) * smoothstep(0.55, 0.4, vRest.x);
  skin *= 0.86 + 0.24 * scale;
  float gill = abs(length((vRest.xy - vec2(0.66, 0.0)) * vec2(1.0, 0.62)) - 0.15);
  skin *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.022, gill)) * step(vRest.x, 0.62);

  // Fins: thin, with rays running out to a paler edge.
  float rays = 0.75 + 0.25 * sin((vRest.y * 1.0 + vRest.x * 0.6) * 95.0);
  vec3 web = vFin * rays * (0.75 + 0.6 * vPart.y);
  vec3 base = mix(skin, web, fin);

  // Light from the surface, up and to the left, soft as it is under water; ripples of it play along their backs.
  vec3 sun = normalize(vec3(-0.42, 0.82, 0.4));
  float key = 0.5 + 0.5 * dot(n, sun);
  key = mix(key * key, 0.62, fin * 0.7);
  float ripple = sin(vAt.x * 2.6 + uTime * 1.5 + sin(vAt.y * 2.1 - uTime)) * sin(vAt.x * 1.7 - uTime * 1.1 + vAt.y * 2.4);
  vec3 lit = base * (vec3(0.42, 0.58, 0.64) + vec3(1.75, 2.0, 1.85) * key * (1.0 + 0.4 * ripple * max(0.0, n.y + 0.3)));
  // The flanks are mirrors: they flash as a fish turns through the light.
  vec3 h = normalize(sun + eye);
  float shine = pow(max(0.0, dot(n, h)), 26.0) * (0.5 + 0.7 * scale) * (1.0 - fin);
  lit += (vSide * 0.6 + vec3(0.35, 0.5, 0.5)) * shine * 1.1;
  // A thin cool edge of light along the top.
  lit += vec3(0.1, 0.42, 0.45) * pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 3.0) * max(0.0, n.y) * (1.0 - fin);

  // The eye: a dark pupil in a pale ring, with a glint.
  vec2 e = vRest.xy - vec2(0.8, 0.035);
  float r = length(e);
  float eyeball = (1.0 - fin) * (1.0 - smoothstep(0.043, 0.052, r));
  vec3 iris = mix(vec3(0.004, 0.012, 0.02), vec3(0.6, 0.66, 0.5), smoothstep(0.022, 0.031, r));
  iris += vec3(0.8) * (1.0 - smoothstep(0.004, 0.012, length(e - vec2(0.01, 0.013))));
  lit = mix(lit, iris, eyeball);

  // The water between: the further off, the more they take its colour, and sink into it.
  float far = clamp((${Z_NEAR.toFixed(1)} - vAt.z) / ${(Z_NEAR - Z_FAR + 1).toFixed(1)}, 0.0, 1.0);
  vec3 water = vec3(0.005, 0.2, 0.32);
  lit = mix(lit, water, 0.14 + 0.34 * far);
  float a = vSeen * mix(0.96, 0.8, far) * mix(1.0, 0.72 - 0.3 * vPart.y, fin);
  // All of the above is mixed as it should look on screen; the renderer works in linear light.
  gl_FragColor = vec4(pow(clamp(lit, vec3(0.0001), vec3(1.15)), vec3(2.2)), a);
}
`;

const UP = new THREE.Vector3(0, 1, 0);

/** Turns `want` (where fish `f` means to go) away from any of `fish` too close to it. */
function keepClear(f: Fish, fish: readonly Fish[], want: THREE.Vector3): void {
  const room = f.size * 1.15;
  const { x, y, z } = f.at;
  for (const o of fish) {
    if (o === f) continue;
    // Most are out of reach along the school's length: those cost no more than this.
    const dx = x - o.at.x;
    if (dx >= room || dx <= -room) continue;
    const dy = (y - o.at.y) * 1.7;
    const dz = z - o.at.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= room || d < 1e-4) continue;
    const push = ((room - d) / d) * 3;
    want.y += dy * push;
    want.z += dz * push;
  }
}

/**
 * The fish of the undersea ambience: every so often a school swims across far behind the bricks, in and out of the
 * murk at the painted frame's sides. Every fish is its own: it keeps its place loosely in the school, gives its
 * neighbours room, turns and leans as the school winds along, and parts from the others around a passing ball. When a
 * surge is coming a fright runs through the school: it bursts apart and makes off. A current carries them. One draw
 * call.
 */
export class FishSchools {
  readonly mesh: THREE.InstancedMesh;
  /** How many there are about, 0 (none) to 1. */
  plenty = 1;
  readonly schools: School[] = [];
  private wait = 0.5;
  private readonly swim = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FISH * 4), 4);
  private readonly colours = ['back', 'side', 'belly', 'fin'].map((part) => ({
    part: part as 'back' | 'side' | 'belly' | 'fin',
    attribute: new THREE.InstancedBufferAttribute(new Float32Array(MAX_FISH * 3), 3),
  }));
  private readonly uniforms = {
    uEye: { value: new THREE.Vector3(0, CAMERA_HOME.y, CAMERA_HOME.z) },
    uSides: { value: new THREE.Vector2(-15, 15) },
    uTime: { value: 0 },
  };
  private readonly matrix = new THREE.Matrix4();
  private readonly scale = new THREE.Matrix4();
  private readonly want = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly top = new THREE.Vector3();
  private time = 0;
  /** The fish drawn have changed places, so their colours are to be written again. */
  private repaint = false;

  constructor() {
    const geometry = fishGeometry();
    geometry.setAttribute('aSwim', this.swim);
    for (const { part, attribute } of this.colours)
      geometry.setAttribute(`a${part[0].toUpperCase()}${part.slice(1)}`, attribute);
    this.mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        side: THREE.DoubleSide,
      }),
      MAX_FISH,
    );
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1.5;
  }

  clear(): void {
    this.schools.length = 0;
    this.mesh.count = 0;
    this.wait = 0.5;
  }

  /** Something is coming: every school takes fright and makes off, the way it was going. */
  bolt(): void {
    for (const s of this.schools) {
      if (s.bolting) continue;
      s.bolting = true;
      s.fright = 0;
    }
  }

  /**
   * `flow`: the water's movement, -1 to 1; `bounds`: the ball area, whose sides they come and go at; `ball`: the ball
   * they shy from, if one is in play.
   */
  update(dt: number, flow: number, bounds: ArenaBounds, ball: { x: number; y: number } | null = null): void {
    this.time = (this.time + dt) % 3600;
    this.uniforms.uTime.value = this.time;
    this.uniforms.uSides.value.set(bounds.left, bounds.right);
    this.wait -= dt;
    if (this.wait <= 0 && this.plenty > 0) {
      this.wait = between(5, 11) / this.plenty;
      // Not in a current: they are sheltering from it.
      if (Math.abs(flow) < 0.1) this.arrive(bounds);
    }
    let n = 0;
    for (let i = this.schools.length - 1; i >= 0; i--) {
      const s = this.schools[i];
      this.lead(s, dt, flow);
      // Its edges, as wide as they look from the camera at its depth.
      const k = (CAMERA_HOME.z - s.centre.z) / CAMERA_HOME.z;
      if (s.centre.x + s.span < bounds.left * k || s.centre.x - s.span > bounds.right * k) {
        this.schools.splice(i, 1);
        this.repaint = true;
        continue;
      }
      for (const f of s.fish) {
        this.steer(s, f, dt, flow, ball);
        this.place(s.kind, f, n++);
      }
    }
    this.mesh.count = n;
    uploadFirst(this.mesh.instanceMatrix, n);
    uploadFirst(this.swim, n);
    if (this.repaint) this.paint();
  }

  /** Every fish's colours, in the order they are drawn (`update`): they change only as a school comes or goes. */
  private paint(): void {
    this.repaint = false;
    let n = 0;
    for (let i = this.schools.length - 1; i >= 0; i--) {
      const { kind, fish } = this.schools[i];
      for (const f of fish) {
        // No two quite the same shade.
        const shade = 0.85 + 0.3 * ((f.seed * 7.7) % 1);
        for (const { part, attribute } of this.colours) {
          const [r, g, b] = kind[part];
          attribute.setXYZ(n, r * shade, g * shade, b * shade);
        }
        n++;
      }
    }
    for (const { attribute } of this.colours) uploadFirst(attribute, n);
  }

  /** The school's middle winds along, up and down and nearer and further. */
  private lead(s: School, dt: number, flow: number): void {
    const t = this.time;
    if (s.bolting) s.fright += dt;
    const speed = s.bolting ? BOLT * (0.7 + 0.3 * s.kind.pace) : s.pace * (1 + 0.25 * Math.sin(t * 0.7 + s.seed));
    s.speed += (speed - s.speed) * Math.min(1, dt * (s.bolting ? 5 : 1.5));
    s.centre.x += (s.dir * s.speed + flow * CARRIED) * dt;
    s.centre.y = s.home.y + 0.8 * Math.sin(t * 0.43 + s.seed) + 0.35 * Math.sin(t * 0.91 + s.seed * 2.3);
    s.centre.z = Math.min(Z_NEAR, Math.max(Z_FAR, s.home.z + 1.4 * Math.sin(t * 0.36 + s.seed * 1.7)));
  }

  /** One fish: after its place in the school, clear of its neighbours and of the ball. */
  private steer(s: School, f: Fish, dt: number, flow: number, ball: { x: number; y: number } | null): void {
    const t = this.time;
    // The fright runs back through the school, from the front.
    const startled = s.bolting && s.fright > (0.5 - (0.5 * f.slot.x * s.dir) / s.span) * FRIGHT;
    const spread = startled ? 1 + (SCATTER - 1) * Math.exp(-Math.max(0, s.fright - 0.4) * 1.2) : 1;
    const breathe = 1 + 0.12 * Math.sin(t * 0.6 + s.seed);
    const want = this.want
      .copy(f.slot)
      .multiplyScalar(spread * breathe)
      .add(s.centre)
      .sub(f.at);
    want.x += 0.35 * Math.sin(t * 0.8 + f.seed);
    want.y += 0.22 * Math.sin(t * 1.1 + f.seed * 1.9);
    want.z += 0.3 * Math.sin(t * 0.7 + f.seed * 2.7);
    want.multiplyScalar(startled ? 2.6 : 1.3);
    // As fast as the school, and never backwards: one ahead of its place waits for it.
    want.x += s.dir * s.speed;
    if (want.x * s.dir < 0.35 * s.speed) want.x = 0.35 * s.speed * s.dir;
    keepClear(f, s.fish, want);
    if (ball) {
      // The ball passes in front of them: where it shows at their depth.
      const k = (CAMERA_HOME.z - f.at.z) / CAMERA_HOME.z;
      const dx = f.at.x - ball.x * k;
      const dy = f.at.y - (CAMERA_HOME.y + (ball.y - CAMERA_HOME.y) * k);
      const d = Math.hypot(dx, dy);
      if (d < SHY) {
        const push = ((1 - d / SHY) * 6) / Math.max(d, 0.2);
        want.x += dx * push * 0.6;
        want.y += dy * push;
      }
    }
    const before = Math.atan2(f.face.z, f.face.x);
    const swift = f.v.length();
    f.v.lerp(want, Math.min(1, dt * (startled ? 6 : 2.6)));
    f.at.addScaledVector(f.v, dt);
    f.at.x += flow * CARRIED * dt;
    f.at.z = Math.min(Z_NEAR + 0.4, f.at.z);

    // It faces the way it swims, never too steeply, and leans into its turns.
    const going = f.v.length();
    this.want.copy(f.v);
    this.want.y = Math.max(-0.5 * going, Math.min(0.5 * going, this.want.y));
    if (this.want.lengthSq() > 1e-4) f.face.lerp(this.want.normalize(), Math.min(1, dt * 5)).normalize();
    let turn = Math.atan2(f.face.z, f.face.x) - before;
    if (turn > Math.PI) turn -= Math.PI * 2;
    else if (turn < -Math.PI) turn += Math.PI * 2;
    const bank = dt > 0 ? Math.max(-0.5, Math.min(0.5, (turn / dt) * 0.35)) : f.bank;
    f.bank += (bank - f.bank) * Math.min(1, dt * 3);
    // It beats harder to gain speed, and glides as it loses it.
    const gain = dt > 0 ? (going - swift) / dt : 0;
    const effort = Math.max(0.12, Math.min(1, 0.16 + 0.09 * going + 0.12 * gain));
    f.effort += (effort - f.effort) * Math.min(1, dt * 4);
    f.phase = (f.phase + (dt * (3 + 15 * f.effort)) / Math.sqrt(f.size / 0.42)) % (Math.PI * 200);
  }

  private place(kind: Kind, f: Fish, i: number): void {
    const { matrix, side, top } = this;
    side.crossVectors(f.face, UP).normalize();
    top.crossVectors(side, f.face).addScaledVector(side, f.bank).normalize();
    side.crossVectors(f.face, top);
    matrix.makeBasis(f.face, top, side).setPosition(f.at);
    matrix.multiply(this.scale.makeScale(f.size, f.size * kind.deep, f.size));
    this.mesh.setMatrixAt(i, matrix);
    this.swim.setXYZW(i, f.phase, f.effort, (f.seed / (Math.PI * 2)) % 1, kind.bands);
  }

  /** A school comes in from one side. */
  arrive(bounds: ArenaBounds, kind: Kind = pickKind()): void {
    const count = Math.round(between(kind.count[0], kind.count[1]));
    const room = MAX_FISH - this.schools.reduce((sum, s) => sum + s.fish.length, 0);
    const z = between(Z_FAR + 0.8, Z_NEAR - 0.8);
    const k = (CAMERA_HOME.z - z) / CAMERA_HOME.z;
    const at = (y: number) => CAMERA_HOME.y + (y - CAMERA_HOME.y) * k;
    // Under the arch's shoulders and over the sea bed.
    const [low, high] = [at(bounds.bottom + 6), at(bounds.top - 7)];
    if (room < count || high <= low) return;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const mean = (kind.size[0] + kind.size[1]) / 2;
    const long = mean * (1.4 + 1.05 * Math.sqrt(count));
    const span = long * SCATTER + 1.5;
    const pace = CRUISE * kind.pace * between(0.85, 1.2);
    const x = dir > 0 ? bounds.left * k - long : bounds.right * k + long;
    const centre = new THREE.Vector3(x, between(low, high), z);
    const fish = Array.from({ length: count }, (): Fish => {
      // An almond, thicker towards the front.
      const along = 1 - 2 * Math.random() ** 0.85;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * Math.sqrt(Math.max(0, 1 - along * along));
      const slot = new THREE.Vector3(along * long * dir, Math.cos(a) * r * long * 0.36, Math.sin(a) * r * long * 0.4);
      return {
        at: slot.clone().add(centre),
        v: new THREE.Vector3(dir * pace, 0, 0),
        face: new THREE.Vector3(dir, 0, 0),
        slot,
        size: between(kind.size[0], kind.size[1]),
        seed: Math.random() * Math.PI * 2,
        phase: Math.random() * Math.PI * 2,
        effort: 0.3,
        bank: 0,
      };
    });
    this.schools.push({
      kind,
      centre,
      dir,
      pace,
      speed: pace,
      bolting: false,
      fright: 0,
      span,
      home: centre.clone(),
      seed: Math.random() * Math.PI * 2,
      fish,
    });
  }
}
