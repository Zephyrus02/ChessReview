import { useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, NavLink, Route, Routes, useMatch } from "react-router";
import { authClient } from "./lib/auth.ts";
import { GamePreview } from "./pages/GamePreview.tsx";
import { Games } from "./pages/Games.tsx";
import { Guess } from "./pages/Guess.tsx";
import { Opponents } from "./pages/Opponents.tsx";
import { Play } from "./pages/Play.tsx";
import { Insights } from "./pages/Insights.tsx";
import { Repertoire } from "./pages/Repertoire.tsx";
import { Training } from "./pages/Training.tsx";
import { Login } from "./pages/Login.tsx";

export function App() {
  const { data: session, isPending } = authClient.useSession();
  const queryClient = useQueryClient();
  // Screens built around a large board get the whole window; lists read better when narrower.
  const review = useMatch("/games/:id");
  const guess = useMatch("/games/:id/guess");
  const sparring = useMatch("/play");
  const training = useMatch("/training");
  const width = review || guess || sparring || training ? "max-w-[112rem]" : "max-w-6xl";

  if (isPending) return <p className="p-8 text-muted">Loading…</p>;
  if (!session) return <Login />;

  return (
    <>
      <header className="border-b border-line bg-panel">
        <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2`}>
          <Link to="/" className="flex items-center gap-2 font-display text-xl font-bold">
            <span className="grid size-8 place-items-center rounded-md bg-board text-cream" aria-hidden>♞</span>
            <span className="max-sm:sr-only">Chess Reviewer</span>
          </Link>
          <nav className="mr-auto flex flex-wrap gap-1 text-sm font-semibold max-sm:order-last max-sm:w-full sm:ml-4" aria-label="Sections">
            {[["/", "Games"], ["/insights", "Insights"], ["/repertoire", "Openings"], ["/training", "Training"], ["/opponents", "Opponents"]].map(([to, text]) => (
              <NavLink
                key={to} to={to!} end
                className={({ isActive }) => `rounded-md px-2.5 py-1.5 ${isActive ? "bg-raised text-ink" : "text-muted hover:text-ink"}`}
              >
                {text}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-muted sm:inline">{session.user.name}</span>
            <button
              className="btn-plain"
              onClick={async () => {
                await authClient.signOut();
                queryClient.clear(); // the next user must not see cached games
              }}
            >
              Log out
            </button>
          </div>
        </div>
      </header>
      <main className={`mx-auto ${width} px-4 ${width === "max-w-6xl" ? "py-6" : "py-2"}`}>
        <Routes>
          <Route path="/" element={<Games />} />
          <Route path="/games/:id" element={<GamePreview />} />
          <Route path="/insights" element={<Insights />} />
          <Route path="/repertoire" element={<Repertoire />} />
          <Route path="/training" element={<Training />} />
          <Route path="/opponents" element={<Opponents />} />
          <Route path="/games/:id/guess" element={<Guess />} />
          <Route path="/play" element={<Play />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
