# C Studio V6.5.1 — implementation audit

> V6.6.0 renames the app Cirk and moves the server to Supabase publishable and secret keys. It changes no learning behaviour; its checks are in the V6.6.0 section of `docs/TEST-REPORT.md`. The audit below is for V6.5.1.

**Disposition:** staging candidate. Every local gate that can be checked on this Mac has evidence below. The gates that need a hosted Supabase project, a Google OAuth client, a Vercel deployment or real students are BLOCKED, and nothing here claims otherwise. No account was created or changed, and nothing was pushed, tagged remotely or deployed.

## What was inspected and preserved

V6.5 starts from the unmodified V6.4 archive (commit `920970b`, tag `v6.4.0-import`). All work is incremental on that tree.

- 96 lessons with the same IDs, 497 primary questions with the same indexes, 497 correctives, 114 recovery questions, 96 revision questions, 20 projects. Activity keys (`L01:task`, `P01:project`, …) and section IDs unchanged.
- Progress stays `version: 10`. Every field added in V6.5 and V6.5.1 is optional (`drafts[k].runs`, `ui.conflicts`, `exhausted`, and in V6.5.1 `seen` and `assisted` on lesson and review progress and `assisted` on drafts), and V6.4 and V6.5.0 backups import through `cleanState`. The browser schema test feeds client-produced states, including a maximal one, through the server validator.
- The compiler bytes are unchanged: 17/17 entries of `public/COMPILER-SHA256.txt` verify.
- Visual identity, navigation, manual completion, retakes, bookmarks, notes, the local focus timer, shortcuts, account management, feedback, privacy and terms pages and the PWA are kept.

## Changes delivered in V6.5

| Area | Change |
|---|---|
| Progress validation | Field-by-field server schema for every nested structure (`server/progress-schema.mjs`), rechecked in SQL (`progress_shape_ok`). Admin SQL tolerates rows saved before V6.5. |
| Database (004, 005) | Reset epoch, activity dates, save budget, report categories and responses, access-reason function, admin session revocation, aggregate functions. 005: five-student threshold on every aggregate, 400-day retention for all users, dates instead of timestamps, report validation in SQL, V6.4 report RPC revoked. |
| Sync | Three-way merge on conflict; conflicting notes, drafts and lab files kept as recovery copies; reset-epoch fence; verification evidence kept with the code it verified; sign-out asks what to do with unsynced work. |
| Auth and requests | Supabase 429/5xx returns 503 and keeps the session; cross-site GETs cannot sign out or export; denied students see the actual reason. |
| Assessment integrity | Reasoning review counts for at most one question; revealed answers earn no later credit; reference solutions appear after completion; revision traces the lesson example until practice is done. Mastery recorded under V6.4 stays valid. |
| Recovery for struggling learners | V6.5.1: when the pass mark is out of reach, the quiz shows each used-up question with its answer and explanation and asks for a sentence in the learner's own words; a new attempt then starts the same day, keeping graded credit. Answers seen that day earn help credit only and count after a later-day recheck. Same for revision. |
| Reference solutions on request (V6.5.1) | Available after three unsuccessful runs or a checked manual result. The activity then completes with help: no XP, no daily credit, not programming evidence for mastery; the lesson practice done alone still is. |
| Routing (V6.5.1) | `?route=` honoured only on `/api/index`, once; repeated `route` is rejected. |
| Learner feedback | Per-activity run counters and plain-language compiler hints (counts and a fixed list of categories, never code). |
| Admin | DAU/WAU/MAU, weekly activity, question difficulty, activity failures and compiler error categories (all from five students), report workflow, per-student session revocation, migration status, aggregate export. |
| Content | Prompt-backed cases for seven activities, P11 borrow paths, `ATOMIC_VAR_INIT` removed, wording and hint fixes from two education reviews. V6.5.1: 40 computation, algorithm and data-structure tasks made input-driven (196 cases); 20 fixed-output mechanism tasks kept by design (`docs/EDUCATIONAL-REVIEW.md`). |
| PWA | Compiler cached by checksum, so a release does not re-download 94.5 MB per student. |
| Repository | Release check scans the tree, the build output and Git history for 8 secret patterns and keeps tests out of production code; CI workflow runs every local suite. |

## Educational work

- `tests/mutation-audit.mjs` runs operator and constant mutants of all 294 reference solutions against their cases on the bundled compiler: 2,529 mutants, 1,710 killed in V6.5.0; 2,578 and 1,746 after the V6.5.1 task changes. `tests/coverage-audit.py` found P11's cases never ran the B-tree borrow code; they do now.
- `tests/questions.test.mjs` grades all 1,204 question forms with the app's own grader: one correct choice each, typed answers accepted, keyed answer present among the choices, no answer leaks outside a reviewed list.
- Two independent education reviews: the first produced the case additions, the second the assessment-integrity fixes and the wording corrections. A 50-question sample and the behaviour questions were checked against C17 and run natively and on WASM; no wrong keyed answer was found.

## Verification summary

Full results with commands and statuses are in `docs/TEST-REPORT.md`; logs are in `docs/test-evidence/`.

| Check | Status | Result |
|---|---|---|
| `npm test` (unit, routes, schema, merge, assessment, PGlite migrations/RLS/upgrade) | PASS | 66/66 |
| `npm run test:browser` (real Chrome, real compiler, local Supabase stand-in) | PASS | 18/18 |
| `tests/wasm-suite.mjs --all` | PASS | 373/373 groups, 1,163 executions, 47 hard-coded-output programs rejected |
| `tests/native_suite.py` | PASS | 423/432 entries clean, 1,009/1,022 cases; 9 entries need `<threads.h>`, absent on macOS (NOT APPLICABLE here) |
| New task contracts natively with ASan/UBSan | PASS | 40 solutions, 196 cases |
| Mutation and coverage audits | PASS | Re-run: 1,746/2,578 mutants killed, impostor passes 168 → 128; one uncalled function by design |
| `tests/debug-negative.mjs` | PASS (not re-run) | No debugging content changed; V6.5.0: 78/78 defective starters fail |
| `check-release`, compiler checksums, reproducible build, syntax | PASS | 8 secret patterns over tree, build and history; 17/17 checksums; identical build twice |

## Decisions and known limitations

1. **Same-day retry, help credit for answers just seen.** A fixed question bank has no unseen form left for a question whose every form was used up, so a correct answer on the day its answer was shown cannot be independent evidence. It earns help credit ("Completed with help", and the learner can move on to the programming task); answered again on a later day it is graded. Delayed recall of a seen question is weaker evidence than an unseen question, but it is the only fresh evidence this bank allows, and nothing waits on it except the mastery badge and its XP. The written review sentences are not stored.
2. **A new attempt clears first-try records** for the questions it resets, so the admin first-try error rate under-counts those learners' first mistakes. The questions they got wrong stay in revision.
3. **Fixed-output tasks.** V6.5.1 made the 40 required tasks that assess computation, algorithms or data structures input-driven. 20 required tasks still accept a program that prints the expected output, because they demonstrate a language mechanism with fixed values (printf, post-increment, unsigned wraparound, designated initializers, `memmove` overlap, macros, atomics and others; list in `docs/EDUCATIONAL-REVIEW.md`). Some practice and debugging activities, which mastery does not require, still accept a fixed output.
4. **Progress is self-reported.** The browser owns the evidence; a student who edits local state or a backup can claim anything the schema allows. The platform is not an examination system, and DEPLOYMENT says so.
5. **`?route=` is honoured only on `/api/index`, once.** Fixed in code in V6.5.1. One residual cannot be checked offline: Vercel does not document which value wins when a client sends its own `route` to a rewritten path. If the client's value wins, `/app?route=/terms` runs `/terms`. Authorisation is unaffected and the Firewall rule also matches the parameter; DEPLOYMENT section 7 has the staging check.
6. **Supabase and Vercel behaviour was emulated.** `tests/e2e/emulator.mjs` stands in for GoTrue and PostgREST on PGlite with the real migrations. It is not the hosted Auth schema, and its rate limits are not Supabase's.
7. **macOS differences from the Linux baseline.** `<threads.h>` is absent from macOS libc, so the native suite cannot build L59, N30 and N31:task2 here. WASI has no threads either, so these entries run in neither suite on this Mac; the app marks them native-only and manually assessed. A Linux CI runner with glibc builds them.
8. **Completions with help in admin counts.** The learner sees "Completed with help", and XP, daily credit and mastery leave them out, but the admin per-student completion counts (`admin_students`, migrations 004 and 005) still count them. Separating them needs a new migration and is in the backlog.
9. **Licensing.** Upstream provenance of the compiler sysroot and permission for the textbook-derived material are not fully established (`docs/LICENSING.md`). This blocks public distribution, not private staging.

## Release gates

Status labels: PASS, FAIL, BLOCKED, NOT TESTED, NOT APPLICABLE. "Local" means this Mac with the real code, the real migrations on PostgreSQL 18 (PGlite) and real Chrome; "hosted" means a live Supabase project, Google OAuth and Vercel.

| Gate | Local evidence | Hosted / live | Status |
|---|---|---|---|
| 1. Reproducible build and repository integrity | Build is byte-identical across runs; 17/17 compiler checksums; `check-release` passes (structure, no test code in production files, 8 secret patterns over tree, build output and full Git history); CI workflow runs every suite. | GitHub Actions passes on every push (tests and browser jobs), latest b24ceea on 2026-12-08. | PASS |
| 2a. Educational accuracy | 1,204 question forms graded by the app's grader; two independent reviews; 50-question C17 sample and behaviour questions run natively and on WASM; all reference solutions pass natively and on WASM. Not a full human read of every lesson. | — | PASS |
| 2b. Meaningful programming assessment | Correct output completes; wrong output, compile errors and stale edits do not (real browser). The 40 required tasks that assess computation, algorithms or data structures are input-driven, and a hard-coded program fails each of them (47 hard-coded programs rejected in all). 78 defective starters rejected; mutation audit 1,746/2,578 killed. 20 required tasks still accept a fixed output by design: each demonstrates a language mechanism with fixed values (list and reasons in `docs/EDUCATIONAL-REVIEW.md`). Work completed after opening the reference counts as help, not as programming evidence. | — | PASS (local), with the 20 fixed-output mechanism tasks as a documented exception |
| 3. Database authorization and account isolation | Real migrations on PostgreSQL 18: RLS, grants, owner-only reads, service-only writes, suspension, revocation, k≥5 aggregates, retention; staging SQL raises on failure. | Two-account run on `cirk-staging` (2026-12-09): RLS script with two live sessions, isolation in the app, suspension, session revocation, maintenance, both deletion paths (`docs/TEST-REPORT.md`). V6.6.1: Restore defect reproduced and fixed (local e2e; hosted retest pending), stale suspension message fixed, administrator self-deletion covered by a route test (an upper-case id bypass found and fixed). | PASS (hosted); V6.6.1 fixes verified locally |
| 4. Genuine browser compiler integration | Real Clang/LLD/WASI in real Chrome through the real handler and server; no interpreter or server-side execution. | Hosted compiler, MIME and caching checked on `cirk.vercel.app` (2026-12-08, `docs/TEST-REPORT.md`). | PASS |
| 5. Synchronization, migration and recovery | Three-way merge, conflict copies, reset fence, sign-out choices (browser tests); 004 and 005 applied twice over a populated V6.4 database; V6.4 and V6.5.0 states and backups load; same-day assessment recovery and the reference flag survive load, merge and the server schema. | Real phone and Mac with one account, both directions plus a concurrent edit, nothing lost (2026-12-09). Offline/online on two devices not tested. | PASS (hosted sync); offline NOT TESTED |
| 6. Institutional Google OAuth and hosted staging | Domain rules tested against the real handler with synthetic identities. | Google OAuth on `cirk.vercel.app`: VIT admitted, Gmail rejected by the hook (2026-12-08); app still in Testing, not published. | PASS (Testing mode); publishing is the owner's decision |
| 7. Privacy, operations and licensing | Privacy page matches what SQL enforces (k≥5, 400 days, dates only); no keystroke, timing or fingerprint data; secrets server-side only. | Firewall rule, operator contact, backups and provider retention are owner actions; licensing cleared on 2026-12-09: upstream notices served, source review found no copied text or code (`docs/LICENSING.md`); project licence still the owner's choice. Two-account run (2026-12-09): the per-lesson Learning insights table showed counts below five, contrary to `/privacy`. Fixed the same day by migration 006 and a second check in `/api/admin/data` (see below). | PASS for a private beta; project licence for public release is the owner's decision |
| 8. Private beta with consenting students | — | Not started. Prerequisites (gates 3, 5, 6, 7) pass for a private beta. Starting it is the owner's decision. | NOT TESTED |

**Hosted staging (V6.6.0, 2026-12-08):** gate 4 (hosted compiler, MIME and caching), gate 6 (Google OAuth: VIT admitted, Gmail rejected by the hook) and the one-account parts of gates 3 and 5 now pass on `cirk.vercel.app` with Supabase `cirk-staging`; see the hosted run in `docs/TEST-REPORT.md`. Two-account isolation (gate 3) and two-device sync (gate 5) stay BLOCKED until a second consenting student joins. Gate 7 still needs licensing clearance and the OAuth branding decision (DEPLOYMENT section 4).

**Hosted staging update (2026-12-09):** gate 5 two-device sync passes on a real phone and the Mac with one account, both directions plus a concurrent edit merged without loss (`docs/TEST-REPORT.md`). Search Console verifies `cirk.vercel.app`, and the OAuth Branding home page is `/about`; brand verification waits for the owner's decision to publish (`docs/DEPLOYMENT.md`). Licensing is cleared for a private beta. Still BLOCKED: gate 3 two-account isolation (needs the consenting second student, runbook `docs/STAGING-TWO-ACCOUNT.md`), gate 7 owner actions (operator contact, backups, project licence) and gate 8.

**Update (2026-12-09, later):** gate 7 evidence added: backup taken and restore tested (7/7, checksum-identical), hosted functions match the repository, operator contact live, privacy text corrected, Git history free of secrets and personal data, scoped All Rights Reserved `LICENSE` added. Gate 7 is PASS for a private beta except the project licence for a public release, which stays the owner's decision. Gates 3 and 8 still need the second student; the runbook now also covers suspension, maintenance and both deletion paths.

**Two-account run (2026-12-09, evening):** gate 3 passes on hosted staging with two consenting VIT students (B, then C after B left): database isolation with live sessions, isolation in the app, admin refusal for students, suspension, session revocation, maintenance, student and admin deletion, settings restored, owner progress unchanged. Not verified: B's restore and the dashboard Restore button (C's restore passed through the same database function), admin self-deletion refusal on hosted. Defects found: Learning insights shows per-lesson counts below five, which breaks the `/privacy` promise and sets gate 7 to FAIL until fixed; stale suspension message after restore; restore-check assumes every user is on the allowlist (`docs/TEST-REPORT.md`). Gate 8 waits for that fix and the owner's approval; OAuth publishing, open VIT registration and a public repository remain the owner's decisions.

**Release status (V6.5.1):** not cleared for students. Gates 6–8 need the owner actions in `docs/DEPLOYMENT.md` section 0, then the acceptance runs in section 7 and in `docs/SECURITY-REVIEW.md`.

**Aggregate suppression (2026-12-09, night):** migration 006 makes every per-lesson, per-question, per-activity and compiler-error row need at least five distinct students, withholds one extra row when a single group is small (so it cannot be recovered by subtracting from per-student totals), and derives the per-lesson first-try error count from published question rows only. `/api/admin/data` drops any row below five again before it reaches the browser, and `/api/admin/export` hides a total when fewer than five students contribute to it. All other admin responses were audited: `admin_students` and `admin_events` are individual management (kept), the overview counts are whole-platform counts already visible per student. Applied to `cirk-staging` after a checksum-verified backup; hosted check with synthetic students in a rolled-back transaction: groups of 1–4 absent, 5 and 6 exact. Gate 7 is PASS for a private beta.

**V6.6.1 (2026-12-09):** targeted fixes only. Dashboard Restore works without native dialogs; the stale suspension message is gone; `/api/admin/delete` refuses the administrator's own id in any letter case; `restore-check` separates restored data from current access. 006's limits are documented and `/privacy` no longer implies anonymity. Still open: hosted retest of Restore and of the admin side of reports (needs the owner's unlock), confirmation that the Firewall rule logged the test burst (Vercel Firewall page), two-device offline/online test, and gate 8 itself. Private beta: ready once the owner approves each student. Broader VIT launch and a public repository: not ready (`docs/OAUTH-PUBLISHING.md`, `docs/PUBLIC-RELEASE-REVIEW.md`).

