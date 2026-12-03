import { describeSetting, type SettingField, type SettingValue } from '../../src/engine/core/settings';

/** One setting's row in a settings form: its name and value, and the control that changes it. */
export interface SettingControl {
  readonly field: SettingField;
  /** The row: a `.setting` label holding the name (with the value written under it) and the control. */
  readonly row: HTMLLabelElement;
  readonly input: HTMLInputElement | HTMLSelectElement;
  /** What the control shows now. */
  read(): SettingValue;
  /** Shows a value (left alone while the control is being used, so a drag is never pulled back). */
  set(value: SettingValue): void;
}

/**
 * The control for one setting (engine/core/settings.ts), the same wherever settings are edited (the hazard dialog, the
 * ambience panel): a slider with its value written beside its name for a number, a colour picker, a tick box, or a
 * list. `onInput` runs while it is dragged (a preview), `onChange` when it is let go (to save).
 */
export function settingControl(
  field: SettingField,
  handlers: { onInput?(value: SettingValue): void; onChange(value: SettingValue): void },
): SettingControl {
  const row = document.createElement('label');
  row.className = 'setting';
  const name = document.createElement('span');
  const shown = document.createElement('small');
  name.append(field.label, shown);
  let input: HTMLInputElement | HTMLSelectElement;
  if (field.kind === 'choice') {
    input = document.createElement('select');
    for (const choice of field.choices) input.add(new Option(choice[0].toUpperCase() + choice.slice(1), choice));
  } else {
    input = document.createElement('input');
    input.type = field.kind === 'number' ? 'range' : field.kind === 'colour' ? 'color' : 'checkbox';
    if (field.kind === 'number')
      Object.assign(input, { min: String(field.min), max: String(field.max), step: String(field.step) });
  }
  input.dataset.key = field.key;
  input.setAttribute('aria-label', field.label);
  row.append(name, input);

  const read = (): SettingValue =>
    field.kind === 'number'
      ? Number(input.value)
      : field.kind === 'boolean'
        ? (input as HTMLInputElement).checked
        : input.value;
  const describe = (value: SettingValue): void => {
    shown.textContent = field.kind === 'number' ? describeSetting(field, value) : '';
  };
  input.addEventListener('input', () => {
    describe(read());
    handlers.onInput?.(read());
  });
  input.addEventListener('change', () => handlers.onChange(read()));
  return {
    field,
    row,
    input,
    read,
    set(value) {
      if (document.activeElement !== input) {
        if (field.kind === 'boolean') (input as HTMLInputElement).checked = value === true;
        else input.value = String(value);
      }
      describe(document.activeElement === input ? read() : value);
    },
  };
}
