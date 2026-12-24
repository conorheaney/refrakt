/**
 * How often something meant only for newcomers (a hint) has been shown on this browser, kept in localStorage. Where
 * nothing can be stored (private mode, tests), it is counted for this visit alone.
 */
const visit = new Map<string, number>();

const keyOf = (name: string) => `refrakt.shown.${name}`;

export function timesShown(name: string): number {
  let stored = 0;
  try {
    stored = Number(localStorage.getItem(keyOf(name))) || 0;
  } catch {
    // Not available: this visit's count will do.
  }
  return Math.max(stored, visit.get(name) ?? 0);
}

export function countShown(name: string): void {
  const count = timesShown(name) + 1;
  visit.set(name, count);
  try {
    localStorage.setItem(keyOf(name), String(count));
  } catch {
    // As above.
  }
}
