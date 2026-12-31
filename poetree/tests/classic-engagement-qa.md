# Classic engagement and full-text reading

Implemented and deployed on the existing AWS backend and private Netlify preview. No new AWS service, table or index is required. Catalog setup is `node aws/seed-classics.mjs`; the idempotent second run confirmed all four records already existed without rewriting them.

- Home and Classics display every stanza inline, with historic edition, source links and Gutenberg reuse notices intact. Direct classic links focus the matching reading. Search and author filters remain available. Member feed/search cards also receive and display complete bodies; the feed hydrates the existing excerpt-only index from canonical records.
- Classic likes and public comments use the existing authenticated poem-engagement endpoints and DynamoDB transactions. Only the first comment by an account on a given classic earns 5 Leaves and 10 XP. Repeated request IDs and subsequent comments cannot earn again. Existing policy acceptance, verification, restrictions and spam checks apply.
- Historical poets have no member accounts. Curated readings are omitted from member feeds, author indexes, search documents, rankings and author notifications. Personal ignore/block lists filter comment authors. Comments support the existing public-report and moderator hide/restore flow. Account erasure removes a member's classic activity and adjusts counters without creating ranking entries.

Validation on 31 December 2026:

- 27 Node tests and 72 Python tests passed. Coverage includes reward races, retry idempotency, hidden/unverified content boundaries, classic-like erasure, skipped author notifications, full-body feed hydration and stale-index moderation visibility. A delayed initial comment-load test verifies that quick interactions cannot leave comments loading forever or overwrite newer data.
- `node qa/classics.cjs` passed against the deployed preview at 320, 390 and 1440 pixels: all four exact stanza structures, attribution, sources, complete inline text, search/filter/reset, mobile navigation, direct links, engagement controls and no horizontal overflow. Explore retains newest-member-poems ordering.
- `POETREE_QA_FIXTURE_ONLY=1 node qa/deployed-flow.cjs` passed: normal Cognito login/logout with disposable accounts, policy acknowledgement and API gates, suspend/ban/restore, content report moderation, and live classic likes/unlikes, public comments, first-comment rewards only, retries, reload persistence, ignore/block filtering and classic-comment hide/restore. Fixture accounts, comments, likes, reward/receipt rows and reports were cleaned; shared counters were decremented transactionally. This mode does not test real-email delivery.
- Main URL and final deploy permalink deny anonymous and wrong-password requests. Anonymous script, image, policy and image-proxy access return 401; authorized root/scripts/images/policies return 200 with `no-store`.
- Final Netlify deploy `6b369352f3a554ad0ca3754d` is ready with the existing privacy Edge Function. The AWS `poetree-accounts` stack is `UPDATE_COMPLETE`.
- Formatting and whitespace checks passed. Focused lint for the new classic UI/tests/QA has no errors. Full lint still reports the same 11 pre-existing errors as baseline commit `b01f4e0`; unrelated lint cleanup is outside this change.

Screenshots: [full inline classics on desktop](../../previews/poetree-classics-desktop.png), [mobile reading](../../previews/poetree-classic-reader-mobile.png). Exact tooling, credentials handling and cleanup are documented in [QA setup](../qa/README.md).
