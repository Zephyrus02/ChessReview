import { formatEval, type Evaluation } from "@chess/core";

export function EvalBar({ value, flipped }: { value: Evaluation | null; flipped: boolean }) {
  const white = value?.white ?? 0.5;
  const whiteAhead = white >= 0.5;
  const text = value ? formatEval(value).replace(/^\+/, "") : "";
  // The number sits at the end belonging to whoever is ahead.
  const atBottom = whiteAhead !== flipped;
  return (
    <div
      className="relative w-7 shrink-0 overflow-hidden rounded bg-[#403d39]"
      role="img" aria-label={value ? `Evaluation ${formatEval(value)}` : "No evaluation"}
    >
      <div
        className={`absolute inset-x-0 bg-[#f4f2ec] transition-[height] duration-300 ${flipped ? "top-0" : "bottom-0"}`}
        style={{ height: `${white * 100}%` }}
      />
      <span
        className={`absolute inset-x-0 text-center text-[10px] font-bold tabular-nums ${atBottom ? "bottom-1" : "top-1"} ${whiteAhead ? "text-ground" : "text-cream"}`}
      >
        {text}
      </span>
    </div>
  );
}
