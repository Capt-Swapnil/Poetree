# Usernames and public posts verification

This records the initial implementation at `ddc8e51`. Username changes and dedicated Settings pages were added afterward; see [current verification](username-changes-qa.md).

The deployed frontend is https://poetreecaptain.netlify.app/ (Netlify deploy `6b37353c086f9b7d17e13efe`). The AWS account stack update completed before frontend deployment. These additions reuse the existing Lambda/API and DynamoDB tables.

Members can open **My profile**, claim a unique permanent username and copy a clean `/username` URL. Case-insensitive reservations are atomic and remain reserved after account deletion. Email remains the login identifier. Legacy account-ID links continue to work. Profile owners can edit their bio and publish text posts; poems and posts have separate profile tabs. Existing local demo posts are not automatically published.

## Validation

- 34 Node tests and 84 Python tests passed.
- Isolated browser checks against the deployed assets passed at 320, 390 and 1440px. They covered author navigation, clean-link reload/history, case normalization, conflicting/successful claims, owner editing, own-profile access, post publishing and persistence, poem draft preservation, public country/counts, poem pagination, follow/ignore/block and guest behavior. These checks mock AWS and create no records.
- Live disposable-account checks verified atomic username collision/retry behavior, clean profile reload and own-profile display, AWS post persistence/idempotency/moderation, and exclusion of posts from poem XP, comment Leaves and the poem leaderboard.
- The final live regression run also passed classic likes/comments/rewards, ignore/block and moderator hide/restore, policy links/disclosures and mobile layouts, with no browser runtime errors.
- Existing isolated right-hand chat layout checks passed.
- A classic-comment refresh race discovered during regression QA was fixed: a successful submission now clears a replacement form before the wallet refresh can capture its stale draft. The QA assertion waits for the completed form state.
- Focused lint and formatting checks passed. Full lint still reports the 11 pre-existing findings in unrelated code.

The live fixture mode uses generated preconfirmed accounts and does not verify real email delivery. Draft policy bundle `beta-2027-01-01-v3` discloses public usernames/posts and username retention; operator details and child-account safeguards remain unfinished.

The screenshot below uses fictional browser fixtures, not a real member's data.

![Own profile with username and public post](poetree-own-profile-posts.png)
