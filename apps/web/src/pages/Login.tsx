import { parsePgn } from "@chess/core";
import { useEffect, useState, type FormEvent } from "react";
import { Chessboard } from "react-chessboard";
import { authClient } from "../lib/auth.ts";
import { boardTheme } from "../lib/board.ts";

// Morphy against the Duke of Brunswick and Count Isouard, Paris 1858.
const OPERA = parsePgn(
  "1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 " +
  "10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0",
);

function Showcase() {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [ply, setPly] = useState(still ? OPERA.plies.length : 0);
  useEffect(() => {
    if (still) return;
    // Pause longer on the final mate before starting again.
    const wait = ply === OPERA.plies.length ? 4000 : 1100;
    const timer = setTimeout(() => setPly(ply === OPERA.plies.length ? 0 : ply + 1), wait);
    return () => clearTimeout(timer);
  }, [ply, still]);
  const last = OPERA.plies[ply - 1];
  const mark = { backgroundColor: "rgba(255,255,51,0.45)" };
  return (
    <figure className="mx-auto w-full max-w-md">
      <Chessboard
        options={{
          ...boardTheme, position: last?.fen ?? OPERA.startFen, allowDragging: false, allowDrawingArrows: false,
          squareStyles: last ? { [last.from]: mark, [last.to]: mark } : {},
        }}
      />
      <figcaption className="mt-3 flex justify-between text-sm text-muted">
        <span>Morphy's Opera Game, 1858</span>
        <span className="tabular-nums">{last ? `${Math.ceil(ply / 2)}${ply % 2 ? "." : "…"} ${last.san}` : ""}</span>
      </figcaption>
    </figure>
  );
}

export function Login() {
  const [signingUp, setSigningUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canSignUp, setCanSignUp] = useState(true);
  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then((h: { signup: boolean }) => setCanSignUp(h.signup), () => {});
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setBusy(true);
    setError(null);
    const result = signingUp
      ? await authClient.signUp.email({ email, password, name: String(form.get("name")) })
      : await authClient.signIn.email({ email, password });
    setBusy(false);
    if (result.error) setError(result.error.message ?? "That did not work. Try again.");
  }

  return (
    <div className="mx-auto grid min-h-screen max-w-5xl items-center gap-10 p-6 md:grid-cols-2">
      <div className="order-2 md:order-1"><Showcase /></div>
      <form onSubmit={submit} className="order-1 mx-auto flex w-full max-w-sm flex-col gap-3 md:order-2">
        <h1 className="text-4xl leading-tight font-bold text-balance">See where your games turned</h1>
        <p className="mb-3 text-muted">Bring in your Chess.com games and replay any of them, move by move.</p>
        {signingUp && <input className="field" name="name" placeholder="Name" aria-label="Name" required autoComplete="name" />}
        <input className="field" name="email" type="email" placeholder="Email" aria-label="Email" required autoComplete="email" />
        <input
          className="field" name="password" type="password" aria-label="Password" required minLength={10}
          placeholder={signingUp ? "Password (at least 10 characters)" : "Password"}
          autoComplete={signingUp ? "new-password" : "current-password"}
        />
        {error && <p role="alert" className="text-sm text-loss">{error}</p>}
        <button className="btn" disabled={busy}>{signingUp ? "Sign up" : "Log in"}</button>
        {canSignUp && (
          <button type="button" className="cursor-pointer text-sm text-muted hover:text-ink" onClick={() => setSigningUp(!signingUp)}>
            {signingUp ? "I already have an account" : "Create an account"}
          </button>
        )}
      </form>
    </div>
  );
}
