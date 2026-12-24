import type { ReviewMove } from "../lib/api.ts";
import { LABEL_STYLE } from "../lib/labels.ts";

/** White's winning chance over the game. Click to jump to a move. */
export function EvalGraph({ moves, ply, onSelect }: { moves: ReviewMove[]; ply: number; onSelect: (ply: number) => void }) {
  const values = [moves[0]?.lines[0]?.white ?? 0.5, ...moves.map((m) => m.after.white)];
  const last = Math.max(1, values.length - 1);
  const x = (i: number) => (i / last) * 100;
  const y = (v: number) => (1 - v) * 100;
  const area = `M0 100 ${values.map((v, i) => `L${x(i)} ${y(v)}`).join(" ")} L100 100Z`;
  return (
    <div
      className="relative h-14 shrink-0 cursor-pointer tall:h-20 overflow-hidden rounded bg-[#403d39]"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        onSelect(Math.round(((e.clientX - box.left) / box.width) * last));
      }}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full" aria-label="Evaluation graph">
        <path d={area} className="fill-[#f4f2ec]" />
        <line x1="0" x2="100" y1="50" y2="50" className="stroke-muted/60" vectorEffect="non-scaling-stroke" />
        <line x1={x(ply)} x2={x(ply)} y1="0" y2="100" className="stroke-go" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {moves.map((m, i) =>
        ["brilliant", "critical", "mistake", "blunder"].includes(m.label) ? (
          <span
            key={i} className="absolute size-2 -translate-1/2 rounded-full"
            style={{ left: `${x(i + 1)}%`, top: `${y(m.after.white)}%`, backgroundColor: LABEL_STYLE[m.label].color }}
          />
        ) : null,
      )}
    </div>
  );
}
