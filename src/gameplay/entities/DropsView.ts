import * as THREE from 'three';
import { POWERUPS } from '../powerups/powerUps';
import { lerp, TAU } from '../../engine/core/math';
import { reducedMotion } from '../../engine/reducedMotion';
import { POWERUP_KIND_COUNT, PowerUpKind } from '../types';
import type { World } from '../World';
import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import { createIconTexture } from '../powerups/iconTexture';

/** The orb's radius. */
const RADIUS = 0.85;
/** The glow round every orb. */
const HALO = new THREE.Color(0x8fcfff).multiplyScalar(0.4);
/** How far a bubble stretches and squashes as it falls, of its size. */
const WOBBLE = 0.055;
/** A caught bubble's burst: seconds its skin takes to go, how many can be going at once, and the droplets each throws. */
const POP_TIME = 0.32;
const POPS = 4;
const DROPLETS = 30;
/** How far the skin flings itself out as it goes, of the bubble's size: seen from the corner of an eye on the ball. */
const POP_SWELL = 0.55;
/** Seconds the icon, let go, takes to drop into the paddle. */
const ICON_TIME = 0.42;
/** The icon's size in its bubble. */
const ICON = 1.22;

const ORB_VERTEX = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vToEye;
varying float vPhase;
void main() {
  vPhase = modelMatrix[3].x * 1.7; // drops fall straight down, so each keeps its own
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalMatrix * normal;
  vToEye = -view.xyz;
  gl_Position = projectionMatrix * view;
}
`;

/** Where a point of the orb is as the eye sees it: (0, 0) in the middle, length 1 at the edge. */
const ORB_FACE = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vToEye;
varying float vPhase;
uniform float uTime;
vec2 orbFace(vec3 n, vec3 eye) {
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), eye));
  return vec2(dot(n, right), dot(n, cross(eye, right)));
}
`;

/**
 * The bubble behind its icon, the same for every power-up: smoky and clear in the middle, so the icon stands out, with
 * the colours of a soap film swirling through it towards a pale edge.
 */
const ORB_FRAGMENT = /* glsl */ `
${ORB_FACE}
void main() {
  vec3 n = normalize(vNormalView);
  vec3 eye = normalize(vToEye);
  float facing = clamp(dot(n, eye), 0.0, 1.0);
  vec2 p = orbFace(n, eye);
  float rim = pow(1.0 - facing, 2.4);
  // The film's thickness: it hangs heavier towards the foot and is stirred by slow currents.
  float t = uTime * 0.55 + vPhase;
  vec2 q = p + 0.28 * vec2(sin(p.y * 3.1 + t * 1.3), sin(p.x * 3.7 - t));
  float film = 0.55 * q.y + 0.22 * sin(q.x * 3.0 + t * 0.9) + 0.8 * (1.0 - facing) + t * 0.12;
  vec3 hues = 0.5 + 0.5 * cos(6.2831853 * (film + vec3(0.0, 0.33, 0.67)));
  float shows = smoothstep(0.3, 0.95, length(p));
  vec3 color = vec3(0.012, 0.022, 0.05) + mix(vec3(0.45, 0.75, 1.0), hues, 0.6) * (shows * 0.3 + rim * 0.55);
  float alpha = mix(0.58, 0.9, rim) * smoothstep(0.0, 0.2, facing);
  gl_FragColor = vec4(color, alpha);
}
`;

/** The reflections on the bubble, over the icon so it sits inside: a curved window, a glint, and a thin bright edge. */
const GLOSS_FRAGMENT = /* glsl */ `
${ORB_FACE}
void main() {
  vec3 n = normalize(vNormalView);
  vec3 eye = normalize(vToEye);
  float facing = clamp(dot(n, eye), 0.0, 1.0);
  vec2 p = orbFace(n, eye);
  float r = length(p);
  vec2 dir = p / max(r, 1e-3);
  // The reflections slide about a little as the skin moves.
  float a = 2.2 + 0.16 * sin(uTime * 1.7 + vPhase);
  vec2 light = vec2(cos(a), sin(a));
  float band = smoothstep(0.6, 0.7, r) * (1.0 - smoothstep(0.82, 0.9, r));
  float window = band * smoothstep(0.72, 0.9, dot(dir, light)) * 0.6;
  float bounce = band * smoothstep(0.8, 1.0, dot(dir, -light)) * 0.22;
  float glint = smoothstep(0.075, 0.03, length(p - vec2(-light.x, light.y) * 0.74)) * 0.5;
  float sheen = smoothstep(0.0, 0.95, p.y) * 0.06;
  float edge = smoothstep(0.9, 0.96, r) * smoothstep(0.0, 0.14, facing) * (0.2 + 0.12 * dir.y);
  gl_FragColor = vec4(vec3(window + bounce + glint + sheen + edge), 1.0);
}
`;

const POP_VERTEX = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xy * 1.15;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * The skin of a bursting bubble: it splits at the foot, where the paddle touched it, and the tear runs up and over
 * (uAge, 0-1), its ragged lip bright where the film gathers.
 */
const POP_FRAGMENT = /* glsl */ `
uniform float uAge;
uniform float uSeed;
varying vec2 vAt;
void main() {
  float r = length(vAt);
  if (r > 1.0) discard;
  // How far round the bubble this is from the split, against how far the tear has run.
  float along = acos(clamp(-vAt.y, -1.0, 1.0));
  float ragged = 0.16 * sin(vAt.x * 9.0 + uSeed) + 0.09 * sin(vAt.x * 21.0 - uSeed * 3.0);
  float left = along - uAge * 3.3 + ragged;
  if (left < 0.0) discard;
  float lip = 1.0 - smoothstep(0.0, 0.22, left);
  float rim = pow(r, 5.0) * (1.0 - smoothstep(0.96, 1.0, r));
  vec3 hues = 0.5 + 0.5 * cos(vAt.y * 5.0 + vAt.x * 2.0 + uSeed + vec3(0.0, 2.1, 4.2));
  vec3 color = mix(vec3(0.7, 0.9, 1.0), hues, 0.45);
  gl_FragColor = vec4(color * (0.16 + rim * 1.1 + lip * 1.5 + pow(1.0 - uAge, 6.0) * 0.9), 1.0);
}
`;

function glowSprite(texture: THREE.Texture, color: THREE.Color, scale: number): THREE.Sprite {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      color,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  sprite.scale.setScalar(scale);
  return sprite;
}

/** A caught bubble bursting: its skin, its icon let go, and where and when (world time; -1: from the next frame). */
interface Pop {
  readonly skin: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly icon: THREE.Sprite;
  readonly color: THREE.Color;
  x: number;
  y: number;
  born: number;
  /** Droplets thrown so far. */
  thrown: number;
}

/** How big a bursting bubble's skin is, of the whole bubble's size, `age` (0-1) through the burst. */
function popSwell(age: number, calm: boolean): number {
  return calm ? 1 : 1 + POP_SWELL * (1 - (1 - age) ** 2);
}

/** The falling power-ups: each one's icon inside a softly glowing bubble, which wobbles as it falls and bursts when caught. */
export class DropsView {
  private readonly groups: THREE.Group[] = [];
  private readonly orbs: THREE.Mesh[] = [];
  private readonly icons: THREE.Sprite[] = [];
  private readonly glosses: THREE.Mesh[] = [];
  private readonly halos: THREE.Sprite[] = [];
  /** World time each came out of its brick. */
  private readonly born: number[] = [];
  private readonly time = { value: 0 };
  /** The bursts, reused in turn. */
  private readonly pops: Pop[] = [];
  private nextPop = 0;
  private readonly iconMaterials: THREE.SpriteMaterial[] = [];

  private readonly bubble = new THREE.ShaderMaterial({
    uniforms: { uTime: this.time },
    vertexShader: ORB_VERTEX,
    fragmentShader: ORB_FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  private readonly gloss = new THREE.ShaderMaterial({
    uniforms: { uTime: this.time },
    vertexShader: ORB_VERTEX,
    fragmentShader: GLOSS_FRAGMENT,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  constructor(
    scene: THREE.Scene,
    capacity: number,
    glowTexture: THREE.Texture,
    /** What the droplets are thrown into. */
    private readonly particles: ParticleSystem,
  ) {
    for (let kind = 0; kind < POWERUP_KIND_COUNT; kind++) {
      const info = POWERUPS[kind as PowerUpKind];
      this.iconMaterials.push(
        new THREE.SpriteMaterial({
          map: createIconTexture(kind as PowerUpKind, info.letter),
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
    }
    const geo = new THREE.SphereGeometry(RADIUS, 40, 28);
    for (let i = 0; i < capacity; i++) {
      const group = new THREE.Group();
      // Draw the whole pickup after the arena, with halo, orb, icon and reflections in that order.
      // Depth testing is disabled on each layer so bricks cannot cut through it.
      group.renderOrder = 10;
      const orb = new THREE.Mesh(geo, this.bubble);
      orb.renderOrder = 1;
      const icon = new THREE.Sprite(this.iconMaterials[0]);
      icon.scale.setScalar(ICON);
      icon.position.y = 0.03;
      icon.renderOrder = 2;
      const gloss = new THREE.Mesh(geo, this.gloss);
      gloss.renderOrder = 3;
      const halo = glowSprite(glowTexture, new THREE.Color(), RADIUS * 4);
      halo.material.depthTest = false;
      group.add(halo, orb, icon, gloss);
      group.visible = false;
      this.groups.push(group);
      this.orbs.push(orb);
      this.glosses.push(gloss);
      this.born.push(0);
      this.icons.push(icon);
      this.halos.push(halo);
      scene.add(group);
    }
    const quad = new THREE.PlaneGeometry(2, 2);
    for (let i = 0; i < POPS; i++) {
      const skin = new THREE.Mesh(
        quad,
        new THREE.ShaderMaterial({
          uniforms: { uAge: { value: 0 }, uSeed: { value: 0 } },
          vertexShader: POP_VERTEX,
          fragmentShader: POP_FRAGMENT,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      skin.scale.setScalar(RADIUS * 1.15);
      const icon = new THREE.Sprite(this.iconMaterials[0]);
      skin.renderOrder = icon.renderOrder = 10;
      skin.visible = icon.visible = false;
      this.pops.push({ skin, icon, color: new THREE.Color(), x: 0, y: 0, born: 0, thrown: 0 });
      scene.add(icon, skin);
    }
  }

  /** The bubble at (x, y) was caught: it bursts, and its icon drops into the paddle. `color`: its power-up's. */
  pop(kind: PowerUpKind, x: number, y: number, color: THREE.Color): void {
    const pop = this.pops[this.nextPop];
    this.nextPop = (this.nextPop + 1) % POPS;
    pop.x = x;
    pop.y = y;
    pop.color.copy(color);
    pop.born = -1; // begins with the next frame drawn
    pop.thrown = 0;
    pop.skin.position.set(x, y, 0.2);
    pop.skin.material.uniforms.uSeed.value = Math.random() * TAU;
    pop.icon.material = this.iconMaterials[kind];
    pop.skin.visible = pop.icon.visible = true;
  }

  private updatePop(pop: Pop, world: World, calm: boolean): void {
    if (!pop.icon.visible) return;
    if (pop.born < 0) pop.born = world.time;
    const seconds = world.time - pop.born;
    // (A new game starts the clock again: whatever was going is over.)
    const age = seconds < 0 ? 1 : Math.min(1, seconds / POP_TIME);
    pop.skin.visible = age < 1;
    pop.skin.material.uniforms.uAge.value = age;
    pop.skin.scale.setScalar(RADIUS * 1.15 * popSwell(age, calm));
    if (seconds >= 0)
      for (; pop.thrown < age * DROPLETS; pop.thrown++) {
        const at = pop.thrown / DROPLETS;
        this.throwDroplet(pop, at, RADIUS * popSwell(at, calm));
      }

    const fall = seconds / ICON_TIME;
    pop.icon.visible = fall >= 0 && fall < 1;
    if (!pop.icon.visible) return;
    const ease = fall * fall;
    const { paddle } = world;
    pop.icon.position.set(calm ? pop.x : lerp(pop.x, paddle.x, ease), calm ? pop.y : lerp(pop.y, paddle.y, ease), 0.2);
    pop.icon.scale.setScalar(ICON * (1 - 0.85 * ease));
  }

  /** Mist off the lip of the tear, `at` of the way (0-1) from the foot of the bubble to its top, `radius` from its middle. */
  private throwDroplet(pop: Pop, at: number, radius: number): void {
    const round = at * Math.PI;
    const side = Math.random() * 2 - 1; // across the lip, seen edge on
    const dx = Math.sin(round) * Math.sin((side * Math.PI) / 2);
    const dy = -Math.cos(round);
    const speed = 3 + Math.random() * 6;
    const own = Math.random() < 0.25;
    const { r, g, b } = own ? pop.color : HALO;
    const gain = own ? 1.6 : 4.5;
    this.particles.emit(
      pop.x + dx * radius,
      pop.y + dy * radius,
      0.2,
      dx * speed + (Math.random() - 0.5) * 1.5,
      dy * speed * 0.7 + 1.5 + Math.random(),
      0,
      r * gain,
      g * gain,
      b * gain,
      0.3 + Math.random() * 0.36,
      0.4 + Math.random() * 0.45,
      3,
      9,
    );
  }

  update(world: World, alpha: number): void {
    const drops = world.drops.items;
    const calm = reducedMotion();
    if (!calm) this.time.value = world.time;
    for (const pop of this.pops) this.updatePop(pop, world, calm);
    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i];
      const group = this.groups[i];
      if (drop.active && !group.visible) this.born[i] = world.time;
      group.visible = drop.active;
      if (!drop.active) continue;
      group.position.set(drop.x, lerp(drop.py, drop.y, alpha), 0.2);
      // Blown up as it leaves its brick, with a bounce or two; then stretched and squashed along an axis that turns.
      const age = Math.max(0, world.time - this.born[i]);
      group.scale.setScalar(calm ? 1 : 1 - 0.75 * Math.exp(-7 * age) * Math.cos(15 * age));
      const stretch = calm ? 0 : Math.sin(world.time * 4.3 + i * 2) * (WOBBLE + 0.1 * Math.exp(-3 * age));
      for (const skin of [this.orbs[i], this.glosses[i]]) {
        skin.scale.set(1 + stretch, 1 - stretch, 1);
        skin.rotation.z = world.time * 0.8 + i;
      }
      this.icons[i].material = this.iconMaterials[drop.kind];
      // Steady halo with only a slow, faint breathe (was a ~1 Hz, +/-20% pulse).
      this.halos[i].material.color.copy(HALO).multiplyScalar(0.85 + Math.sin(world.time * 2 + i) * 0.05);
    }
  }
}
