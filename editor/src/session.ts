/** The views with a board, which covers the scene; the panel beside it shows the selected level. */
export const OVERVIEWS = ['layouts', 'difficulty', 'replays'] as const;
export type Overview = (typeof OVERVIEWS)[number];
/**
 * What is being worked on (the design menu): the level's bricks, the play areas, the ambience, the hazard or the
 * lighting; or how the levels play: all of them side by side, by their layouts or their difficulty, or the attempts
 * at one.
 */
export type Intent = 'level' | 'arena' | 'ambience' | 'hazard' | 'lighting' | Overview;
export const INTENTS: readonly Intent[] = ['level', 'arena', 'ambience', 'hazard', 'lighting', ...OVERVIEWS];
export const isOverview = (intent: Intent): intent is Overview => (OVERVIEWS as readonly Intent[]).includes(intent);

/**
 * What was being worked on when the editor was last open (this browser): the world (by its file), the level, the
 * design menu's choice, Arena's play area and the guides. Restored when the editor opens; unsaved changes are not
 * part of it (a world that was never saved reopens as the most recently saved one).
 */
export interface Session {
  world?: string;
  level?: number;
  intent?: Intent;
  arena?: 'ball' | 'paddle';
  guides?: boolean;
}

export const SESSION_KEY = 'refrakt.editor-session';

/** The last session, or an empty one when none was kept or it cannot be read. */
export function readSession(storage: Pick<Storage, 'getItem'>): Session {
  try {
    const value: unknown = JSON.parse(storage.getItem(SESSION_KEY) ?? '{}');
    return value && typeof value === 'object' ? (value as Session) : {};
  } catch {
    return {};
  }
}

export function writeSession(storage: Pick<Storage, 'setItem'>, session: Session): void {
  try {
    storage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Private mode or storage full: the session just isn't remembered.
  }
}
