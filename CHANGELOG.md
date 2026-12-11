# V6.6.1 — Cirk

Fixes from the two-account staging run. No new features.

**Fixed**
- Admin aggregates (migration 006): per-lesson Learning insights now follow the five-student rule on `/privacy`, like the question, activity and compiler-error tables. Every row needs five distinct students; when one group is small, one more row is withheld so it cannot be worked out from the per-student totals. `/api/admin/data` checks the rule again before sending, and the aggregate export hides any total that fewer than five students contribute to. `/privacy` now says the threshold is not a guarantee of anonymity.
- Dashboard Suspend and Restore no longer use the browser's `confirm()` dialog. When a browser blocked dialogs, the click did nothing and showed nothing (the lost Restore clicks on staging). A second click on "Confirm …" within 10 seconds now carries out the action, and the result is shown.
- After a suspension is lifted, reloading the sign-in page no longer repeats "This account is suspended": a reason passed in the address is shown once and then removed from it. The message now says to sign in again once the account is restored.
- The administrator could delete their own account through `/api/admin/delete` by sending their id in upper case. The self-check now ignores letter case, and the dashboard no longer shows Delete on the administrator's own row.
- `tests/restore-check.mjs` checks restored data for every account, then reports current access separately: an account outside the beta allowlist is expected to be refused by RLS, not counted as a failed restore.

**Added**
- `docs/PRIVATE-BETA-PLAN.md`, `docs/OAUTH-PUBLISHING.md`, `docs/PUBLIC-RELEASE-REVIEW.md`; Firewall shared-IP assessment in `docs/DEPLOYMENT.md`; limits of the aggregate threshold in `docs/SECURITY-REVIEW.md`.

# V6.6.0 — Cirk

The app is now called **Cirk**, tagline *C but kirkified*. Lesson IDs, question indexes, activity keys, section IDs, progress `version: 10`, storage keys and API routes are unchanged, and existing backups still import.

**Changed**
- Privacy page: link back now says Cirk, and it describes the operator's offline recovery copies. Regression test added.
- `scripts/backup.sql` and `tests/restore-check.mjs`: logical backup of the app tables and a checksum-verified restore test.
- `LICENSE`: scoped All Rights Reserved notice for original Cirk material; LarC and third-party components excluded.
- `scripts/source-review/`: overlap checks of the curriculum against the source books.
- Name and identity: original SVG wordmark (rounded italic strokes, rose dot on the i) in the sidebar and on the sign-in page, with the tagline underneath. Lesson text, code, questions and ordinary controls keep the system and mono fonts. New app icons and a favicon. Browser titles, the PWA manifest, sign-in, access, privacy, terms and admin pages, the install button and downloaded file names (`Cirk-progress-…`) use the new name. Internal identifiers (`cstudio.*` storage keys, `X-CStudio-Owner`, `cstudio-*` cache names, the npm package name) keep the old one so nothing saved is lost.
- Supabase API keys: the server reads `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` and refuses to start with legacy JWT keys or with the two swapped. A key is sent only in the `apikey` header; `Authorization` carries the student's session token or is left out, as Supabase requires for `sb_` keys. The local Supabase stand-in now rejects a key sent as a bearer token, so a regression fails the browser tests.
- `tests/staging-hook.sql`: checks the Before User Created hook's grants, `SECURITY DEFINER` and empty `search_path`, and its answers for allowed, non-VIT, lookalike, non-Google, unlisted, closed and maintenance cases on the hosted project, then rolls back. It also runs against PGlite in `npm test`, including two deliberately broken hooks it must catch.
- `docs/DEPLOYMENT.md`: naming table, restricted beta admission before Google is enabled, exact hook schema and function, new key handling.
- Sign-in page: one line saying that sign-in happens on Google's own page, that Google may show a supabase.co address (Supabase runs Cirk's accounts), and that Cirk never sees the Google password. Google shows the Supabase project address until the OAuth app passes brand verification; see DEPLOYMENT section 4.
- Public About page at `/about`, linked from the sign-in page, describing Cirk for students and for Google's branding review.
- Optional `GOOGLE_SITE_VERIFICATION` setting adds the Search Console tag to `/` and `/about`.
- `HEAD` on `/`, `/about`, `/privacy` and `/terms` now answers like `GET` (it returned 401). Every other route keeps its GET-only checks.
- Third-party notices rewritten: LarC credit and the upstream licence texts for LLVM, wasi-libc, musl, cloudlibc, musl-fts and Emscripten, served under `/licenses/`. The original V5 notice is kept verbatim at the end.

# V6.5.1 — Pre-staging correction

A narrow correction to V6.5.0. Lesson IDs, question indexes, activity keys, section IDs and progress `version: 10` are unchanged; V6.4 and V6.5.0 progress still loads.

**Changed**
- No next-day wait after a used-up assessment. When the pass mark is out of reach, the quiz shows each used-up question with its answer and explanation and asks for one sentence per question in the learner's own words (not saved). The learner can then start a new attempt the same day. Correct graded answers stay credited, questions that still have an unused form keep their history, and reasoning credit is kept.
- Answers seen in that review are not counted as independent understanding. A question answered correctly on the day its answer was shown earns help credit: the quiz reports "Completed with help" and the learner can continue to the programming task, but the assessment does not pass. On a later day the quiz offers "Answer again", and a correct answer then is graded. Lesson XP is still awarded once, at mastery.
- Reference solutions on request. After three unsuccessful runs of their own program (or, for manually checked tasks, after checking their reported result), a learner can open the reference solution. The activity can still be finished, but it is recorded as completed with help: no XP, no daily credit, and it is not programming evidence for lesson mastery. The lesson's practice exercise done without help still is, so no lesson becomes impossible to master. The flag survives a draft reset and a merge between devices.
- 40 required tasks that assess computation, algorithms or data structures now read their data from standard input and have 4–7 cases each, including edge cases (196 cases in all). A program that prints the first expected output now fails all of them. The 20 remaining fixed-output tasks demonstrate a language mechanism with fixed values and stay as they are. The classification is in `docs/EDUCATIONAL-REVIEW.md`.
- `?route=` is honoured only on `/api/index` (the target of every `vercel.json` rewrite), and only once. On any other path the real path decides, and a repeated `route` is rejected with 400. Path-based edge rules no longer depend on a query parameter for correctness.
- `docs/DEPLOYMENT.md`: the Firewall rule is checked against Vercel's published limits for the Hobby plan (one rate-limit rule, three custom rules), with a warning about students sharing a campus IP address.

# V6.5.0 — Staging candidate

Incremental hardening of V6.4; nothing was rebuilt. Lesson IDs, question indexes, activity keys and progress `version: 10` are unchanged, and V6.4 backups still import.

**Fixed (each reproduced first)**
- The server accepted malformed nested progress (12 of 12 probes), and one such row could break the admin dashboard. Progress is now validated field by field on the server and checked again in the database; admin queries tolerate rows saved before V6.5.
- `tests/staging-rls.sql` printed results but could not fail. It now raises on the first broken invariant, and the same assertions run on PostgreSQL in CI.
- Recovery journals with notes and drafts stayed in the browser after sign-out. Sign-out now offers sync, download-and-remove, remove, or keep.
- A save conflict (HTTP 409) stopped sync. Progress now merges three ways; conflicting notes, drafts and lab files are kept as recovery copies; a reset on one device cannot be undone by another.
- P11 (B-tree) tests never ran the borrow paths; six activities did not test input rules their prompts state. Cases added from the prompts, not from the reference solutions.
- Bumping the release would have made every student re-download the 94.5 MB compiler. It is now cached by checksum.
- A lesson could be mastered with zero graded answers by revealing every form and writing a self-reviewed paragraph per question. A reasoning review now stands in for at most one question per assessment. Mastery already recorded under V6.4 is kept. An assessment passed under V6.4 through several reasoning reviews, in a lesson not yet mastered, is graded under the new rule, and the learner can start a new attempt straight away.
- Revealing a primary answer also gave away 85 correctives with the same answer; those no longer earn credit after a reveal. The reference solution appeared after any trivial attempt; it now appears once the activity is done, and revision traces the lesson example until practice is done.
- Admin aggregates could describe a single student, and activity dates had no retention limit. Migration 005 hides aggregates below five students, deletes activity dates after 400 days, returns dates instead of timestamps and validates report fields.
- A Supabase rate limit or outage signed students out. It now returns 503 and keeps the session. Cross-site requests can no longer sign a student out or start an admin export.

**Added**
- A new attempt for a struggling learner. When an assessment can no longer reach its pass mark (for example two questions with every graded form used up in a four-question lesson), the quiz says so, and from the next day the learner can start again: correct graded answers stay credited, the other questions reset with all their forms.
- Per-activity run counters and plain-language compiler hints (counts and categories only, never code).
- Admin: registrations, active students (day/week/month), weekly returning students, manual vs assessed completion, question first-try error and reveal rates, exercise failure breakdown, compiler error categories, report status and responses, per-student session revocation, migration status, an aggregate export with small counts hidden. Suspended and other denied students now see the actual reason.
- Report categories and optional technical context with an opt-out; per-account save budget and report rate limit.
- Tests: PostgreSQL (PGlite) migrations, RLS and upgrade from V6.4; browser end-to-end with the real compiler; three-way merge with mutation checks; question-bank audit with the app's grader; mutation and coverage audits of exercises; secret scan of the tree, build output and Git history.

**Changed**
- `ATOMIC_VAR_INIT` (obsolescent in C17) removed from L60 and N31.
- N20 revision question reworded so it no longer contains its answer.
- Prompt and question wording from the second education review (L03, L11, L41, L45, L12, L14, L31, L53, N20, P11 test plan); see `docs/EDUCATIONAL-REVIEW.md`.
- Compiler error categories in progress are limited to a fixed list on the client, the server and in SQL.
- Privacy page describes run counters, activity dates, what administrators see, report context and shared computers.

Not verified: live Google OAuth, a hosted Supabase project, Vercel deployment, real student use. See `docs/AUDIT.md`.

# V6.4.0 — Hardening candidate

Server-only validated saves, session revocation, maintenance/beta gates, recovery journals, notes/bookmarks, local focus timer, revision evidence grid, optional PWA, seven expanded programming activities. Production gates remain blocked.

# Release history

This is documentary history of prior delivered versions, not fabricated Git commits or tags. Earlier personal releases remain separate. The repository starts with the V6.3 deployment candidate; create an actual `v6.3.0` tag only after committing this source.

| Version | Focus |
|---|---|
| V1 | Initial standalone curriculum and manual assessment |
| V2 | Expanded course, project code and persistence |
| V3 | Advanced trees/algorithms, projects and stronger tests |
| V4 | Independent debugging tasks and broader test bank |
| V5 | Genuine Clang/LLD/WASI local compiler edition |
| V6 | Chromatic UI and hierarchical lesson navigation |
| V6.1 | Targeted learning/design fixes and Mac launcher |
| V6.2 | Integrated learning path and selectable assessment review |
| V6.2.1 | Specific hints, corrective alternatives and recovery |
| V6.3 | Automatic completion, optional revision, manual completion, printf introduction, high contrast, Google-only hosted account architecture, admin console and repository packaging |

No fabricated adoption metrics, external deployments or historical Git history are included.
