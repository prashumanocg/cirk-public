# Publishing Google sign-in and attempting brand verification (free path)

**Status (2026-12-11):** published. Audience → Publish app done by the owner; the app is External, In production, scopes `openid`/`email`/`profile` only. Brand verification not submitted yet (see step 4–5). The rest of this file is the original guide.

Instructions only. Each step needs the owner's decision. Checked against Google's documentation on 2026-12-09 (sources at the end). Labels: **Certain** (Google states it), **Likely** (reported by others, not confirmed for Cirk), **Guessing**.

## What publishing does and does not change

- Publishing moves the Google app from Testing to "In production". Cirk requests only `openid`, email and profile, which are non-sensitive scopes, so publishing needs no full app verification. **Certain.**
- Publishing does **not** admit anyone. Admission is still decided by Cirk: the Before User Created hook (VIT Google accounts only), the beta allowlist and the registration switch. Keep beta-only on until the owner decides otherwise. **Certain** (Cirk's own code and tests).
- Without brand verification, Google's page keeps showing the redirect host (`<project-ref>.supabase.co`) instead of "Cirk". **Certain.**

## Steps

1. **Check Branding is complete** (Google Cloud → Google Auth Platform → Branding): app name Cirk; support email the operator reads; logo optional (120×120 PNG, under 1 MB, owned by you); home page `https://cirk.vercel.app/about`; privacy `/privacy`; terms `/terms`. Home, privacy and terms links are required before a production app can be submitted. **Certain.**
2. **Keep Search Console verification alive.** `cirk.vercel.app` is verified with the HTML tag served from `GOOGLE_SITE_VERIFICATION`. Do not remove that variable.
3. **Publish** (Audience → Publish app). Afterwards sign in once with the owner's account and once with a test student from the allowlist to confirm nothing changed for them.
4. **Prepare for brand verification.** Google requires every domain tied to the consent screen and credentials to be verified in Search Console by a project Owner or Editor. **Certain.** The redirect host is on `supabase.co`, which only Supabase can verify. This is the expected blocker.
5. **Free attempt:** under Authorized domains keep only `cirk.vercel.app` (remove a `supabase.co` entry if one is listed), then submit. Other Supabase users report that this let verification proceed. **Likely.** A different developer was rejected because the consent screen showed the Supabase address instead of the app name. **Likely.** Google states review usually takes 2–3 business days; one report mentions about two weeks. Once approved, publish the branding within 7 days or it must be re-verified. **Certain.**
6. **If rejected**, keep the app published without verified branding. The sign-in page already explains the supabase.co address. Do not imitate or proxy Google's page.

## Free alternative if verification stays blocked

Sign in with Google Identity Services on `cirk.vercel.app` and pass the Google ID token to Supabase (`signInWithIdToken`, grant type `id_token`). Google then sees only Cirk's own domain. This is a new development cycle: nonce handling, authorized JavaScript origins, new route and browser tests, and a fresh security review. Not planned for V6.6.1. Whether Google's page then shows "Cirk" still depends on brand verification. **Likely.**

## Paid options (out of scope)

A Supabase custom domain (paid add-on plus a purchased domain) makes Google show your own domain. Not to be bought without the owner's approval.

## Sources

- Google: [Submit for brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification); [Manage OAuth app branding](https://support.google.com/cloud/answer/15549049); [Submitting your app for verification](https://support.google.com/cloud/answer/13461325); [OAuth verification FAQ](https://support.google.com/cloud/answer/9110914).
- Reports from other developers: [Supabase discussion 5041](https://github.com/orgs/supabase/discussions/5041), [Supabase discussion 2925](https://github.com/orgs/supabase/discussions/2925), [Google developer forum: name mismatch with Supabase callback domain](https://discuss.google.dev/t/oauth-branding-verification-stuck-name-mismatch-due-to-supabase-callback-domain-no-trust-safety-email-received/389007).
