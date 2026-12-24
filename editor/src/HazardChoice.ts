import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import {
  CUEABLE_HAZARDS,
  hazardOf,
  isPlaceless,
  isWorldHazard,
  WORLD_HAZARDS,
  HAZARD_CUES,
  HAZARD_RESPONSES,
  type CueableHazard,
  type CueResponses,
  type HazardCue,
  type HazardCues,
  type HazardResponse,
  type HazardDef,
  type WorldHazard,
} from '../../src/gameplay/hazards/hazards';
import { WISP_DEFAULTS, WISP_FIELDS } from '../../src/gameplay/hazards/wisps/wispInfo';
import { SNAKE_DEFAULTS, SNAKE_FIELDS } from '../../src/gameplay/hazards/snakes/snakeInfo';
import { WORMHOLE_DEFAULTS, WORMHOLE_FIELDS } from '../../src/gameplay/hazards/wormholes/wormholeInfo';
import { KRAKEN_DEFAULTS, KRAKEN_FIELDS } from '../../src/gameplay/hazards/kraken/krakenInfo';
import { withSetting, type SettingField, type SettingValue } from '../../src/engine/core/settings';
import { settingControl, type SettingControl } from './settingControls';
import type { Mode } from './AreaEditor';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** How each hazard is named in the editor, and the layer it is placed with (none: it is placed nowhere). */
export const HAZARDS: Record<WorldHazard, { label: string; layer?: Mode; layerName?: string }> = {
  snakes: { label: 'Wall snakes', layer: 'snakes', layerName: 'Snakes' },
  icicles: { label: 'Icicles', layer: 'icicles', layerName: 'Icicles' },
  scarabs: { label: 'Scarabs', layer: 'scarabs', layerName: 'Scarab nests' },
  wisps: { label: "Will-o'-the-wisps" },
  wormholes: { label: 'Wormholes' },
  kraken: { label: 'Kraken' },
};

/** The layer a hazard is placed on in the Hazard panel ('hazard' for one placed nowhere, like wisps, or none). */
export function hazardLayer(hazard: WorldHazard | undefined): Mode {
  return (hazard && HAZARDS[hazard].layer) || 'hazard';
}

/**
 * A hazard's settings as the Hazard dialog shows them, read from the hazard's own settings table (wispInfo.ts,
 * snakeInfo.ts). The dialog is the same for every hazard; each row's control follows its default's type: a number
 * field (with its limits), a checkbox (true/false), a colour picker (#rrggbb) or a list (`choices`). The settings
 * are saved in the world's one hazard entry of the hazard's own name (`{ kind: 'wisps', ... }`), only those that
 * differ from the defaults.
 */
interface SettingsSpec {
  readonly defaults: Readonly<Record<string, SettingValue>>;
  /** Every setting: its kind, limits and name (engine/core/settings.ts). */
  readonly fields: readonly SettingField[];
  /** The dialog's tabs; any setting left out goes under Other. */
  readonly groups: readonly { id: string; label: string; keys: readonly string[] }[];
  /** Settings with nothing to do given what the hazard does on the ambience cycle's cues (hidden). */
  unused?(responses: readonly HazardResponse[]): readonly string[];
}

type TunedHazard = 'wisps' | 'snakes' | 'wormholes' | 'kraken';

const SETTINGS: Record<TunedHazard, SettingsSpec> = {
  wisps: {
    defaults: WISP_DEFAULTS,
    fields: WISP_FIELDS,
    groups: [
      {
        id: 'waves',
        label: 'Waves',
        keys: ['countMin', 'countMax', 'everyMin', 'everyMax', 'life', 'cooldown', 'ramp'],
      },
      {
        id: 'pull',
        label: 'Movement & pull',
        keys: ['speed', 'turbulence', 'depth', 'radius', 'strength', 'maxDeflection', 'safeZone'],
      },
      { id: 'look', label: 'Appearance', keys: ['size', 'glow', 'coreColor', 'bodyColor', 'quality'] },
      { id: 'sound', label: 'Sound', keys: ['volume'] },
    ],
    // Their own timer and lifetime go when the ambience cycle brings them and takes them away instead.
    unused: (responses) => [
      ...(responses.includes('appear') ? ['everyMin', 'everyMax', 'cooldown'] : []),
      ...(responses.includes('dissolve') ? ['life'] : []),
    ],
  },
  wormholes: {
    defaults: WORMHOLE_DEFAULTS,
    fields: WORMHOLE_FIELDS,
    groups: [
      {
        id: 'timing',
        label: 'Timing',
        keys: [
          'lead',
          'goneMin',
          'goneMax',
          'fling',
          'stay',
          'after',
          'catchesMin',
          'catchesMax',
          'gapMin',
          'gapMax',
          'everyMin',
          'everyMax',
          'life',
        ],
      },
      { id: 'place', label: 'Size & place', keys: ['size', 'safeZone'] },
      { id: 'look', label: 'Appearance', keys: ['color', 'rimColor', 'glow'] },
      { id: 'sound', label: 'Sound', keys: ['volume'] },
    ],
    // Their own times go when the ambience cycle starts or stops them instead.
    unused: (responses) => [
      ...(responses.includes('open') ? ['everyMin', 'everyMax'] : []),
      ...(responses.includes('close') ? ['life'] : []),
    ],
  },
  kraken: {
    defaults: KRAKEN_DEFAULTS,
    fields: KRAKEN_FIELDS,
    groups: [
      {
        id: 'attack',
        label: 'Attacks',
        keys: ['gapFirst', 'gapLast', 'warnFirst', 'warnLast', 'everyMin', 'everyMax', 'life'],
      },
      { id: 'hold', label: 'Hold', keys: ['hold', 'wrench'] },
      { id: 'look', label: 'Appearance', keys: ['size', 'skinColor', 'bellyColor', 'glowColor', 'glow'] },
      { id: 'sound', label: 'Sound', keys: ['volume'] },
    ],
    // Its own times go when the ambience cycle starts or stops it instead.
    unused: (responses) => [
      ...(responses.includes('stir') || responses.includes('attack') ? ['everyMin', 'everyMax'] : []),
      ...(responses.includes('withdraw') ? ['life'] : []),
    ],
  },
  snakes: {
    defaults: SNAKE_DEFAULTS,
    fields: SNAKE_FIELDS,
    groups: [
      { id: 'strikes', label: 'Strikes', keys: ['waitMin', 'waitMax', 'warn', 'firstDelay', 'slide', 'ramp'] },
      { id: 'bite', label: 'Bite', keys: ['feint', 'shove', 'together'] },
      {
        id: 'look',
        label: 'Appearance',
        keys: ['size', 'backColor', 'flankColor', 'bellyColor', 'markColor', 'rimColor', 'eyeColor', 'venomColor'],
      },
      { id: 'sound', label: 'Sound', keys: ['volume'] },
    ],
    // Cued to strike, the first strike follows the cue (no first-strike delay); never cued, they never slide.
    unused: (responses) => [
      ...(responses.includes('strike') ? ['firstDelay'] : []),
      ...(responses.length ? [] : ['slide']),
    ],
  },
};

const isTuned = (hazard: WorldHazard | undefined): hazard is TunedHazard => !!hazard && hazard in SETTINGS;

/** A world's hazard settings: which hazard it has, where they are placed and what sets them off. */
export interface HazardParts {
  readonly hazard?: WorldHazard;
  readonly hazards?: HazardDef[];
  readonly hazardCues?: HazardCues;
}

/**
 * The world's hazard: which one it has (AuthoredWorld.hazard, chosen in World settings) and, in the Hazard panel
 * (Hazard in the design menu), for one that can be cued, what it does on each pulse of the world's ambience cycle
 * (warning, action, exit: AuthoredWorld.hazardCues); one that neither appears nor swarms on a pulse keeps its own
 * timer. Below that the panel shows where it is placed (its layer's paths,
 * edited by its own editor) and, for one with detailed settings (SETTINGS: wisps, snakes), a Settings button
 * opening the Hazard dialog. Changing the hazard removes any of the old one placed.
 */
export class HazardChoice {
  constructor(
    private readonly getData: () => AuthoredWorld,
    private readonly commit: (parts: HazardParts, message: string) => void,
    private readonly showLayer: (mode: Mode) => void,
  ) {
    const select = el<HTMLSelectElement>('hazard');
    for (const hazard of WORLD_HAZARDS) select.add(new Option(HAZARDS[hazard].label, hazard));
    select.addEventListener('change', () => this.setHazard(select.value));
    for (const cue of HAZARD_CUES) {
      const select = el<HTMLSelectElement>(`hazard-cue-${cue}`);
      select.addEventListener('change', () => this.setCue(cue, select.value));
    }
    el('hazard-settings').addEventListener('click', () => el<HTMLDialogElement>('hazard-dialog').showModal());
    for (const hazard of Object.keys(SETTINGS) as TunedHazard[]) this.buildSettings(hazard);
    this.showGroup('');
  }

  /** The group of settings the dialog shows. */
  private group = '';

  /** One hazard's rows in the dialog, from its settings table. */
  private buildSettings(hazard: TunedHazard): void {
    const spec = SETTINGS[hazard];
    const fields = new Map(spec.fields.map((field) => [field.key, field]));
    const grouped = new Set(spec.groups.flatMap((group) => group.keys));
    // A setting added to the hazard's table but not to a group here still shows, under Other.
    const others = Object.keys(spec.defaults).filter((key) => !grouped.has(key));
    const groups = others.length ? [...spec.groups, { id: 'other', label: 'Other', keys: others }] : spec.groups;
    for (const group of groups) {
      const section = this.addGroup(`${hazard}-${group.id}`, group.label, hazard);
      for (const key of group.keys) {
        const field = fields.get(key);
        if (!field) continue;
        const control = settingControl(field, { onChange: (value) => this.setSetting(hazard, key, value) });
        this.controls.set(`${hazard}.${key}`, control);
        section.append(control.row);
      }
    }
  }

  /** Every setting's control, by hazard and key (`snakes.waitMin`). */
  private readonly controls = new Map<string, SettingControl>();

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

  /** The world's settings entry for a hazard (its one entry of the hazard's name; none yet: an empty one). */
  private settingsDef(hazard: TunedHazard): Record<string, unknown> {
    return ((this.getData().hazards ?? []).find((h) => h.kind === hazard) ?? { kind: hazard }) as Record<
      string,
      unknown
    >;
  }

  private setSetting(hazard: TunedHazard, key: string, value: SettingValue): void {
    const data = this.getData();
    const spec = SETTINGS[hazard];
    const { kind: _kind, ...saved } = this.settingsDef(hazard);
    // A minimum dragged past its maximum takes the maximum with it (and the other way round).
    const values = withSetting(spec.fields, saved as Record<string, SettingValue>, spec.defaults, key, value);
    // Only settings that differ from the defaults are saved, so later tuning of the defaults reaches the world.
    const def: Record<string, unknown> = { kind: hazard };
    for (const [k, v] of Object.entries(values))
      if (v !== spec.defaults[k] && !(typeof v === 'number' && !Number.isFinite(v))) def[k] = v;
    // The settings entry first, then whatever is placed (snakes).
    const placed = (data.hazards ?? []).filter((h) => h.kind !== hazard);
    this.commit(
      { hazard, hazards: [def as unknown as HazardDef, ...placed], hazardCues: data.hazardCues },
      `${HAZARDS[hazard].label} setting changed: ${key}.`,
    );
  }

  /** Shows the world's hazard in the panel and the dialog, and moves to its layer while Hazard is being designed. */
  refresh(): void {
    const data = this.getData();
    const hazard = data.hazard;
    el<HTMLSelectElement>('hazard').value = hazard ?? '';
    const cueable = !!hazard && (CUEABLE_HAZARDS as readonly string[]).includes(hazard);
    el('hazard-cue-field').hidden = !cueable;
    const cues: CueResponses = (cueable && data.hazardCues?.[hazard as CueableHazard]) || {};
    if (cueable) {
      const responses: readonly HazardResponse[] = HAZARD_RESPONSES[hazard as CueableHazard];
      for (const cue of HAZARD_CUES) {
        const select = el<HTMLSelectElement>(`hazard-cue-${cue}`);
        select.replaceChildren(new Option('Nothing', ''), ...responses.map((r) => new Option(RESPONSE_LABELS[r], r)));
        select.value = cues[cue] ?? '';
      }
    }
    const cued = Object.keys(cues).length > 0;
    // The settings entry (named for the hazard itself) is not something placed.
    const placed = (data.hazards ?? []).filter((h) => h.kind !== hazard).length;
    const layerName = hazard && HAZARDS[hazard].layerName;
    el('hazard-title').textContent = hazard ? HAZARDS[hazard].label : 'Hazard';
    el('hazard-none').hidden = !!hazard;
    el('hazard-hint').textContent = !hazard
      ? ''
      : cued && !data.ambience
        ? 'This world has no ambience, so there are no pulses: they keep their own timer until it has some.'
        : !layerName
          ? 'They come out anywhere in the ball area (never near the paddle). Settings left as they are follow the game defaults.'
          : placed
            ? ''
            : `None placed yet: draw them below.`;
    this.showLayer(hazardLayer(hazard));
    // Detailed settings (the dialog) only for a hazard that has some.
    const tabs = [...el('hazard-groups').querySelectorAll<HTMLElement>('[data-hazard]')];
    for (const tab of tabs) tab.hidden = tab.dataset.hazard !== hazard;
    const hasSettings = tabs.some((tab) => !tab.hidden);
    const button = el<HTMLButtonElement>('hazard-settings');
    button.hidden = !hasSettings;
    button.title = hazard ? `${HAZARDS[hazard].label}: their detailed settings` : '';
    el('hazard-dialog-title').textContent = hazard ? HAZARDS[hazard].label : 'Hazard';
    if (!hasSettings) el<HTMLDialogElement>('hazard-dialog').close();
    this.showGroup(this.group);
    if (isTuned(hazard)) {
      const spec = SETTINGS[hazard];
      const settings = { ...spec.defaults, ...this.settingsDef(hazard) };
      const unused = new Set(spec.unused?.(Object.values(cues)) ?? []);
      for (const field of spec.fields) {
        const control = this.controls.get(`${hazard}.${field.key}`);
        if (!control) continue;
        control.set(settings[field.key] as SettingValue);
        control.row.style.display = unused.has(field.key) ? 'none' : '';
      }
    }
  }

  private setHazard(value: string): void {
    const data = this.getData();
    const next = isWorldHazard(value) ? value : undefined;
    if (next === data.hazard) return;
    // Settings entries are not placed, so dropping them needs no asking.
    const old = (data.hazards ?? []).filter(
      (def) => hazardOf(def) !== next && !isPlaceless(def.kind) && def.kind !== 'snakes',
    );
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
      { hazard: next, hazards: isPlaceless(next) ? [{ kind: next }] : undefined, hazardCues: undefined },
      !next
        ? 'This world now has no hazard.'
        : layerName
          ? `This world now has ${HAZARDS[next].label.toLowerCase()}: place them with Hazard in the design menu.`
          : `This world now has ${HAZARDS[next].label.toLowerCase()}: tune them with Hazard in the design menu.`,
    );
  }

  /** What the hazard does on `cue` of the ambience cycle ('': nothing). */
  private setCue(cue: HazardCue, value: string): void {
    const data = this.getData();
    const hazard = data.hazard;
    if (!hazard || !(CUEABLE_HAZARDS as readonly string[]).includes(hazard)) return;
    const responses: readonly string[] = HAZARD_RESPONSES[hazard as CueableHazard];
    const mine: CueResponses = { ...data.hazardCues?.[hazard as CueableHazard] };
    if (responses.includes(value)) mine[cue] = value as HazardResponse;
    else delete mine[cue];
    const hazardCues: HazardCues | undefined = Object.keys(mine).length ? { [hazard]: mine } : undefined;
    const label = HAZARDS[hazard].label;
    this.commit(
      { hazard, hazards: data.hazards, hazardCues },
      value
        ? `${label}: ${RESPONSE_LABELS[value as HazardResponse].toLowerCase()} on the ${cue}.`
        : `${label}: nothing on the ${cue}.`,
    );
  }
}

/** How each response reads in the panel. */
export const RESPONSE_LABELS: Record<HazardResponse, string> = {
  slideIn: 'Slide in',
  strike: 'Strike',
  slideOut: 'Slide out',
  swarm: 'Swarm out',
  appear: 'Appear',
  dissolve: 'Dissolve',
  open: 'Start opening',
  close: 'Stop opening',
  stir: 'Stir',
  attack: 'Attack',
  withdraw: 'Withdraw',
};
