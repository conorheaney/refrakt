import * as THREE from 'three';
import { STAGE_ASPECT } from '../engine/Stage';

const FOV = 30;
const DISTANCE = 44;
const PITCH = (14 * Math.PI) / 180;
const LOOK_Y = 1.2;

/**
 * Gameplay camera pose: slightly above the arena looking down. Tuned so the
 * playfield runs from just under the HUD (FIELD.top at ~10% of the frame
 * height) to the floor (~93%), leaving only a thin strip of reflective floor.
 * FOV is vertical, so taller stage aspects keep this vertical framing.
 */
export const CAMERA_HOME = {
  y: LOOK_Y + Math.sin(PITCH) * DISTANCE,
  z: Math.cos(PITCH) * DISTANCE,
  lookY: LOOK_Y,
  /** Vertical field of view, degrees. */
  fov: FOV,
} as const;

/**
 * The scene camera: held at the gameplay pose everywhere, the menu's attract demo included. Each world's
 * background is drawn fixed to the screen and lined up with its ball area as seen from this pose, so any
 * other pose (the menu used to drift) puts the ball's bounces visibly off the painted walls. Its only motion
 * is a small, slow trauma-based sway. A second camera, fixed at the same pose, is used for pointer picking
 * so aiming is stable whatever the sway is doing.
 */
export class CameraRig {
  /** The camera the scene is drawn with. */
  readonly camera = new THREE.PerspectiveCamera(FOV, STAGE_ASPECT, 0.5, 400);
  shakeScale = 1;

  private readonly aimCamera = new THREE.PerspectiveCamera(FOV, STAGE_ASPECT, 0.5, 400);
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly ndc = new THREE.Vector2();
  private readonly hitPoint = new THREE.Vector3();
  private trauma = 0;
  private clock = 0;

  /** Vertical field of view in degrees. */
  readonly fov = FOV;

  constructor() {
    this.placeAimCamera();
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.aimCamera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.aimCamera.updateProjectionMatrix();
  }

  /**
   * The aim camera is pinned to the gameplay home pose. Pointer -> field mapping
   * therefore never depends on where the paddle, the ball or the camera sway
   * happen to be (it used to follow all of them, so a still
   * mouse could drift the paddle and the paddle's own motion fed back into its
   * target).
   */
  private placeAimCamera(): void {
    this.aimCamera.position.set(0, CAMERA_HOME.y, CAMERA_HOME.z);
    this.aimCamera.lookAt(0, CAMERA_HOME.lookY, 0);
    this.aimCamera.updateMatrixWorld();
  }

  /** Keeps the shake at least at `level` (0-0.6) for as long as it is called each frame (a rumble). */
  holdTrauma(level: number): void {
    this.trauma = Math.min(0.6, Math.max(this.trauma, level));
  }

  /** Adds screen-shake energy in [0, 1]; shake amplitude is trauma squared. */
  addTrauma(amount: number): void {
    this.trauma = Math.min(0.6, this.trauma + amount);
  }

  update(dt: number): void {
    this.clock += dt;
    // No parallax following the paddle or ball, so the scene never sways under the player, the paddle stays
    // exactly under the pointer and the ball's bounces stay on the background's painted walls.
    const cam = this.camera;
    cam.position.set(0, CAMERA_HOME.y, CAMERA_HOME.z);
    cam.lookAt(0, CAMERA_HOME.lookY, 0);
    // Low-amplitude, low-frequency sway (a few Hz) rather than a high-frequency rattle; no roll, no zoom.
    const shake = this.trauma * this.trauma * this.shakeScale;
    if (shake > 0.0001) {
      const t = this.clock;
      cam.position.x += shake * 0.18 * (Math.sin(t * 17.3) + Math.sin(t * 23.1) * 0.4);
      cam.position.y += shake * 0.18 * (Math.sin(t * 19.7 + 1.3) + Math.sin(t * 29.9) * 0.4);
    }
    this.trauma = Math.max(0, this.trauma - dt * 2.4);
    // project() reads the world matrix, which otherwise only catches up at the next render.
    cam.updateMatrixWorld();
  }

  /** Maps a pointer position (NDC) to a playfield X coordinate on the z = 0 plane. */
  pointerToFieldX(ndcX: number, ndcY: number): number | null {
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, this.aimCamera);
    const hit = this.raycaster.ray.intersectPlane(this.plane, this.hitPoint);
    return hit ? hit.x : null;
  }

  /** Projects a playfield point to NDC (x, y in [-1, 1]). */
  project(x: number, y: number, out: THREE.Vector3, z = 0): THREE.Vector3 {
    return out.set(x, y, z).project(this.camera);
  }
}
