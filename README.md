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
`docker compose exec app npm run puzzles`.

Sets are chosen from your repeated mistakes. Puzzles come from other players' games.

## Extras
- On a review: "Guess my moves" replays the game with your moves hidden, "Play from here" lets you
  play the position against the engine, and you can note why you played a move.
- Insights starts with a weekly report.
- Opponents looks up someone's public games. Use it before a game, never during one.

## Running it with Docker
Put `BETTER_AUTH_SECRET=` followed by a long random value in `.env`, then:

    docker compose up -d --build      # http://localhost:3001

The image uses Stockfish 17.1 (Debian's package). All data is in the `chess-data` volume.

## Putting it online
On a server with Docker, a domain name pointing at it, and ports 80 and 443 open:

    DOMAIN=chess.example.com APP_URL=https://chess.example.com TRUST_PROXY=true \
      docker compose --profile https up -d --build

Keep those three settings in `.env` so later commands use them too. Create your login, then add
`ALLOW_SIGNUP=false` and run the command again so nobody else can sign up. There is no password
reset, so keep the password somewhere safe.

Analysis uses all processor cores but two; `ENGINE_WORKERS` changes that. Allow about 100 MB of
memory per worker on top of the app itself.

## Backups
In production the database is copied to `backups/` beside it once a day, keeping seven. These are
on the same disk, so copy them elsewhere too:

    docker compose cp app:/data/backups ./chess-backups

To restore, stop the app, replace `chess.db` with a copy, delete `chess.db-wal` and
`chess.db-shm`, and start it again. On a Mac, `npm run backup` makes a copy on demand.

## The coach
The robot that delivers the comments is `apps/web/public/coach.svg`, drawn for this project and
free to use (CC0). Replace that file to use another picture you have the right to use.

## Known limits
- Labels have not been compared move by move with Chess.com, so some will differ.
- Accuracy was fitted to Chess.com's scores but still differs by about 8 points on average.
- The game rating is this app's own estimate from the player's rating and accuracy, not
  Chess.com's formula. It is fitted on players rated mostly 400 to 1300, and since each accuracy
  point is worth about 19 rating points, treat differences of 100 to 200 as noise.
- Linking a username does not prove it is yours; Chess.com game data is public.
- No email verification or password reset. Add these before putting it online.
- Chess variants are not imported.
