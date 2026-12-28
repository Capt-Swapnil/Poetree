# Poetree

Poetree is a literary community for sharing poems, stories and conversations. AWS-backed discovery searches poems and public poet profiles, with language and author-selected theme filters for poems. Account settings manages profiles, passwords, verified email changes, messaging privacy and permanent account deletion.

- [Private website preview](https://poetree-reading-room.guidingborage64.chatgpt.site)
- [Editable account designs and prototype](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-22)
- [Design specification](design.md)
- [Local setup and deployment](poetree/README.md)
- [AWS backend](aws-backend.md)

Signup, profiles, publishing, likes, public comments, Leaves, competitions, XP levels, the most-liked poems leaderboard, private messaging, invited groups, official chat rooms and notifications use AWS. Premium membership checks and member-hosted public rooms also use AWS; payment collection is deferred. Members can privately report poems, comments and messages for review in the moderator-only admin panel. Chat images are stored in a private S3 bucket. The Community demo contains sample social posts.
