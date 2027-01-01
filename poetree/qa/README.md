# Deployed browser checks

`deployed-flow.cjs` runs against the deployed frontend and live AWS development stack. It creates disposable accounts, grants moderator access only to a generated fixture, tests restrictions and content review, and deletes the fixture records afterward. Run it only as a trusted AWS operator against an intended test environment. It does not change Site sharing or grant access to an existing member.

The default frontend is `https://poetreecaptain.netlify.app/`, now a public feedback beta. Set `POETREE_QA_PUBLIC=1` when testing it: the runner verifies anonymous website access, reads no preview credential and supplies no host-authentication headers. `node qa/classics.cjs` also honors this flag. Use `POETREE_QA_FIXTURE_ONLY=1` for disposable login/moderation checks or set `POETREE_QA_EMAIL` for the separate real-email signup workflow. Normal Cognito login and AWS authorization remain required for member actions.

For a protected deployment, leave `POETREE_QA_PUBLIC` unset. Approved preview hostnames then use origin-scoped HTTP Basic credentials read in memory from AWS SSM; the AWS backup remains protected. The runner rejects unapproved destinations before retrieving credentials. Private mode needs anonymous and invalid-password checks on the main URL and deploy permalink; public mode needs anonymous page/asset access and continued rejection of unauthenticated member API writes.

Prerequisites: Node 22+, Python/AWS CLI deployment configuration already prepared, Google Chrome installed, AWS credentials for the chosen Poetree stack, and the generated public `dist/src/aws-config.js`. The static website itself still needs no Node dependencies.

Profile UI QA now also tests clean username URLs, claiming/conflict feedback, your own profile, publishing a text social post and seeing it after reload. On localhost only, the harness supplies the SPA document for clean username routes; deployed checks rely on Netlify's actual rewrite. Live fixture QA checks case-insensitive username collision/idempotency, persisted posts, moderation and reward/ranking exclusions. It removes only its explicitly tracked test username reservations whose owner matches the generated fixture; real account deletion keeps usernames reserved. Draft policy bundle `beta-2027-01-01-v3` discloses public usernames, social posts and reservation retention.

`node qa/profile-layout.cjs` uses the existing external Playwright 1.66.1 / `NODE_PATH` setup and a local server at `http://127.0.0.1:4173/`. Set `POETREE_QA_ORIGIN=https://poetreecaptain.netlify.app/` to check deployed assets and `POETREE_QA_OUTPUT` for screenshots. Every configured AWS request is intercepted with fixtures, so no accounts or real profile data change. It covers profile links/routes/history/reloads, full poems and pagination, likes/comments, Titles/search/order, public country/counts, Follow/Ignore/Block, owner editing, anonymous login prompts, unavailable profiles and 320/390/1440px layouts. The separate `deployed-flow.cjs` fixture run checks the real AWS profile API, hidden/restored publications and the deployed profile page.

`node qa/chat-layout.cjs` uses the same external Playwright 1.66.1 installation and `NODE_PATH`, with a local server at `http://127.0.0.1:4173/` by default. Set `POETREE_QA_ORIGIN=https://poetreecaptain.netlify.app/` to exercise deployed assets. It injects a synthetic session and intercepts every configured AWS API request with isolated fixtures, so it creates no real accounts, groups, messages, images or reports. Checks cover the right-hand conversation sidebar, all three chat types, filtering, draft preservation, image send/view, disabled messaging/private images, invitations, reporting, Escape and responsive layout. `POETREE_QA_OUTPUT` saves screenshots. This is UI/contract QA, not evidence of a real Cognito signup or live message delivery.

`node qa/classics.cjs` uses the same external Playwright setup and private-preview SSM credentials to check all four complete classic poems, stanza fidelity, attribution/source links, search, author filtering, mobile Menu, direct links and 320/390/1440px layouts. Set `POETREE_QA_OUTPUT` to save screenshots. It creates no accounts, sends no messages and changes no AWS data.

The full `node qa/deployed-flow.cjs` run also exercises classic likes/unlikes, comment retries, once-per-reader-per-classic rewards (5 Leaves and 10 XP), public visibility, personal ignore/block filters, and moderator hide/restore. Its `classic-engagement.cjs` helper uses only the generated fixture users. Cleanup deletes their comments, likes and reward/receipt rows and atomically decrements shared counters; it preserves the curated catalog and other readers' activity. Do not interrupt cleanup. Classic publishing/comment policy gates are tested before acceptance as well.

An AWS operator initializes the curated engagement catalog with `node aws/seed-classics.mjs` from `poetree/`, using the existing AWS CLI credentials, region (`AWS_REGION`, default `us-east-1`) and stack (`POETREE_STACK`, default `poetree-accounts`). No dependency installation is needed. The command resolves the existing tables, reserves stable UUIDs and creates records transactionally. Reruns preserve content and counters; ID conflicts fail instead of overwriting. No member accounts are created for historical authors. Deploy backend updates with `node aws/deploy.mjs` and wait for CloudFormation to finish before browser QA.

For feedback-only checks on the current private AWS preview, use the same external Playwright installation and `NODE_PATH`, then run `node qa/feedback.cjs`. It reads the preview credentials from SSM in memory, creates no Poetree accounts and sends no email. Checks cover both categories, required fields, mailto recipient/encoding, the copy fallback, Escape and 320/390/1440px layouts. Set `POETREE_QA_OUTPUT` to an existing or new local directory to save screenshots.

Install browser-test tooling outside the repository in PowerShell:

```powershell
$qaTools = Join-Path $env:TEMP 'poetree-browser-tools'
npm install --prefix $qaTools --no-save playwright@1.66.1
$env:NODE_PATH = Join-Path $qaTools 'node_modules'
```

From `poetree/`, run either:

```powershell
# Full real-email signup, then account/content moderation and policies.
$env:POETREE_QA_EMAIL = 'an-unregistered-address-you-control@example.com'
node qa/deployed-flow.cjs

# Login/logout, moderation and policies using generated preconfirmed fixtures.
$env:POETREE_QA_FIXTURE_ONLY = '1'
node qa/deployed-flow.cjs
```

The full-signup mode refuses an already registered address. The generated fixture mode does not prove email delivery or public signup; report its evidence separately. Reset `POETREE_QA_FIXTURE_ONLY` before running full signup again.

Both modes now acknowledge the draft policies after optional profile setup. Before acceptance the runner verifies the publishing, comment, group, room and chat/image API gates, while account settings and public reading stay accessible. It checks unchecked boxes, stale-version rejection, server timestamps, idempotent retries, saved history and 320/390/1440px layouts. Cleanup removes each generated account's policy receipts. See `tests/policy-acceptance-qa.md` for versioning and storage details.

For the owner's AWS-hosted preview, set `$env:POETREE_QA_AWS_PREVIEW = '1'`, `$env:POETREE_QA_ORIGIN = 'https://d1mcukhvhu108g.cloudfront.net/'` and `$env:POETREE_QA_FIXTURE_ONLY = '1'`, then run `node qa/deployed-flow.cjs`. No manual testing-token input is needed: the trusted runner reads `/poetree-web/private-preview` from SSM with decryption and keeps it in memory. It attaches HTTP Basic credentials only to that exact website origin, never to Cognito or API requests. Reset `POETREE_QA_AWS_PREVIEW` before testing the former ChatGPT Site. There is no password printed in results.

Optional settings: `POETREE_STACK`, `AWS_REGION`, `POETREE_QA_ORIGIN` and `POETREE_QA_OUTPUT` (a screenshot directory). Defaults use the current preview origin, `poetree-accounts`, and `us-east-1`. Pool and table identities are resolved from the stack. Keep the frontend endpoint configuration consistent with that stack.

The first hidden stdin line must be a JSON object containing the private Site testing token: `{"token":"..."}`. Obtain one only through an explicitly authorized Sites token request. Paste it at the terminal prompt; never put it in shell arguments, a file, GitHub, screenshots or logs. The harness adds the header only to same-origin Site fetches, does not follow redirects with it, and never sends it to Cognito or the AWS API. This exercises Poetree's deployed login flows after the private host gate; it does not test interactive ChatGPT sign-in itself.

In full-signup mode, the next hidden stdin line is the real code received by the email owner. The harness first submits a deliberately incorrect code, then the real one. Do not replace that step by setting `email_verified` as an administrator. Generated fixture mode uses administrator-created verified accounts only for independent login/moderation checks.

Route checks accept the private host's extra access-verification query parameters while still requiring the expected origin/path and consumption of the Cognito callback code. Logout checks wait for navigation and the logged-out header before inspecting session storage. An anonymous account button uses a different CSS class from a signed-in account button; locate its stable action attribute when starting signup/login. Policy checks validate the footer's same-origin redirect before opening the canonical target with its own authorized request, because the test header is not forwarded through browser redirects.

Before creating browser fixtures, the runner checks the currently authorized token. A transient HTTP 401 is retried with the same credential for at most 60 seconds, in five-second intervals. It does not mint credentials, change sharing or follow redirects. Persistent 401s fail with a generic diagnostic; 403 and redirects fail immediately. Individual requests have a bounded timeout. HTTP 401 here is a private-host access blocker, not a failed Poetree password. Re-read the current credential through the supported Sites tool after intentional rotation; do not repeatedly rotate to retry a request. Format QA scripts with `npx --yes @biomejs/biome@2.6.12 format --write qa tests/qa-navigation.test.mjs tests/qa-private-access.test.mjs`. Routes are drained before browser shutdown and request failures are redacted; never log raw Playwright request errors containing private headers.

Do not interrupt cleanup. It deletes only known fixture accounts and the records collected for those IDs. If interrupted, retain the exact generated IDs and remove only their records as a trusted operator. Screenshots default to a temporary directory. Avoid publishing images containing real emails or verification codes. Rotate the private Site testing credential after exposure or when deliberately retiring it, using the supported Sites tool and keeping its replacement private. Verify authenticated access and anonymous rejection after rotation; a returned replacement credential alone is not evidence that live dispatch has accepted it. Routine read-only verification does not require rotation.

Username-change verification is included in `node qa/profile-layout.cjs`: it checks `/settings` as a full page, privacy saves, username conflict/change, old-link canonicalization, `/profiles/<id>` before a username is chosen, reload/history, anonymous privacy and 320/390/1440px layouts. For local testing, the script intercepts only document routes for the missing Python SPA fallback; deployed testing uses Netlify's real rewrites. The full `node qa/deployed-flow.cjs` run also renames disposable accounts through Settings, checks former-name ownership and return to an owned alias, and removes all explicitly tracked fixture username reservations during cleanup. Real account deletion retains reservations to prevent impersonation.

The local `node qa/chat-layout.cjs` suite now includes canonical unread totals, failed-read retry, independent per-chat clearing, reload/new arrivals, profile photo/default rendering, owner message hide/restore, site-moderation precedence and group-member removal. AWS calls are fully mocked; it creates no real accounts, messages or moderation actions. Run from `poetree/` using the existing `NODE_PATH` setup and `POETREE_QA_ORIGIN` pointing to the local server. Backend coverage is included in `python -m unittest discover -s tests -p 'test_*.py'` without AWS credentials. For long automated sessions, redirect HTTP server logs to a temporary file (for example, append `*> "$env:TEMP/poetree-http-qa.log"` to the PowerShell server command) so captured console output cannot block the server. Do not deploy or run live mutation checks without a new user request.
