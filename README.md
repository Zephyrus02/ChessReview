# Chess Game Reviewer

See `PLAN.md` for the design and roadmap.

## Run on your Mac
Needs Node 22+ and Stockfish (`brew install stockfish`).

    npm install
    npm run dev          # open http://localhost:5173

Sign up, then add a Chess.com username. A private session secret is written to `.env`
on first run; the database is `data/chess.db`.

## Checks
    npm test
    npm run typecheck
    npm run bench        # engine speed; `npm run bench -- 16` for another depth

## Run with Docker (not yet tested)
    docker compose up --build    # http://localhost:3001; needs BETTER_AUTH_SECRET in .env

## Analysis
Opening a game starts a quick analysis by itself. "Standard analysis" and "Deep analysis" go further.
To review many at once, use "Analyse latest" on the home page.
One game runs at a time and results are saved. It uses most CPU cores, and speed depends
heavily on what else the computer is doing.

## Trying moves and plans
Play any move on the board to get a rating. Right-drag draws plan arrows (hold Shift for
the opponent's replies), then "Check my plan" tests them. These use a smaller engine in
your browser, so its scores can differ a little from the saved review.

## Insights and openings
- "Analyse latest" reviews up to 500 games in the background. It uses all but two cores.
- Insights shows repeated patterns with example positions. The more games analysed, the better.
- Openings lists the positions you reach most. Pick a move for each, then drill them.

## Training
Run `npm run puzzles` once. It streams the Lichess puzzle database (CC0, about 310 MB, which
took a quarter of an hour here) and keeps about 71,000 puzzles in `data/puzzles.db`. In Docker:
`docker compose exec app npm run puzzles` (untested).

Sets are chosen from your repeated mistakes. Puzzles come from other players' games.

## Extras
- On a review: "Guess my moves" replays the game with your moves hidden, "Play from here" lets you
  play the position against the engine, and you can note why you played a move.
- Insights starts with a weekly report.
- Opponents looks up someone's public games. Use it before a game, never during one.

## Known limits
- Labels have not been compared move by move with Chess.com, so some will differ.
- Accuracy was fitted to Chess.com's scores but still differs by about 8 points on average.
- Linking a username does not prove it is yours; Chess.com game data is public.
- No email verification or password reset. Add these before putting it online.
- Chess variants are not imported.
