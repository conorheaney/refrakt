import type { Quality, Settings } from '../Storage';
import type { Ref } from '../uiRefs';

/**
 * The settings screen: volumes, quality and screen shake, written straight into the settings and reported on every
 * change; and, in debug builds, a section of switches that debug tools add for themselves.
 */
export class SettingsScreen {
  constructor(
    private readonly ref: Ref,
    settings: Settings,
    onChange: (settings: Settings) => void,
  ) {
    const music = ref<HTMLInputElement>('music');
    const sfx = ref<HTMLInputElement>('sfx');
    const ambience = ref<HTMLInputElement>('ambience');
    const quality = ref<HTMLSelectElement>('quality');
    const shake = ref<HTMLInputElement>('shake');
    music.value = String(Math.round(settings.musicVolume * 100));
    sfx.value = String(Math.round(settings.sfxVolume * 100));
    ambience.value = String(Math.round(settings.ambienceVolume * 100));
    quality.value = settings.quality;
    shake.checked = settings.screenShake;

    const commit = (): void => {
      settings.musicVolume = Number(music.value) / 100;
      settings.sfxVolume = Number(sfx.value) / 100;
      settings.ambienceVolume = Number(ambience.value) / 100;
      settings.quality = quality.value as Quality;
      settings.screenShake = shake.checked;
      onChange(settings);
    };
    for (const el of [music, sfx, ambience, quality, shake]) el.addEventListener('input', commit);
  }

  /**
   * Adds a checkbox to the debug section at the bottom of the screen (shown once it has one), for debug tools
   * (app/debug/) to offer their own switches without the settings knowing about them.
   */
  addDebugSetting(label: string, checked: boolean, onChange: (on: boolean) => void): void {
    const section = this.ref('debugSettings');
    const row = document.createElement('label');
    row.className = 'check';
    row.textContent = `${label} `;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = checked;
    box.addEventListener('input', () => onChange(box.checked));
    row.append(box);
    section.append(row);
    section.style.display = '';
  }
}
