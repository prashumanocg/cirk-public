# Architecture and trust boundaries

## Identity and private learning data

```mermaid
flowchart LR
 B[Browser] -->|Google sign-in link| F[Vercel Node handler]
 F -->|PKCE redirect| S[Supabase Auth]
 S --> G[Google OAuth]
 G --> S
 S -->|Authorization code| F
 F -->|Exchange code + verifier| S
 F -->|Validate current user and OAuth session| S
 F -->|Eligibility RPC with user JWT| DB[(Postgres + RLS)]
 F -->|HttpOnly session cookies + private HTML| B
 B -->|Same-origin save + revision| F
 F -->|Server-only save RPC, trusted uid/sid + CAS| DB
```

- `server/security.mjs`: exact domain, verified Google identity record and confirmation, OAuth claims after trusted provider validation, admin UUID and password checks, request validation.
- `server/backend.mjs`: OAuth exchange and session refresh; no unauthenticated curriculum route. Cookies are HttpOnly, same-site; Secure/host-prefixed under HTTPS. Same-origin checks on mutations and no-store protected responses.
- `supabase/migrations/001_platform.sql`: signup hook, provider-managed identity and session eligibility, own-row read policies and compare-and-swap writes. Client cannot set owner or admin role. Service-only functions are revoked from ordinary authenticated users.
- `src/host-sync.js`: account-specific pending local state, debounced saves, explicit conflict/export/restore, account-change and sign-out handling. Credentials are not accessible to JS; learning state/drafts are personal data. Concurrent writes use a revision number. No hidden automatic merge.
- Admin privileges require immutable configured UUID, current account eligibility and independently verified scrypt password. Fifteen-minute HMAC authorization bound to session ID, DB attempt counter. Service-role operations execute only behind server checks. A suspended account loses eligibility on new protected requests. Previously delivered HTML cannot be recalled from an authorized browser.

## Genuine compiler execution

```mermaid
flowchart TD
 A[Student editor] -->|source, input and test cases| W[Dedicated browser worker]
 W --> C[Clang WASM: C17 to object]
 C --> L[LLD WASM: link using WASI sysroot]
 L --> R[WASI runtime: instantiate program]
 R --> O[Actual stdout stderr and exit status]
 O --> T[Test comparison in worker]
 T --> U[Current-source verification and UI]
 U --> P[Learning progress save; optional draft sync]
 S[Static toolchain assets] --> W
```

There is no server-side arbitrary code execution, compiler API or external submission service. Only the chosen learning state and draft are synchronized. Runtime limits and the original worker lifecycle are preserved; not all native C facilities are supported. Static assets are intentionally public and independently cacheable; the curriculum and private APIs are not. Finite tests and browser-owned educational data are not tamper-proof proof of correctness. No student usage or private drafts are embedded in portfolio output.

## Build and deployment

`src/shell.html` and JSON/CSS/JS sources assemble into a private template. `scripts/build.mjs` validates assembly; the handler assembles the same sources at module initialization. The generated `src/learning.html` is ignored by Git. Vercel serves `public/` separately and rewrites only known application routes to the Node entry point. Runtime code is never in a function payload. The source tree is intentionally organized by data, frontend, account sync, server, database, tests and documentation rather than duplicating previous HTML releases.

## Boundaries still requiring staging verification

Provider identity shape and OAuth AMR, real Google consent/callback, database RLS and hook execution, runtime content types/CSP in Vercel, refresh and multi-device behavior, real browser compiler execution with the protected application, macOS launcher. See deployment checklist. The student state is not server-certified and admin aggregates are only self-reported progress; no invasive reading-time or keystroke tracking is performed.

## V6.4 changes

- Public-only cache: exact allowlist, no authenticated responses, no private offline launch.
- Per-document journals preserve competing edits; no automatic takeover or merge.
- Database eligibility incorporates provider identity, session record, revocation and operator controls. Server validates ownership and JSON before invoking the service-only write RPC.
- Account-level sessions show creation and revocation state; no fingerprints. Notes and bookmarks travel in progress JSON; no separate analytics or timer telemetry.
