# Poetree on AWS

The private website preview uses the `poetree-accounts` stack in `us-east-1` for accounts and public poems. The remaining rows describe upcoming website and mobile features.

## Account services in use

| Service | Function |
| --- | --- |
| Amazon Cognito Lite | Email signup, confirmation codes, login and password recovery via hosted authentication |
| Amazon CloudFront | Provides the connection’s country code to the account API. Requests bypass caching. |
| Amazon API Gateway HTTP API | Checks Cognito tokens and applies request throttling |
| AWS Lambda | Verifies countries, handles profiles and publishes or reads poems |
| Amazon DynamoDB on demand | Stores account info, poems, likes, comments and reward records. A secondary index serves the Latest poems feed. |
| Amazon CloudWatch Logs | Stores Lambda logs for seven days |
| AWS CloudFormation and IAM | Deploy the stack and limit what the account function can access |

## First working release

| Capability | Proposed implementation | First acceptance check |
| --- | --- | --- |
| Accounts | Use the deployed Cognito and DynamoDB account stack. The verified country appears on profile info. | A new member can skip both photo and bio. No interest survey appears. |
| Publishing | Store public poems in DynamoDB. The secondary index returns newest poems first with a pagination cursor. | An author can publish after account verification. A second browser can read it and see the author’s profile country. |
| Conversations | Use [API Gateway WebSocket APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-websocket-api-overview.html) with Lambda for authorized delivery. Persist messages before delivery and recover missed messages after reconnecting. | A group invitation requires acceptance. Messages always identify the sender. Opening a conversation sends no read receipt. |
| Images | Store profile pictures and message attachments separately in private [Amazon S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) storage. Authorize each request before issuing a short-lived upload or download URL. Validate type and size, strip metadata and review uploads before sharing. | A nonmember cannot retrieve a private conversation attachment by supplying its file ID. |
| Leaves | A transaction records each comment and credits 5 Leaves for the first comment on someone else’s poem. A receipt makes repeated submissions safe. Gifts, purchases and hosting fees are planned. | Two comments submitted at the same time on one poem earn a combined 5 Leaves. |

## Rules shared by all clients

- Derive the acting account from the verified session. Keep privileged credentials off the website and mobile clients.
- Ignore filters a writer's messages, comments, posts and notifications for one reader. Block also prevents new contact and follows in either direction. Recheck these rules when a connection is already open.
- Keep official public rooms open to eligible members. Verify active Plus membership on the server before creating a user-owned public room.
- Provide reporting, review and age-appropriate contact and image restrictions before enabling real conversations. Define which ages and countries can use each feature before launch.
- Decide what country verification must establish before choosing a method. Store a declared country separately from any verification result.

## Rollout

Start in a development environment with two test accounts. Verify publishing, following and blocking first. Add chat and image delivery next. Validate abuse controls and simulated Leaves transfers before connecting payments. Set budget alerts and track chat delivery volume, database use, image storage and transfer separately.
