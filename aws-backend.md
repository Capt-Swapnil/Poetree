# Poetree on AWS

The private website preview uses the `poetree-accounts` stack in `us-east-1` for accounts. Community features still use sample data. The remaining rows describe the proposed website and mobile backend.

## Account services in use

| Service | Function |
| --- | --- |
| Amazon Cognito Lite | Email signup, confirmation codes, login and password recovery via hosted authentication |
| Amazon CloudFront | Provides the connection’s country code to the account API. Requests bypass caching. |
| Amazon API Gateway HTTP API | Checks Cognito tokens and applies request throttling |
| AWS Lambda | Verifies the country and reads or saves profiles |
| Amazon DynamoDB on demand | Stores the verification result, optional bio and resized profile photo |
| Amazon CloudWatch Logs | Stores Lambda logs for seven days |
| AWS CloudFormation and IAM | Deploy the stack and limit what the account function can access |

## First working release

| Capability | Proposed implementation | First acceptance check |
| --- | --- | --- |
| Accounts | Use the deployed Cognito and DynamoDB account stack. Store country verification separately from information shown publicly. | A new member can skip both photo and bio. No interest survey appears. |
| Publishing | Keep profiles, posts, follows, likes, public comments, bookmarks and moderation choices in PostgreSQL. Enforce one like per account per publication. | Two accounts see the same public counts. Following is immediate. A private bookmark stays visible only to its owner. |
| Conversations | Use [API Gateway WebSocket APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-websocket-api-overview.html) with Lambda for authorized delivery. Persist messages before delivery and recover missed messages after reconnecting. | A group invitation requires acceptance. Messages always identify the sender. Opening a conversation sends no read receipt. |
| Images | Store profile pictures and message attachments separately in private [Amazon S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) storage. Authorize each request before issuing a short-lived upload or download URL. Validate type and size, strip metadata and review uploads before sharing. | A nonmember cannot retrieve a private conversation attachment by supplying its file ID. |
| Leaves | Use a server-side transaction ledger. Apply gifts, rewards, purchases and hosting fees once per unique request. Keep XP and leaderboard likes separate. | Retrying a gift cannot double-charge the sender. Two concurrent gifts cannot overdraw a balance. |

## Rules shared by all clients

- Derive the acting account from the verified session. Keep privileged credentials off the website and mobile clients.
- Ignore filters a writer's messages, comments, posts and notifications for one reader. Block also prevents new contact and follows in either direction. Recheck these rules when a connection is already open.
- Keep official public rooms open to eligible members. Verify active Plus membership on the server before creating a user-owned public room.
- Provide reporting, review and age-appropriate contact and image restrictions before enabling real conversations. Define which ages and countries can use each feature before launch.
- Decide what country verification must establish before choosing a method. Store a declared country separately from any verification result.

## Rollout

Start in a development environment with two test accounts. Verify publishing, following and blocking first. Add chat and image delivery next. Validate abuse controls and simulated Leaves transfers before connecting payments. Set budget alerts and track chat delivery volume, database use, image storage and transfer separately.
