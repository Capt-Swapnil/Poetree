# Account settings verification

Verified against the live AWS stack using disposable test accounts on 2026-12-27, with real-email acceptance checks on 2026-12-28:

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

The real-email acceptance check passed on 2026-12-28 using an address controlled by the requester. A verification email arrived, an incorrect code was rejected, and the received code verified the new address. Login rejected the old email and accepted the new email with the existing password. The account settings API returned the new email and the account API returned the original account ID. The success notice confirmed that the security revocation request completed. No administrator-set verified attribute was used for the email change.

The automation's final navigation step initially tried to open the account menu while a settings dialog was already open. This was a test-navigation issue after the email and login assertions had passed. Reuse an open settings dialog, or close it before opening the account menu. Sign-out-all-devices and old-token rejection were checked independently. Test accounts and their profile/search records were removed afterward. Real addresses, verification codes, passwords and tokens are excluded from this report.

To repeat the acceptance check:

1. Use a disposable account and a real destination email that is not already registered. Keep the generated password and tokens in memory.
2. Sign in, complete country verification, and open Settings → Change email within five minutes of authentication.
3. Submit the destination email. Confirm with Cognito GetUser that the original email remains verified while the new address is pending.
4. Receive the actual email, submit an incorrect code and confirm rejection, then submit the received code. If the session expires, sign in again with the original email and use Enter email verification code.
5. Confirm the success notice, rejection of the old email during login, and successful login using the new email and unchanged password.
6. Compare the account ID before and after the change and check the private settings email. Check sign-out-all-devices and rejection of previously issued app sessions.
7. Remove only the disposable account and its test records using its stable Cognito username/sub; do not identify the account for cleanup solely by its changed email.

Local validation: `node --test` (4 tests) and `python -m unittest discover -s tests -p 'test_*.py'` (43 tests).
