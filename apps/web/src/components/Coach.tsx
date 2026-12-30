import type { ReactNode } from "react";

/** The coach (public/coach.svg) with a speech bubble. */
export function Coach({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <img src="/coach.svg" alt="Coach" className="size-14 shrink-0 tall:size-20" />
      <div
        className="relative mt-1 flex max-h-36 min-w-0 flex-1 flex-col rounded-xl bg-white text-sm text-ground shadow-lg tall:max-h-52"
        aria-live="polite"
      >
        {/* The tail of the bubble, pointing at the coach. */}
        <span className="absolute top-4 -left-1.5 size-3 rotate-45 bg-white" aria-hidden />
        <div className="min-h-0 overflow-y-auto px-3 py-2.5">{children}</div>
        {/* Outside the scrolling part, so the buttons are always in reach. */}
        {actions && <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-2.5">{actions}</div>}
      </div>
    </div>
  );
}
