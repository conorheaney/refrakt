/** A level's time as the HUD shows it: m:ss (h:mm:ss past an hour). */
export function clock(totalSeconds: number): string {
  const t = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Seconds from a time typed as m:ss, or as plain seconds; null if it is neither. */
export function parseClock(text: string): number | null {
  const match = /^(?:(\d{1,2}):([0-5]\d)|(\d{1,4}))$/.exec(text.trim());
  if (!match) return null;
  return match[3] !== undefined ? Number(match[3]) : Number(match[1]) * 60 + Number(match[2]);
}
