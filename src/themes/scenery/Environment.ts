import * as THREE from 'three';
import type { LightRig } from '../../engine/render/LightRig';
import { BALL_LIGHT, STUDIO_LIGHTS } from './lighting';

/** A small emissive "studio" used to bake the reflection environment: warm left, cool right, softbox above. */
function createStudioEnvScene(): THREE.Scene {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(80, 40, 80),
    new THREE.MeshBasicMaterial({ color: 0x23272e, side: THREE.BackSide }),
  );
  room.position.y = 8;
  scene.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshBasicMaterial({ color: 0x4a4d52 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -10;
  scene.add(floor);
  const panel = (
    w: number,
    h: number,
    color: THREE.Color,
    pos: [number, number, number],
    rot: [number, number, number],
  ): void => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    m.position.set(...pos);
    m.rotation.set(...rot);
    scene.add(m);
  };
  panel(26, 18, new THREE.Color(1, 0.42, 0.12).multiplyScalar(7), [-38, 4, 4], [0, Math.PI / 2, 0]);
  panel(22, 16, new THREE.Color(0.32, 0.55, 1).multiplyScalar(4.5), [38, 4, 2], [0, -Math.PI / 2, 0]);
  panel(40, 12, new THREE.Color(1, 0.97, 0.92).multiplyScalar(5), [0, 27, 0], [Math.PI / 2, 0, 0]);
  panel(70, 26, new THREE.Color(0.55, 0.56, 0.6), [0, 4, 39], [0, Math.PI, 0]);
  panel(46, 3, new THREE.Color(1, 1, 1).multiplyScalar(6), [0, 10, 38], [0, Math.PI, 0]);
  panel(18, 10, new THREE.Color(1, 0.6, 0.3).multiplyScalar(2), [-20, 2, 36], [0, Math.PI, 0]);
  panel(18, 10, new THREE.Color(0.5, 0.65, 1).multiplyScalar(1.6), [22, 2, 36], [0, Math.PI, 0]);
  return scene;
}

/**
 * Everything around the playfield that every world shares: the lights (the studio lights and the ball's, claimed
 * from the scene's LightRig: see lighting.ts), the reflection environment the bricks, ball and paddle mirror, and
 * the world's scenery, which is its uploaded background image (a plain dark backdrop until one is set).
 */
export class Environment {
  readonly ballLight: THREE.PointLight;

  private uploadedBackground: THREE.Texture | null = null;
  private backdropAspect = 16 / 9;
  private readonly background = new THREE.Color(0x05070d);

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    rig: LightRig,
  ) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = createStudioEnvScene();
    scene.environment = pmrem.fromScene(envScene, 0.035).texture;
    scene.environmentIntensity = 0.85;
    pmrem.dispose();
    envScene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    scene.background = this.background;
    // A faint sky light under everything, cool from above and warm from below; the rest are the rig's.
    scene.add(new THREE.HemisphereLight(0xc8d4ea, 0x3a332e, 0.22));
    for (const spec of Object.values(STUDIO_LIGHTS)) rig.claim(spec);
    this.ballLight = rig.claim(BALL_LIGHT);
  }

  /** The world's uploaded background image, drawn behind everything (null for the plain dark backdrop). */
  setBackdrop(texture: THREE.Texture | null): void {
    this.uploadedBackground = texture;
    this.resizeBackdrop(this.backdropAspect);
    this.scene.background = texture ?? this.background;
  }

  /** Cover the adaptive 16:9–4:3 stage without stretching the uploaded artwork. */
  resizeBackdrop(aspect: number): void {
    this.backdropAspect = aspect;
    const texture = this.uploadedBackground;
    if (!texture) return;
    const image = texture.image as { width: number; height: number };
    const imageAspect = image.width / image.height;
    const x = Math.min(1, aspect / imageAspect);
    const y = Math.min(1, imageAspect / aspect);
    texture.repeat.set(x, y);
    texture.offset.set((1 - x) / 2, (1 - y) / 2);
  }
}
