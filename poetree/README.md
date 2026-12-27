# Poetree

Rooted in words, connected by stories.

Run `python -m http.server 4173 --bind 127.0.0.1 --directory dist` here and open http://127.0.0.1:4173. Run `node --test` for the state tests and `python -m unittest discover -s tests -p 'test_*.py'` for the backend Premium and moderation permission tests. The local tests need no AWS credentials.

Choose Log in or Create account to enter the AWS-backed account flow. Cognito handles email confirmation and password recovery. Poetree checks the selected country against the country CloudFront associates with the connection, then offers optional profile setup. A skipped profile uses the default picture and an empty bio. This check verifies the connection’s apparent country. Travel and VPNs can affect it.

Profiles and published poems are saved on AWS. The reading room lists public poems newest first. Use Writing studio to draft, review and publish a poem. The author link opens profile info, including the verified country. The profile response includes the poet’s public name, country, optional bio and optional picture.

Signed-in members can like or unlike published poems and leave public comments. The first comment a member leaves on another poet’s poem earns 5 Leaves. Later comments on that poem and comments on their own poems earn zero. The live balance is saved on AWS and appears in Leaves wallet.

Send Leaves from another poet’s profile or poem. The live wallet lists recent gifts and unlocks. It offers Parchment (50 Leaves) and Midnight Forest (150 Leaves) banners, plus the Bookshelf and Creative Wall layouts (500 Leaves each). Unlocking applies the item. Members can switch between owned styles and the defaults for free.

Private messages and official rooms use AWS. Open a poet’s profile and choose Message, or open Chat rooms from navigation. An open conversation checks for messages every five seconds while the tab is visible. There are no read receipts. Images are resized to JPEG in the browser, uploaded through the authenticated API and stored in private S3 storage. Image access requires conversation authorization and produces a link valid for 60 seconds. Ignore hides a poet’s contributions and inbox entry. Block prevents both accounts from reading or sending within their private conversation.

The Community demo uses browser-local storage for sample posts and competitions. Poem bookmarks are also stored in the browser.

Create a group from Messages. The owner can invite poets through their profiles. Invitations appear in Messages with Accept and Decline controls. Only accepted members can read, send or open group images. Group info lists members and offers Leave group. The initial group limit is 50 members and pending invitations combined. An owner can leave once the other members have left. Ignore and block hide the affected poet’s contributions from the reader, while other members can continue the group conversation.

Competitions use the live Leaves wallet. Hosting charges 300 Leaves and reserves the chosen prize pool. Each other poet can submit one published poem for free before the deadline. The entry preserves the poem’s submitted version. The host can finalise at any time and award one to three entrants, assigning the full reserved pool across the winners. Finalising closes entries and pays the winners together. Cancelling returns the prize pool once. The hosting fee is retained.

The public Most-liked poems leaderboard ranks poems with at least one like, and updates on likes, unlikes and poem deletion. XP is saved per account and appears on public profiles with level progress. Eligible actions earn 15 XP for publishing a poem, 10 XP for a first comment on someone else’s poem, 20 XP for a competition entry and 100 XP for a win. Retry requests award once. Spending Leaves and deleting a poem preserve earned XP. XP begins with actions completed after this feature is deployed. The server derives levels from cumulative XP using the thresholds in aws/progression.py.

Explore lists live poems newest first using the publication timestamp. Opening Explore refreshes the feed, and a new poem appears at the top. The Following filter on Home does not affect Explore.

Explore and the main search box use the public AWS search directory. Choose Poems to search titles, full poem text and published author names, with optional language and theme filters. All search words must occur, in any order, using Unicode normalization and case-insensitive substring matching. Common language codes and native names map to the same language, such as English/en and Hindi/hi/हिन्दी. Custom language names remain supported. Poem results stay newest first. Choose Poets to search public pen names and bios; language/theme controls are disabled in poet mode. Email addresses, private messages, reports, account preferences and access flags are not indexed.

Authors can optionally choose up to three themes in Writing studio or use Edit themes on one of their published poems. Theme changes save with the search directory entry in a transaction, preserve the publication date and earn no extra XP or Leaves. The catalog includes Love, Pain, Grief, Nature, Death, Hope, Family, Friendship, Humor, LGBTQ+, Christian, Christmas, Spirituality, Society, Haiku and Rhyme, plus related categories. Adulthood and Teen life describe topics. Existing untagged poems appear in unfiltered searches; authors can tag them to make them appear under a specific theme.

Search uses the existing Lambda and DynamoDB message table's public-only SEARCH partitions. It introduces no dedicated search service or new table. Publication, theme changes, deletion and profile edits update directory records with their canonical writes. Results recheck the canonical records with consistent reads, so stale directory entries cannot reveal moderated poems, deleted records, unverified profiles or private account fields. Ignore/block lists also filter the displayed results in the website.

Run `python aws/backfill-search.py` as a trusted AWS operator once after deployment to add existing public poems and verified profiles. It projects only the public fields needed for indexing and skips directory entries already written by the live API. The runtime function has no table Scan permission. Each search response contains up to 20 matches and reads at most five bounded directory batches. Continue search advances through older records when a cursor is returned, including sparse batches with no matches. This first version provides paginated matching rather than fuzzy or relevance-ranked search. Cursors are scoped to the selected query and filters.

For an existing environment, run `node aws/backfill-ranking.mjs` after deployment to seed ranking records for previously liked poems. This does not backfill XP.

The bell opens the AWS notification inbox for new likes, comments, followers, private and group messages, group invitations, and competition results. Competition results go to all entrants. Notification links open the relevant feature. Read state is private and persists in the inbox. The app checks for recent unread activity every 30 seconds while signed in and visible. Ignore and block filters apply when fetching notifications. New events begin after the stream mappings are enabled. Repeated stream delivery preserves the notification’s existing read state.

Notifications use a DynamoDB table and stream mappings on engagement, social preferences and messages. The existing Lambda processes stream events. Large competition audiences are processed through chained, durable jobs of 20 entrants each.

Premium members can create up to three open public chat rooms from Chat rooms. Membership status is read from the account table, and the creation transaction checks its server-side expiry and the room limit together. Everyone with a verified Poetree account can read, send and share images in an open public room. Ignore and block hide the affected poet's messages and images for the reader. Rooms remain open when the host's membership expires. Only the owner can close a room; closing removes its directory entry and prevents access to its messages and images. A closed room cannot be reopened. Repeated create and close requests preserve the room count.

Payments are deferred. There is no checkout, recurring charge, automatic renewal or client-side activation. Membership is managed by a trusted AWS operator with the AWS CLI credentials on their own machine. From this directory, run `node aws/set-premium.mjs <Cognito-sub> <ISO-expiry>` to grant access until an explicit future timestamp such as `2027-02-01T00:00:00Z`, or `node aws/set-premium.mjs <Cognito-sub> revoke` to end it. The command requires a verified profile, updates the account and records the operator ARN and expiry in the existing ledger in one transaction. Browser profile updates cannot set membership. Use this operator command only for intentional manual grants and test accounts until billing is connected.

Premium room access reuses the existing Lambda, API Gateway, DynamoDB account/message tables and private image bucket; it introduces no additional AWS service. The public room directory is paginated in batches of 25 member rooms, alongside the six official rooms.

Verified members can report a poem from its reader, a public comment below a poem, or a message inside a conversation. Reports include a reason, optional details and a server-captured copy of the content. For messages with images, the report preserves a private attachment reference for moderator review. Only conversation participants, accepted group members, or eligible readers of open public rooms can report the corresponding messages. A member can report a given item once; retries return the same report. The limit is ten new reports per member per UTC day. Reporting does not automatically hide content. Reports and reporter identities are not public.

Moderator accounts see My account → Moderation reports. The queue supports status filters and pagination. The review screen shows saved evidence and decision history. Moderators can hide content, dismiss a report, or restore content with a required review note. Decisions save the moderator identity and timestamp. Revision checks prevent overwriting another reviewer's changes, and retries preserve counters. Hidden poems are excluded from fresh feed, profile, leaderboard, reader and competition-entry responses. Hidden comments and messages are excluded from their APIs. A hidden message's image cannot obtain a new chat download link; previously issued image links expire within 60 seconds. Already downloaded copies are not recalled. Comment counts are adjusted when hiding/restoring comments; earned Leaves and XP remain unchanged. Evidence snapshots stay readable only to moderators even when content is hidden or later deleted.

Moderator access is a server-owned account flag checked from DynamoDB for every admin request and again in the decision transaction. Client profile edits and token claims cannot grant it. A trusted AWS operator can run `node aws/set-moderator.mjs <Cognito-sub> grant` or `node aws/set-moderator.mjs <Cognito-sub> revoke`. The account must have completed country verification. Each access change is recorded in the existing ledger with the operator ARN. Refresh the website after a grant to show the admin menu. Revocation blocks the next API request even if the browser retains an old menu. No ordinary member is promoted automatically.

Reports, queue entries, deduplication, daily limits and review history reuse the message table. Evidence links use the existing private image bucket. There is no new AWS service or table. Templates exceeding CloudFormation's inline size limit are encrypted and uploaded privately to `infrastructure/templates/` in the existing bucket. The runtime role only reads `chat/` objects. For a brand-new environment, set `POETREE_TEMPLATE_BUCKET` to an existing private S3 bucket in the deployment region.

To deploy the AWS stack, run `node aws/deploy.mjs` with an authenticated AWS CLI and wait for CloudFormation to finish. Run `node aws/deploy.mjs --outputs` to regenerate the frontend configuration. The defaults target the private Poetree preview and port 4173 for local development. Use `POETREE_SITE`, `POETREE_STACK`, and `AWS_REGION` to configure another environment. The frontend configuration contains public endpoint addresses and the public Cognito client ID.

## Assets

The opening landscape was generated for Poetree. The tree and botanical sprig are custom SVGs. Lucide icons, Lora and DM Sans are bundled with licenses in dist/assets. Unsplash portraits and landscape photographs illustrate fictional accounts and posts. The pictured people are unrelated to the fictional writing.

- [0.jpg](https://images.unsplash.com/photo-1494790108377-be9c29b29330)
- [1.jpg](https://images.unsplash.com/photo-1500648767791-00dcc994a43e)
- [2.jpg](https://images.unsplash.com/photo-1534528741775-53994a69daeb)
- [3.jpg](https://images.unsplash.com/photo-1506794778202-cad84cf45f1d)
- [4.jpg](https://images.unsplash.com/photo-1531123897727-8f129e1688ce)
- [5.jpg](https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d)
- [6.jpg](https://images.unsplash.com/photo-1470770841072-f978cf4d019e)
- [7.jpg](https://images.unsplash.com/photo-1519682337058-a94d519337bc)
- [8.jpg](https://images.unsplash.com/photo-1470252649378-9c29740c9fa8)
