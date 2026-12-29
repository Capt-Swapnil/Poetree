# Private testing-token recovery

Date: 2026-12-29. Site: https://poetree-reading-room.guidingborage64.chatgpt.site

The replacement credential returned by the Sites tool was retrieved again through `get_site`. It was a nonempty bearer value with no whitespace or embedded Bearer prefix. It subsequently worked without another rotation, permission change, source deployment or sharing change in this recovery session. Earlier HTTP 401s are consistent with delayed authentication-state propagation, but the platform's internal cause cannot be confirmed from the available tools. This is an observation of recovery, not a claim that application code repaired the hosting service.

Live access probes:

| Request | Result |
| --- | --- |
| No credential, root | HTTP 401, Sign in required |
| Intentionally invalid test value, root | HTTP 401, Sign in required |
| Current replacement credential, root | HTTP 200, Poetree Home |
| Current credential, fresh query and no-cache request | HTTP 200, Poetree Home |
| No credential, fresh query | HTTP 401, Sign in required |

The same credential was supplied privately to the deployed browser runner in fixture mode. It passed logout, session clearing, wrong-password rejection, successful login and stable account identity; moderator-only account controls; suspension, banning, restoration and review history; content-report queue, hide/restore and public reader visibility; and the policy footer redirect target, section links, draft disclosure, mobile overflow and return navigation. The runner finished fixture cleanup and exited with status 0. Screenshots were refreshed. This run did not repeat the earlier real-email signup check.

The runner now permits a transient private-host 401 to recover within a fixed 60-second window, using the same token and no-cache requests. It retries only HTTP 401, waits five seconds between attempts, limits individual requests, never follows redirects with the credential, and does not change Site access or mint credentials. Persistent 401s remain a failure before browser fixtures are created; 403 and redirects fail immediately.

Regression validation: 15 Node tests and 54 Python tests passed (69 total), plus JavaScript syntax, formatting and whitespace checks. Tests cover successful access, transient recovery with the same credential, bounded failure with no token disclosure, immediate denial/redirect rejection, and malformed credential input before network access.

The Site remains owner-private. Post-test Cognito user count and account-table count were both zero, confirming fixture account cleanup. The interactive ChatGPT sign-in gate is still outside these automated checks; the authorized service token supplies private hosting access while Cognito independently handles Poetree logins. Policy documents remain drafts, and the earlier all-ages launch requirements remain unfinished.
