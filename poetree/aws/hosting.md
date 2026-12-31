# Owner-controlled website hosting

Protected backup preview: https://d1mcukhvhu108g.cloudfront.net

The primary frontend is now https://poetreecaptain.netlify.app. See [Netlify configuration](../netlify/README.md). This AWS static deployment is retained as a private backup; the application backend remains on AWS.

The `poetree-web` CloudFormation stack is in the owner's AWS account `078238935375`, in `us-east-1`. The website no longer needs the friend's ChatGPT Sites account to serve pages. The existing Cognito, API Gateway, Lambda, DynamoDB and image bucket remain in the same owner-controlled AWS account. The former ChatGPT Site remains a separate private preview; it is not the primary hosting destination.

The new hosting uses an encrypted, versioned S3 bucket with all four Block Public Access options enabled, CloudFront origin access control, HTTPS and security response headers. A CloudFront Function runs a preview password check before every request, including cached files, and handles the static policy URL. Credentials are removed before the request reaches S3. The bucket policy allows reads through this distribution and denies unencrypted transport. Direct anonymous S3 URLs cannot serve the website.

The shared preview gate is separate from individual Poetree accounts. It keeps the website private while operator details, the dedicated support inbox, age eligibility and other beta readiness decisions are completed. It is not account-level authorization or a replacement for the Cognito/API permissions. Do not distribute the preview password widely or disable this gate without a decision to open the beta.

The preview username/password are stored as JSON in the SecureString parameter `/poetree-web/private-preview`. A trusted owner can reveal them in AWS Systems Manager Parameter Store with decryption. Do not put the value in Git, screenshots, shell command arguments or test logs. The deployment template receives only a SHA-256 digest of the HTTP Basic header through a NoEcho parameter. To rotate the gate, change the parameter to a new strong random password and rerun the hosting deployment. Existing browser credentials may need to be cleared after rotation.

No domain purchase is required for the generated CloudFront address. The additions are S3 static hosting, a CloudFront distribution/function and one standard Systems Manager SecureString parameter. There is no website server, EC2 instance, load balancer or new application database. Normal AWS usage charges still apply; no fixed cost estimate is asserted here.

With Node 22+ and an authenticated AWS CLI, run from `poetree/`:

```powershell
# Create/update the private website infrastructure; this does not upload files.
node aws/deploy-web.mjs
# Wait until poetree-web reports CREATE_COMPLETE or UPDATE_COMPLETE.
aws cloudformation describe-stacks --stack-name poetree-web --region us-east-1 --query 'Stacks[0].StackStatus' --output text
# Upload dist and invalidate the CloudFront cache.
node aws/deploy-web.mjs --publish
# Read public stack outputs, never credentials.
node aws/deploy-web.mjs --outputs
```

No dependency installation is required for these scripts. AWS CLI installation and authentication must already be available, as for the existing backend deployment. `POETREE_WEB_STACK`, `POETREE_AWS_ACCOUNT` and `AWS_REGION` select another intended environment. An account-ID check prevents accidentally deploying to a different connected account.

Backend `node aws/deploy.mjs` now defaults to the Netlify website origin. This protected AWS origin and the former private Sites origin stay on the callback/CORS allowlist for compatibility. Use `POETREE_SITE` when intentionally deploying a different primary origin, and keep the Cognito callbacks, logout URLs and API CORS settings aligned. Browser OAuth uses the actual page origin and requires no embedded AWS secrets.

Existing policy snapshots v1 and v2 are retained. Snapshot v2 updates the hosting disclosure to AWS; v3 adds the owner-created support/privacy/appeals mailbox, `poetreecaptain@gmail.com`. The address appears in the footer, account settings and current policy notice. Cognito uses its default sender with this mailbox as Reply-To; there is no custom Gmail FROM identity or added paid mailbox service. Operator identity and operating country remain draft placeholders.

Live browser checks use the existing disposable-fixture runner with `POETREE_QA_AWS_PREVIEW=1`. It retrieves the private gate value from SSM in process memory and sends it only to this exact preview origin; Cognito and API requests use their normal credentials. See `qa/README.md`. Normal unit checks remain `node --test` and the Python unittest command in `AGENTS.md`.
