import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import {
  CUEABLE_HAZARDS,
  hazardOf,
  isWorldHazard,
  WORLD_HAZARDS,
  type HazardCue,
  type HazardCues,
  type HazardDef,
  type WorldHazard,
} from '../../src/gameplay/hazards/hazards';
import {
  WISP_DEFAULTS,
  WISP_FIELDS,
  WISP_QUALITIES,
  type WispSettings,
} from '../../src/gameplay/hazards/wisps/wispInfo';
import type { Mode } from './AreaEditor';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** How each hazard is named in the editor, and the layer it is placed with (none: it is placed nowhere). */
const HAZARDS: Record<WorldHazard, { label: string; layer?: Mode; layerName?: string }> = {
  snakes: { label: 'Wall snakes', layer: 'snakes', layerName: 'Snakes' },
  icicles: { label: 'Icicles', layer: 'icicles', layerName: 'Icicles' },
  scarabs: { label: 'Scarabs', layer: 'scarabs', layerName: 'Scarab nests' },
  wisps: { label: "Will-o'-the-wisps" },
};

/** The wisps' settings as the Hazard dialog groups them (every one in WISP_DEFAULTS; any left out go under Other). */
const WISP_GROUPS: readonly { id: string; label: string; keys: readonly (keyof WispSettings)[] }[] = [
  { id: 'waves', label: 'Waves', keys: ['countMin', 'countMax', 'everyMin', 'everyMax', 'life', 'cooldown', 'ramp'] },
  {
    id: 'pull',
    label: 'Movement & pull',
    keys: ['speed', 'turbulence', 'depth', 'radius', 'strength', 'maxDeflection', 'safeZone'],
  },
  { id: 'look', label: 'Appearance', keys: ['size', 'glow', 'coreColor', 'flameColor', 'quality'] },
  { id: 'sound', label: 'Sound', keys: ['volume'] },
];

/** Names for the wisp settings that are not numbers (the numbers are named in WISP_FIELDS). */
const WISP_LABELS: Partial<Record<keyof WispSettings, string>> = {
  coreColor: 'Core colour',
  flameColor: 'Flame colour',
  quality: 'Visual quality',
};

/** A world's hazard settings: which hazard it has, where they are placed and what sets them off. */
export interface HazardParts {
  readonly hazard?: WorldHazard;
  readonly hazards?: HazardDef[];
  readonly hazardCues?: HazardCues;
}

/**
 * The world's hazard: which one it has (AuthoredWorld.hazard, chosen in World settings; only its layer is offered,
 * where they are placed) and, in the Hazard dialog beside Ambience, its own settings: for one that can be set off
 * by a cue, whether it comes on its own timer or with each ambience pulse (AuthoredWorld.hazardCues), and the
 * wisps' settings. Changing the hazard removes any of the old one placed.
 */
export class HazardChoice {
  constructor(
    private readonly getData: () => AuthoredWorld,
    private readonly commit: (parts: HazardParts, message: string) => void,
    private readonly showLayer: (mode: Mode | undefined) => void,
  ) {
    const select = el<HTMLSelectElement>('hazard');
    for (const hazard of WORLD_HAZARDS) select.add(new Option(HAZARDS[hazard].label, hazard));
    select.addEventListener('change', () => this.setHazard(select.value));
    el('hazard-cue').addEventListener('change', () => this.setCue(el<HTMLSelectElement>('hazard-cue').value));
    el('hazard-button').addEventListener('click', () => el<HTMLDialogElement>('hazard-dialog').showModal());
    // A hazard placed on a layer: the dialog closes onto that layer.
    el('hazard-place').addEventListener('click', () => {
      const layer = this.getData().hazard && HAZARDS[this.getData().hazard as WorldHazard].layer;
      el<HTMLDialogElement>('hazard-dialog').close();
      if (layer) el(`mode-${layer}`).click();
    });
    this.addTab('general', 'General');
    this.buildWispSettings();
    this.showGroup('general');
  }

  /** The group of settings the dialog shows. */
  private group = 'general';

  /** Wisps are placed nowhere; their settings (gameplay/hazards/wisps/wispInfo.ts) are edited here instead. */
  private buildWispSettings(): void {
    const fields = new Map(WISP_FIELDS.map((field) => [field.key as keyof WispSettings, field]));
    const grouped = new Set<keyof WispSettings>(WISP_GROUPS.flatMap((group) => group.keys));
    // A setting added to wispInfo.ts but not to a group here still shows, under Other.
    const others = (Object.keys(WISP_DEFAULTS) as (keyof WispSettings)[]).filter((key) => !grouped.has(key));
    const groups = others.length ? [...WISP_GROUPS, { id: 'other', label: 'Other', keys: others }] : WISP_GROUPS;
    for (const group of groups) {
      const section = this.addGroup(`wisps-${group.id}`, group.label, 'wisps');
      for (const key of group.keys) {
        const field = fields.get(key);
        let input: HTMLInputElement | HTMLSelectElement;
        let range = '';
        if (field) {
          input = document.createElement('input');
          input.type = 'number';
          input.min = String(field.min);
          input.max = String(field.max);
          input.step = String(field.step);
          range = `${field.min}–${field.max}`;
        } else if (key === 'quality') {
          input = document.createElement('select');
          for (const q of WISP_QUALITIES) input.add(new Option(q[0].toUpperCase() + q.slice(1), q));
        } else {
          input = document.createElement('input');
          input.type = 'color';
        }
        input.dataset.key = key;
        input.addEventListener('change', () => {
          const value =
            input instanceof HTMLInputElement && input.type === 'number' ? Number(input.value) : input.value;
          this.setWisp(key, value);
        });
        const row = document.createElement('label');
        row.className = 'setting';
        const name = document.createElement('span');
        name.textContent = field?.label ?? WISP_LABELS[key] ?? key;
        if (range) {
          const limits = document.createElement('small');
          limits.textContent = range;
          name.append(limits);
        }
        row.append(name, input);
        section.append(row);
      }
    }
  }

  /** Adds a group of settings to the dialog's pane, with its tab in the group list; `hazard`: shown only for it. */
  private addGroup(id: string, label: string, hazard?: WorldHazard): HTMLElement {
    const section = document.createElement('section');
    section.id = `hazard-group-${id}`;
    section.className = 'settings-group';
    section.setAttribute('role', 'tabpanel');
    if (hazard) section.dataset.hazard = hazard;
    const heading = document.createElement('h3');
    heading.textContent = label;
    section.append(heading);
    el('hazard-pane').append(section);
    this.addTab(id, label, hazard);
    return section;
  }

  private addTab(id: string, label: string, hazard?: WorldHazard): void {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.dataset.group = id;
    if (hazard) tab.dataset.hazard = hazard;
    tab.textContent = label;
    tab.addEventListener('click', () => this.showGroup(id));
    el('hazard-groups').append(tab);
  }

  /** Shows one group's settings in the pane (the first offered, if that one is not). */
  private showGroup(id: string): void {
    const tabs = [...el('hazard-groups').querySelectorAll<HTMLButtonElement>('[role=tab]')];
    const shown = tabs.find((tab) => tab.dataset.group === id && !tab.hidden) ?? tabs.find((tab) => !tab.hidden);
    this.group = shown?.dataset.group ?? 'general';
    for (const tab of tabs) tab.setAttribute('aria-selected', String(tab === shown));
    for (const section of el('hazard-pane').querySelectorAll<HTMLElement>('.settings-group'))
      section.hidden = section.id !== `hazard-group-${this.group}`;
    el('hazard-pane').scrollTop = 0;
  }

  /** The world's wisp settings entry (there is one while its hazard is wisps). */
  private wispDef(): Record<string, unknown> {
    return ((this.getData().hazards ?? []).find((h) => h.kind === 'wisps') ?? { kind: 'wisps' }) as Record<
      string,
      unknown
    >;
  }

  private setWisp(key: keyof WispSettings, value: unknown): void {
    const data = this.getData();
    const def: Record<string, unknown> = { ...this.wispDef() };
    // Only settings that differ from the defaults are saved, so later tuning of the defaults reaches the world.
    if (value === WISP_DEFAULTS[key] || (typeof value === 'number' && !Number.isFinite(value))) delete def[key];
    else def[key] = value;
    this.commit(
      { hazard: 'wisps', hazards: [def as unknown as HazardDef], hazardCues: data.hazardCues },
      `Wisp setting changed: ${key}.`,
    );
  }

  /** Shows the world's hazard in the dialog, and offers only its layer. */
  refresh(): void {
    const data = this.getData();
    const hazard = data.hazard;
    el<HTMLSelectElement>('hazard').value = hazard ?? '';
    const cueable = !!hazard && (CUEABLE_HAZARDS as readonly string[]).includes(hazard);
    el('hazard-cue-field').hidden = !cueable;
    const cue = cueable ? data.hazardCues?.[hazard as keyof HazardCues] : undefined;
    el<HTMLSelectElement>('hazard-cue').value = cue ?? '';
    const placed = (data.hazards ?? []).length;
    const layerName = hazard && HAZARDS[hazard].layerName;
    el('hazard-hint').textContent = !hazard
      ? ''
      : cue === 'pulse' && !data.ambience
        ? 'This world has no ambience, so there are no pulses: they keep their own timer until it has some.'
        : !layerName
          ? 'They come out anywhere in the ball area (never near the paddle). Settings left as they are follow the game defaults.'
          : placed
            ? ''
            : `None placed yet: place them under the ${layerName} layer.`;
    for (const name of WORLD_HAZARDS) {
      const layer = HAZARDS[name].layer;
      if (layer) el(`mode-${layer}`).hidden = name !== hazard;
    }
    this.showLayer(hazard ? HAZARDS[hazard].layer : undefined);
    const button = el<HTMLButtonElement>('hazard-button');
    button.disabled = !hazard;
    button.title = hazard
      ? `${HAZARDS[hazard].label}: their settings`
      : 'This world has no hazard: choose one in World settings (⋯)';
    el('hazard-dialog-title').textContent = hazard ? HAZARDS[hazard].label : 'Hazard';
    if (!hazard) el<HTMLDialogElement>('hazard-dialog').close();
    const place = el('hazard-place');
    place.hidden = !layerName;
    place.textContent = layerName ? `Place them on the ${layerName} layer` : '';
    for (const tab of el('hazard-groups').querySelectorAll<HTMLElement>('[data-hazard]'))
      tab.hidden = tab.dataset.hazard !== hazard;
    this.showGroup(this.group);
    if (hazard === 'wisps') {
      const settings = { ...WISP_DEFAULTS, ...this.wispDef() } as unknown as Record<string, unknown>;
      for (const input of el('hazard-pane').querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]'))
        input.value = String(settings[input.dataset.key as string]);
    }
  }

  private setHazard(value: string): void {
    const data = this.getData();
    const next = isWorldHazard(value) ? value : undefined;
    if (next === data.hazard) return;
    // Wisp settings are not placed, so dropping them needs no asking.
    const old = (data.hazards ?? []).filter((def) => hazardOf(def) !== next && def.kind !== 'wisps');
    if (
      old.length &&
      !confirm(
        `Remove the ${old.length} ${data.hazard ? HAZARDS[data.hazard].label.toLowerCase() : 'hazards'} placed in this world?`,
      )
    ) {
      this.refresh();
      return;
    }
    const layerName = next && HAZARDS[next].layerName;
    this.commit(
      { hazard: next, hazards: next === 'wisps' ? [{ kind: 'wisps' }] : undefined, hazardCues: undefined },
      !next
        ? 'This world now has no hazard.'
        : layerName
          ? `This world now has ${HAZARDS[next].label.toLowerCase()}: place them under the ${layerName} layer.`
          : `This world now has ${HAZARDS[next].label.toLowerCase()}: tune them under the Hazard button.`,
    );
  }

  private setCue(value: string): void {
    const hazard = this.getData().hazard;
    if (!hazard) return;
    const cue: HazardCue | undefined = value === 'pulse' ? 'pulse' : undefined;
    const label = HAZARDS[hazard].label;
    this.commit(
      { hazard, hazards: this.getData().hazards, hazardCues: cue ? ({ [hazard]: cue } as HazardCues) : undefined },
      cue ? `${label} now come with each ambience pulse.` : `${label} now come on their own timer.`,
    );
  }
}
