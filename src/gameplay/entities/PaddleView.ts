import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FIELD, PADDLE } from '../config';
import { lerp } from '../../engine/core/math';
import { PowerUpKind } from '../types';
import type { HazardSystem, PaddleTint } from '../hazards/hazards';
import type { World } from '../World';
import { createSlabGeometry } from '../../engine/render/geometry';
import { createShadowTexture } from '../../engine/render/textures';
import { BAND_H, BAND_INSET, BAND_Y, PaddlePowers } from './PaddlePowers';
import { hdr } from '../../engine/render/hdr';
import { PADDLE_HALF_D, heldRoll, paddleRoll } from './paddlePose';

/** The colour a hazard holding the paddle gives its light bar (HazardSystem.paddleTint), or null. */
function paddleTint(hazards: readonly HazardSystem[]): PaddleTint | null {
  for (const hazard of hazards) if (hazard.paddleTint) return hazard.paddleTint;
  return null;
}

export class PaddleView {
  readonly group = new THREE.Group();
  /** Countdowns for the paddle's timed powers, on its front face (PaddlePowers). */
  readonly powers = new PaddlePowers(PADDLE_HALF_D + 0.035);
  private heave = 0;
  private readonly bar: THREE.Mesh;
  private readonly stretch = new THREE.Group();
  private readonly cannonL: THREE.Mesh;
  private readonly cannonR: THREE.Mesh;
  private readonly barMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private readonly accentMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private readonly topMaterial: THREE.MeshPhysicalMaterial;
  private readonly contact: THREE.Mesh;
  private readonly color = new THREE.Color();
  private readonly goal = new THREE.Color();
  // Light-bar colours. Kept modest so the bar (and its floor reflection) reads clearly without blooming.
  private readonly cBase = hdr(0xff7a1f, 2);
  /** The colour a hazard holding the paddle gives it, lit up; `tintColor` and `tintGlow`: the tint it was made from. */
  private readonly cTint = new THREE.Color();
  private tintColor = '';
  private tintGlow = 0;

  constructor(scene: THREE.Scene) {
    const halfW = PADDLE.width / 2;
    const halfH = PADDLE.halfH;

    const chrome = new THREE.MeshPhysicalMaterial({
      color: 0xeef1f5,
      metalness: 0.72,
      roughness: 0.26,
      clearcoat: 0.7,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.35,
    });
    const body = new THREE.Mesh(createSlabGeometry(halfW, halfH, PADDLE_HALF_D, 0.5, 0.16), chrome);

    this.topMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xe9f1fa,
      roughness: 0.32,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      emissive: 0xbfd4ea,
      emissiveIntensity: 0.18,
      transparent: true,
      opacity: 0.94,
      envMapIntensity: 1.2,
    });
    const top = new THREE.Mesh(
      createSlabGeometry(halfW - 0.42, 0.04, PADDLE_HALF_D - 0.36, 0.34, 0.03),
      this.topMaterial,
    );
    top.position.y = halfH + 0.02;

    // The display band across the front face: dark glass that the light bar and the power countdowns sit in.
    const band = new THREE.Mesh(
      new RoundedBoxGeometry(PADDLE.width - BAND_INSET, BAND_H, 0.06, 3, 0.03),
      new THREE.MeshPhysicalMaterial({
        color: 0x0b0e13,
        roughness: 0.18,
        metalness: 0.4,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      }),
    );
    band.position.set(0, BAND_Y, PADDLE_HALF_D);
    this.bar = new THREE.Mesh(new THREE.BoxGeometry(PADDLE.width * 0.36, 0.09, 0.05), this.barMaterial);
    this.bar.position.set(0, BAND_Y, PADDLE_HALF_D + 0.03);
    this.stretch.add(body, top, band, this.bar);

    // Small warm glints at both front corners.
    const accentGeo = new THREE.BoxGeometry(0.22, 0.06, 0.05);
    for (const s of [-1, 1]) {
      const accent = new THREE.Mesh(accentGeo, this.accentMaterial);
      accent.position.set(s * (halfW - 0.36), -0.04, PADDLE_HALF_D - 0.02);
      accent.rotation.y = s * 0.7;
      this.stretch.add(accent);
    }

    const cannonGeo = new THREE.CylinderGeometry(0.1, 0.14, 0.55, 12);
    const cannonMat = new THREE.MeshStandardMaterial({
      color: 0xd0d6de,
      roughness: 0.2,
      metalness: 1,
      emissive: 0xff2f4f,
      emissiveIntensity: 0.8,
    });
    this.cannonL = new THREE.Mesh(cannonGeo, cannonMat);
    this.cannonR = new THREE.Mesh(cannonGeo, cannonMat);
    this.cannonL.position.y = this.cannonR.position.y = halfH + 0.28;

    this.contact = new THREE.Mesh(
      new THREE.PlaneGeometry(PADDLE.width * 1.25, PADDLE_HALF_D * 3.2),
      new THREE.MeshBasicMaterial({ map: createShadowTexture(), transparent: true, depthWrite: false, opacity: 0.85 }),
    );
    this.contact.rotation.x = -Math.PI / 2;
    this.contact.position.y = FIELD.floorY - PADDLE.y + 0.01;
    this.contact.renderOrder = 1;

    this.group.add(this.stretch, this.cannonL, this.cannonR, this.contact, this.powers.group);
    this.color.copy(this.cBase);
    scene.add(this.group);
  }

  update(world: World, alpha: number, dt: number): void {
    const p = world.paddle;
    const x = lerp(p.px, p.x, alpha);
    const half = p.width / 2;
    // Hit response: a short, smooth ease-out (no hard on/off).
    const hitT = Math.min(1, Math.max(0, 1 - (world.time - p.hitTime) / 0.3));
    const hit = hitT * hitT;

    // Held, it is heaved about by the player; let go, it settles level.
    this.heave = p.held ? heldRoll(x - p.heldX) : this.heave * Math.exp(-9 * dt);
    this.group.position.set(x, p.y - hit * 0.03 + Math.abs(this.heave) * half * 0.6, 0);
    this.group.rotation.z = paddleRoll(p) + this.heave;
    this.stretch.scale.set(p.width / PADDLE.width, 1 - hit * 0.05, 1);
    this.contact.scale.x = p.width / PADDLE.width;

    const laser = world.hasEffect(PowerUpKind.Laser);
    this.cannonL.visible = this.cannonR.visible = laser;
    this.cannonL.position.x = -(half - 0.45);
    this.cannonR.position.x = half - 0.45;

    const tint = paddleTint(world.hazardSystems);
    if (tint) {
      if (tint.color !== this.tintColor || tint.glow !== this.tintGlow) {
        this.tintColor = tint.color;
        this.tintGlow = tint.glow;
        this.cTint.set(tint.color).multiplyScalar(tint.glow);
      }
      this.goal.copy(this.cTint);
    } else this.goal.copy(this.cBase);
    this.color.lerp(this.goal, 1 - Math.exp(-6 * dt));
    this.barMaterial.color.copy(this.color).multiplyScalar(1 + hit * 0.35);
    // The power countdowns take over the band while any are running; otherwise the plain light bar shows.
    this.powers.update(world, p.width, dt);
    this.bar.visible = this.powers.shownCount === 0;
    this.accentMaterial.color.copy(this.color).multiplyScalar(0.55 + hit * 0.2);
    this.topMaterial.emissiveIntensity = 0.18 + hit * 0.15;
  }
}
