# Cirk V6.6.0 — Private deployment guide

**Release candidate, not a deployed service.** Configure and test a private staging deployment before inviting students. This guide assumes you own the GitHub, Vercel, Supabase and Google Cloud projects. The source ZIP is the repository: do not deploy the separate personal HTML or compiler ZIP. No institutional endorsement is implied.

Cirk was called C Studio until V6.6.0. Names used for new infrastructure:

| Where | Name |
|---|---|
| Application / tagline | Cirk / C but kirkified |
| GitHub repository | `cirk` (renamed from `c-studio`, same history) |
| Supabase organization / staging / production | `Cirk` / `cirk-staging` / `cirk-production` |
| Vercel project and preferred URL | `cirk` / `cirk.vercel.app` if available |
| Google OAuth app name | Cirk |

Internal identifiers keep the old name on purpose: browser storage keys `cstudio.*`, the `X-CStudio-Owner` header, cache names `cstudio-*`, the npm package name and migration history. Renaming them would invalidate saved work or caches for no gain.

## 0. Owner actions: the smallest path to live staging

Everything below needs your accounts; none of it was done for you.

1. Create a private GitHub repository and push this one (section 2). Turn on secret scanning and branch protection with the `Validate` workflow required.
2. Create a dedicated Supabase staging project. Run `001`–`006` in order, restrict admission, run `tests/staging-hook.sql`, then configure the Before User Created hook and Google-only sign-in (section 3).
3. Create the Google OAuth web client with the Supabase callback (section 4).
4. Import the repository into Vercel, set the environment variables (section 5), deploy, then sign in once with your own VIT account.
5. Copy your user UUID into `ADMIN_USER_ID`, generate `ADMIN_PASSWORD_HASH` with `npm run hash-admin` and a fresh `ADMIN_SESSION_SECRET`, redeploy.
5a. Add the Vercel Firewall rate-limit rule for `/auth/*` and `/api/*` (section 5, step 5). It is defence in depth for Supabase's Auth rate limit, not a security boundary: routing and authorisation are enforced in the handler.
6. Run `tests/staging-rls.sql` in the SQL editor and the acceptance checks in section 7 with two consenting VIT students and one non-VIT account.

Steps 1–5 take one sitting if the VIT Google Workspace allows third-party sign-in. Step 6 is what turns release gates 3, 5 and 6 from BLOCKED to PASS.

## 1. Before publishing

- Confirm a real `@vitstudent.ac.in` account can sign into a third-party Google OAuth application. Google Workspace administrators can block third-party applications, even those requesting basic identity only. An OAuth hosted-domain hint does not prove eligibility. If VIT blocks the app, consult institutional IT; do not enable an alternative login or bypass their controls.
- You reported permission from your friend and teacher. Confirm in writing that permission includes hosted distribution and, separately, public source distribution. Review all compiler/sysroot upstream notices, rights to LarC-derived code and educational adaptations. Keep GitHub private and access restricted until this is resolved. See `docs/LICENSING.md`.
- Review your hosting plan's current limits and eligibility. Vercel Hobby is for personal noncommercial use; verify whether your student platform qualifies. This package uses a ~90 MiB raw compiler toolchain with files under 100 MB, not a 30 MB deployed runtime. The static binaries must not be bundled into a serverless function. Egress grows with users and cold compiler loads. Supabase's Free plan has limited database, bandwidth and auth quotas; check current usage and pricing. Do not assume unlimited free hosting.

## 2. Prepare a private GitHub repository

This folder is already a Git repository with the V6.5 history on `main` (the imported V6.4 archive is tagged `v6.4.0-import`). Install Node.js 24 if needed (only for development and deployment, not for students). Run:

```sh
npm ci
npm test
npm run build
node scripts/check-release.mjs
```

The build reconstructs `src/learning.html` from private source modules. No unrestricted learning HTML is emitted into `public/`. The generated file is ignored by Git. `public/` is for compiler/runtime assets and notices only. `check-release` also scans the working tree, the build output and every commit for known secret formats.

Create a **private**, empty GitHub repository, then from this folder:

```sh
git status
git remote add origin https://github.com/YOUR-NAME/YOUR-PRIVATE-REPO.git
git push -u origin main
git push origin v6.5.0
```

Check `git status` is clean first. Never commit `.env`, credentials, hashes generated for your admin password, account exports, private progress backups or logs containing sessions; `.gitignore` and `check-release` guard the common cases but do not replace looking. GitHub's standard per-file size limit is 100 MiB; the largest binary (`clang.wasm`) is 42.6 MB. Prior versions are documented in `CHANGELOG.md`; no invented historical commits/tags are included. Keep the personal version outside this repository.

## 3. Supabase database
1. Create a dedicated Supabase project for staging (`cirk-staging` in the `Cirk` organization, Free plan, region chosen once and permanent). Never share it with another app.
2. Open SQL Editor (`/dashboard/project/_/sql/new`), paste and run the migration files in numerical order (`001_platform.sql`, `002_hardening.sql`, `003_platform_controls.sql`, `004_v65_integrity.sql`, `005_v65_review_fixes.sql`, `006_aggregate_suppression.sql`), once each, in a new query tab per file. For an existing V6.4 database run only `004` and then `005` after a protected backup; for V6.3 run `002`–`005`. `004` and `005` are safe to re-run, keep existing progress and revisions, and are tested on PostgreSQL over a populated V6.4 database (`tests/db-upgrade.test.mjs`). No further migration is needed for the signup hook: `003` creates `public.hook_vit_google`, grants it only to `supabase_auth_admin` and revokes it from `public`, `anon` and `authenticated`.
3. Restrict admission straight away. `003` starts with registration open to every verified VIT Google account; for staging, limit it to named accounts (lower-case addresses, typed in the SQL Editor, never pasted into chats or tickets):
   ```sql
   update private.platform_controls
      set maintenance=false, registration_open=true, beta_only=true,
          beta_emails=array[lower('YOUR.NAME@vitstudent.ac.in')]
    where id;
   select maintenance, registration_open, beta_only, cardinality(beta_emails) from private.platform_controls;
   ```
   The same list gates sign-up (hook), every request (`student_eligible()`, `platform_access()`) and the admin dashboard. Add consenting testers later from `/admin` or by repeating the update with all addresses.
4. Run `tests/staging-hook.sql` in a new SQL Editor tab. It checks the hook's grants and settings and calls it with allowed and rejected identities, then rolls back. Success is the notice `STAGING HOOK CHECKS PASSED`.
5. Under Authentication > Auth Hooks, add the **Before User Created** hook, type **Postgres**, schema **`public`**, function **`hook_vit_google`**, and enable it. It rejects non-Google providers, any address that is not exactly `…@vitstudent.ac.in`, accounts outside the beta list, and all sign-ups while registration is closed or maintenance is on, before the user is created. The application still checks provider-verified identity and account status on every protected request, and `student_eligible()` enforces it again in the database; the hook is an extra gate, not the only one. If your project's identity schema or OAuth session claims differ, stop and investigate; do not weaken checks.
6. Under Authentication > Sign In / Providers, enable Google only, and only after steps 3–5. Disable Email (including password, OTP and magic link), phone, anonymous sign-in, and every other identity provider. Leave "Allow new users to sign up" on (the hook decides who may). Do not enable manual identity linking or allow unverified email changes. Do not configure SMTP for this Google-only flow.
7. API keys: Settings > API Keys. The server uses the **publishable** key (`sb_publishable_…`) and a **secret** key (`sb_secret_…`); legacy `anon`/`service_role` JWT keys are not used and are rejected at startup. Create a dedicated secret key for the Vercel deployment (name it `vercel-cirk`) so it can be rotated alone. Copy keys only into Vercel's environment settings, never into chat, screenshots, files or the repository. The server sends a key only in the `apikey` header; `Authorization` carries a user's session token or is omitted.

## 4. Google Cloud OAuth setup

Open the Google Cloud console and select a project you control. In Google Auth Platform (or APIs & Services > OAuth consent screen):

1. Branding: app name **Cirk**, your genuine support and developer-contact email, and your actual application home page and privacy-policy URL (e.g. `https://YOUR-PROJECT.vercel.app/privacy`). Use only a logo you own. Set `OPERATOR_CONTACT` in the private deployment environment to a genuine support email before release. Google may require domain verification/ownership and a proper privacy policy. If you cannot verify a Vercel subdomain as required for your particular configuration, use a domain you own.
2. Audience: **External** for a project outside the VIT Workspace organization. Internal is only appropriate when the Google Cloud project belongs to the same managed Workspace and the administrator allows it. During Testing add consenting VIT test users in the Google test-user list if required; test-user limits and refresh-token lifetime restrictions can apply. Do not select Internal simply to force VIT membership.
3. Data Access: request `openid`, email and profile only. No Gmail/Drive/portal scopes. Basic identity scopes generally do not require sensitive/restricted-scope verification, but Google may still require branding, domain, policy or app verification for production. Follow the current console requirements; do not promise approval or persistent sessions before testing. Publish to Production only once the OAuth app and privacy policy satisfy Google's applicable requirements and institutional authorization is confirmed.
4. Clients > Create client > Web application. Set Authorized JavaScript origins to your actual app origins, without path or trailing slash:
   - `https://YOUR-PROJECT.vercel.app` (replace with final deployment origin)
   - `http://localhost:3000` for local development if used.
   - Add the Supabase origin if requested by its current Google integration instructions: `https://YOUR-PROJECT-REF.supabase.co`.
5. Authorized redirect URIs: add **`https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`** (copy the exact callback shown in Supabase's Google provider settings). This is Google's redirect target, not the Cirk callback. If using a custom Supabase Auth domain, use its exact callback instead. Copy the OAuth client ID and secret into Supabase's Google provider settings and save. Never place the OAuth client secret in Vercel's public assets or GitHub.
6. In Supabase Authentication > URL Configuration set Site URL to `https://YOUR-PROJECT.vercel.app` and Additional Redirect URLs to the exact `https://YOUR-PROJECT.vercel.app/auth/callback` and, if used, `http://localhost:3000/auth/callback`. Avoid wildcard redirects in production. These are the app return URLs after Supabase completes Google OAuth. The server uses PKCE and the trusted Auth `/user` response; it checks the verified Google identity, exact email domain, confirmation, provider and current OAuth session, then the database eligibility RPC. `hd=vitstudent.ac.in` is only an account-selection hint.

If a personal Google account is used, the app denies access and displays **VIT mail required.** The Continue with Google button requests account selection again. A real institution account may still fail because of Google Workspace restrictions, an unapproved app, a disabled provider or hook, or redirect mismatch. Never collect the student's Google password to work around this.

### Sign-in branding and student trust (pre-launch checklist)

On Google's sign-in page students see "to continue to YOUR-PROJECT-REF.supabase.co", because the OAuth redirect goes to Supabase. That address looks unfamiliar. What each option costs, checked against Google's and Supabase's documentation on 2026-12-08:

| Option | Shows Cirk's name? | Cost and conditions |
|---|---|---|
| Note on Cirk's sign-in page (done in V6.6.0) | No, but explains the address | Free. States that Google handles the password and Cirk never sees it. |
| Fill in Branding (name **Cirk**, logo, home page, Privacy, Terms, support email) while the app is in Testing | No. Google: "Without verification, only your application domain will be visible to users." | Free. Logo changes need no verification while in Testing. Worth doing now so the later review starts complete. |
| Brand verification | Yes, name and logo | Free, but only for an External app that is **published** (owner's approval). Google requires every domain tied to the consent screen and credentials, redirect URIs included, to be verified in Search Console. Both `vercel.app` and `supabase.co` are on the Public Suffix List, so `cirk.vercel.app` can be verified (URL-prefix property, HTML tag), but the redirect host `YOUR-PROJECT-REF.supabase.co` is its own domain that only Supabase controls. Likely blocked for that reason; confirm by trying to add it under Authorized domains. Google also refuses a home page that is only a sign-in page. |
| Supabase custom domain (`auth.<your-domain>`) | Shows your own domain | Paid Supabase add-on plus a purchased domain. Out of scope. |
| Google Identity Services / `signInWithIdToken` (browser gets the ID token, no supabase.co redirect) | Shows the app origin | Free, but replaces the sign-in architecture (nonce handling, JavaScript origins, new tests). Not planned. |

Before inviting students:

- [ ] Branding filled in with Cirk's real name, logo, `https://cirk.vercel.app`, `/privacy`, `/terms` and the operator contact.
- [ ] Publishing status decided by the owner. Google's help page (answer 15549945) says Testing allows up to 100 test users and that apps requesting only `openid`, email and profile are exempt from the test-user list and the 7-day authorization expiry; confirm in the console before relying on it.
- [x] Search Console (2026-12-09): `https://cirk.vercel.app/` URL-prefix property verified with the HTML tag. The token is set as `GOOGLE_SITE_VERIFICATION` (Production, plain) in Vercel and served on `/` and `/about`. **Keep this variable in every future deployment and environment copy.** Google re-checks the tag from time to time and drops the verification if it disappears. If the property is ever re-created, replace the value instead of deleting it.
- [x] Branding home page (2026-12-09): `https://cirk.vercel.app/about`, saved in the Google Cloud Branding page. The two authorized domains were left unchanged.
- [ ] Brand verification: **not possible while the app is in Testing.** Google's help (answer 13461325) says apps in testing are not applicable for verification and that the app must be published to production before "Prepare for verification". Steps once the owner approves publishing, in this order: (1) confirm Branding is complete (name Cirk, support email, optional 120×120 PNG logo under 1 MB that you own, home `/about`, privacy `/privacy`, terms `/terms`); (2) Google requires every domain tied to the consent screen and credentials, redirect URIs included, to be verified in Search Console. `cirk.vercel.app` is verified; the redirect host `YOUR-PROJECT-REF.supabase.co` cannot be verified by us (only Supabase controls it). The help pages do not say what happens in that case, so press **Verify Branding** and read **View issues** (Branding page or Verification Center, `console.developers.google.com/auth/verification`); (3) if the only issue is the supabase.co domain, stop: the fixes are a Supabase custom domain (paid, needs approval) or the Google Identity Services ID-token flow (architecture change, needs approval). Otherwise publish branding within the 7 days the result stays valid. (4) Audience → Publish app only with the owner's explicit approval. No fee for verification is listed on Google's pages.
- [ ] Sign-in page note present and accurate. Never proxy or imitate Google's page.

### Domain hint (`hd`)

`/auth/start` sends `hd=vitstudent.ac.in`. With no Google account signed in, Google then fixes the email field to that domain. It is a convenience for students, not a control: the hook, the server and RLS enforce the domain. To test a personal account on staging, start a real sign-in from the browser (so the PKCE cookie and Supabase state are genuine), then reload Google's `/o/oauth2/v2/auth` URL with only `hd` removed, and finish within a few minutes (Supabase answers `bad_oauth_state` / "OAuth state has expired" otherwise). Expected: "VIT mail required.", a `403: VIT mail required.` hook entry in the Auth logs, and no new user.

## 5. Vercel and environment variables

1. Import the private repository from Vercel > Add New > Project; authorize only the relevant repository. Root directory is the directory containing `package.json`; framework preset Other; Node.js 24 (pinned by `engines` in `package.json`, which overrides the dashboard setting; CI runs the same version); build command `npm run build`; output directory `public` (the repository's `vercel.json` sets these). The `api/index.js` function renders private HTML and handles routes; WebAssembly and JS modules are static assets. Do not set a rewrite that catches `/compiler/`, `/wasi/`, `worker.mjs` or `engine.mjs`.
2. Set production environment variables (project Settings > Environment Variables). Copy `.env.example` for the variable names. Use actual values privately in the dashboard:

| Variable | Value |
|---|---|
| `APP_ORIGIN` | Exact final HTTPS origin, no slash/path |
| `SUPABASE_URL` | Exact Supabase origin |
| `SUPABASE_PUBLISHABLE_KEY` | Project's publishable key (`sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | A server-only secret key (`sb_secret_…`); mark it Sensitive |
| `ADMIN_USER_ID` | Your authenticated Supabase user UUID; leave unset until provisioned |
| `ADMIN_EMAIL` | Your verified VIT student email (additional identity check) |
| `ADMIN_PASSWORD_HASH` | Output of interactive hash command, never plaintext |
| `ADMIN_SESSION_SECRET` | Random 32+ bytes, e.g. `openssl rand -hex 32` |
| `OPERATOR_CONTACT` | Real public operator support email |
| `GOOGLE_SITE_VERIFICATION` | Set on cirk.vercel.app (Production) since 2026-12-09; keep it, or Search Console verification is lost. Search Console HTML-tag `content` value; public, not a secret. Ignored unless it is 20–100 letters, digits, `-` or `_` |

For first deployment set app and Supabase values; admin access stays disabled without a real UUID. Do not set dummy admin credentials. Deploy and follow the live smoke-test checklist below before enabling admin. Configure a separate staging environment/project and exact callback URLs if you need preview deploys; arbitrary preview URLs are not whitelisted. A mismatch in `APP_ORIGIN` intentionally blocks writes. No deployment or account configuration was performed for you.

3. After you sign in successfully with your own verified VIT identity, find that specific user in Supabase Authentication > Users and copy the UUID (not their Google subject or email). Configure `ADMIN_USER_ID` and `ADMIN_EMAIL` privately. Run `npm run hash-admin` locally, enter a strong unique password (16–256 chars, hidden), paste only the generated salted scrypt hash into the private Vercel environment setting. Generate a distinct session signing secret. Redeploy. Ordinary students will never see the password prompt. `/admin` requires the immutable UUID, a current verified session, and a second password unlock with a short-lived session-bound cookie; password attempts are limited by a database counter.
4. Verify `https://YOUR-PROJECT.vercel.app/compiler/clang.wasm` returns WebAssembly bytes (`application/wasm`) rather than an HTML page. The compiler directory can be fetched without sign-in; it is runtime code only. The full curriculum and progress must require the session. Vercel Git integration will redeploy each push to the production branch, and normally creates preview builds for other branches. Review all changes before pushing. To control previews, configure project deployment protection and separate environment credentials or disable unneeded deployments.
5. Add one Vercel Firewall rate-limit rule (project > Firewall > Configure > New rule). Every signed-in request is checked against Supabase Auth from Vercel's shared egress addresses, so one client looping on `/auth/start` or `/api/student/session` could use up the project's Supabase Auth rate limit for every student. The rule protects that shared limit. It is not what keeps routes apart: since V6.5.1 the handler honours `?route=` only on `/api/index` (the target of every rewrite in `vercel.json`) and only once, so `/privacy?route=/api/...` is served as `/privacy`, and authorisation is checked in the handler for every route.
   - **Plan check (Vercel documentation, rate-limiting page updated 2026-08-28 and custom-rules page updated 2026-09-10).** WAF rate limiting is available on all plans. Hobby allows **one** rate-limit rule per project, within a total of **three** custom rules, a fixed window of 10 seconds to 10 minutes, counting by IP or JA4 digest, and 1,000,000 allowed requests included. Pro allows 40 rate-limit rules with usage-based pricing. One rule with three OR condition groups fits Hobby.
   - **Rule:** condition groups joined by OR: (1) path starts with `/auth/`; (2) path starts with `/api/`; (3) query parameter `route` exists. Rate limit by IP, fixed window 60 seconds. Follow-up action: 429.
   - **Threshold:** students in a lab or hostel often share one public IP address (NAT), and a per-IP limit counts them together. Start with a high limit, for example 600 requests per minute, with the follow-up action set to log during staging. Read the Firewall log against real class sizes, then switch the action to 429.
   - **Shared campus IP, measured against the code (V6.6.1).** One active student sends at most about 6 saves a minute (2 s debounce, 10 s cap while typing) plus a session check on every window focus or tab switch, so roughly 6–15 counted requests a minute while working, more in the first minute after opening the app. At 600 per minute per IP, about 40–100 students working at once behind one NAT address would reach the limit. Campus and hostel Wi-Fi may put far more students behind a few addresses (not measured; Guessing). A blocking rule would then cut off a whole lab at once, during class. Keep the rule on **log** for the private beta. Switch to deny only after the Firewall log shows real per-IP peaks from a lab session, with the limit set well above the highest peak; prefer raising the limit over lowering it. The app already treats Supabase 429/5xx as a temporary outage, not a sign-out.
   - **Traffic check (2026-12-09):** the active configuration has the rule enabled (log, 600 per 60 s, keyed by IP). 700 unauthenticated requests to `/api/student/session` from one address in 13 s all returned 401, as expected in log mode. Owner check (2026-12-10): Firewall, system mitigations and the custom rule are active; Overview shows 2.2k allowed and 217 logged events. Which rule logged them, and whether the burst crossed the limit, needs Observability Plus (paid) and is NOT VERIFIED. Keep log mode.
   - **Not documented by Vercel, check on staging:** whether the rule sees the request path before or after the `vercel.json` rewrite. If it sees the rewritten path, condition (2) matches every app page through `/api/index`. That is still correct, but it counts page loads too, so set the threshold with that in mind.
   - Also review Supabase > Authentication > Rate Limits. When Supabase returns 429 or 5xx, the app answers 503 "Sign-in service unavailable" and keeps the session. This step was not performed or measured.

## 6. Local hosted development and personal edition

For the account-enabled staging app, create a private `.env` from `.env.example`, set `APP_ORIGIN=http://localhost:3000`, use a configured staging Supabase project and redirect settings, and run:

```sh
npm test
npm run build
npm run dev
```

Open `http://localhost:3000`. Development binds to loopback. Cookies are HttpOnly/SameSite Lax; production adds Secure and `__Host-` prefixes. Use the exact `localhost` origin for OAuth and requests. Never enable this development mode on a public server. For your personal no-login version extract `C-Studio-V6.4-Compiler.zip` and double-click **Launch C Studio.command** on your Mac (or `python3 launch.py`). To use your current progress, export V6.3 in Settings and explicitly import in V6.4; the account edition never silently imports an anonymous local backup.

## 7. Required live acceptance tests before inviting students

The repository's automated tests use controlled provider/database responses. They do not prove deployed Google identity, database policy execution or browser compiler integration. Run these on a private staging deployment with two consenting real VIT students (A and B), one non-VIT test account, and a configured administrator. Do not share real tokens/logs/screenshots.

- Signed-out direct `/app`, `/admin`, `/api/student/progress` and `/api/admin/data` requests must not reveal protected material. Check `public/` has no curriculum HTML. Confirm invalid-domain login is rejected, even via direct Supabase sign-in; the hook must reject new unauthorized users. Verify Google consent only requests identity.
- Verify eligible Google sign-in, refresh after session expiry, sign-out, another account selection. Verify VIT domain matching (no subdomains/lookalikes) and provider-confirmed ownership. Test that external and unconfirmed identities fail. An error from an institutional block is not proof of an invalid account.
- Save A's progress/draft, reload, and sign in on a second device. Sign out, sign in as B, verify A's data is absent. Try using B's access token in a private API client to query `student_progress` for A through PostgREST: RLS must return no A rows; direct insert/update must be rejected; The legacy `save_student_progress` RPC must now be denied; `save_progress_server` is service-role only and derives owner/session at the server boundary. Repeat without an access token. Verify `admin_*` RPCs cannot be invoked by either ordinary student. Never expose tokens in a public issue report. Test CAS with two concurrent saves, export the unsynced backup on conflict, reload and intentionally restore if desired. Verify import of a real prior backup only after explicit confirmation.
- Verify admin identity alone cannot fetch data before unlocking. Try a non-admin with the correct admin password; it must fail. Test wrong password and five-attempt limit (15-minute window), correct password after cooldown, 15-minute expiry, sign-out and fresh unlock. Suspend B and verify both protected web/API access and direct RLS/RPC progress access fail; restore and verify eligibility. Test account deletion only on a sacrificial account with explicit confirmation. Verify announcements and reports are plain text and protected.
- Run `printf` exercises using real browser WebAssembly. Check correct/incorrect output, compile errors, cancellation, timeout, source edit invalidation and automatic completion. Review browser console/network for CSP or MIME issues. If the compiler fails, keep access private and fix the actual cause. Do not replace the compiler with a simulation or loosen server access checks.
- Review account menu, privacy contact and account deletion. Inspect real admin aggregate data against test records; progress is self-reported learning data, not trusted institutional examination evidence. Do not publish personal identifiers or adoption numbers.

### V6.5 additions to check on staging

- Two devices, same student: make different changes offline on each (a note on one, a quiz answer on the other), reconnect both. Both changes must survive. Edit the same note differently on both: one version stays, the other appears under Settings → Recovery copies with download / use this version / discard.
- Settings → Delete study data on device 1 while device 2 is open with unsaved work. Device 2 must not restore the deleted progress; its unsaved work is kept as a recovery copy marked as from before the reset.
- Sign out with unsynced work: the dialog offers sync, download-and-remove, remove, or keep. After "remove", the browser's storage holds nothing for that account and Back does not show the previous student's pages.
- Admin: suspend a signed-in student; their next request ends at "suspended" (not the generic domain message). "Sign out everywhere" ends their sessions without suspending. Answer a report; the student sees the response under My reports. The export downloads aggregates only.
- A compile error such as a missing semicolon shows the plain-language hint; the admin diagnostics table counts it once five or more students have that category, and not before.
- Admin views show registration and last-activity dates without times. A report with free-form text in the category field is refused.
- `select count(*) from private.activity_days where day < current_date - 400` returns 0 after any student saves.
- Routing (enforced in code since V6.5.1, confirm on the real platform): `curl -i 'https://YOUR-PROJECT.vercel.app/privacy?route=/api/admin/data'` returns the Privacy page, not JSON. `curl -i 'https://YOUR-PROJECT.vercel.app/app?route=/api/admin/data'` redirects to sign-in or serves the app, never admin JSON. `curl -i 'https://YOUR-PROJECT.vercel.app/api/index?route=/privacy&route=/app'` returns 400. `/`, `/app`, `/privacy`, `/terms`, `/admin`, `/auth/start` and `/api/student/session` behave as before (this confirms Vercel still passes `route` to `/api/index`).
- Residual to check: if `curl -i 'https://YOUR-PROJECT.vercel.app/app?route=/terms'` returns the Terms page, Vercel let the client's `route` replace the rewrite's. Authorisation is unaffected (every route checks its own session), but keep condition (3) of the Firewall rule and record the result in `docs/SECURITY-REVIEW.md`.
- Repeat `curl -i 'https://YOUR-PROJECT.vercel.app/api/student/session'` in a fast loop without cookies and confirm the Firewall rule logs it (then answers 429 once the action is switched).

## 8. Troubleshooting

| Symptom | Check |
|---|---|
| `redirect_uri_mismatch` | Google callback must be Supabase's `/auth/v1/callback`; app callback belongs in Supabase allow-list. |
| Google refuses to authorize | Consent app status, permitted test user, institutional Workspace policy. |
| VIT account denied | Real Auth identity provider + `email_verified`, confirmed email, matching domain, OAuth session claims, hook and DB RPC. Do not bypass. |
| 503 / platform request failed | Environment variables, project URL/keys, migration and grants, Supabase health. |
| 503 "Sign-in service unavailable" | Supabase Auth answered 429 or 5xx. Check Supabase status and Authentication > Rate Limits, and the Firewall rule in section 5. Students stay signed in and can retry. |
| 403 on writes | Exact HTTPS `APP_ORIGIN` and same-origin request. |
| Sync conflict | Independent changes merge automatically. Conflicting text (notes, code drafts, lab files) keeps the local version and stores the other under Settings → Recovery copies. Sync stops only after three failed merge attempts or an invalid state; export the copies, reload, then resume sync from the same panel. |
| Compiler load fails | WASM/module MIME, paths, asset upload limits, actual browser CSP and network. |
| Admin option absent | Verified identity's real UUID/email must match server config; redeploy. |

## Official references

- [Supabase Google social login](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook), [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [server-side authentication](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [pricing](https://supabase.com/pricing)
- [Google production readiness](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview), [web server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Vercel limits](https://vercel.com/docs/limits), [function limits](https://vercel.com/docs/functions/limitations), [Git integration](https://vercel.com/docs/git), [Hobby plan](https://vercel.com/docs/plans/hobby)

Configuration names and quotas can change; use the current provider dashboards. No SMTP, Gmail/Drive permissions, paid OAuth service or credential collection is needed for the intended Google-only architecture. Production readiness is conditional on real deployment and acceptance testing.

## Staging checks, backups and recovery

- Run `npm ci`, `npm test`, `npm run build`, `node scripts/check-release.mjs`, `python3 tests/native_suite.py`, `node tests/wasm-suite.mjs --all`, `node tests/debug-negative.mjs` and `npm run test:browser` (real Chrome, the real handler, PostgreSQL via PGlite and the real compiler; Supabase Auth and PostgREST are replaced by `tests/e2e/emulator.mjs`, which never ships). Test-only worker bridges do not ship in the public directory. `python3 tests/browser_ui.py /path/to/personal/index.html` requires Playwright and Chromium; its storage shim is deliberately limited to the UI harness. Review TEST-REPORT and SECURITY-REVIEW before proceeding.
- Execute `tests/staging-rls.sql` with two consenting staging identities, then repeat with revoked and suspended sessions. Also test actual JWT-authenticated API calls from each account independently. Check `auth.sessions` columns and the real OAuth AMR timestamp shape before using destructive controls. A SQL-editor simulation is not OAuth verification. Do not grant broad privileges to make these checks pass.
- Verify a signed-in student's current session can revoke another app session; test immediate denial on a subsequent `/app` and API request in that device. Revocation is application-layer/database eligibility revocation, not global Google logout. Existing offline content cannot be remotely erased. Confirm other sessions, account switching and browser Back handling. Repeat with simultaneous refresh requests, network failures and conflicting code/note edits.
- Provision the operator via immutable UUID first. In Admin > Maintenance & private beta configure a small explicit email allowlist, turn on beta-only mode, and check a non-allowlisted verified identity is denied. Registration and maintenance controls are enforced by SQL. Do not enable beta/maintenance before the operator account is provisioned. Test recovery via authorized SQL editor with `private.platform_controls` if operator access is accidentally blocked. A configuration-denial message may currently use the general domain-denial state; this is a UX limitation, not permission to bypass the gate.
- Check service worker on actual HTTPS staging using DevTools Application: cache must contain only exact allowlisted public assets and never `/app`, `/api/`, `/auth/`, or HTML responses. Install only when supported; test sign-out and offline recovery, version update and cache cleanup. This PWA intentionally does not offer private offline application startup. Use the separate personal edition for unrestricted offline study. The manifest and cache policy exist, but browser installation is unverified here.
- Use Settings > Recovery copies for journals. The app never takes ownership of another tab's unsaved journal automatically. A conflict stops synchronization; copies remain under the account's local browser storage. Export and review all copies before choosing a version. In a shared OS/browser profile, local storage is not a cryptographic privacy boundary: export, then discard recovery copies if appropriate, and use a separate browser profile. Do not clear browser storage before recovering unsynced work.
- Backups (checked 2026-12-09). The Free plan gives no downloadable Supabase backup, so Cirk uses a logical backup of its own tables: run `scripts/backup.sql` in the SQL Editor, save the result row as JSON in a private folder outside the repository (for example `~/Cirk-backups/`, mode 700), and add the `users` id-to-email map as the script header explains. Test every new backup with `node tests/restore-check.mjs <file>`: it rebuilds a fresh PostgreSQL from the migrations, loads the backup, requires the checksum to match the one taken on the live database, and checks ownership and RLS. Take one before each migration, before the two-account run and at least weekly during a beta; keep the last four and delete older copies, because a deleted account stays in older copies. Not covered: Supabase Auth itself. After a restore into a new project, students sign in again and get new ids; re-link each progress row to its new id by email using the `users` map. Students' own JSON exports (Settings) remain the second line of recovery.
- For release, require CI checks and a review on the private main branch; enable GitHub secret scanning where available and private security reporting. Never push staging logs or data exports. Rotate compromised keys in the provider dashboard and redeploy; replace the admin hash using `npm run hash-admin`, rotate the admin session signing secret to invalidate old admin grants. Review actual provider logs for suspicious activity without retaining unnecessary user data.
- The compiler and runtime measure 94.5 MB raw; gzip -6 brings them to about 29.8 MB and Brotli quality 5 to about 25.2 MB (measured locally, not on Vercel, whose compression of `.wasm` and `.tar` was not verified). The compiler loads only on a student's first compile. Since V6.5 it is cached under a name derived from its checksums, so a release that leaves the compiler unchanged does not make students download it again. Vercel Hobby CLI source limits and plan eligibility may constrain upload; use Git integration, check actual build logs and consider authorized separate versioned static hosting only if required. No live transfer/load or capacity measurements were made. Start with a small consenting private beta and measure actual provider usage. Do not infer a supported user count from local tests.
- Do not launch before the release gates in the audit pass. A configured OAuth project and actual Google account are necessary, not supplied. The current official sources for session behavior, backups and privacy requirements include [Supabase sessions](https://supabase.com/docs/guides/auth/sessions), [sign-out](https://supabase.com/docs/guides/auth/signout), [database backups](https://supabase.com/docs/guides/platform/backups), [Google OAuth production readiness](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview), [Vercel limits](https://vercel.com/docs/limits), and [MeitY data protection framework](https://www.meity.gov.in/data-protection-framework). Consult applicable law, provider policy and your actual deployment arrangements; this is not a compliance certification.
