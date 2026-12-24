/** "Italian Game Two Knights ..." becomes "Italian Game", so variations group together. */
export function openingFamily(name: string): string {
  const match = /^(.*?\b(?:Game|Defense|Opening|Gambit|Attack|System)\b)/.exec(name);
  return match ? match[1]! : name;
}

/** The position a Chess.com game ended in, from its PGN headers. */
export function finalFen(pgn: string): string | null {
  return /\[CurrentPosition "([^"]+)"\]/.exec(pgn)?.[1] ?? null;
}
