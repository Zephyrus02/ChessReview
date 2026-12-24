import type { Tally } from "../lib/api.ts";

export function ResultBar({ tally, label }: { tally: Tally; label: string }) {
  const total = tally.win + tally.draw + tally.loss || 1;
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div
      role="img" aria-label={`${label}: ${tally.win} wins, ${tally.draw} draws, ${tally.loss} losses`}
      title={`${tally.win} won, ${tally.draw} drawn, ${tally.loss} lost`}
      className="flex h-2 w-full overflow-hidden rounded-full bg-raised"
    >
      <span className="bg-go" style={{ width: pct(tally.win) }} />
      <span className="bg-muted/60" style={{ width: pct(tally.draw) }} />
      <span className="bg-loss" style={{ width: pct(tally.loss) }} />
    </div>
  );
}
