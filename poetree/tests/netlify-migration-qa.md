# Netlify migration verification

Primary preview: https://poetreecaptain.netlify.app

The owner selected this name after `poetree.netlify.app` was found serving another site. The exact alternative was reserved in the owner's Netlify Free team as site `1e6875e1-5cd9-43aa-92de-8f4f0d2ca3cc`.

The access-check-only bootstrap deploy `6b367f5751c61c027b5923c4` became ready with one edge function. It verified the private gate before Poetree content was uploaded. Full application deploy `6b368032bae2a791101acff6` then became ready with one edge function, the policy rewrite and response-header rule.

Live HTTP checks on both the primary URL and direct deploy permalink confirmed 401 for anonymous requests to the root, JavaScript, images, immutable policy snapshots and `/.netlify/images`. An incorrect password returned 401, and the existing preview credentials returned 200 with `Cache-Control: private, no-store`. Native Netlify team-login protection is replaced by the custom server-side password gate; no paid password-protection option or paid plan was enabled. No site content was used for the initial gate check.

The AWS account backend remains in the existing `poetree-accounts` stack. CloudFormation reports `UPDATE_COMPLETE`. Cognito callback/logout and API CORS allowlists include the new Netlify origin and retain the protected AWS backup and former private Site/local development origins. Runtime configuration is generated from public client/endpoint values without supplying AWS credentials to the Netlify build.

Local validation: 23 Node tests and 62 Python tests pass. Gate tests check missing configuration, wrong/absent credentials, all-path coverage, header removal, callback-query preservation, disabled caching and fail-closed runtime handling. The public-config build command passes.

Deployed fixture-mode browser checks passed on Netlify: login/logout, wrong-password rejection, stable account ID, verified country, optional picture/bio skip, policy acknowledgement and idempotent timestamps, acceptance gates, chat message creation, publishing, moderator-only access, suspend/ban/restore, report review and hide/restore, policy links and layouts at 320/390/1440px. The independent feedback check passed both categories, mailto recipient/encoding, copy fallback, keyboard Escape and mobile/desktop layout. Feedback testing sent no email. Fixture accounts and their records are removed by the runner.

No new real-email verification or mailbox-delivery result is claimed by fixture mode. Previous policy snapshots remain immutable; `preview-2026-12-31-v1` records the new frontend provider. The AWS frontend remains password-protected and has been synchronized as a backup. No old hosting resource was deleted.
