# Netlify frontend access

Primary URL: https://poetreecaptain.netlify.app

Public username pages use `/<username>` and account-ID profile pages use `/profiles/<id>`, through SPA rewrites after the explicit policy route. `/settings` is a dedicated account page: anonymous visitors see a sign-in prompt and signed-in visitors see only their own settings. Old username aliases resolve through AWS and the browser canonicalizes them to the latest username. The HTML base points to `/`, so scripts/fonts/images still load on deep links. Usernames exclude reserved application/static paths, normalize case, and resolve through AWS. Existing `#poet-<account-id>` links remain supported and canonicalize to the clean URL when a username exists. Cognito callbacks remain at the origin root; only validated internal profile return paths are restored after sign-in. Root configuration now includes the official Netlify schema reference; redirect property types were checked against that schema.

Site ID: `1e6875e1-5cd9-43aa-92de-8f4f0d2ca3cc`. The project is in the owner's Netlify Free team. `poetree.netlify.app` was occupied, and the owner selected `poetreecaptain.netlify.app` instead.

The frontend is static. Accounts, Cognito login, poems, messaging, images, moderation, policy receipts and other application data stay on the existing AWS backend. The new frontend origin is on Cognito's callback/logout and API CORS allowlists. The former AWS-hosted preview remains password-protected as a backup.

## Privacy gate

The owner has enabled a public feedback beta. Set `POETREE_PUBLIC_BETA=true` in the production environment and redeploy to remove the shared website password. Only the exact server-controlled value `true` enables this mode; URL parameters and client headers cannot enable it. The edge middleware strips old browser Authorization headers and retains security/no-store/noindex headers. Cognito signup, email verification, login, account permissions, policy gates and moderation remain in AWS. No search indexing is enabled for this feedback beta.

When the public flag is absent or not `true`, the private behavior below applies. To make a new deployment private again, remove/set the flag to `false` and redeploy with the existing verifier. Earlier private deploys and the AWS backup are separate; this is not an AWS password change.

Netlify's built-in shared-password feature is not included in the Free plan. The repository supplies a server-side Edge Function on `/*` instead. It checks every page and asset, denies anonymous/incorrect credentials with 401, denies missing configuration with 503, and fails closed on runtime errors. It strips the preview Authorization header before serving static content and disables response caching. The same preview credentials remain stored in AWS SSM at `/poetree-web/private-preview`.

Set `POETREE_PREVIEW_AUTH_SHA256` on this Netlify site in all deploy contexts, with Functions scope (or All scopes on Free). Its value is the SHA-256 digest of the complete HTTP Basic Authorization header for the preview credentials. Only that verifier is stored on Netlify; do not put the plaintext password, Basic header, AWS keys or Netlify deployment credentials in Git or public files. A variable update requires a new deploy. New credentials require updating the verifier for both the primary site and backup if they should remain the same.

The native Netlify visitor-access indicators report no built-in password/SSO requirement. This is deliberate: access is enforced by the custom Edge Function so testers do not need Netlify team accounts. Removing or excluding the edge function would remove this gate. Always deploy the complete repository, including `netlify.toml` and `poetree/netlify/edge-functions`; never publish `dist/` alone to Netlify. No page, asset or special-path exclusions are configured.

An empty bootstrap deployment was used to validate the gate before uploading Poetree. Verify anonymous denial on both the main URL and direct deploy permalink after each deployment, including scripts, images, policy snapshots and `/.netlify/images`. Check authenticated access separately. No paid plan or paid password feature was activated.

## Build and deployment

Root `netlify.toml` selects base `poetree`, publish directory `dist`, and build command `node netlify/prepare-config.mjs`. The command writes ignored `dist/src/aws-config.js` from `netlify/public-config.json`. Those values are the public Cognito client ID and public endpoints, not AWS credentials. There are no website dependencies to install for this build. Edge source stays outside the publish directory.

Use the connected Netlify project's deploy operation to obtain its supported upload command, then run it from the repository root. The verified helper version used here is `@netlify/mcp@1.23.0`; installation outside the repository can use `npm install --prefix <tools-directory> --no-save @netlify/mcp@1.23.0`. The helper uploads source and runs Netlify's remote build. Keep its short-lived proxy URL out of Git, files, logs and public shell arguments. `.netlify/` local state is ignored. Manual source uploads do not automatically configure Git continuous deployment.

Netlify deploys are atomic and include the edge function. Confirm the returned deployment ID with Netlify's deploy-status operation; do not repeat an upload merely because a local Windows process emitted an exit diagnostic after reporting an accepted deploy. New frontend code and the final deployment must both be recorded in GitHub. If Git continuous deployment is enabled later, keep untrusted deploy approval and environment-variable restrictions in place.

## Validation

`node --test` includes the private-gate validation. Python backend checks keep their existing command. For authenticated browser checks, use the external Playwright setup in `qa/README.md`, then `node qa/deployed-flow.cjs` and `node qa/feedback.cjs`; both default to the new primary URL. The full runner creates disposable users and deletes them afterward; feedback checks create no accounts or emails. Preview credentials are read in memory and supplied only to approved preview origins.

Current policy snapshot `beta-2027-01-01-v3` discloses public usernames, social posts and username reservation after deletion; earlier snapshots remain available. It remains a draft: operator identity, operating country, child-account safeguards and final policies need completion for a general all-ages launch. Existing members must acknowledge the new version before publishing or chatting.

For public-site browser QA, set `POETREE_QA_PUBLIC=1` along with `POETREE_QA_FIXTURE_ONLY=1`, then run `node qa/deployed-flow.cjs`. This mode supplies no preview credentials and tests normal Cognito login, policy gates and AWS permissions. `POETREE_QA_PUBLIC=1 node qa/classics.cjs` checks public reading without loading credentials from SSM.

## Credit-conscious releases

Validate runtime changes locally and batch them into a production release. Each production deployment costs 15 credits on current credit-based plans; Deploy Previews have no deployment charge, but their traffic/compute can still consume credits. See [Netlify billing FAQ](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/) and [Deploy Previews](https://www.netlify.com/platform/deploy-previews/). Documentation-only commits need no manual production deployment. The project currently uses manual source uploads, not Git continuous deployment.

The owner's release policy is to keep Netlify, test changes locally and push source changes to GitHub, then deploy only upon an explicit request. A request to implement, test or push changes is not permission to deploy. This applies to production and preview uploads; do not enable Git continuous deployment or trigger deploy hooks automatically. AWS releases also require an explicit deployment request. Report pending deployment clearly when handing off completed source changes.
