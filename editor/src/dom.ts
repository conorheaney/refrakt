/** The editor page's elements by id (editor/index.html): they are all there from the start. */
export const el = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
export const button = (id: string): HTMLButtonElement => el<HTMLButtonElement>(id);
export const input = (id: string): HTMLInputElement => el<HTMLInputElement>(id);

/** Saves `blob` to the user's downloads as `filename`. */
export function download(blob: Blob, filename: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
