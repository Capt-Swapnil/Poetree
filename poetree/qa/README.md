# Deployed browser checks

`deployed-flow.cjs` runs against the actual private preview and live AWS development stack. It creates disposable accounts, grants moderator access only to a generated fixture, tests restrictions and content review, and deletes the fixture records afterward. Run it only as a trusted AWS operator against an intended test environment. It does not change Site sharing or grant access to an existing member.

Prerequisites: Node 22+, Python/AWS CLI deployment configuration already prepared, Google Chrome installed, AWS credentials for the chosen Poetree stack, and the generated public `dist/src/aws-config.js`. The static website itself still needs no Node dependencies.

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

Optional settings: `POETREE_STACK`, `AWS_REGION`, `POETREE_QA_ORIGIN` and `POETREE_QA_OUTPUT` (a screenshot directory). Defaults use the current preview origin, `poetree-accounts`, and `us-east-1`. Pool and table identities are resolved from the stack. Keep the frontend endpoint configuration consistent with that stack.

The first hidden stdin line must be a JSON object containing the private Site testing token: `{"token":"..."}`. Obtain one only through an explicitly authorized Sites token request. Paste it at the terminal prompt; never put it in shell arguments, a file, GitHub, screenshots or logs. The harness adds the header only to same-origin Site fetches, does not follow redirects with it, and never sends it to Cognito or the AWS API. This exercises Poetree's deployed login flows after the private host gate; it does not test interactive ChatGPT sign-in itself.

In full-signup mode, the next hidden stdin line is the real code received by the email owner. The harness first submits a deliberately incorrect code, then the real one. Do not replace that step by setting `email_verified` as an administrator. Generated fixture mode uses administrator-created verified accounts only for independent login/moderation checks.

Route checks accept the private host's extra access-verification query parameters while still requiring the expected origin/path and consumption of the Cognito callback code. Logout checks wait for navigation and the logged-out header before inspecting session storage. An anonymous account button uses a different CSS class from a signed-in account button; locate its stable action attribute when starting signup/login. Policy checks validate the footer's same-origin redirect before opening the canonical target with its own authorized request, because the test header is not forwarded through browser redirects.

The runner fails before creating browser fixtures if the private host rejects the testing token. HTTP 401 at that step is an access/infrastructure blocker, not a failed Poetree password. Do not change Site sharing to bypass it. Format QA scripts with `npx --yes @biomejs/biome@2.6.12 format --write qa tests/qa-navigation.test.mjs`. Routes are drained before browser shutdown and request failures are redacted; never log raw Playwright request errors containing private headers.

Do not interrupt cleanup. It deletes only known fixture accounts and the records collected for those IDs. If interrupted, retain the exact generated IDs and remove only their records as a trusted operator. Screenshots default to a temporary directory. Avoid publishing images containing real emails or verification codes. Rotate the private Site testing token after completing the run so the testing token is invalidated; keep any replacement secret private.
