const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/** Pieces each side has captured, and White's material lead in pawns. */
export function material(fen: string) {
  const board = fen.split(" ")[0]!;
  const count = (char: string) => board.split(char).length - 1;
  const takenByWhite: string[] = [];
  const takenByBlack: string[] = [];
  let lead = 0;
  for (const type of Object.keys(START)) {
    const white = count(type.toUpperCase());
    const black = count(type);
    for (let i = black; i < START[type]!; i++) takenByWhite.push("b" + type.toUpperCase());
    for (let i = white; i < START[type]!; i++) takenByBlack.push("w" + type.toUpperCase());
    lead += (white - black) * VALUE[type]!;
  }
  return { takenByWhite, takenByBlack, lead };
}
