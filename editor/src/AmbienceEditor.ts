import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import {
  ambienceOption,
  defaultAmbience,
  PATH_POINTS,
  ACTION_MAX,
  CALM_SECONDS,
  WARNING_MAX,
  validateAmbience,
  withAmbienceOption,
  type AmbienceSettings,
} from '../../src/gameplay/ambience/settings';
import { isAmbienceKind, AMBIENCE_KINDS, AMBIENCES } from '../../src/gameplay/ambience/ambiences';
import type { AmbienceInfo, AmbienceKind, AmbienceOption } from '../../src/gameplay/ambience/ambiences';
import { drawCycleTimeline } from './CycleTimeline';
import { defaultArea } from './defaultAreas';
import { PathTool, type EditPath, type PathGroup, type PathModel } from './PathTool';
import type { EditorScene } from './Scene';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const round = (n: number): number => Math.round(n * 100) / 100;
const [MIN_POINTS, MAX_POINTS] = PATH_POINTS;

/**
 * Edits a world's ambience (AuthoredWorld.ambience): which one it has (in the World settings dialog) and, under the
 * Ambience layer, the paths it comes from (drawn with the
 * shared path tool, PathTool, on the plane the ambience uses, so they line up with it in the scene), how often its
 * pulses come. Hazards set off by the pulses are the world's choice (see HazardChoice). Everything about a kind of ambience comes from its AmbienceInfo, so a
 * new ambience needs nothing here.
 */
export class AmbienceEditor {
  private readonly tool: PathTool;
  /** The ambience whose settings (AmbienceInfo.options) the panel's controls are built for. */
  private optionsFor: AmbienceKind | null = null;

  constructor(
    scene: EditorScene,
    private readonly getData: () => AuthoredWorld,
    private readonly commit: (ambience: AmbienceSettings | undefined, message: string) => void,
    private readonly preview: (ambience: AmbienceSettings | undefined) => void,
    private readonly status: (message: string, error?: boolean) => void,
  ) {
    const info = (): AmbienceInfo | undefined => {
      const ambience = this.getData().ambience;
      return ambience && AMBIENCES[ambience.kind];
    };
    const group: PathGroup = {
      kind: 'path',
      get noun() {
        return info()?.paths.noun ?? 'ambience line';
      },
      closed: false,
      // Pink: stands out against sandstone and snow, and no other tool uses it.
      color: '#ff6fd8',
      minPoints: MIN_POINTS,
      maxPoints: MAX_POINTS,
      get maxPaths() {
        return info()?.paths.max ?? 0;
      },
      editable: () => !!info(),
    };
    this.tool = new PathTool(scene, {
      tool: 'ambience',
      groups: [group],
      get depth() {
        return info()?.paths.depth;
      },
      layer: el('ambience-layer'),
      curve: el<HTMLInputElement>('ambience-curve'),
      read: () => ({ path: this.read() }),
      write: (model, final, message) => {
        const ambience = this.withPaths(model.path);
        if (final) this.commit(ambience, message);
        else this.preview(ambience);
      },
      revert: () => this.preview(this.getData().ambience),
      status,
      clamp: (p) => ({ x: Math.max(-24.9, Math.min(24.9, p.x)), y: Math.max(-11.9, Math.min(13.9, p.y)) }),
      changed: (model, sel) => this.panel(model, sel?.index ?? -1),
    });

    const kind = el<HTMLSelectElement>('ambience');
    for (const name of AMBIENCE_KINDS) kind.add(new Option(AMBIENCES[name].label, name));
    kind.addEventListener('change', () => this.setKind(kind.value));
    el('ambience-draw').addEventListener('click', () => this.tool.draw('path'));
    el('ambience-delete').addEventListener('click', () => this.tool.removeSelected());
    el('ambience-reset').addEventListener('click', () => this.resetPaths());
    el('ambience-more').addEventListener('click', () => el<HTMLDialogElement>('ambience-dialog').showModal());
    for (const id of ['ambience-calm-min', 'ambience-calm-max']) {
      el(id).addEventListener('change', () => this.setCycle());
      el(id).addEventListener('input', () => this.previewCycle());
    }
    const [shortest, longest] = CALM_SECONDS;
    for (const id of ['ambience-calm-min', 'ambience-calm-max'])
      Object.assign(el<HTMLInputElement>(id), { min: String(shortest), max: String(longest), step: '1' });
    for (const [name, max] of [
      ['warning', WARNING_MAX],
      ['action', ACTION_MAX],
    ] as const) {
      for (const end of ['min', 'max']) {
        const id = `ambience-${name}-${end}`;
        el(id).addEventListener('change', () => this.setCycle());
        el(id).addEventListener('input', () => this.previewCycle());
        Object.assign(el<HTMLInputElement>(id), { min: '0', max: String(max), step: '0.5' });
      }
    }
    // The cycle's timeline spans the window, so it is drawn again at the new width.
    window.addEventListener('resize', () => {
      if (!el('ambience-timeline').hidden) this.refresh();
    });
  }

  refresh(): void {
    this.tool.refresh();
  }

  private read(): EditPath[] {
    return (this.getData().ambience?.paths ?? []).map((p) => ({
      points: p.points.map((q) => ({ x: q.x, y: q.y })),
      radius: p.radius ?? 0,
    }));
  }

  /** The world's ambience with these paths, checked. */
  private withPaths(paths: EditPath[]): AmbienceSettings {
    const ambience = this.getData().ambience;
    if (!ambience) throw new Error('Choose an ambience first.');
    return validateAmbience({
      ...ambience,
      paths: paths.map((p) => ({
        points: p.points.map((q) => ({ x: round(q.x), y: round(q.y) })),
        ...(p.radius ? { radius: round(p.radius) } : {}),
      })),
    });
  }

  private ball() {
    return this.getData().playAreas?.ball ?? defaultArea('ball');
  }

  /** A new ambience keeps the paths already drawn (each ambience says how many it takes); None removes it. */
  private setKind(value: string): void {
    this.tool.stopDrawing();
    const old = this.getData().ambience;
    if (!isAmbienceKind(value)) {
      this.commit(undefined, 'This world now has no ambience.');
      return;
    }
    const next = defaultAmbience(value, this.ball(), old);
    const label = AMBIENCES[value].label;
    this.commit(
      next,
      old?.paths.length
        ? `${label}: it comes from the lines already drawn. Redraw them under Ambience if it should come from elsewhere.`
        : `${label}: it starts from its usual lines; adjust them under Ambience.`,
    );
  }

  private resetPaths(): void {
    const ambience = this.getData().ambience;
    if (!ambience) return;
    this.tool.stopDrawing();
    this.commit(
      { ...ambience, paths: AMBIENCES[ambience.kind].defaultPaths(this.ball()) },
      'Ambience lines reset to where this ambience usually comes from.',
    );
  }

  /** The cycle's times (calm, warning, action) as the panel has them. */
  private cycleInputs(): { calm: number[]; warning: number[]; action: number[] } {
    const number = (id: string): number => Number(el<HTMLInputElement>(id).value);
    const range = (name: string) => [number(`ambience-${name}-min`), number(`ambience-${name}-max`)];
    return { calm: range('calm'), warning: range('warning'), action: range('action') };
  }

  /** While a time is being typed: the timeline follows it (once it makes a valid cycle), before it is saved. */
  private previewCycle(): void {
    const ambience = this.getData().ambience;
    if (!ambience) return;
    try {
      const next = validateAmbience({ ...ambience, ...this.cycleInputs() });
      drawCycleTimeline(el('ambience-timeline'), next, this.getData());
    } catch {
      // Not a valid cycle yet (mid-typing): the timeline keeps the last one.
    }
  }

  /** The cycle's times (calm, warning, action) from the panel. */
  private setCycle(): void {
    const ambience = this.getData().ambience;
    if (!ambience) return;
    const { calm, warning, action } = this.cycleInputs();
    const shown = (r: number[]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}-${r[1]}`);
    try {
      this.commit(
        validateAmbience({ ...ambience, calm, warning, action }),
        `Cycle: calm ${shown(calm)} s, warning ${shown(warning)} s, action ${shown(action)} s.`,
      );
    } catch (error) {
      this.status(error instanceof Error ? error.message : String(error), true);
      this.refresh();
    }
  }

  private panel(model: PathModel, selected: number): void {
    this.worldFields();
    const active = document.body.dataset.tool === 'ambience';
    el('ambience-tools').hidden = !active;
    el('ambience-timeline').hidden = true;
    if (!active) return;
    const ambience = this.getData().ambience;
    const info = ambience && AMBIENCES[ambience.kind];
    el('ambience-title').textContent = info ? info.label : 'Ambience';
    el('ambience-none').hidden = !!info;
    el('ambience-settings').hidden = !info;
    // The rest of its settings (colour, thickness) live in the Settings dialog, for an ambience that has any.
    const more = !!info?.options?.length;
    el('ambience-footer').hidden = !more;
    if (!more) el<HTMLDialogElement>('ambience-dialog').close();
    if (info) el('ambience-dialog-title').textContent = `${this.getData().world.name} · ${info.label}`;
    if (!ambience || !info) {
      this.optionsFor = null;
      return;
    }
    const paths = model.path ?? [];
    const noun = info.paths.noun;
    const plural = (n: number) => `${n} ${noun}${n === 1 ? '' : 's'}`;
    el('ambience-paths-title').textContent = `${noun[0].toUpperCase()}${noun.slice(1)}s`;
    // How to draw them: on hover, like the cycle's explanations.
    el('ambience-paths-title').title = info.paths.hint;
    el<HTMLButtonElement>('ambience-draw').disabled = paths.length >= info.paths.max;
    el<HTMLButtonElement>('ambience-delete').disabled = selected < 0;
    el('ambience-summary').textContent =
      paths.length < info.paths.min
        ? `No ${noun} yet: draw one to play.`
        : `${plural(paths.length)} · ${selected >= 0 ? `${noun} ${selected + 1} selected` : 'nothing selected'}.`;
    for (const name of ['calm', 'warning', 'action'] as const) {
      el<HTMLInputElement>(`ambience-${name}-min`).value = String(ambience[name][0]);
      el<HTMLInputElement>(`ambience-${name}-max`).value = String(ambience[name][1]);
    }
    el('ambience-timeline').hidden = false;
    drawCycleTimeline(el('ambience-timeline'), ambience, this.getData());
    this.options(ambience, info);
  }

  /**
   * A control for each of the ambience's own settings (its colour, how thick it is): built when the ambience changes,
   * and showing the world's values. Dragging previews in the scene; letting go saves, with undo.
   */
  private options(ambience: AmbienceSettings, info: AmbienceInfo): void {
    const box = el('ambience-options');
    if (this.optionsFor !== ambience.kind) {
      this.optionsFor = ambience.kind;
      box.replaceChildren(...(info.options ?? []).map((option) => this.optionControl(option)));
    }
    for (const option of info.options ?? []) {
      const input = box.querySelector<HTMLInputElement>(`[data-option="${option.key}"]`);
      if (!input || document.activeElement === input) continue;
      const value = ambienceOption(ambience, option.key);
      input.value = String(value);
      this.showValue(option, value);
    }
  }

  private optionControl(option: AmbienceOption): HTMLLabelElement {
    const label = document.createElement('label');
    label.className = 'setting';
    const name = document.createElement('span');
    const value = document.createElement('small');
    value.dataset.optionValue = option.key;
    name.append(option.label, value);
    const input = document.createElement('input');
    input.dataset.option = option.key;
    input.type = option.type;
    input.setAttribute('aria-label', option.label);
    if (option.type === 'range')
      Object.assign(input, { min: String(option.min), max: String(option.max), step: String(option.step) });
    label.append(name, input);
    const read = (): string | number => (option.type === 'range' ? Number(input.value) : input.value);
    const withValue = (): AmbienceSettings | undefined => {
      const ambience = this.getData().ambience;
      return ambience && validateAmbience(withAmbienceOption(ambience, option.key, read()));
    };
    input.addEventListener('input', () => {
      this.showValue(option, read());
      const next = withValue();
      if (!next) return;
      this.preview(next);
      // A setting pushed along with this one (a maximum dragged up by its minimum) moves with it.
      for (const other of AMBIENCES[next.kind].options ?? []) {
        if (other.key === option.key) continue;
        const otherInput = el('ambience-options').querySelector<HTMLInputElement>(`[data-option="${other.key}"]`);
        const value = ambienceOption(next, other.key);
        if (otherInput && otherInput.value !== String(value)) {
          otherInput.value = String(value);
          this.showValue(other, value);
        }
      }
    });
    input.addEventListener('change', () => {
      try {
        const next = withValue();
        if (next) this.commit(next, `${option.label}: ${this.describe(option, read())}.`);
      } catch (error) {
        this.status(error instanceof Error ? error.message : String(error), true);
        this.refresh();
      }
    });
    return label;
  }

  private showValue(option: AmbienceOption, value: string | number): void {
    const shown = el('ambience-options').querySelector<HTMLElement>(`[data-option-value="${option.key}"]`);
    if (shown) shown.textContent = option.type === 'range' ? this.describe(option, value) : '';
  }

  private describe(option: AmbienceOption, value: string | number): string {
    if (option.type === 'color') return String(value);
    return option.percent ? `${Math.round(Number(value) * 100)}%` : `${value}${option.unit ? ` ${option.unit}` : ''}`;
  }

  /** The World settings dialog's ambience choice. */
  private worldFields(): void {
    el<HTMLSelectElement>('ambience').value = this.getData().ambience?.kind ?? '';
  }
}
