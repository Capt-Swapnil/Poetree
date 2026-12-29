# Private preview deployment

Current preview: https://poetree-reading-room.guidingborage64.chatgpt.site

Site ID: `appgprj_6b328a3e9bd08191bd62354bf7fcd6d4`.

Published on 2026-12-28 from Site source commit `618c56ae985fe2630df014d57f305ae577342e19`, containing the frontend from GitHub commit `606eaa9efcb2a5b5baebcc896dbf089cdace6170` and the public AWS endpoint configuration. Deployment `appgdep_6b328bb87e2c81919c0f0f6d1af70441` succeeded. The Site is owner-private: one allowed owner, no external visitors. It was created in the connected temporary account with the user's explicit authorization; this does not transfer ownership to the user's intended long-term account.

The previous preview belongs to a different account and was not modified. Its project was unavailable to the current connector. A new Site was created rather than replacing another owner's source or changing its audience.

The existing AWS stack, Cognito pool/client, DynamoDB data, private images and API endpoint remain in place. Cognito callback/logout URLs and API Gateway CORS now allow this preview origin and the two existing localhost development origins. The previous preview origin was removed. The deploy script defaults to the new origin so later stack updates preserve it.

Verified after deployment:

- CloudFormation reached UPDATE_COMPLETE; Cognito lists the new callback and logout URLs.
- API preflight allows the new origin and does not allow the previous origin.
- Cognito's authorization endpoint accepts the new callback and redirects to its login page.
- The published archive includes the policy drafts, account moderation module, account settings and public AWS configuration.
- Native Sites deployment reports succeeded and the current metadata confirms owner-private access.

Deployed signup, initial login, country verification and optional profile skipping were checked with a real email, separately from the generated-fixture checks. On 2026-12-29 replacement testing-token access recovered and the complete fixture-mode logout/login, account/content moderation and policy suite passed in one run and exited successfully. Anonymous and invalid-token requests remained blocked. See [the acceptance report](tests/deployed-acceptance-qa.md) and [token recovery evidence](tests/private-token-recovery-qa.md) for verification and limits. The local suite has 69 passing tests. The interactive ChatGPT sign-in gate was not automated. Disposable accounts and moderator fixture access were removed after testing.

Open `/policies.html` after the private Site sign-in to read the policy drafts. They remain drafts: operator/contact details, guardian consent and age-specific safeguards are unfinished. This deployment is not a public all-ages launch.

For future frontend updates, obtain source credentials for this exact Site ID, open its source using the Sites workflow, update its `dist/` from the reviewed frontend, include the generated public `aws-config.js`, and package/publish privately. Keep credentials and generated archives out of GitHub. An actual ownership/access change needs a separate explicit instruction and verification; changing Cognito URLs does not change Site ownership.
