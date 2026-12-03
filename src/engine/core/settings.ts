/**
 * Settings as data: what a thing can be tuned by (a hazard, an ambience, later a light) as one table of fields,
 * checked by one validator and shown by one editor form (editor/src/settingControls.ts). Adding a tunable thing is
 * its table; adding a setting is one more field.
 */

/** A value a setting can hold. */
export type SettingValue = number | string | boolean;

interface FieldBase {
  /** Its name in saved files. */
  readonly key: string;
  /** Its name in the editor and in errors. */
  readonly label: string;
  /** Its value when a file leaves it out (absent: the owner's own defaults hold it). */
  readonly default?: SettingValue;
}

export type SettingField =
  | (FieldBase & {
      readonly kind: 'number';
      readonly min: number;
      readonly max: number;
      /** The editor's step. */
      readonly step: number;
      readonly default?: number;
      /** Whole numbers only. */
      readonly integer?: boolean;
      /** Shown as a percentage of 1 in the editor. */
      readonly percent?: boolean;
      /** Written after the value in the editor ('s'). */
      readonly unit?: string;
      /** The key of another number setting this one may not be above (a minimum's maximum). */
      readonly atMost?: string;
    })
  /** A colour as #rrggbb (saved in lower case). */
  | (FieldBase & { readonly kind: 'colour'; readonly default?: string })
  | (FieldBase & { readonly kind: 'boolean'; readonly default?: boolean })
  /** One of a list of names. */
  | (FieldBase & { readonly kind: 'choice'; readonly choices: readonly string[]; readonly default?: string });

export type NumberField = Extract<SettingField, { kind: 'number' }>;

const COLOUR = /^#[0-9a-f]{6}$/i;

/** The defaults the fields declare, by key. */
export function fieldDefaults(fields: readonly SettingField[]): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {};
  for (const field of fields) if (field.default !== undefined) out[field.key] = field.default;
  return out;
}

/**
 * Checks saved settings against their fields and returns the ones given, each checked (colours in lower case), in
 * the order they were saved (so a file read and written back is unchanged).
 * `name` begins every error ("Snakes", "Rain"). `defaults` fill in what is left out when a minimum is checked
 * against its maximum (by default, the fields' own). With `strict`, a key no field names is an error; otherwise it is
 * left out of the result.
 */
export function validateSettings(
  fields: readonly SettingField[],
  saved: Readonly<Record<string, unknown>>,
  name: string,
  options: { readonly defaults?: Readonly<Record<string, SettingValue>>; readonly strict?: boolean } = {},
): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {};
  if (options.strict)
    for (const key of Object.keys(saved))
      if (!fields.some((field) => field.key === key)) throw new Error(`${name} has no setting "${key}".`);
  for (const field of fields) {
    const v = saved[field.key];
    if (v === undefined) continue;
    const what = `${name}'s ${field.label.toLowerCase()}`;
    switch (field.kind) {
      case 'number':
        if (typeof v !== 'number' || !Number.isFinite(v) || v < field.min || v > field.max)
          throw new Error(`${what} must be between ${field.min} and ${field.max}.`);
        if (field.integer && !Number.isInteger(v)) throw new Error(`${what} must be a whole number.`);
        break;
      case 'colour':
        if (typeof v !== 'string' || !COLOUR.test(v)) throw new Error(`${what} must be a colour like #c4cfd4.`);
        out[field.key] = v.toLowerCase();
        continue;
      case 'boolean':
        if (typeof v !== 'boolean') throw new Error(`${what} must be true or false.`);
        break;
      case 'choice':
        if (typeof v !== 'string' || !field.choices.includes(v))
          throw new Error(`${what} must be one of ${field.choices.join(', ')}.`);
        break;
    }
    out[field.key] = v;
  }
  const ordered: Record<string, SettingValue> = {};
  for (const key of Object.keys(saved)) if (key in out) ordered[key] = out[key];
  const merged = { ...(options.defaults ?? fieldDefaults(fields)), ...out };
  for (const field of fields) {
    if (field.kind !== 'number' || !field.atMost) continue;
    const max = fields.find((f) => f.key === field.atMost);
    if (Number(merged[field.key]) > Number(merged[field.atMost]))
      throw new Error(
        `${name}'s ${field.label.toLowerCase()} can't be more than its ${max?.label.toLowerCase() ?? field.atMost}.`,
      );
  }
  return ordered;
}

/**
 * Settings with `key` set to `value`, and any setting it must stay below or above (NumberField.atMost) moved with it,
 * so dragging a minimum past its maximum carries the maximum along (and the other way round). `current` holds what
 * is saved; `defaults` what is not.
 */
export function withSetting(
  fields: readonly SettingField[],
  current: Readonly<Record<string, SettingValue>>,
  defaults: Readonly<Record<string, SettingValue>>,
  key: string,
  value: SettingValue,
): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = { ...current, [key]: value };
  if (typeof value !== 'number') return out;
  const read = (k: string): number => Number(out[k] ?? defaults[k]);
  for (const field of fields) {
    if (field.kind !== 'number' || !field.atMost) continue;
    const max = field.atMost;
    if (read(field.key) <= read(max)) continue;
    if (key === field.key) out[max] = value;
    else if (key === max) out[field.key] = value;
  }
  return out;
}

/** A setting's value as the editor shows it beside its control (a percentage, a unit). */
export function describeSetting(field: SettingField, value: SettingValue): string {
  if (field.kind !== 'number') return String(value);
  return field.percent ? `${Math.round(Number(value) * 100)}%` : `${value}${field.unit ? ` ${field.unit}` : ''}`;
}
