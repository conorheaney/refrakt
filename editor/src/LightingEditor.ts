import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import type { SettingValue } from '../../src/engine/core/settings';
import type { Point } from '../../src/gameplay/arena/playAreas';
import {
  MAX_WORLD_LIGHTS,
  newPlacedLight,
  PLACED_LIGHT_FIELDS,
  STUDIO_FIELDS,
  studioSetting,
  validateLighting,
  WORLD_LIGHT_BOUNDS,
  WORLD_LIGHT_Z,
  type PlacedLight,
  type WorldLighting,
} from '../../src/content/worldLighting';
import { svg } from './PathTool';
import type { EditorScene } from './Scene';
import { settingControl, type SettingControl } from './settingControls';

const el = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const round = (n: number): number => Math.round(n * 100) / 100;
/** Arrow-key nudge (world units; Shift: ten times). */
const NUDGE = 0.1;

/**
 * The Lighting mode: the world's own lighting (content/worldLighting.ts). Its placed lights show in the scene
 * as handles (a dot in the light's colour inside a dashed ring as far as it reaches): Add light puts one in the
 * middle, drag one to move it, click one to choose it and change its look below, Delete removes it. Under them, the
 * five studio lights every world shares, which set its mood. Every change shows in the scene as it is made and is
 * one undo step when it is let go.
 */
export class LightingEditor {
  private selected = -1;
  /** The lighting being changed (shown in the scene, not yet saved); null when nothing is in progress. */
  private working: WorldLighting | undefined | null = null;
  private drag: { index: number; from: Point; start: Point; moved: boolean } | null = null;
  private readonly root = document.getElementById('areas') as unknown as SVGSVGElement;
  private readonly layer = document.getElementById('light-layer')!;
  private readonly studio: SettingControl[];
  private readonly look: SettingControl[];

  constructor(
    private readonly scene: EditorScene,
    private readonly getData: () => AuthoredWorld,
    private readonly commit: (lighting: WorldLighting | undefined, message: string) => void,
    private readonly preview: (lighting: WorldLighting | undefined) => void,
    private readonly status: (message: string, error?: boolean) => void,
  ) {
    this.studio = STUDIO_FIELDS.map((field) =>
      settingControl(field, {
        onInput: (value) => this.change(this.withStudio(field.key, value), false),
        onChange: (value) => this.change(this.withStudio(field.key, value), true, `${field.label}: changed.`),
      }),
    );
    el('studio-settings').replaceChildren(...this.studio.map((control) => control.row));
    this.look = PLACED_LIGHT_FIELDS.map((field) =>
      settingControl(field, {
        onInput: (value) => this.change(this.withLook(field.key, value), false),
        onChange: (value) => this.change(this.withLook(field.key, value), true, `Light ${this.selected + 1}: changed.`),
      }),
    );
    el('light-settings').replaceChildren(...this.look.map((control) => control.row));
    el('light-add').addEventListener('click', () => this.add());
    el('light-delete').addEventListener('click', () => this.remove());
    el('studio-reset').addEventListener('click', () => {
      const lights = this.lighting()?.lights;
      this.change(lights ? { lights } : undefined, true, 'Studio lights back to standard.');
    });
    this.root.addEventListener('pointerdown', (event) => this.down(event));
    this.root.addEventListener('pointermove', (event) => this.move(event));
    this.root.addEventListener('pointerup', () => this.up());
    this.root.addEventListener('pointercancel', () => this.cancel());
    window.addEventListener('keydown', (event) => this.key(event));
  }

  private get active(): boolean {
    return document.body.dataset.tool === 'lighting';
  }

  /** The world's lighting, or the change in progress. */
  private lighting(): WorldLighting | undefined {
    return this.working === null ? this.getData().lighting : this.working;
  }

  private lights(): PlacedLight[] {
    return [...(this.lighting()?.lights ?? [])];
  }

  private with(studio: WorldLighting['studio'], lights: readonly PlacedLight[]): WorldLighting | undefined {
    return validateLighting({ ...(studio ? { studio } : {}), ...(lights.length ? { lights } : {}) });
  }

  private withStudio(key: string, value: SettingValue): WorldLighting | undefined {
    const lighting = this.lighting();
    return this.with({ ...lighting?.studio, [key]: value as string | number }, lighting?.lights ?? []);
  }

  private withLook(key: string, value: SettingValue): WorldLighting | undefined {
    const lights = this.lights();
    const light = lights[this.selected];
    if (!light) return this.lighting();
    lights[this.selected] = { ...light, [key]: value };
    return this.with(this.lighting()?.studio, lights);
  }

  /** Shows `lighting` in the scene, and (final) saves it as one undo step with `message`. */
  private change(lighting: WorldLighting | undefined, final: boolean, message = ''): void {
    try {
      if (final) {
        this.working = null;
        this.commit(lighting, message);
      } else {
        this.working = lighting;
        this.preview(lighting);
        this.draw();
      }
    } catch (error) {
      this.working = null;
      this.status(error instanceof Error ? error.message : String(error), true);
      this.refresh();
    }
  }

  private add(): void {
    const lights = this.lights();
    if (lights.length >= MAX_WORLD_LIGHTS) {
      this.status(`A world has at most ${MAX_WORLD_LIGHTS} lights: delete one to add another.`, true);
      return;
    }
    // In the middle of the scene and to its right, where the panel never covers them, apart so each is easy to find.
    const spot = [
      [0, 4],
      [8, 4],
      [4, -2],
    ][lights.length] ?? [0, 4];
    lights.push(newPlacedLight(spot[0], spot[1]));
    this.selected = lights.length - 1;
    this.change(
      this.with(this.lighting()?.studio, lights),
      true,
      `Light ${lights.length} added. Drag it where you want it; its look is in the panel.`,
    );
  }

  private remove(): void {
    const lights = this.lights();
    if (!lights[this.selected]) {
      this.status('Click a light in the scene to choose it first.', true);
      return;
    }
    lights.splice(this.selected, 1);
    const removed = this.selected + 1;
    this.selected = -1;
    this.change(this.with(this.lighting()?.studio, lights), true, `Light ${removed} deleted.`);
  }

  // ---------------------------------------------------------------- the scene

  private local(event: MouseEvent): Point {
    const rect = this.root.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private clamp(p: Point): Point {
    const b = WORLD_LIGHT_BOUNDS;
    return { x: round(Math.max(-b.x, Math.min(b.x, p.x))), y: round(Math.max(b.yMin, Math.min(b.yMax, p.y))) };
  }

  private down(event: PointerEvent): void {
    if (!this.active || event.button !== 0) return;
    const handle = (event.target as Element).closest<SVGElement>('[data-light]');
    if (!handle) {
      this.selected = -1;
      this.refresh();
      return;
    }
    const index = Number(handle.dataset.light);
    const light = this.lights()[index];
    this.selected = index;
    this.drag = {
      index,
      from: this.scene.unproject(this.local(event), WORLD_LIGHT_Z),
      start: { x: light.x, y: light.y },
      moved: false,
    };
    this.root.setPointerCapture(event.pointerId);
    this.refresh();
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || !this.active) return;
    const at = this.scene.unproject(this.local(event), WORLD_LIGHT_Z);
    const p = this.clamp({ x: drag.start.x + at.x - drag.from.x, y: drag.start.y + at.y - drag.from.y });
    drag.moved = true;
    const lights = this.lights();
    lights[drag.index] = { ...lights[drag.index], ...p };
    this.change(this.with(this.lighting()?.studio, lights), false);
  }

  private up(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag?.moved) this.change(this.working ?? undefined, true, `Light ${drag.index + 1} moved.`);
  }

  private cancel(): void {
    if (!this.drag) return;
    this.drag = null;
    this.working = null;
    this.preview(this.getData().lighting);
    this.refresh();
  }

  private key(event: KeyboardEvent): void {
    if (!this.active || this.selected < 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, select, textarea, dialog')) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.remove();
      return;
    }
    const step = event.shiftKey ? NUDGE * 10 : NUDGE;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (!dir) return;
    event.preventDefault();
    const lights = this.lights();
    const light = lights[this.selected];
    lights[this.selected] = { ...light, ...this.clamp({ x: light.x + dir[0] * step, y: light.y + dir[1] * step }) };
    this.change(this.with(this.lighting()?.studio, lights), true, `Light ${this.selected + 1} moved.`);
  }

  // ---------------------------------------------------------------- showing it

  refresh(): void {
    const active = this.active;
    el('lighting-tools').hidden = !active;
    this.layer.replaceChildren();
    if (!active) return;
    const lighting = this.lighting();
    const lights = lighting?.lights ?? [];
    if (this.selected >= lights.length) this.selected = -1;
    for (const control of this.studio) control.set(studioSetting(lighting, control.field.key));
    const light = lights[this.selected];
    el('light-settings').hidden = !light;
    if (light) for (const control of this.look) control.set(light[control.field.key as keyof PlacedLight]);
    el('lighting-summary').textContent = lights.length
      ? `${lights.length} of ${MAX_WORLD_LIGHTS} lights${light ? ` · light ${this.selected + 1} chosen` : ' · click one to change it'}.`
      : `No lights placed (up to ${MAX_WORLD_LIGHTS}). They light the bricks, ball and paddle near them.`;
    (el('light-add') as HTMLButtonElement).disabled = lights.length >= MAX_WORLD_LIGHTS;
    (el('light-delete') as HTMLButtonElement).disabled = !light;
    this.draw();
  }

  /** The lights' handles: each a dot in its colour, ringed as far as it reaches. */
  private draw(): void {
    this.layer.replaceChildren();
    if (!this.active) return;
    this.lights().forEach((light, i) => {
      const at = this.scene.project(light, WORLD_LIGHT_Z);
      const edge = this.scene.project({ x: light.x + light.reach, y: light.y }, WORLD_LIGHT_Z);
      const reach = Math.hypot(edge.x - at.x, edge.y - at.y);
      const chosen = i === this.selected;
      const group = svg('g', { class: `light-handle${chosen ? ' chosen' : ''}`, 'data-light': String(i) });
      group.append(
        svg('circle', {
          class: 'light-reach',
          cx: String(at.x),
          cy: String(at.y),
          r: String(reach),
          stroke: light.color,
        }),
        svg('circle', { class: 'light-dot', cx: String(at.x), cy: String(at.y), r: '13', fill: light.color }),
        svg('text', { class: 'light-label', x: String(at.x), y: String(at.y + 5) }),
      );
      group.lastElementChild!.textContent = String(i + 1);
      this.layer.append(group);
    });
  }
}
