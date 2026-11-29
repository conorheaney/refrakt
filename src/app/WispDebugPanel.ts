import type { WispSystem } from '../gameplay/hazards/wisps/wisps';
import { WISP_FIELDS, WISP_QUALITIES, type WispQuality, type WispSettings } from '../gameplay/hazards/wisps/wispInfo';

/**
 * The will-o'-the-wisp debug panel (`?debugWisps`, app/launchOptions.ts): forces wisps on in any world (alongside
 * its own hazard), spawns and removes them, draws their fields and tunes every setting live. Changes are a debug
 * override laid over the world's settings (WispSystem.setOverride); they last until reset or reload and are never
 * saved. Plain DOM in the page's corner, outside the scaled HUD.
 */
export class WispDebugPanel {
  private readonly root = document.createElement('div');
  private readonly status = document.createElement('div');
  private readonly inputs = new Map<keyof WispSettings, HTMLInputElement | HTMLSelectElement>();
  private readonly readouts = new Map<keyof WispSettings, HTMLSpanElement>();

  constructor(
    private readonly wisps: WispSystem,
    hooks: { showFields(on: boolean): void; wantSounds(): void },
  ) {
    const root = this.root;
    root.className = 'wisp-debug';
    root.style.cssText = [
      'position:fixed',
      'right:8px',
      'top:8px',
      'z-index:1000',
      'width:270px',
      'max-height:calc(100vh - 16px)',
      'overflow:auto',
      'padding:10px',
      'background:rgba(6,20,22,0.88)',
      'color:#cdf7ee',
      'font:12px/1.35 system-ui,sans-serif',
      'border:1px solid #2fe6c455',
      'border-radius:6px',
    ].join(';');
    // Typing in the panel never steers the paddle or pauses the game.
    for (const type of ['keydown', 'keyup'] as const) root.addEventListener(type, (e) => e.stopPropagation());

    const title = document.createElement('b');
    title.textContent = "Will-o'-the-wisps";
    root.append(title, this.status);

    root.append(
      this.checkbox('Force on in this world', wisps.isForced, (on) => {
        if (on) hooks.wantSounds();
        wisps.setForced(on);
      }),
      this.checkbox('Show fields and safe zone', false, (on) => hooks.showFields(on)),
    );
    const buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;margin:6px 0';
    buttons.append(
      this.button('Spawn one', () => wisps.spawnOne()),
      this.button('Spawn wave', () => wisps.spawnWave()),
      this.button('Dissolve all', () => wisps.dismissAll()),
      this.button('Remove now', () => wisps.dismissAll(true)),
      this.button('Reset settings', () => {
        wisps.setOverride({});
        this.refresh();
      }),
    );
    root.append(buttons);

    for (const field of WISP_FIELDS) {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(field.min);
      input.max = String(field.max);
      input.step = String(field.step);
      input.addEventListener('input', () => this.set(field.key, Number(input.value)));
      this.row(field.label, field.key, input);
    }
    for (const key of ['coreColor', 'bodyColor'] as const) {
      const input = document.createElement('input');
      input.type = 'color';
      input.addEventListener('input', () => this.set(key, input.value));
      this.row(key === 'coreColor' ? 'Core colour' : 'Body colour', key, input);
    }
    const quality = document.createElement('select');
    for (const q of WISP_QUALITIES) quality.add(new Option(q, q));
    quality.addEventListener('change', () => this.set('quality', quality.value as WispQuality));
    this.row('Visual quality', 'quality', quality);

    document.body.append(root);
    this.refresh();
    setInterval(() => this.showStatus(), 250);
  }

  private set<K extends keyof WispSettings>(key: K, value: WispSettings[K]): void {
    this.wisps.setOverride({ ...this.wisps.overrides, [key]: value });
    this.refresh();
  }

  /** Shows the settings in force (the world's, with the override on top). */
  private refresh(): void {
    const s = this.wisps.settings;
    for (const [key, input] of this.inputs) {
      input.value = String(s[key]);
      const readout = this.readouts.get(key);
      if (readout) readout.textContent = typeof s[key] === 'number' ? String(s[key]) : '';
    }
    this.showStatus();
  }

  private showStatus(): void {
    const w = this.wisps;
    let pull = 0;
    for (const item of w.items) if (item.active) pull = Math.max(pull, item.influence);
    this.status.textContent = w.enabled
      ? `${w.activeCount} out · pull ${pull.toFixed(2)}${Object.keys(w.cues).length ? ' · on the ambience cycle' : ''}`
      : 'Off in this world (force them on to test)';
  }

  private row(label: string, key: keyof WispSettings, input: HTMLInputElement | HTMLSelectElement): void {
    const row = document.createElement('label');
    row.style.cssText = 'display:grid;grid-template-columns:1fr 38px;gap:2px 6px;margin-top:4px';
    const name = document.createElement('span');
    name.textContent = label;
    const readout = document.createElement('span');
    readout.style.textAlign = 'right';
    input.style.gridColumn = '1 / 3';
    input.style.width = '100%';
    row.append(name, readout, input);
    this.root.append(row);
    this.inputs.set(key, input);
    this.readouts.set(key, readout);
  }

  private checkbox(label: string, checked: boolean, onChange: (on: boolean) => void): HTMLLabelElement {
    const row = document.createElement('label');
    row.style.cssText = 'display:block;margin-top:6px';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = checked;
    box.addEventListener('change', () => {
      onChange(box.checked);
      this.showStatus();
    });
    row.append(box, ` ${label}`);
    return row;
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.style.cssText = 'font:inherit;padding:2px 6px';
    button.addEventListener('click', () => {
      onClick();
      this.showStatus();
    });
    return button;
  }
}
