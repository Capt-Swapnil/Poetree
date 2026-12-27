# Account settings verification

Verified against the live AWS stack using disposable test accounts on 2026-12-27:

- Profile editing persists across requests.
- Privacy settings persist; follower-only and disabled new conversations are enforced by the API.
- Existing conversations remain available; blocking stops them.
- Direct-message image preferences and group invitation restrictions are enforced.
- Settings render without horizontal overflow at 320, 390 and 1440 pixels.
- Reauthentication clears the hosted session and returns to settings after entering credentials.
- Password changes succeed, the old password stops working, and old app sessions are rejected.
- Sign out all devices rejects previously issued app sessions.
- An email change leaves the original verified email active while verification is pending.
- Deletion requires fresh authentication and exact confirmation, then disables access immediately.
- Background deletion removes the Cognito account, owned content and unreported images; corrects follower, like and comment counts; closes owned rooms/groups; removes competition entries; and cancels open hosted competitions.
- Saved moderation evidence remains private and accessible to moderators after deletion.

Email delivery to the temporary inbox was not confirmed. The remaining email acceptance check is to receive the real code, reject an incorrect code, verify the correct code, and confirm login with the new email, rejection of the old email, unchanged account identity, and sign-out of older sessions. Do not substitute an administrator-set verified attribute for this check.

Local validation: `node --test` (4 tests) and `python -m unittest discover -s tests -p 'test_*.py'` (43 tests).

