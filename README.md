# Cirk

*C but kirkified.*

**A C17 learning platform for VIT students, with a real C compiler that runs inside the browser.**

**Live:** https://cirk.vercel.app (sign-in needs a `@vitstudent.ac.in` Google account)

This repository is a sanitized public snapshot of the deployed V6.6.1 application, published as a portfolio piece. Development happens in a private repository; its full history, internal test records and operations notes are not included here.

Cirk is an independent student project. It is not run, endorsed or reviewed by VIT.

| Learning path | Writing and testing a program |
|---|---|
| ![Learning path](docs/screenshots/v661-path.png) | ![Program compiled and tested in the browser](docs/screenshots/v661-compiler.png) |
| **Lesson reading** | **Phone layout** |
| ![Lesson page](docs/screenshots/v661-lesson.png) | ![Lesson on a phone-sized screen](docs/screenshots/v661-mobile.png) |
| **Sign-in** | **Non-VIT account refused** |
| ![Sign-in page](docs/screenshots/v661-login.png) | ![VIT mail required](docs/screenshots/v661-domain-rejected.png) |

Screenshots come from the V6.6.1 code running on the local test harness with synthetic accounts, not from real students.

## What it does

- **96 lessons in 10 units**, from a first program through arrays, functions and memory to abstract data types, sorting, recursion, trees and graphs. Each lesson has reading sections, a concept assessment, guided and independent programming, and debugging practice. There are also 20 cumulative projects.
- **Assessment that corrects instead of only scoring.** A wrong answer leads to a short corrective review and a different question. Revealed answers and reference solutions are recorded as help, not as mastery.
- **Compile and run C17 in the browser.** Clang and LLD 20.1.2, compiled to WebAssembly, build the student's program in a Web Worker, and it runs on a WASI runtime with execution limits. Exercise tests check output and exit status. No student code runs on the server.
- **Progress that follows the student.** Progress, drafts, notes and bookmarks are saved to the student's account and merged across devices. A real conflict produces a recovery copy instead of silent loss, and edits made offline are kept until the connection returns.
- **Account controls.** Export, delete study data, delete the account, and a sign-out option that leaves nothing behind on a shared computer.
- **Operator dashboard.** Suspend or restore accounts, revoke sessions, answer issue reports, post announcements, and see learning statistics. The account list shows each student's address, dates of activity and completion counts (lessons mastered, activities and projects completed). Per-lesson, per-question, per-activity and compile-error statistics are computed in the database and appear only for groups of at least five distinct students; when exactly one group is below five, one more group is withheld so the hidden one cannot be worked out by subtraction. Students' notes and code drafts are never shown to the operator.

## How it works

```text
Browser                               Vercel (Node serverless)          Supabase (Postgres + Auth)
-------                               ------------------------          --------------------------
Lessons, editor, assessment  -HTTPS-> server/backend.mjs                Auth: Google OAuth with PKCE
Web Worker: clang.wasm, lld.wasm      - HttpOnly session cookies        Sign-up hook: only verified Google
  and a WASI runtime                  - VIT identity checks               @vitstudent.ac.in accounts
Service worker caches the compiler    - revision-checked progress API   Row-level security: each student
                                      - admin routes (Google + password)  reads and writes only their row
```

- **Sign-in:** Google, through Supabase Auth with PKCE. A database hook refuses any account that is not a Google account with an exact `@vitstudent.ac.in` address, and the server checks the verified identity again on every request. Other accounts see "VIT mail required."
- **Data:** one versioned progress document per student. The server validates its structure and writes only against the expected revision, so concurrent saves cannot overwrite each other. Postgres row-level security keeps students apart even if the server were bypassed.
- **Administration:** the operator needs their Google account and a separate admin password. An unlock lasts 15 minutes, and every admin action is written to an audit log.

## Stack

Vanilla HTML, CSS and JavaScript · Web Workers · WebAssembly, WASI, Clang/LLD 20.1.2 · Node.js 24 serverless handler on Vercel · Supabase Auth and Postgres with RLS · Google OAuth · Node test runner, Playwright, PGlite · GitHub Actions.

There is no front-end framework and no runtime npm dependency. The two dev dependencies are PGlite (Postgres for tests) and Playwright (browser tests).

## Run it locally

Needs Node.js 24.

```sh
npm ci
npm test               # unit, route, merge, question-bank, migration and RLS tests
npm run build
npm run test:browser   # real Chrome, real compiler, local Postgres (PGlite); no accounts needed
```

The browser tests start the whole app on `localhost` with an emulated Supabase, so it runs without any cloud account.

**One file is withheld.** `public/compiler/index.js`, the compiler integration adapted from LarC, is not in this repository (see [Credits and licence](#credits-and-licence)). Without it the in-browser compiler does not start, so `npm run test:browser` and the compiler suites cannot run from this snapshot. `npm test` and `npm run test:db` do not need it. The live site includes the file.

To run against your own Supabase project, copy `.env.example` to a private `.env` and fill in your own values: Supabase URL and keys, a Google OAuth client configured in Supabase, the admin user id, and an admin password hash from `npm run hash-admin`. Apply `supabase/migrations/` in order, then run `npm run dev`. The full setup is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). No real keys are in this repository.

## Testing

Results for V6.6.1 (commit `50e61b6`), from [docs/TEST-REPORT.md](docs/TEST-REPORT.md):

| Suite | Result |
|---|---|
| Unit and route tests (`npm test`) | 91 / 91 |
| Database migrations and RLS (`npm run test:db`) | 17 / 17 |
| Browser end-to-end with the real compiler (`npm run test:browser`) | 19 / 19 |
| Compiler suite (`node tests/wasm-suite.mjs --all`) | 373 groups, 1,163 case executions, 0 failures |
| Compile-error hints (`node tests/debug-negative.mjs`) | 78 / 78 |
| Compiler file checksums | 24 / 24 (in this snapshot the withheld file is reported missing) |

On the hosted app, two real VIT accounts were used to check sign-in, refusal of a personal Gmail account, isolation between students, sync across devices, suspension and restore, account deletion, issue reports, and backup and restore. Automated CI (GitHub Actions) runs in the private development repository; it is switched off in this public snapshot, which cannot run the browser and compiler suites without the withheld file.

## Known limitations

- Google's sign-in page names a `supabase.co` address instead of "Cirk", because sign-in goes through Supabase's domain. Cirk's sign-in page explains this. A custom auth domain would fix it but is a paid add-on.
- Runs on free plans (Vercel Hobby, Supabase Free). Heavy use could reach their monthly limits; the operator can then switch to an allowlist or maintenance mode.
- The compiler download is about 29 MB on first use per device, then cached.
- The five-student threshold applies to the learning statistics, not to the account list, which the operator needs to manage accounts. The threshold and the extra suppression reduce what totals reveal; they are not a guarantee of anonymity.
- Progress is saved by the student's browser, so it is a study record, not an exam result.

## Credits and licence

- The compiler integration and its WebAssembly toolchain files come from LarC, which the author co-founded. LarC's own integration code (`public/compiler/index.js`) is used on the live site with verbal permission from LarC. That permission has not been confirmed in writing for public GitHub distribution, so the file is left out of this repository. The upstream toolchain files are included under their own licences. See [docs/LICENSING.md](docs/LICENSING.md).
- Clang/LLD (Apache-2.0 with LLVM Exceptions), wasi-libc, musl, cloudlibc, musl-fts, the Emscripten loaders and `browser_wasi_shim` keep their own licences. See [public/THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt) and `public/compiler/`.
- Built with AI assistance (Claude). Product decisions, testing with real accounts and operation are the author's.
- **Licence:** all rights reserved for the original Cirk material ([LICENSE](LICENSE)). The code is shown as a portfolio project, not released as open source. Third-party components stay under their own licences.

Version history: [CHANGELOG.md](CHANGELOG.md). Security reports: [SECURITY.md](SECURITY.md).
