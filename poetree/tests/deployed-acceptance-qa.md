# Deployed acceptance checks

Site: https://poetree-reading-room.guidingborage64.chatgpt.site

Dates: 2026-12-28 through 2026-12-29. The original application assertions passed in separate phases. On 2026-12-29 replacement-token access recovered and the complete fixture-mode moderation/policy suite passed in one run. The earlier real-email signup check remains separate. See [private token recovery](private-token-recovery-qa.md) for the access probes and regression checks.

## Confirmed application behavior

- A real signup through Cognito sent email to an address controlled by the requester. An incorrect verification code was rejected, the received code confirmed the account, and initial sign-in returned to the new private origin. No administrator-set verified attribute was used for this signup.
- Country mismatch preserved the selection and displayed the error. Correcting the country succeeded. Skipping picture/bio persisted empty values and completed setup. The public profile returned the verified country. Reload preserved account identity.
- Independent generated fixtures verified logout, cleared browser session storage, incorrect-password rejection, successful login and stable account identity. These preconfirmed fixtures do not constitute evidence of email delivery; that was checked separately above.
- Moderator-only account controls rejected an ordinary member. The deployed UI suspended, banned and restored a fixture, displayed the member-facing restriction reason, retained three review actions, and required a new login after restoring access.
- The deployed report queue opened saved poem evidence. Hide made the poem reader return 404; restore made it readable again.
- The policy footer URL redirected from `/policies.html` to the canonical `/policies`. The canonical document loaded, all four section links worked, the draft disclosure was present, the page had no horizontal overflow at 320px, and the return link reached Home.
- Moderation screenshots were captured at desktop and mobile widths. Policy mobile evidence is included. Application page-error assertions passed for the completed phases.

## Test harness fixes

The initial failures were automation assumptions: selecting the signed-in account-button class while anonymous; inspecting session storage before logout navigation completed; requiring a bare callback URL despite the host's access-verification query; expecting “Restored” instead of the actual “Content restored” label; and assuming the policy URL retained `.html`.

The reusable `qa/deployed-flow.cjs` now handles these cases. It verifies the policy redirect with an authenticated same-origin request and then opens its canonical target with a fresh authorized header. It never follows a redirect with the private testing token. Routes are drained before closing the browser; route failures produce generic messages, and failure formatting redacts OAuth query strings, authorization and cookie headers.

A shutdown diagnostic exposed a private testing header in tool output. The testing token was rotated through the supported Sites tool immediately afterward. The same saved private Site version was republished successfully, with no application source or audience change. The replacement initially received HTTP 401; on the later recovery check it returned HTTP 200 while anonymous and invalid-token requests stayed blocked. The complete fixture-mode replay then passed. No Site audience change or additional credential rotation was needed for recovery. Do not weaken Site sharing to address a hosting-token failure.

The interactive ChatGPT account-selection/sign-in gate was not automated. Access to the private Site still requires the owning ChatGPT account for normal browsing. The application assertions above used the testing token explicitly authorized by the requester.

## Validation and cleanup

- Current local validation: 15 Node tests and 54 Python tests passed (69 total). QA JavaScript syntax and formatting checks passed.
- Fixture Cognito accounts and account-table records were checked after cleanup: zero remained. Known test poems, report/evidence records, counters, receipts, search records, notices and ledger rows were removed by fixture ID.
- Generated passwords, real email addresses, verification codes and private testing tokens are excluded from GitHub. The screenshots contain disposable account information only.
- No website application-code fix was required by these checks. The committed changes are the reusable test runner, navigation/security regression tests, documentation and evidence.

Privacy, age, community and terms pages remain drafts. Child/guardian consent and age-specific safeguards are still unfinished; passing these checks does not approve a public all-ages launch.
