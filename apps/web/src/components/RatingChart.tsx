import { useState, type PointerEvent } from "react";

const W = 600;
const H = 180;
const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** One value after each game (the rating by default), spaced by game rather than by date. */
export function RatingChart({ points, name = "Rating" }: { points: [number, number][]; name?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <p className="py-10 text-center text-sm text-muted">Play a few more games to see a trend.</p>;

  const ratings = points.map((p) => p[1]);
  const low = Math.min(...ratings);
  const high = Math.max(...ratings);
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (r: number) => H - 8 - ((r - low) / (high - low || 1)) * (H - 16);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p[1]).toFixed(1)}`).join("");

  function move(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left) / box.width) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  }

  const shown = points[hover ?? points.length - 1]!;
  return (
    <figure>
      <figcaption className="mb-2 flex items-baseline gap-3">
        <span className="font-display text-4xl font-bold tabular-nums">{shown[1]}</span>
        <span className="text-sm text-muted">{day(shown[0])}</span>
        <span className="ml-auto text-sm text-muted">Low {low}, high {high}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-44 w-full touch-none"
        onPointerMove={move} onPointerLeave={() => setHover(null)} role="img"
        aria-label={`${name} from ${ratings[0]} to ${ratings.at(-1)} over ${points.length} games`}
      >
        <path d={`${line}L${W} ${H}L0 ${H}Z`} className="fill-go/15" />
        <path d={line} className="fill-none stroke-go" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="stroke-cream/60" vectorEffect="non-scaling-stroke" />}
      </svg>
    </figure>
  );
}
