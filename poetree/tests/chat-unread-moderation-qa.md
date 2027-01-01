# Private unread state, profile photos and scoped moderation

Initial implementation was tested locally and pushed without deployment. After the owner explicitly requested deployment, AWS stack `poetree-accounts` reached `UPDATE_COMPLETE` and Netlify production deploy `6b377e1476301b420d6978af` reached `ready` at https://poetreecaptain.netlify.app/. One Netlify production deployment released runtime commit `eceda415b7385f2b6327ddf54fb4efd5764c0d34`. GitHub pushes remain separate from future deployment requests. The official-room owner is bound to the verified public `@captain_swapnil` profile by immutable member ID.

## API and storage

- `GET /chat/unread` returns private `unreadCounts` by thread and their total. `GET /chat` includes the same summary. Policy acceptance, account verification and restrictions still apply.
- New messages use `M#9<19-digit-sequence>#<uuid>`; a per-thread `CHATSEQUENCE` update commits atomically with the message/receipt. Receipt retries do not create messages or advance the sequence twice. Both new keys and old timestamp keys remain readable, pageable and reportable.
- `GET /chat/{thread}` supplies the current snapshot's `readThrough`, plus one current-profile `authorPhotos` map. Older-page reads do not supply an acknowledgement snapshot. A failed/unprocessed profile batch returns a retryable response.
- `PUT /chat/{thread}/read` accepts only a nonnegative integer `through` at or below the server sequence, checks participant access, and stores a monotonic read position at `U#<member>/READ#<thread>`. Older/duplicate acknowledgements cannot rewind it. Newer arrivals remain unread. These positions are not returned to other participants and are removed by existing account erasure of the member's private partition.
- Counts query canonical messages after the private watermark, paginate without a fake cap, and exclude self, hidden, ignored/blocked authors and unavailable conversations. Historical messages without a sequence are treated as already read at rollout. Public rooms contribute only after the user's first visit. No backfill or new AWS table/service is required. Queries scale with unread history; an eventual larger-scale optimization would need equivalent visibility guarantees.
- Client summaries poll every 30 seconds while visible. Active conversations refresh using the existing 5-second mechanism. Acknowledgements occur only after visible rendering; failed writes retain the last confirmed count. Revisions reject stale in-flight summaries. Sender-visible read receipts are not introduced.

## Owners and moderators

Every group creator remains its owner/moderator; the owner must remain while other members exist. Only that owner can remove another member/invitation, and the owner cannot remove themself. Removal records its actor, target and server timestamp atomically with the membership change. Premium public-room creators moderate their own rooms.

The six official rooms (`cafe`, `midnight`, `writers`, `open-mic`, `global`, `books`) use `OFFICIAL_ROOM_OWNER_ID` from `aws/official-room-owner.json`. Its stable ID was verified through the public profile for `@captain_swapnil`. Changing a name does not transfer the role. A future ownership transfer requires editing the trusted configuration and an explicitly requested AWS release. No global moderator/admin flag is granted to the account.

`GET/PUT /chat/{thread}/moderation` permits only that conversation's authorized owner/moderator. Private DMs have no room owner and cannot be moderated through these endpoints. Hide/restore decisions require a reason and an idempotency ID, retain an audit row, and update attached-image visibility atomically. Membership/ownership and account/policy guards are checked in the write transaction. Site moderation claims a separate visibility authority; room owners cannot undo site-hidden content, including legacy hides. Previously issued image URLs can remain valid until their existing 60-second expiry.

## Verification

- 35 Node tests and 102 Python tests passed.
- Local Chrome QA with fully intercepted AWS passed at 320/390/1440px. It covered empty inboxes; actual incoming counts; per-chat clearing; acknowledgement failure/retry; persistence/new arrivals after reload; own/other/default photos; text and image sharing; rooms/groups/DMs; preferences; reporting; invitations; owner message hide/restore; site-moderation precedence; member removal; Escape and no horizontal overflow.
- The existing local profile/Settings suite also passed, including username aliases, owner editing, post visibility, privacy saves, guest isolation and narrow layouts.
- Backend tests cover canonical counts across multiple pages, images, visibility filters, snapshot-arrival races, future/invalid/unauthorized acknowledgements, guard failures, old/new pagination, send retry idempotency, profile lookup failure, stable-ID roles, group-owner boundaries, audits, and image visibility.
- JS/deployment-script syntax and whitespace checks pass. Focused chat/QA lint reports informational template-style suggestions only. Existing unrelated full-lint findings remain unchanged.
- Authorized live checks passed: private unread totals; duplicate-send receipts; own-message exclusion; preview reads that do not clear counts; acknowledgement retries and snapshot-arrival races; invalid future watermarks; persistence/reopening in the actual UI; current profile photos; official-room owner binding and non-owner denial; scoped group hide/restore retries and membership removal. Existing login/moderation, username/post, classics and policy regression checks passed with no browser runtime errors.
- Live AWS integration was initially deferred under the local-test/push-only workflow. The later explicit deployment request authorized AWS-first release and disposable-account live checks. `qa/chat-unread-live.cjs` is called by the existing full runner; it uses only that runner’s generated fixture accounts. Cleanup removes only known fixture private threads/groups and user partitions, and never rewinds shared conversation sequences.

Screenshots below contain only fictional local fixtures.

![Chat photos and moderation controls on desktop](poetree-chat-photos-desktop.png)
![Chat photos on mobile](poetree-chat-photos-mobile.png)
