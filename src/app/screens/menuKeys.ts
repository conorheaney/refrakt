/** A screen's controls the keys can reach, in order. */
function controls(screen: HTMLElement): HTMLElement[] {
  return [
    ...screen.querySelectorAll<HTMLElement>('.btn:not(:disabled), input:not(:disabled), select:not(:disabled)'),
  ].filter((el) => el.checkVisibility({ visibilityProperty: true }));
}

/** Puts the keyboard on a screen's first control (its name field, or the way on). */
export function focusFirst(screen: HTMLElement): void {
  controls(screen)[0]?.focus({ preventScroll: true });
}

/**
 * Menus by keyboard: up and down move between a screen's controls, left and right along a row (`data-row`). A row's
 * lesser button (`.aside`, a save's delete) is only reached along it. True if the key was the menu's.
 */
export function menuKey(e: KeyboardEvent, screen: HTMLElement): boolean {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const row = active?.closest<HTMLElement>('[data-row]');
  const sideways = e.code === 'ArrowLeft' || e.code === 'ArrowRight';
  if (!sideways && e.code !== 'ArrowUp' && e.code !== 'ArrowDown') return false;
  // A list takes up and down for itself; sliders and text take left and right.
  if (active instanceof HTMLSelectElement || (active instanceof HTMLInputElement && sideways)) return false;
  const all = controls(screen);
  const inRow = sideways && row ? all.filter((el) => row.contains(el)) : null;
  const list = inRow ?? all.filter((el) => !el.classList.contains('aside'));
  let at = active ? list.indexOf(active) : -1;
  // From a row's delete button, up and down leave from its row.
  if (at < 0 && row && !inRow) at = list.findIndex((el) => row.contains(el));
  const step = e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : -1;
  const next = at < 0 ? list[0] : list[inRow ? at + step : (at + step + list.length) % list.length];
  next?.focus();
  return true;
}
