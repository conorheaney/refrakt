import * as THREE from 'three';
import { POWERUPS } from '../powerups/powerUps';
import { lerp } from '../../engine/core/math';
import { reducedMotion } from '../../engine/reducedMotion';
import { POWERUP_KIND_COUNT, PowerUpKind } from '../types';
import type { World } from '../World';
import { createIconTexture } from '../powerups/iconTexture';

/** The orb's radius. */
const RADIUS = 0.85;
/** The glow round every orb. */
const HALO = new THREE.Color(0x8fcfff).multiplyScalar(0.4);
/** How far a bubble stretches and squashes as it falls, of its size. */
const WOBBLE = 0.055;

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

/** The falling power-ups: each one's icon inside a softly glowing bubble, which wobbles as it falls. */
export class DropsView {
  private readonly groups: THREE.Group[] = [];
  private readonly orbs: THREE.Mesh[] = [];
  private readonly icons: THREE.Sprite[] = [];
  private readonly glosses: THREE.Mesh[] = [];
  private readonly halos: THREE.Sprite[] = [];
  /** World time each came out of its brick. */
  private readonly born: number[] = [];
  private readonly time = { value: 0 };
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

  constructor(scene: THREE.Scene, capacity: number, glowTexture: THREE.Texture) {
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
      icon.scale.setScalar(1.22);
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
  }

  update(world: World, alpha: number): void {
    const drops = world.drops.items;
    const calm = reducedMotion();
    if (!calm) this.time.value = world.time;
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
