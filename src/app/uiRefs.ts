/** Finds one of the overlay's named elements (its `data-ref`), and fails loudly if the template lost it. */
export type Ref = <T extends HTMLElement = HTMLElement>(name: string) => T;

/** Collects the named elements under `root` once, for UI and the parts it hands them to. */
export function collectRefs(root: ParentNode): Ref {
  const refs = new Map<string, HTMLElement>();
  root.querySelectorAll<HTMLElement>('[data-ref]').forEach((el) => refs.set(el.dataset.ref ?? '', el));
  return <T extends HTMLElement = HTMLElement>(name: string): T => {
    const el = refs.get(name);
    if (!el) throw new Error(`[UI] missing element "${name}"`);
    return el as T;
  };
}

/** Puts an overlay at a screen point (normalised device coordinates). */
export function placeAt(el: HTMLElement, ndcX: number, ndcY: number): void {
  el.style.left = `${(ndcX * 0.5 + 0.5) * 100}%`;
  el.style.top = `${(-ndcY * 0.5 + 0.5) * 100}%`;
}
