# Test report (public summary, V6.6.1)

Release V6.6.1. The full report with per-account evidence is kept in the private development repository because it describes real test participants.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Unit, route, merge, question-bank and migration tests | `npm test` | 91 / 91 |
| PostgreSQL migrations and row-level security (PGlite) | `npm run test:db` | 17 / 17 |
| Browser end to end: real Chrome, real compiler, emulated Supabase | `npm run test:browser` | 19 / 19 |
| Compiler suite over every activity | `node tests/wasm-suite.mjs --all` | 373 groups, 1,163 case executions, 0 failures |
| Compile-error hints | `node tests/debug-negative.mjs` | 78 / 78 |
| Compiler and runtime file checksums | `cd public && shasum -a 256 -c COMPILER-SHA256.txt` | 24 / 24 on the release (in this snapshot the withheld LarC integration file is reported missing) |
| Release structure and secret scan | `node scripts/check-release.mjs` | pass (pattern-based, not proof) |

CI (GitHub Actions) runs the unit and browser suites on every push. Tests are written so they fail when the behaviour they check is removed; the route test for administrator self-deletion, for example, fails on V6.6.0.

## Hosted acceptance (live site, December 2026)

Run on the live site with the operator's account and two consenting VIT student testers. Each check was done with real Google sign-in.

| Area | Result |
|---|---|
| VIT Google account signs in; personal Gmail refused with "VIT mail required." and no account created | Pass |
| One student cannot read or overwrite another's progress (app and direct database access) | Pass |
| Progress sync across two devices | Pass |
| Suspension and restore from the dashboard; suspended student refused | Pass |
| Student self-deletion and operator deletion remove all of that student's rows | Pass |
| Operator cannot delete their own account | Pass (automated; not attempted live) |
| Issue report from a student reaches the dashboard | Pass |
| Logical backup and restore check against a live checksum | Pass |
| Aggregate statistics hide groups smaller than five students | Pass |
| C17 program compiles and runs on the live site | Pass |

Not verified: end-to-end registration of a brand-new account after launch (checked at the sign-up hook only), and which Vercel Firewall rule logged a test burst (needs a paid analytics plan).
