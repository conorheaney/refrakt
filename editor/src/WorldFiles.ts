import { validateWorld, type AuthoredWorld } from '../../src/content/authoredWorlds';

/** A saved world file; `modified`: when it was last saved (ms since 1970). */
export interface WorldFile {
  filename: string;
  revision: string;
  modified: number;
  world: AuthoredWorld;
}
export interface SavedFile {
  filename: string;
  revision: string;
  backup: string;
  complete: boolean;
}
const endpoint = new URL('../__world-files', document.baseURI);

async function request(body?: unknown): Promise<unknown> {
  const response = await fetch(
    endpoint,
    body === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json().catch(() => {
    throw new Error('Folder access is unavailable. Open the editor through npm run dev or npm run preview.');
  });
  if (!response.ok) throw new Error(result.error ?? 'World folder request failed.');
  return result;
}

/**
 * Where saves go, as the server says: the project's own public/worlds (npm run dev and preview: the master copy,
 * tracked by git), or the desktop app's library in the player's profile (never the project). `folder` is its path.
 */
export interface SavePlace {
  kind: 'project' | 'app';
  folder: string;
}

export async function listWorldFiles(): Promise<{ worlds: WorldFile[]; warnings: string[]; place?: SavePlace }> {
  const result = (await request()) as { worlds: WorldFile[]; warnings: string[]; place?: SavePlace };
  if (!Array.isArray(result.worlds) || !Array.isArray(result.warnings))
    throw new Error('Folder access is unavailable. Open the editor through npm run dev or npm run preview.');
  const place =
    result.place && (result.place.kind === 'project' || result.place.kind === 'app') ? result.place : undefined;
  return {
    worlds: result.worlds.map((entry) => ({ ...entry, world: validateWorld(entry.world) })),
    warnings: result.warnings,
    place,
  };
}

export async function saveWorldFile(
  world: AuthoredWorld,
  file: Pick<WorldFile, 'filename' | 'revision'> | null,
): Promise<SavedFile> {
  return (await request({
    filename: file?.filename ?? null,
    revision: file?.revision ?? null,
    world: validateWorld(world),
  })) as SavedFile;
}
