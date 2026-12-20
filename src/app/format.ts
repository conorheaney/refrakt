/** Points as the HUD and screens write them: 12,500. */
export const fmt = new Intl.NumberFormat('en-US');

/** A colour given as 0xRRGGBB, as CSS has it: #rrggbb. */
export function hexColor(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}
