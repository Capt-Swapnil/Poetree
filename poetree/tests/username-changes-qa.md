# Username changes and dedicated account pages

Deployment: `6b3770663c8d9ac7c89eda72`, https://poetreecaptain.netlify.app/. AWS stack `poetree-accounts` completed its update before the frontend was published. This reuses the existing Lambda, API and DynamoDB tables without adding AWS services.

**Settings → Change username** updates the account and poet-search record atomically with an owner-bound username reservation. Names are case-insensitive. Existing aliases cannot be claimed by another member; owners can switch back to them. A comparison against the previous username prevents concurrent edits from overwriting each other. Existing policy, verification, suspension/ban and deletion predicates remain enforced. Historical usernames are retained after account deletion; deleted profiles no longer resolve.

Settings opens at `/settings` with a shareable URL, reload/history support and an explicit private-account notice. Sharing that URL never grants access: anonymous visitors see a login prompt, and each signed-in visitor sees their own account. Existing email/password reauthentication and security dialogs remain available from the page. Validated login return paths include Settings and profile pages.

Profile clicks open the public `/<username>` page, or `/profiles/<account-id>` before a username is chosen. Old username links load the original account and canonicalize to its latest username. Legacy hash links continue to work. Poems and public posts remain visible on the profile.

## Validation

- 35 Node tests and 86 Python tests passed, including username collision/retry, alias ownership, return to an old name, concurrent rename conflict and safe login return paths.
- Local isolated browser checks passed at 320, 390 and 1440px, including dedicated Settings, privacy saves, name change/conflict, old-link resolution, reload/history, owner profiles and guest privacy. All AWS calls are mocked in this mode.
- The same isolated browser suite passed against the deployed frontend, using Netlify’s actual Settings/profile rewrites and mocked AWS responses.
- Live AWS checks passed with disposable accounts: Settings page/reload, username change through the UI, collision rejection for current and historical names, return to an owned alias, and canonical navigation from old names and account-ID links.
- Netlify redirect field names and types were validated against the official configuration schema.
- Focused lint completed with informational template-style suggestions only. Full lint has existing unrelated findings recorded in previous verification.

The deployed fixture runner uses preconfirmed disposable accounts; it does not verify email delivery. Policy documents remain drafts and child-account safeguards remain unfinished.

![Settings on mobile using fictional fixture data](poetree-settings-390.png)
