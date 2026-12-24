import * as THREE from 'three';
import type { LightRig } from '../../engine/render/LightRig';
import { BALL_LIGHT, STUDIO_LIGHTS } from '../../gameplay/lighting';
import { studioSetting, WORLD_LIGHT_Z, type StudioLightId, type WorldLighting } from '../../content/worldLighting';

/** A placed light that flickers: its steady brightness and where in its flicker it is. */
interface Flame {
  readonly light: THREE.PointLight;
  readonly brightness: number;
  readonly phase: number;
}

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
 * Everything around the playfield: the lights (the studio lights and the ball's, claimed from the scene's LightRig:
 * see gameplay/lighting.ts, and the world's own lighting: setLighting), the reflection environment the bricks, ball and
 * paddle mirror, and the world's scenery, which is its uploaded background image (a plain dark backdrop until one
 * is set).
 */
export class Environment {
  readonly ballLight: THREE.PointLight;

  private uploadedBackground: THREE.Texture | null = null;
  private backdropAspect = 16 / 9;
  /**
   * How the backdrop's painting is cropped to cover the stage (as its texture's repeat and offset), and its shape:
   * shared, so what is drawn over the painting (BackdropAccentsView) stays on it.
   */
  readonly backdropFit = { repeat: new THREE.Vector2(1, 1), offset: new THREE.Vector2(0, 0), imageAspect: 16 / 9 };
  private readonly background = new THREE.Color(0x05070d);
  private readonly studio = new Map<StudioLightId, THREE.PointLight | THREE.DirectionalLight>();
  /** The world's placed lights, holding rig slots while it is the level's world. */
  private placed: THREE.PointLight[] = [];
  private flames: Flame[] = [];
  private time = 0;
  /** The baked reflection environment's target (bakeReflections). */
  private reflections: THREE.WebGLRenderTarget | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly rig: LightRig,
  ) {
    this.bakeReflections();
    scene.environmentIntensity = 0.85;
    scene.background = this.background;
    // A faint sky light under everything, cool from above and warm from below; the rest are the rig's.
    scene.add(new THREE.HemisphereLight(0xc8d4ea, 0x3a332e, 0.22));
    for (const [id, spec] of Object.entries(STUDIO_LIGHTS) as [StudioLightId, (typeof STUDIO_LIGHTS)[StudioLightId]][])
      this.studio.set(id, rig.claim(spec));
    this.ballLight = rig.claim(BALL_LIGHT);
  }

  /**
   * Renders the studio the bricks, ball and paddle reflect into the scene's environment map. It exists only on the
   * GPU, so a lost WebGL context takes it away: bake it again once the context is restored.
   */
  bakeReflections(): void {
    this.reflections?.dispose();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = createStudioEnvScene();
    this.reflections = pmrem.fromScene(envScene, 0.035);
    this.scene.environment = this.reflections.texture;
    pmrem.dispose();
    envScene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }

  /**
   * The world's own lighting (undefined: standard): its studio lights' colours and brightness, and its placed lights,
   * which claim rig slots (given back when the next world has fewer). Called as each level loads.
   */
  setLighting(lighting: WorldLighting | undefined): void {
    for (const [id, light] of this.studio) {
      light.color.set(studioSetting(lighting, `${id}Color`) as string);
      light.intensity = STUDIO_LIGHTS[id].intensity * (studioSetting(lighting, `${id}Brightness`) as number);
    }
    const wanted = lighting?.lights ?? [];
    while (this.placed.length > wanted.length) this.rig.release(this.placed.pop()!);
    this.flames = [];
    wanted.forEach((spec, i) => {
      const settings = {
        kind: 'point',
        color: spec.color,
        intensity: spec.brightness,
        position: [spec.x, spec.y, WORLD_LIGHT_Z],
        distance: spec.reach,
        decay: 2,
      } as const;
      let light = this.placed[i];
      if (light) {
        light.color.set(spec.color);
        light.intensity = spec.brightness;
        light.position.set(spec.x, spec.y, WORLD_LIGHT_Z);
        light.distance = spec.reach;
      } else this.placed.push((light = this.rig.claim(settings)));
      if (spec.flicker) this.flames.push({ light, brightness: spec.brightness, phase: i * 2.4 });
    });
  }

  /** Each frame: flickers the placed lights that flicker. */
  update(dt: number): void {
    if (!this.flames.length) return;
    this.time += dt;
    const t = this.time;
    for (const { light, brightness, phase } of this.flames) {
      // Three unrelated wobbles: a slow sway, a quicker flutter and a fast crackle, never below about two thirds.
      const wobble =
        0.5 * Math.sin(t * 2.3 + phase) +
        0.3 * Math.sin(t * 7.9 + phase * 1.7) +
        0.2 * Math.sin(t * 17.3 + phase * 3.1);
      light.intensity = brightness * (0.85 + 0.15 * wobble);
    }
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
    this.backdropFit.repeat.copy(texture.repeat);
    this.backdropFit.offset.copy(texture.offset);
    this.backdropFit.imageAspect = imageAspect;
  }
}
