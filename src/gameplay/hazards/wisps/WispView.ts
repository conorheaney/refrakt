import * as THREE from 'three';
import { PADDLE } from '../../config';
import { lerp } from '../../../engine/core/math';
import type { ParticleSystem } from '../../../engine/render/ParticleSystem';
import type { World } from '../../World';
import flameUrl from './wisp-flame.webp';
import { MAX_WISPS, WISP_DEFAULTS, type WispQuality, type WispSettings } from './wispInfo';

/**
 * Drawn at the play (z near 0, so where it shows is where it pulls) but over everything there and over the fog in
 * front of it (the fog renders its front slice at order 12): once out of the fog a wisp glows through it.
 */
export const WISP_Z = 0.95;
const RENDER_ORDER = 13;
/** World units across the quad each wisp is drawn on at size 1 (the flame fills about 0.9 of it, top to bottom). */
const QUAD = 4.2;
/**
 * The flame (wisp-flame.webp, from the reference painting: magenta keyed out, premultiplied, sparkles removed) and
 * where its white-hot heart sits in it (uv, y up): the heart is put on the wisp's position, the centre of its pull.
 */
const HEART = { u: 0.498, v: 0.294 } as const;
/** Detail by quality: 0 a single sample, no glints; 1 a single sample with glints; 2 both flowing layers and glints. */
const DETAIL: Record<WispQuality, number> = { low: 0, medium: 1, high: 2 };
const MOTES: Record<WispQuality, number> = { low: 0.35, medium: 0.65, high: 1 };

const VERTEX = /* glsl */ `
attribute vec4 aState;
uniform float uSize;
varying vec2 vUv;
varying vec4 vState;
void main() {
  vUv = uv;
  vState = aState;
  // A billboard laid out in view space round the wisp, with the flame's heart on the wisp. Emerging from the fog it
  // grows from three quarters size; pulling, it swells a little.
  vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float grow = (0.75 + 0.25 * aState.x) * (1.0 + aState.y * 0.12);
  centre.xy += (position.xy + vec2(0.5 - ${HEART.u.toFixed(3)}, 0.5 - ${HEART.v.toFixed(3)})) * uSize * grow;
  gl_Position = projectionMatrix * centre;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uTime;
uniform float uGlow;
uniform int uDetail;
uniform vec3 uCore;
uniform vec3 uTint;
varying vec2 vUv;
varying vec4 vState;

const vec2 HEART = vec2(${HEART.u.toFixed(3)}, ${HEART.v.toFixed(3)});

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

void main() {
  float presence = vState.x;
  float pull = vState.y;
  float seed = vState.z;
  float dissolving = vState.w;
  float t = uTime * (1.0 + pull * 0.6) + seed;

  // How far up the flame (0 at the heart, 1 at the tip): the higher, the more it sways and flows.
  float h = clamp((vUv.y - HEART.y) / (0.95 - HEART.y), 0.0, 1.0);
  vec2 uv = vUv;
  // The tip leans and curls back and forth.
  uv.x += (sin(t * 1.1) * 0.03 + sin(t * 1.9 + 1.3) * 0.015) * h * h * (1.0 + pull);
  // Flow: noise rising through the flame, slight at the heart and strong in the tongues.
  vec2 q = uv * vec2(3.5, 2.6) + vec2(0.0, -t * 0.85);
  vec2 flow = vec2(noise(q), noise(q + vec2(7.3, 2.9))) - 0.5;
  uv += flow * (0.01 + 0.035 * h) * (1.0 + pull * 0.8);
  // Breathing about the heart.
  uv = HEART + (uv - HEART) * (1.0 - 0.025 * sin(t * 2.2));

  // Coming out of the fog it is a soft blur that draws together into the flame (the texture's smaller mips); going,
  // it blurs again as the noise eats it away.
  float soft = (1.0 - presence) * (1.0 - presence) * 5.0;
  vec4 tex = texture(uMap, uv, soft);
  if (uDetail >= 2) {
    // A second, counter-turning copy of its sheets, faint, so the folds slide over one another as they rise.
    vec2 uv2 = HEART + rot(sin(t * 0.6) * 0.07 * h) * (uv - HEART) * 1.03 + flow.yx * 0.025;
    vec4 tex2 = texture(uMap, uv2, soft + 0.5);
    tex = tex * 0.78 + tex2 * 0.26;
  }
  tex.a = min(tex.a, 1.0);
  // Light running up the sheets: soft bands drifting towards the tip.
  float run = 0.5 + 0.5 * sin(uv.y * 24.0 - t * 3.2 + flow.x * 9.0);
  // Kept under the tone mapping's shoulder (where colours wash to white) so the cyans and greens stay rich.
  vec3 col = tex.rgb * uTint * (0.8 + (0.2 + pull * 0.35) * run * h) * (0.7 + 0.3 * uGlow);

  // The white-hot heart, pulsing, hotter while it pulls (bright enough for the bloom to catch).
  vec2 d = vUv - HEART;
  float r2 = dot(d, d);
  float throb = 0.85 + 0.15 * sin(t * 3.1) + pull * 0.9;
  col += uCore * (exp(-r2 * 320.0) * 0.7 + exp(-r2 * 70.0) * 0.06) * throb * uGlow;

  // Glints twinkling round it.
  if (uDetail >= 1) {
    float glint = 0.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      vec2 at = vec2(0.5, 0.52) + vec2(sin(seed * 1.3 + fi * 2.1 + uTime * 0.17), cos(seed * 0.7 + fi * 1.7 + uTime * 0.13)) * vec2(0.36, 0.4);
      vec2 g = vUv - at;
      vec2 a = abs(g);
      float twinkle = pow(max(0.0, sin(uTime * (1.2 + fi * 0.37) + fi * 2.0 + seed)), 8.0);
      glint += twinkle * (exp(-a.x * 110.0 - a.y * 14.0) + exp(-a.y * 110.0 - a.x * 14.0) + exp(-dot(g, g) * 4000.0) * 2.0);
    }
    col += uCore * glint * (0.9 + pull);
  }

  // Dissolving: the noise eats it from the edges in.
  float erode = noise(vUv * 9.0 + seed) * 0.6 + noise(vUv * 23.0 - seed) * 0.4;
  float keep = dissolving > 0.5 ? smoothstep(1.0 - presence - 0.12, 1.0 - presence + 0.12, erode + tex.a * 0.25) : 1.0;

  // Premultiplied: the flame partly hides what is behind it (so it keeps its colour over fog and bright scenery) and
  // adds its light.
  float shown = presence * keep;
  float cover = min(1.0, tex.a * 0.9) * shown;
  gl_FragColor = vec4(col * shown * mix(0.35, 1.0, presence), cover);
}
`;

/**
 * Draws the will-o'-the-wisps (gameplay/hazards/wisps/wisps.ts) as the painted flame (wisp-flame.webp) brought to
 * life in the shader: its tongues sway and flow upwards with rising noise, a faint second copy of its sheets turns
 * against the first so the folds slide over one another, light runs up them, the white-hot heart throbs and glints
 * twinkle round it. It comes out of the fog as a soft blur drawing together into the flame (the texture's mips)
 * and goes eaten away by noise, shedding motes. While its field pulls on a ball it burns hotter and quicker, and a
 * stream of motes runs from the ball into it, so the pull can be seen. Every wisp is one instance of one quad: one
 * draw call, two texture samples a pixel, no lights.
 *
 * `showFields` (the wisp debug panel) also draws each wisp's reach and the paddle's safe zone.
 */
export class WispView {
  private readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly state: THREE.InstancedBufferAttribute;
  private readonly matrix = new THREE.Matrix4();
  private readonly core = new THREE.Color();
  private readonly tint = new THREE.Color();
  private readonly flame = new THREE.Color();
  private readonly mote = new THREE.Color();
  private readonly defaultFlame = new THREE.Color(WISP_DEFAULTS.flameColor);
  private coreHex = '';
  private flameHex = '';
  private time = 0;
  /** Debug: each wisp's field and the safe zone. Made the first time they are asked for. */
  showFields = false;
  private fields: { rings: THREE.LineLoop[]; safe: THREE.Line } | null = null;

  constructor(private readonly scene: THREE.Scene) {
    const map = new THREE.TextureLoader().load(flameUrl);
    map.colorSpace = THREE.SRGBColorSpace;
    // Premultiplied when it was made: keep it as it is.
    map.premultiplyAlpha = false;
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(MAX_WISPS * 4), 4);
    this.state.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aState', this.state);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: map },
        uTime: { value: 0 },
        uGlow: { value: 1 },
        uSize: { value: QUAD },
        uDetail: { value: DETAIL.high },
        uCore: { value: this.core },
        uTint: { value: this.tint },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, MAX_WISPS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(world: World, alpha: number, simDt: number, particles: ParticleSystem): void {
    const wisps = world.wisps;
    const s = wisps.settings;
    this.time += simDt;
    this.applyLook(s);
    const data = this.state.array as Float32Array;
    const motes = MOTES[s.quality];
    let n = 0;
    for (const w of wisps.items) {
      if (!w.active) continue;
      const x = lerp(w.px, w.x, alpha);
      const y = lerp(w.py, w.y, alpha);
      this.matrix.makeTranslation(x, y, WISP_Z);
      this.mesh.setMatrixAt(n, this.matrix);
      data[n * 4] = w.presence;
      data[n * 4 + 1] = w.influence;
      data[n * 4 + 2] = w.seed;
      data[n * 4 + 3] = w.dissolving ? 1 : 0;
      n++;
      if (simDt <= 0) continue;
      this.shed(w.presence, w.influence, w.dissolving, x, y, w.vx, w.vy, simDt * motes, s, particles);
      if (w.influence > 0.06) this.stream(world, x, y, w.influence, alpha, simDt * motes, s, particles);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.state.needsUpdate = true;
    }
    this.updateFields(world, alpha);
  }

  /** Colours, glow, size and detail, the colours re-read only when they change. */
  private applyLook(s: WispSettings): void {
    const u = this.material.uniforms;
    u.uTime.value = this.time;
    u.uGlow.value = s.glow;
    u.uSize.value = QUAD * s.size;
    u.uDetail.value = DETAIL[s.quality];
    if (s.coreColor !== this.coreHex || s.flameColor !== this.flameHex) {
      this.coreHex = s.coreColor;
      this.flameHex = s.flameColor;
      this.core.set(s.coreColor);
      this.flame.set(s.flameColor);
      // The painted flame is tinted by how far the chosen flame colour is from the default (none by default).
      const d = this.defaultFlame;
      this.tint.setRGB(
        Math.min(3, this.flame.r / Math.max(0.02, d.r)),
        Math.min(3, this.flame.g / Math.max(0.02, d.g)),
        Math.min(3, this.flame.b / Math.max(0.02, d.b)),
      );
    }
  }

  /** The motes a wisp sheds this frame (`dt` already scaled by quality). */
  private shed(
    presence: number,
    pull: number,
    dissolving: boolean,
    x: number,
    y: number,
    vx: number,
    vy: number,
    dt: number,
    s: WispSettings,
    particles: ParticleSystem,
  ): void {
    const size = s.size;
    const arriving = !dissolving && presence < 1;
    const rate = 6 + pull * 30 + (dissolving ? 80 : 0) + (arriving ? 26 : 0);
    const count = Math.floor(rate * dt + Math.random());
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      this.pickMote();
      const bright = 1.2 + s.glow * 0.7 + pull * 0.8;
      let px = x;
      let py = y + 0.3 * size;
      let mx: number;
      let my: number;
      if (arriving) {
        // Drawn in out of the fog around it, gathering into the flame.
        const d = (1.2 + Math.random()) * size;
        px += Math.cos(a) * d;
        py += Math.sin(a) * d;
        mx = -Math.cos(a) * d * 1.1;
        my = -Math.sin(a) * d * 1.1;
      } else if (dissolving) {
        // Scattered outwards and upwards, spectral and slow.
        const v = (0.5 + Math.random() * 1.5) * size;
        px += Math.cos(a) * 0.5 * size;
        py += Math.sin(a) * 0.8 * size;
        mx = Math.cos(a) * v;
        my = Math.sin(a) * v + 0.5;
      } else {
        // Embers lifting off the tongues and trailing behind as it drifts.
        const v = 0.2 + Math.random() * 0.5 + pull;
        px += (Math.random() - 0.5) * 0.9 * size;
        py += (Math.random() - 0.2) * 1.2 * size;
        mx = Math.cos(a) * v * 0.5 - vx * 0.3;
        my = Math.abs(Math.sin(a)) * v + 0.3 - vy * 0.3;
      }
      particles.emit(
        px,
        py,
        WISP_Z,
        mx,
        my,
        0,
        this.mote.r * bright,
        this.mote.g * bright,
        this.mote.b * bright,
        (0.06 + Math.random() * 0.09) * size,
        dissolving ? 0.9 + Math.random() * 0.9 : 0.6 + Math.random() * 0.8,
        dissolving ? 0.8 : 1.4,
        -0.35,
      );
    }
  }

  /** While it pulls: motes streaming from each ball in its reach into it, so the pull can be seen. */
  private stream(
    world: World,
    x: number,
    y: number,
    pull: number,
    alpha: number,
    dt: number,
    s: WispSettings,
    particles: ParticleSystem,
  ): void {
    const reach = s.radius * s.radius;
    for (const b of world.balls.items) {
      if (!b.active || b.stuck) continue;
      const bx = lerp(b.px, b.x, alpha);
      const by = lerp(b.py, b.y, alpha);
      const dx = x - bx;
      const dy = y - by;
      const d2 = dx * dx + dy * dy;
      if (d2 >= reach) continue;
      const count = Math.floor(70 * pull * dt + Math.random());
      const d = Math.sqrt(d2) || 1;
      for (let i = 0; i < count; i++) {
        // Mostly near the ball, drawn along the line into the wisp, wavering a little.
        const f = Math.random() * Math.random() * 0.8;
        const side = (Math.random() - 0.5) * 0.4;
        const speed = 3 + Math.random() * 3;
        this.pickMote();
        const bright = 1.6 + pull;
        particles.emit(
          bx + dx * f - (dy / d) * side,
          by + dy * f + (dx / d) * side,
          WISP_Z,
          (dx / d) * speed,
          (dy / d) * speed,
          0,
          this.mote.r * bright,
          this.mote.g * bright,
          this.mote.b * bright,
          0.05 + Math.random() * 0.06,
          Math.min(0.6, (d * (1 - f)) / speed),
          0.3,
          0,
        );
      }
    }
  }

  /** A mote's colour: white-hot, cyan or green, as in the flame. */
  private pickMote(): void {
    const r = Math.random();
    if (r < 0.3) this.mote.copy(this.core);
    else if (r < 0.7) this.mote.setRGB(0.1, 0.95, 0.9).multiply(this.tint);
    else this.mote.setRGB(0.15, 0.9, 0.3).multiply(this.tint);
  }

  private updateFields(world: World, alpha: number): void {
    if (!this.showFields) {
      if (this.fields) {
        for (const ring of this.fields.rings) ring.visible = false;
        this.fields.safe.visible = false;
      }
      return;
    }
    const fields = this.fields ?? this.makeFields();
    const wisps = world.wisps;
    const s = wisps.settings;
    for (let k = 0; k < wisps.items.length; k++) {
      const w = wisps.items[k];
      const ring = fields.rings[k];
      ring.visible = w.active;
      if (!w.active) continue;
      ring.position.set(lerp(w.px, w.x, alpha), lerp(w.py, w.y, alpha), WISP_Z);
      ring.scale.setScalar(s.radius);
      (ring.material as THREE.LineBasicMaterial).color.setRGB(0.3 + w.influence, 1, 0.8 - w.influence * 0.6);
    }
    fields.safe.visible = true;
    fields.safe.position.y = world.paddle.y + PADDLE.halfH + s.safeZone;
  }

  private makeFields(): NonNullable<WispView['fields']> {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
    }
    const circle = new THREE.BufferGeometry().setFromPoints(points);
    const rings = Array.from({ length: MAX_WISPS }, () => {
      const ring = new THREE.LineLoop(
        circle,
        new THREE.LineBasicMaterial({ color: 0x7affd8, transparent: true, opacity: 0.7, depthTest: false }),
      );
      ring.renderOrder = 20;
      ring.visible = false;
      this.scene.add(ring);
      return ring;
    });
    const line = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-30, 0, WISP_Z),
      new THREE.Vector3(30, 0, WISP_Z),
    ]);
    const safe = new THREE.Line(
      line,
      new THREE.LineBasicMaterial({ color: 0xff6a8a, transparent: true, opacity: 0.6, depthTest: false }),
    );
    safe.renderOrder = 20;
    this.scene.add(safe);
    this.fields = { rings, safe };
    return this.fields;
  }

  /** Frees the GPU resources. */
  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.material.uniforms.uMap.value as THREE.Texture).dispose();
    this.material.dispose();
    if (this.fields) {
      for (const ring of this.fields.rings) {
        this.scene.remove(ring);
        (ring.material as THREE.Material).dispose();
      }
      this.fields.rings[0]?.geometry.dispose();
      this.scene.remove(this.fields.safe);
      this.fields.safe.geometry.dispose();
      (this.fields.safe.material as THREE.Material).dispose();
      this.fields = null;
    }
  }
}
