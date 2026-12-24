import { defaultPieces } from "react-chessboard";
import { formatClock } from "../lib/clocks.ts";

interface Props {
  name: string;
  rating: number;
  captured: string[];
  lead: number;
  clock: number | null;
  toMove: boolean;
}

export function PlayerBar({ name, rating, captured, lead, clock, toMove }: Props) {
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-raised font-display font-bold uppercase" aria-hidden>
        {name[0]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{name} <span className="font-normal text-muted">({rating})</span></p>
        <div className="flex h-4 items-center">
          {captured.map((piece, i) => (
            <span key={i} className={i && captured[i - 1] === piece ? "-ml-2" : ""}>
              {defaultPieces[piece]?.({ svgStyle: { width: 16, height: 16, display: "block" } })}
            </span>
          ))}
          {lead > 0 && <span className="ml-1 text-xs text-muted">+{lead}</span>}
        </div>
      </div>
      {clock !== null && (
        <span className={`rounded-md px-3 py-1.5 font-display text-lg font-semibold tabular-nums ${toMove ? "bg-cream text-ground" : "bg-raised text-muted"}`}>
          {formatClock(clock)}
        </span>
      )}
    </div>
  );
}
