import type { Quality } from '../engine/render/Renderer';
import { emptyRecords, type Records } from './records';
import { parseSaves, type SavedGame } from './saves';

export type { Quality };

export interface Settings {
  musicVolume: number;
  sfxVolume: number;
  /** Ambience and other background sound (rain, thunder). */
  ambienceVolume: number;
  quality: Quality;
  screenShake: boolean;
}

const SETTINGS_KEY = 'refrakt.settings.v1';
/**
 * Best scores by world and best clear times by level (Records). Replaces the one best score for every world
 * (`refrakt.hiscore.v1`), which no longer compares: it predates per-world scores and the par-time clear bonus.
 */
const RECORDS_KEY = 'refrakt.records.v1';

/** The saved campaigns, newest first (app/saves.ts). */
const SAVES_KEY = 'refrakt.saves.v1';

const DEFAULTS: Settings = {
  musicVolume: 0.6,
  sfxVolume: 0.8,
  ambienceVolume: 0.7,
  quality: 'high',
  screenShake: true,
};

function isQuality(v: unknown): v is Quality {
  return v === 'low' || v === 'medium' || v === 'high';
}

function unitOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
}

/** localStorage persistence that tolerates private mode, quota and corrupt data. */
export const Storage = {
  loadSettings(): Settings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULTS };
      const data = JSON.parse(raw) as Partial<Record<keyof Settings, unknown>>;
      return {
        musicVolume: unitOr(data.musicVolume, DEFAULTS.musicVolume),
        sfxVolume: unitOr(data.sfxVolume, DEFAULTS.sfxVolume),
        ambienceVolume: unitOr(data.ambienceVolume, DEFAULTS.ambienceVolume),
        quality: isQuality(data.quality) ? data.quality : DEFAULTS.quality,
        screenShake: typeof data.screenShake === 'boolean' ? data.screenShake : DEFAULTS.screenShake,
      };
    } catch {
      return { ...DEFAULTS };
    }
  },

  saveSettings(settings: Settings): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable: settings simply stay session-only */
    }
  },

  loadRecords(): Records {
    try {
      const raw = localStorage.getItem(RECORDS_KEY);
      if (!raw) return emptyRecords();
      const data = JSON.parse(raw) as { scores?: unknown; times?: unknown };
      return { scores: positives(data.scores), times: positives(data.times) };
    } catch {
      return emptyRecords();
    }
  },

  saveRecords(records: Records): void {
    try {
      localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
    } catch {
      /* storage unavailable: records simply stay session-only */
    }
  },

  loadGames(): SavedGame[] {
    try {
      return parseSaves(JSON.parse(localStorage.getItem(SAVES_KEY) ?? '[]'));
    } catch {
      return [];
    }
  },

  /** False if they could not be stored: the player is told, rather than left trusting a save that isn't there. */
  saveGames(saves: readonly SavedGame[]): boolean {
    try {
      localStorage.setItem(SAVES_KEY, JSON.stringify(saves));
      return true;
    } catch {
      return false;
    }
  },
};

/** Only the entries that are positive finite numbers (corrupt or hand-edited data is dropped). */
function positives(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof value !== 'object' || value === null) return out;
  for (const [key, v] of Object.entries(value)) if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[key] = v;
  return out;
}
