# C Studio V6.5.1 — security review

This is an engineering review with local, executable evidence. It is not a penetration test and it does not cover a live deployment: no Google OAuth client, Supabase project or Vercel deployment was available, and none was created. Nothing was pushed or deployed.

## Scope and method

- Range reviewed: `v6.4.0-import` to the V6.5 release commit (server, migrations 004–005, `src/host-sync.js`, progress validation, service worker, release checks). V6.5.1 (`v6.5.0` to `v6.5.1`) was reviewed for its own changes only: request routing, the new progress fields and the assisted-completion rules. It was not re-audited by an independent reviewer.
- An independent reviewer (a separate agent with no edit rights) audited the range and wrote probes against the real handler and against PostgreSQL 18 in PGlite with the real migrations. Each finding below was reproduced before it was fixed, and each fix has a test that fails when the fix is removed.
- A second independent review covered assessment integrity, which is a security property here because mastery and XP are the only things a student can inflate. Its findings are in `docs/EDUCATIONAL-REVIEW.md` and summarised below.
- Supabase Auth, PostgREST and GoTrue were stood in for by `tests/e2e/emulator.mjs` (fidelity notes in that file). Behaviour of the real services, their rate limits and Vercel's request handling were not tested.

## Threat model and boundaries

Untrusted visitors, student accounts, compromised/suspended sessions, a password-only attacker, malicious backup/text input, concurrent tabs/devices, and arbitrary C programs are relevant threats. Google controls identity; Supabase Auth confirms identity and session; the Node server validates the trusted user response, Google identity/verified exact domain, OAuth AMR and database eligibility. Supabase Postgres is the ownership/eligibility boundary; service-role credentials are server-only. Browser-delivered material and self-reported assessment state can be inspected or modified by its owner. Do not treat the platform as a secure exam, DRM or certified proficiency system. A compromised browser/OS, XSS or service-role key can defeat local boundaries; account-scoped localStorage is not an encrypted vault.

## V6.5 findings and dispositions

No critical or high security findings. Status is FIXED (with the test that guards it), OPEN, or ACCEPTED (documented, no code change).

| Severity | Finding | Disposition | Evidence |
|---|---|---|---|
| Medium | The privacy page promised a five-student threshold, 400-day retention and date-only activity, but SQL returned single-student aggregates, kept inactive users' dates forever and returned millisecond timestamps. | FIXED in migration 005: every per-lesson, per-question, per-activity and compiler-error aggregate needs at least five contributors; dates older than 400 days are deleted on every save, for all users; admin views return dates. | `tests/database.test.mjs` (one student: suppressed; five: shown; a 401-day date of another user removed); fails with a per-user delete. |
| Medium | Found in the two-account staging run (2026-12-09): the per-lesson Learning insights table showed studied/mastered counts for one or two students, and the aggregate export could report a one-student total, against the five-student promise on `/privacy`. | FIXED in 006 and the server: five distinct students per row, complementary suppression, a server-side re-check of every aggregate row, and export totals hidden below five contributors. | `tests/aggregate-privacy.test.mjs`; hosted check on `cirk-staging` in `docs/TEST-REPORT.md`. |
| Medium (Likely) | Every signed-in request calls Supabase Auth from Vercel's shared egress addresses. A client looping on refresh could use up the project's Auth rate limit, and a 429 used to sign students out. | FIXED in code: upstream 429 or 5xx returns 503 and keeps the session cookies. OPEN for the operator: the Vercel Firewall rate-limit rule in `docs/DEPLOYMENT.md` section 5, step 5, checked against Vercel's published Hobby limits (one rate-limit rule, three custom rules). It protects the shared Supabase limit; it is not an authorisation boundary. The real Supabase limit was not measured. | `tests/routes.test.mjs` "auth outages are not sign-outs" (429, 500, 503 on both the access-token and refresh paths). |
| Low | The V6.4 `report_student_issue` RPC was still callable directly and skipped the server's report checks. | FIXED in 005: revoked from `public`, `anon` and `authenticated`; `submit_issue_report` checks the content ID and context patterns itself. | `tests/database.test.mjs`: legacy RPC gives `permission denied`; bad content and context are rejected. |
| Low | A conflict copy with key `__proto__` passed validation, and "Use this version" then wrote to `Object.prototype`. | FIXED: conflict keys must match the activity/section/lab key pattern in `cleanUI`, in the server schema and in `conflictTarget`, which also uses `Object.hasOwn`. | `tests/progress-schema.test.mjs`, `tests/merge.test.mjs`. |
| Low | Cross-site top-level GETs could sign a student out (`/auth/start` clears cookies) or write an admin export audit row. | FIXED: both refuse `Sec-Fetch-Site: cross-site` (redirect to `/`, and 403). | `tests/routes.test.mjs`. |
| Low | A three-way merge could pair one device's code with the other device's verification flags, so unverified code showed as verified. | FIXED: when the code differs, the evidence fields come from the same side as the code. | `tests/merge.test.mjs` "verification evidence stays with the code it verified". |
| Low | A student could plant arbitrary compiler-error category names on the admin dashboard. | FIXED: categories are limited to the engine's nine names in `cleanState`, the server schema and the 005 SQL, and shown only from five students. | `tests/progress-schema.test.mjs` keeps the three lists equal and rejects other names. |
| Info | `/?error=constructor` printed an inherited property. | FIXED: `Object.hasOwn(DENIED, e)`. | `tests/routes.test.mjs`. |
| Info | `check-release` missed bare, template-literal and `new URL()` references to `tests/`. | FIXED; a planted bare import is reported. Variable `import(m)` is still not detectable by a pattern; `vercel.json` `includeFiles` keeps `tests/` out of the function bundle. | Manual mutation run (planted import reported, then removed). |
| Low | The handler honoured `?route=` on any path, so `/privacy?route=/api/...` ran an API route under a path a path-based edge rule would not match. Authorisation was unaffected. | FIXED in V6.5.1: `route` is honoured only on `/api/index` (the target of every `vercel.json` rewrite) and only once; a repeated `route` returns 400. RESIDUAL, BLOCKED until staging: if Vercel lets a client's `route` replace the rewrite's own when it merges query strings, a request to `/app?route=/terms` would run `/terms`. Vercel does not document the precedence. Every route still checks its own session, and the Firewall rule also matches the `route` parameter. DEPLOYMENT section 7 has the curl checks. | `tests/routes.test.mjs` "the route parameter is honoured only once, and only on the rewritten function path" (fails when the change is reverted; also checks every rewrite in `vercel.json` has the accepted form). |
| Info | A deeply nested request body returns 503 instead of 400 (`JSON.stringify` RangeError). No crash. | ACCEPTED. | Reviewer probe. |
| Info | On activation the service worker copies the V6.4 compiler files into the new compiler cache without re-hashing them. | ACCEPTED: same origin, allowlisted paths only, and the worker checks the compiler's own manifest at load. Clearing site data removes them. | `tests/pwa.test.mjs` carry-over tests. |

### Assessment integrity (from the education review)

| Severity | Finding | Disposition |
|---|---|---|
| High | Revealing every form of every question and writing one self-reviewed paragraph per question mastered a lesson with zero graded answers. | FIXED: a reasoning review stands in for at most one question per assessment. Mastery recorded under V6.4 stays valid. `tests/assessment.test.mjs`. |
| High | The reference solution appeared after any 15-character attempt and could be pasted for browser-verified credit; revision traced it before practice was done. | FIXED: the reference appears once the activity is done; revision traces the lesson's own example until practice is done. `tests/assessment.test.mjs`. |
| Medium | 85 correctives share the primary's answer, so revealing the primary gave away the corrective. | FIXED: an answer revealed at an earlier stage earns no credit later and is not offered as a fresh chance. |
| Regression found in this release | With the cap, a learner who used up every graded form of two questions in a four-question lesson (27 lessons need 4/4) could never pass, and revision (which needs every question) had the same trap. | FIXED in V6.5.0 with a next-day new attempt; V6.5.1 replaced the wait with a same-day attempt after a written review, with help credit for answers seen that day (row below). `tests/assessment.test.mjs`, `tests/browser/assessment.test.mjs`. |
| Medium | In 55 lessons every required coding task could be passed by a program that prints the expected output. | FIXED in V6.5.1 for the 40 tasks that assess computation, algorithms or data structures: input-driven cases; a hard-coded program now fails each of them (`tests/wasm-suite.mjs`). ACCEPTED for 20 fixed-output tasks that demonstrate a language mechanism with fixed values; classification in `docs/EDUCATIONAL-REVIEW.md`. Mastery also needs the graded concept assessment. |
| Medium (V6.5.1 design) | Same-day retries after a used-up assessment could let a learner pass by answering from the review they had just read. | Mitigated: a question answered on the day its answer was shown earns help credit only and does not count toward the pass mark; it counts when answered again on a later day. `tests/assessment.test.mjs`, `tests/browser/assessment.test.mjs` (both fail when the check is removed). |
| Medium (V6.5.1 design) | Reference solutions are now available on request, so a copied program could pass the tests. | Mitigated: the reference opens only after three unsuccessful runs (or a checked manual result), the activity is then recorded as completed with help (no XP, no daily credit, not mastery evidence), and the flag survives a draft reset and a device merge. A learner can still delete the flag by editing local state, as with any self-reported progress. `tests/assessment.test.mjs`, `tests/merge.test.mjs`, `tests/browser/e2e.test.mjs`. |

All progress is self-reported by the browser. A student who edits their own local state or backup can still claim anything; the server validates shape, not learning. This is stated in DEPLOYMENT and on the privacy page.

## Authorization matrix (intended policy, not live enforcement evidence)

| Route / operation | Allowed identity | Protection |
|---|---|---|
| `/`, `/privacy`, `/terms`, OAuth start/callback | Public | No private curriculum or account data; PKCE verifier, configured exact origin, provider code exchange; invalid/missing callback denied. |
| `/compiler/*`, `/wasi/*`, worker/engine, icons, manifest | Public static | No user data or private HTML. Cache allowlist excludes all private requests. |
| `/app`, `/api/student/session`, `/api/student/sessions`, `/api/student/reports` | Eligible verified Google VIT user | Provider + session eligibility; own state and own reports; no-store. |
| `/api/student/progress` | Same eligible identity | POST origin, account-header consistency, validated payload, server-derived UUID/session, CAS. |
| `/api/student/revoke`, `/revoke-others` (under student API) | Eligible owner | Same-origin and own session RPC; cannot revoke current via other-session action or another user's session. |
| `/api/student/report` | Eligible user | Same-origin/owner; fixed categories, content-ID and context patterns checked in the server and again in `submit_issue_report` (005); 10 per hour under an advisory lock; plain text. The V6.4 `report_student_issue` RPC is revoked (005). |
| `/api/student/clear-progress`, `/delete` | Eligible owner + recent OAuth | Confirmation; revision fence for clear; administrator self-delete denied until deprovisioned. |
| `/auth/signout` | Current session (or clear stale cookies) | POST same-origin, revoke app session and attempt provider logout; clear cookies. |
| `/admin` | Configured verified admin UUID | Secondary password unlock for protected content. |
| `/api/admin/export` | Eligible configured UUID + valid unlock | GET refused with 403 when `Sec-Fetch-Site: cross-site`; aggregates only, counts under five hidden. |
| `/api/admin/unlock` | Configured eligible UUID | DB rate slot, salted scrypt, HMAC token bound to current session for 15 min. |
| `/api/admin/data`, `/controls`, `/status`, `/report`, `/announcement`, `/delete` | Eligible configured UUID + valid unlock | Server checks every request, origin for mutations, service-only DB access, admin password recheck on delete, audit. |
| `student_progress` SELECT | Eligible JWT owner | RLS `auth.uid()` + `student_eligible()`. No browser INSERT/UPDATE/DELETE. |
| `announcements` SELECT | Eligible user | Published rows only. No client writes. |
| `issue_reports` | No direct student table access | Own-report read RPC, bounded report write RPC; admin service access. |
| `private.*` tables and service RPCs | Server service role / privileged DB operator | Private schema grants revoked; service-only RPC execution; no browser admin role mutation. |
| `hook_vit_google` | Supabase Auth hook role | Google/provider-domain gate, registration and beta restriction. |

Ordinary verified students are not administrators even if they know the admin password. External, unverified, expired, revoked and suspended sessions are intended to fail all private eligibility checks. Admin routes are not a frontend visibility feature. Unknown routes default to denial/not found. Actual SQL execution, privilege inspection, real Supabase token validation, Google callbacks, replay and refresh races still need isolated staging verification.

## Remaining risks and release blockers

- **Not verified against real services.** Supabase Auth schema details (`auth.sessions.not_after`, AMR claims), RLS on a hosted project, Google OAuth with VIT accounts, token refresh races, and Vercel's request handling were exercised only through the PGlite database and the local emulator. A difference in the hosted Auth schema can deny legitimate students. Run `tests/staging-rls.sql` (it now raises on the first broken invariant) and the acceptance list in DEPLOYMENT section 7 with two consenting VIT accounts and one non-VIT account. Do not disable RLS or widen grants to work around a failure.
- **Auth rate limit.** Until the Firewall rule exists and the Supabase limit is known, one misbehaving client can make sign-in unavailable for everyone (students stay signed in and see 503, but cannot refresh).
- **Shared computers.** Sign-out offers sync, download-and-remove, remove or keep; local storage is not encrypted and another user of the same OS profile can read anything kept.
- **Offline devices** cannot receive a revocation or suspension until they next contact the server. Downloaded curriculum cannot be recalled.
- **Compiler sandbox.** The WASI imports expose a bounded in-memory filesystem, stdout/stderr and limited memory, and no host storage or network. This was reviewed, not exploit-tested, and the upstream compiler/sysroot supply chain was not audited.
- **Operator access.** Anyone with the Supabase secret key (or the legacy service-role key, which the server no longer uses) can read raw progress, including notes and drafts. The dashboard never shows them, but that is a policy, not a technical barrier.
- **Retention outside the app.** Provider logs and backups follow Supabase and Vercel policies; account deletion does not remove them immediately.

## Required adversarial acceptance on staging

Eligible, external and unverified Google accounts; a lookalike domain and a subdomain; callback replay; expired and revoked sessions; two students trying each other's progress, reports and session RPCs with their own JWTs over PostgREST; suspension while signed in; admin UUID without the password and password without the UUID; cross-origin POSTs and cross-site GETs; a malicious backup and text inputs; Back after sign-out on a shared browser; two devices with conflicting edits; a fast loop against `/api/` and `?route=` to confirm the Firewall rule. Record each result as PASS, FAIL or BLOCKED in `docs/TEST-REPORT.md`.

## Aggregate privacy: limits of migration 006 (V6.6.1 review)

Migration 006 and the server check make every published per-lesson, per-question, per-activity and compiler-error row come from at least five distinct students, and withhold one extra row when a single group in a table is small. This is a minimum-group-size rule, not anonymisation. What it does not prevent:

| Risk | Example | Status |
|---|---|---|
| Comparing totals over time | Lesson L07 shows 5 mastered on Monday and 6 on Tuesday; if the operator knows that only one student studied in between, that student's result is revealed. Every refresh of the dashboard and every export is a new snapshot. | ACCEPTED for the private beta. No rounding, noise or fixed reporting periods. |
| Changing populations | A student joins or deletes their account; the next snapshot differs by exactly that student's contribution. | ACCEPTED, same reason. |
| Overlapping tables | A lesson with 7 students and its Q0 row with 5 answers implies that 2 students started the lesson without answering Q0. This gives the size of a small group, not who is in it, unless combined with other knowledge. | ACCEPTED. Complementary suppression covers one small group per table, not every combination across tables. |
| Several small groups | With two or more small groups in one table, subtracting gives their combined count (still a small group, but not a single one). | ACCEPTED. |
| The operator's own view | The student list already shows each student's completion counts, last active date and status. The rule protects the insights tables, screenshots and exports, not against the operator, who manages individual accounts by design. | By design; stated on `/privacy`. |

`/privacy` now says the threshold reduces what totals reveal and is not a guarantee of anonymity. If aggregates are ever shared beyond the operator (a report to faculty, a public summary), use exports taken at fixed, infrequent dates, round counts (for example to the nearest 5), and do not publish successive snapshots. These are recommendations, not implemented features.

