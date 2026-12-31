# Public feedback beta

The owner authorized removing the shared Netlify preview password so friends can register. Production now sets `POETREE_PUBLIC_BETA=true`. The edge middleware accepts anonymous website requests only for that exact server-side setting, strips old browser credentials, and retains no-store/security/noindex headers. Private behavior remains the default for other settings. The separate AWS frontend remains password-protected.

The website URL and Cognito callbacks are unchanged: https://poetreecaptain.netlify.app/. Self-service Cognito signup is enabled. Member actions still require verified accounts and existing country, policy, restriction and authorization checks.

Policy bundle `beta-2026-12-31-v2` discloses public-link access and preserves all earlier immutable snapshots. AWS enforces acknowledgement of the new version before publishing or chatting. The documents remain drafts; operator details, final retention schedules and child-account/parental-consent safeguards remain unfinished. Public access is not evidence of readiness for a general all-ages launch.

Validation on 31 December 2026:

- 29 Node tests and 72 Python tests passed. Focused edge-function/test lint and formatting passed; the earlier full lint baseline remains unchanged.
- Production Netlify deploy `6b36962559460b0fbfb2f4d1` is ready; AWS stack `poetree-accounts` is `UPDATE_COMPLETE`.
- Anonymous root, scripts, image assets and current policy snapshots return 200 on the main URL and current deploy permalink, with no Basic authentication challenge. Noindex remains enabled for feedback testing.
- A fresh browser with no preview credentials reaches the normal Cognito signup form with the correct callback. No signup email was sent in this check; email delivery was not retested.
- Anonymous account, publishing, comments and chat API requests remain 401. The AWS backup root remains 401 without its own preview credentials.
- `POETREE_QA_PUBLIC=1 POETREE_QA_FIXTURE_ONLY=1 node qa/deployed-flow.cjs` passed without loading or supplying preview credentials: Cognito login/logout and incorrect-password rejection, policy acknowledgement/version gates, restriction and report moderation, classic likes/comments and once-only rewards, personal filters, and policy navigation. Disposable fixtures are cleaned by the runner.
- `POETREE_QA_PUBLIC=1 node qa/classics.cjs` passed at 320/390/1440px. A discovered search-draft race was fixed: background feed refreshes preserve text and author selections while typing; submitted search/reset and direct links still work.

PowerShell environment setup and cleanup instructions are in [QA setup](../qa/README.md). Changing the public flag requires a new deploy; it does not disable Cognito login, remove account restrictions or change the backup site's password.
