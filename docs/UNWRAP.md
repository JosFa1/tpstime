# Unwrap

On Windows with Node 24+, run from this checkout:

```powershell
npm install
$env:REACT_APP_PREVIEW_DEMO = 'true'
npm start
```

Open [the local Unwrap tab](http://localhost:3000/?tab=unwrap). The student selector belongs to each
browser tab, so two tabs can use different students. The **Sam (full board)** student is the local
equivalent of the designated leaderboard viewer. Progress persists in `.unwrap-private/local/db`
across reloads and development server restarts. To start a new local session with blank scores,
stop the development server and move that database directory aside before restarting it.

The local and official image bundles are under the ignored `.unwrap-private/` directory. Keep all
of that directory private. The local server uses the production game rules and a separate local
database, never the linked school project. Its November 30 schedule is fixed for repeatable review;
the rate limit still uses the real clock.

## Checks

```powershell
npm run test:unwrap
npm test -- --watchAll=false --runInBand
node scripts/unwrap/prepare-release.mjs
npm run build
npm run verify:unwrap-build
```

`prepare-art.ps1` rebuilds a private image bundle from its private manifest. It creates real PNG crops,
gives them opaque names, and strips every ancillary PNG chunk. Pass `-Hard` to open at 0.25% of the
image area and reveal less on the first few guesses. `prepare-release.mjs` verifies the
artifacts, tests the seed against the game migration, and writes the official seed SQL under the
ignored directory. Neither script publishes anything.

## Release after approval

1. Use the existing Supabase project. Apply only the new Unwrap migration from this checkout;
   avoid a blanket migration push because the shared project already has other migration history.
2. Upload the contents of `.unwrap-private/official/originals` and `.unwrap-private/official/clues`
   to the roots of the corresponding **private** Storage buckets (`unwrap-originals` and
   `unwrap-clues`). Confirm no student-readable policies apply to these buckets. Apply
   `.unwrap-private/official/preload.sql` in the project as the database operator. It contains ten
   puzzles and no test data.
3. Set `UNWRAP_FULL_BOARD_EMAIL` in the Edge Function secrets using the ignored
   `.unwrap-private/official/full-board.env` file.
   Deploy only the `unwrap` function using this checkout's configuration. With gateway JWT
   verification off for this function, the handler must continue to verify the bearer and live
   school membership for each request. The function uses the project's server-only service role.
4. Verify the restricted endpoints and schedule against the deployed function with authorized
   school test accounts. Release the website separately once the backend is ready. If a release must
   be reverted, roll back the website and disable the Edge Function before considering any data
   deletion. Do not publish or import the localhost demo.

The timer starts when the server records a new play. Rankings use fewest guesses followed by
fastest whole seconds. Identical scores share a rank. Run resets retire the previous round from
the schedule so its scores do not appear on the active board.

The account in `UNWRAP_FULL_BOARD_EMAIL` can see hidden first names marked `(Hidden)`. Other
players see `Anonymous`, and players can see their own hidden first name.
