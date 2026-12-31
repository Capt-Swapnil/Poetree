# Right-side Conversations workspace

Chat rooms and Messages now open the same right-docked drawer. On desktop, the conversation list sits on the right and the selected conversation on the left. On phones, the list and chat occupy the same full-height panel, with an explicit back control. The list combines official/public rooms, joined groups and personal messages from the existing `/chat` response; invitations remain separate until accepted.

The UI keeps Poetree's Lora/DM Sans type and sage/gold palette. Search and All/Rooms/Groups/Personal filters work locally. Refresh reloads the existing directory endpoint. Premium room creation, new groups, joining/declining invitations, profile/ignore/block controls, image sharing and message reports retain their existing AWS endpoints and permissions. Text/image drafts stay in memory when switching chats; no private drafts are written to browser storage. Closing the drawer cancels polling. Only the selected conversation is polled at the existing five-second interval.

Sidebar activity comes only from fetched messages; other conversations show their type rather than invented previews, unread counts, online state or read receipts. The selected chat's latest visible message can supply its preview/time. Historical previews are not displayed for unselected chats, and unavailable conversations clear their displayed preview. Message timestamps are send timestamps, not receipts.

Validation:

- 31 Node tests passed; focused chat/QA lint and formatting passed. Backend code and resources are unchanged.
- `node qa/chat-layout.cjs` passed locally and against deployed assets at `https://poetreecaptain.netlify.app/`, at 320/390/1440px. All configured AWS requests were intercepted with isolated fixtures: no real users, messages, images, groups or reports were created. This verifies UI/API contracts, not live message delivery.
- Checks cover right-hand sidebar geometry, all three conversation types, search/filters, text/image draft restoration, image send/view, disabled private images, a recipient who cannot receive messages, group invitation acceptance, message reporting, Escape and no horizontal overflow. Existing server-side ignore/block filtering is reused; recipient restrictions remain authoritative in AWS.
- Netlify deploy `6b3699b295507c830f2ca0e5` is ready. The site remains a public feedback beta; its account and policy requirements are unchanged.

Screenshots contain fictional UI fixtures: [desktop](../../previews/poetree-conversations-right-desktop.png), [mobile](../../previews/poetree-conversations-mobile.png). Setup and exact commands are in [QA README](../qa/README.md).
