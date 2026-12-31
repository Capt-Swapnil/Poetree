# AWS hosting migration checks

Primary preview: https://d1mcukhvhu108g.cloudfront.net

The owner confirmed that AWS account `078238935375` belongs to them. Both the existing backend and new static hosting run there. The former owner-private ChatGPT Site is separate and was not made public or deleted.

Infrastructure checks: `poetree-web` reports `CREATE_COMPLETE`, CloudFront distribution `E1U4DXLA48JQJF` reports `Deployed`, and `poetree-accounts` reports `UPDATE_COMPLETE`. An anonymous website request returns 401; an anonymous direct S3 object request returns 403. The preview gate credentials are stored as a standard SSM SecureString, not in Git or frontend code. A repeat hosting deployment reports no changes and preserves the existing preview password.

The existing Cognito client now allows the new CloudFront root URL as a callback/logout destination. The backend CORS allowlist includes that origin. The previous private Sites origin and local development URLs remain compatible. Individual Poetree login continues to use Cognito authorization-code/PKCE and the existing account API.

Local validation: 18 Node tests and 62 Python tests pass. The new edge-function checks cover missing/incorrect preview credentials, credential removal before origin forwarding, root routing and unchanged immutable policy snapshot routes. Private-access helper checks cover the AWS Basic header separately from the Sites testing token.

Deployed fixture checks cover preview authentication, login/logout, wrong-password rejection, stable account identity, optional picture/bio skip, current policy acknowledgement and server gates, policy version links, idempotent timestamps, sending a chat message, publishing, moderator-only controls, suspension/ban/restore, report review/hide/restore and mobile/desktop policy layouts. The runner uses browser HTTP credentials restricted to the new website origin; it does not send preview credentials to Cognito or the account API. Generated accounts, messages and acceptance receipts are removed by cleanup.

No new real-email verification or mailbox delivery test is claimed by fixture mode. The owner created and supplied `poetreecaptain@gmail.com`; it is published for support, privacy requests and appeals. Cognito's default sender uses that address as Reply-To. Policy snapshot v3 adds the contact and preserves v1/v2.
