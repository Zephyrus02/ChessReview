import type { ReactNode } from "react";

/** A board the same size as the review screen's, with a panel beside it. */
export function BoardPage({ board, children }: { board: ReactNode; children: ReactNode }) {
  return (
    <div
      className="grid grid-cols-1 gap-4 lg:grid-cols-[auto_minmax(22rem,34rem)] lg:justify-center"
      // As large as the window height allows: the same sum as GamePreview's.
      style={{ "--board": "min(100dvh - 11.75rem, 100vw - 29rem)" } as React.CSSProperties}
    >
      <div className="mx-auto w-full min-w-0 self-start lg:w-[max(var(--board),20rem)]">{board}</div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </div>
  );
}
