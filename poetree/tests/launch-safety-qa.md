# Launch safety verification

Date: 2026-12-28. Environment: existing live AWS development stack; disposable accounts and records only.

- Ordinary members cannot access account moderation.
- A recently authenticated moderator can suspend, ban and restore a member. Restricted members cannot use authenticated community endpoints but can review personal settings. A restore invalidates previously issued app sessions.
- Stale revisions are rejected. Account action history retains three distinct reviews with database numbers converted to JSON-safe integers. The initial live test found and corrected a Decimal serialization error; a regression test covers it.
- Account moderation renders at 1,440px and 390px without horizontal overflow. The policy page renders at 320px without horizontal overflow. Desktop/mobile screenshots accompany the change.
- Forged JPEG signatures are rejected by both chat upload and profile editing. Genuine JPEG uploads/profile photos pass full decoding in the deployed Pillow 13.0.0 layer.
- Replaying an identical image-upload request is rejected rather than bypassing its counter.
- Five poems can publish in the hourly window; a sixth new request returns HTTP 429. Retrying an already accepted poem does not spend another allowance or duplicate publication.
- A comment request can retry idempotently; reusing its normalized text on another poem with a new request ID is rejected.
- Local decoder tests reject truncated files, invalid encoding, unsupported formats and dimensions above the limits; verify avatar resizing; and confirm metadata/trailing-payload removal.
- Local restriction tests cover suspension expiry, indefinite bans, unavailable contacts and deletion/security rate-limit exemptions.

Local result: 54 Python tests and 4 Node tests passed (58 total). Python image tests ran with the pinned Pillow 13.0.0 installed outside the checkout.

Limitations: these tests do not establish resistance to distributed signup abuse or coordinated spam, do not classify harmful visual content, and do not validate a parental-consent process. Old files are not retroactively sanitized. A concurrent operation already committing when a restriction is added can finish, and already issued image links may work until their 60-second expiry.

Policy status: privacy, age, community and terms drafts are linked from the frontend. Operator/contact/jurisdiction and retention decisions are placeholders. Child/guardian workflows and age-specific defaults remain unimplemented, and the preview must not be promoted as a public all-ages release.

Publishing status: the previous account's preview returned `project_not_found`. On 2026-12-28 the user authorized a new owner-private Site in the connected temporary account. The latest frontend, including moderation and policies, was published successfully at https://poetree-reading-room.guidingborage64.chatgpt.site. AWS callback/logout URLs and CORS were updated and verified. The old Site's source and audience were not changed. See [deployment details](../site-preview.md) for the new project identity, verification and remaining browser-login checks.
