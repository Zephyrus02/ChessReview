/** Time control such as "600", "180+2" or "1/86400" (daily). */
export function parseTimeControl(control: string): { base: number; increment: number } | null {
  const m = /^(\d+)(?:\+(\d+))?$/.exec(control);
  return m ? { base: Number(m[1]), increment: Number(m[2] ?? 0) } : null;
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s < 20 ? (s % 60).toFixed(1).padStart(4, "0") : String(Math.floor(s % 60)).padStart(2, "0");
  return `${m}:${rest}`;
}

/** Seconds spent on each ply, or null where the PGN has no clock. */
export function timeSpent(clocks: (number | null)[], control: string): (number | null)[] {
  const tc = parseTimeControl(control);
  return clocks.map((clock, i) => {
    const before = i >= 2 ? clocks[i - 2] : tc?.base;
    if (!tc || clock == null || before == null) return null;
    return Math.max(0, before - clock + tc.increment);
  });
}
