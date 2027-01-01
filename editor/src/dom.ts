/** The editor page's elements by id (editor/index.html): they are all there from the start. */
export const el = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
export const button = (id: string): HTMLButtonElement => el<HTMLButtonElement>(id);
export const input = (id: string): HTMLInputElement => el<HTMLInputElement>(id);

/** A new element with a class and its contents. */
export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/**
 * Redraws part of the page without the keyboard losing its place: whatever had the focus there (by its id or
 * data-focus) has it again afterwards.
 */
export function keepFocus(redraw: () => void): void {
  const before = document.activeElement as HTMLElement | null;
  const { id, dataset } = before ?? { id: '', dataset: {} as DOMStringMap };
  redraw();
  if (!before || before.isConnected) return;
  const after = dataset.focus ? document.querySelector<HTMLElement>(`[data-focus="${dataset.focus}"]`) : id && el(id);
  if (after) after.focus({ preventScroll: true });
}

/** Saves `blob` to the user's downloads as `filename`. */
export function download(blob: Blob, filename: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
