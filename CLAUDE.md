# Cirk (formerly C Studio) — project rules for Claude

C17 learning platform for VIT students. Vanilla JS + Node handler on Vercel, Supabase Auth/Postgres, genuine Clang/LLD/WASI compiler running in the student's browser worker. This is an incremental codebase: improve it, never rebuild it.

## Permanent invariants

- Never replace the browser compiler with an interpreter, recorded output or server-side execution. Learner C never runs on Vercel.
- A programming activity completes only when the current source compiles, links, runs under the exercise contract and passes every defined case. Editing the source invalidates verification. A late compiler response must never certify other code or another exercise.
- Manual lesson completion never creates assessed mastery, compiler evidence, XP for assessments or daily credit.
- Keep the 96 lesson IDs, question indexes, activity keys (`L01:task`, `L01:practice`, `P01:project`, …) and section IDs stable. They are stored in student progress.
- Students sign in only with Google through Supabase. Eligibility = verified Google identity with an exact `@vitstudent.ac.in` address (no subdomains, no lookalikes). Rejection text: `VIT mail required.`
- Admin = configured immutable user UUID **and** separate admin password unlock. Neither alone is enough. Students never see the admin password prompt.
- The Supabase secret key (`sb_secret_…`), admin hash and session secret stay server-side (Vercel env). Nothing secret in `src/`, `public/` or Git.
- The service worker caches only the public allowlist in `public/sw.js`. Never cache `/app`, `/admin`, `/auth/*`, `/api/*` or any HTML.
- No invasive analytics: no keystrokes, reading durations, Pomodoro data, browser history or fingerprints. Notes and code drafts are never shown to admins.
- Don't fabricate metrics, test results, assessment evidence or history.

## Layout

`server/` handler, auth, admin UI · `src/` curriculum JSON, `learning.js` engine, `host-sync.js` account sync · `public/` static compiler/WASI/PWA assets (checksummed) · `supabase/migrations/` ordered SQL · `tests/` · `docs/`.

`src/learning.js` is a long single-file engine built from layered overrides (later definitions wrap earlier ones, e.g. `render63Base`). Keep edits surgical; prefer wrapping or replacing one function over reformatting.

## Commands

```sh
npm test                         # unit + mocked route + PGlite database tests
npm run build                    # assemble private template, no HTML in public/
node scripts/check-release.mjs   # structure + secret scan
npm run test:db                  # real PostgreSQL (PGlite) migrations + RLS assertions
npm run test:browser             # Playwright against local dev server (real compiler)
python3 tests/native_suite.py    # native reference solutions (needs gcc/clang; threads.h missing on macOS)
node tests/wasm-suite.mjs --all  # bundled Clang/LLD/WASI in Node workers
node tests/debug-negative.mjs    # defective debug starters must fail
(cd public && shasum -a 256 -c COMPILER-SHA256.txt)
```

## Conventions

- Version: bump `package.json`, `src/shell.html` versionmark, server `release`, `sw.js` `CACHE` together. `COMPILER_CACHE` is not a release name: it follows `public/COMPILER-SHA256.txt` (tests/pwa.test.mjs enforces it), so unchanged compiler bytes are never re-downloaded.
- Schema changes: new numbered migration in `supabase/migrations/`; never edit an applied one. Add assertions to `tests/db/`.
- Progress state is `version: 10`. Old backups must still import through `cleanState`. Server validation (`server/security.mjs`) must accept everything `cleanState` can produce.
- Tests must be able to fail. Do not weaken assertions to make them pass.
- Status labels in reports: PASS / FAIL / BLOCKED / NOT TESTED / NOT APPLICABLE.
- Resume work from `docs/WORK-STATUS.md`.
