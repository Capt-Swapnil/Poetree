// Isolated UI fixtures: every AWS API request is intercepted; no real messages/users.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { readFileSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");
const config = JSON.parse(readFileSync(join(__dirname, "../netlify/public-config.json")));
const home = process.env.POETREE_QA_ORIGIN || "http://127.0.0.1:4173/";
const group = "11111111-1111-4111-8111-111111111111",
  invitation = "22222222-2222-4222-8222-222222222222";
const imageId = "33333333-3333-4333-8333-333333333333";
let browser,
  stage = "setup";
(async () => {
  const sent = [],
    reports = [],
    errors = [];
  let joined = false,
    failNextRead = false,
    removedMember = false;
  const readPositions = new Map(),
    watchedRooms = new Set(),
    moderationActions = [];
  const member = {
    id: "reader",
    name: "Layout reader",
    country: "IN",
    setup: true,
    leaves: 25,
    photo:
      "data:image/jpeg;base64," +
      readFileSync(join(__dirname, "../dist/assets/1.jpg")).toString("base64"),
    bio: "",
    policyAcceptance: { required: false },
    ignoredUsers: [],
    blockedUsers: [],
  };
  const roomMessages = new Map();
  function messages(thread) {
    if (!roomMessages.has(thread))
      roomMessages.set(
        thread,
        [
          ["mira", "Mira", "What image stayed with you today?"],
          ["aarav", "Aarav", "The first rain over the rooftops. I’m writing about it tonight."],
          ["reader", "Layout reader", "For me, an empty railway platform at sunrise."],
          ["mira", "Mira", "There’s a poem waiting in that image."],
          ["aarav", "Aarav", "Shall we share a few lines in the circle this evening?"],
          ["reader", "Layout reader", "Yes. Looking forward to reading everyone’s work."],
        ].map(([authorId, authorName, body], index) => ({
          id: "initial-" + index,
          entry:
            "M#9" +
            String(index + 1).padStart(19, "0") +
            "#" +
            String(index + 1).padStart(8, "0") +
            "-0000-4000-8000-000000000000",
          sequence: index + 1,
          authorPhoto: member.photo,
          authorId,
          authorName,
          body,
          createdAt: new Date(Date.now() - (6 - index) * 60000).toISOString(),
        })),
      );
    if (!readPositions.has(thread)) readPositions.set(thread, 6);
    return roomMessages.get(thread);
  }
  function unreadData() {
    const threads = ["d.mira.reader", "d.reader.ren", "g." + group, ...watchedRooms];
    const unreadCounts = Object.fromEntries(
      threads.map((thread) => [
        thread,
        messages(thread).filter(
          (message) =>
            message.sequence > readPositions.get(thread) &&
            message.authorId !== "reader" &&
            !message.hidden,
        ).length,
      ]),
    );
    return { unreadCounts, unreadCount: Object.values(unreadCounts).reduce((a, b) => a + b, 0) };
  }
  function incoming(thread) {
    const sequence = messages(thread).length + 1;
    messages(thread).push({
      id: "incoming-" + sequence,
      sequence,
      entry:
        "M#9" +
        String(sequence).padStart(19, "0") +
        "#" +
        String(sequence).padStart(8, "0") +
        "-0000-4000-8000-000000000000",
      authorId: "mira",
      authorName: "Mira",
      authorPhoto: member.photo,
      body: "A real incoming fixture message",
      createdAt: new Date().toISOString(),
    });
  }
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await context.addInitScript(() =>
    sessionStorage.setItem("poetree.account.session", "isolated-layout-fixture"),
  );
  await context.route(config.accountOrigin + "/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname,
      method = route.request().method();
    let data = {},
      status = 200;
    if (path === "/account") data = member;
    else if (path === "/notifications") data = { notifications: [] };
    else if (path === "/poems") data = { poems: [], cursor: null };
    else if (/^\/poems\/.+\/comments$/.test(path))
      data = { comments: [], likeCount: 0, commentCount: 0 };
    else if (/^\/poems\/.+\/like$/.test(path))
      data = { liked: false, likeCount: 0, commentCount: 0 };
    else if (path === "/chat/unread") data = unreadData();
    else if (path === "/chat")
      data = {
        ...unreadData(),
        membership: { active: false },
        roomCursor: null,
        rooms: [
          { id: "r.cafe", name: "Poetree Café", official: true },
          { id: "r.midnight", name: "Midnight Ink", official: true },
        ],
        conversations: [
          { id: "d.mira.reader", name: "Mira Sen", poet: "mira" },
          { id: "d.reader.ren", name: "Ren", poet: "ren" },
        ],
        groups: [
          { id: group, name: "The Poetry Circle", joined: true, owner: "reader" },
          { id: invitation, name: "Nature notebook", joined, owner: "mira" },
        ],
      };
    else if (path === "/groups/" + invitation && method === "PUT") {
      joined = true;
      data = { saved: true };
    } else if (path === "/groups/" + group) {
      if (method === "PUT") removedMember = route.request().postDataJSON().action === "remove";
      data =
        method === "PUT"
          ? { saved: true }
          : {
              id: group,
              name: "The Poetry Circle",
              owner: "reader",
              moderators: ["reader"],
              members: removedMember ? ["reader"] : ["reader", "mira"],
              joined: true,
            };
    } else if (/^\/chat\/[^/]+\/read$/.test(path)) {
      const thread = path.split("/")[2];
      if (failNextRead) {
        failNextRead = false;
        status = 503;
        data = { error: "Retry this private read update." };
      } else {
        readPositions.set(
          thread,
          Math.max(readPositions.get(thread) || 0, route.request().postDataJSON().through),
        );
        if (/^[rp]\./.test(thread)) watchedRooms.add(thread);
        data = { saved: true, unreadCount: unreadData().unreadCounts[thread] || 0 };
      }
    } else if (/^\/chat\/[^/]+\/moderation$/.test(path)) {
      const thread = path.split("/")[2];
      if (method === "PUT") {
        const decision = route.request().postDataJSON();
        moderationActions.push(decision);
        const target = messages(thread).find((message) => message.entry === decision.entry);
        target.hidden = decision.action === "hide";
        target.hiddenAuthority = "owner";
        data = { saved: true };
      } else
        data = {
          owner: "reader",
          messages: messages(thread).map((message) => ({
            ...message,
            restorable: message.hiddenAuthority === "owner",
          })),
          cursor: null,
        };
    } else if (/^\/chat\/[^/]+\/images$/.test(path)) data = { image: imageId };
    else if (/^\/chat\/[^/]+\/images\//.test(path))
      data = { url: "https://poetree-fixture.s3.amazonaws.com/layout.jpg" };
    else if (path.startsWith("/chat/")) {
      const thread = path.slice(6);
      if (method === "POST") {
        const body = route.request().postDataJSON();
        sent.push({ thread, ...body });
        messages(thread).push({
          ...body,
          entry: "M#9" + String(messages(thread).length + 1).padStart(19, "0") + "#" + body.id,
          sequence: messages(thread).length + 1,
          authorId: "reader",
          authorName: member.name,
        });
        data = { sent: true };
      } else
        data = {
          readThrough: messages(thread).length,
          owner: thread.startsWith("d.") ? "" : "reader",
          canModerate: !thread.startsWith("d."),
          title: thread.startsWith("g.")
            ? thread.includes(invitation)
              ? "Nature notebook"
              : "The Poetry Circle"
            : thread === "r.cafe"
              ? "Poetree Café"
              : thread === "r.midnight"
                ? "Midnight Ink"
                : thread.includes("mira")
                  ? "Mira Sen"
                  : "Ren",
          poet: thread.startsWith("d.") ? (thread.includes("mira") ? "mira" : "ren") : null,
          group: thread.startsWith("g.") ? thread.slice(2) : null,
          canSend: !thread.endsWith(".ren"),
          privateImagesAllowed: !thread.startsWith("d."),
          authorPhotos: { reader: member.photo, mira: member.photo, aarav: member.photo },
          messages: messages(thread)
            .filter((message) => !message.hidden)
            .map(({ authorPhoto, ...message }) => message),
          cursor: null,
        };
    } else if (path === "/reports") {
      reports.push(route.request().postDataJSON());
      data = { received: true };
    } else {
      status = 404;
      data = { error: "Unmocked fixture endpoint" };
    }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
  });
  await context.route("https://poetree-fixture.s3.amazonaws.com/**", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: readFileSync(join(__dirname, "../dist/assets/waters.png")),
    }),
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  const drawer = page.locator("dialog.conversation-drawer"),
    textarea = page.locator("#live-message textarea");
  const choose = async (id) => {
    await drawer.locator('[data-a="liveThread:' + id + '"]').click();
    await textarea.waitFor({ state: "visible" });
    await page.locator(".conversation-title").filter({ hasNotText: "Loading" }).waitFor();
  };
  const noOverflow = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(await drawer.evaluate((node) => node.scrollWidth <= node.clientWidth));
  };
  stage = "desktop unified directory";
  await page.goto(home);
  await page.locator("#top .account").waitFor();
  // Empty real inboxes start without a badge; incoming messages drive the count.
  assert.equal(await page.locator('#left [data-a="nav:Messages"] .badge').count(), 0);
  incoming("d.mira.reader");
  incoming("d.mira.reader");
  incoming("g." + group);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForFunction(
    () => document.querySelector('#left [data-a="nav:Messages"] .badge')?.textContent === "3",
  );
  await page.locator('#left [data-a="nav:Chat rooms"]').click();
  await drawer.locator(".conversation-row").first().waitFor();
  await choose("r.cafe");
  assert.equal(await drawer.locator(".conversation-row").count(), 5);
  const right = await drawer.locator(".conversation-sidebar").boundingBox(),
    left = await drawer.locator(".conversation-stage").boundingBox();
  assert.ok(right.x >= left.x + left.width - 1);
  await noOverflow();
  stage = "drafts and image sharing";
  await textarea.fill("A little draft to keep");
  await choose("g." + group);
  await page.waitForFunction(
    () => document.querySelector('#left [data-a="nav:Messages"] .badge')?.textContent === "2",
  );
  await choose("r.cafe");
  assert.equal(await textarea.inputValue(), "A little draft to keep");
  await page
    .locator("#chat-image-file")
    .setInputFiles(join(__dirname, "../dist/assets/waters.png"));
  await page.locator("#chat-image-preview img").waitFor();
  await choose("g." + group);
  await choose("r.cafe");
  await page.locator("#chat-image-preview img").waitFor();
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await page.locator(".live-bubble p").filter({ hasText: "A little draft to keep" }).waitFor();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].thread, "r.cafe");
  assert.equal(sent[0].image, imageId);
  await page.getByRole("button", { name: "View image", exact: true }).click();
  await page.getByRole("img", { name: "Shared image", exact: true }).waitFor();
  stage = "filters and messaging preferences";
  await drawer.locator('[data-a="chatFilter:direct"]').click();
  assert.equal(await drawer.locator(".conversation-row").count(), 2);
  await page.locator("#conversation-search").fill("MIRA");
  assert.equal(await drawer.locator(".conversation-row").count(), 1);
  failNextRead = true;
  const failedAck = page.waitForResponse(
    (response) => response.url().endsWith("/d.mira.reader/read") && response.status() === 503,
  );
  await choose("d.mira.reader");
  await failedAck;
  assert.equal(await page.locator('#left [data-a="nav:Messages"] .badge').textContent(), "2");
  await drawer.locator('[data-a="refreshChatList"]').click();
  await page.waitForFunction(() => !document.querySelector('#left [data-a="nav:Messages"] .badge'));
  assert.equal(await page.locator("#chat-image-file").isDisabled(), true);
  assert.equal(await textarea.isDisabled(), false);
  await page.locator("#conversation-search").fill("");
  await choose("d.reader.ren");
  assert.equal(await textarea.isDisabled(), true);
  await drawer.locator('[data-a="chatFilter:all"]').click();
  await choose("g." + group);
  const output = process.env.POETREE_QA_OUTPUT;
  if (output) {
    mkdirSync(output, { recursive: true });
    await page.screenshot({ path: join(output, "poetree-conversations-right-desktop.png") });
  }
  stage = "mobile list and conversation";
  for (const width of [320, 390]) {
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width, height: 850 });
    await page.locator('#mobile [data-a="nav:Messages"]').click();
    await drawer.locator(".conversation-sidebar").waitFor({ state: "visible" });
    await noOverflow();
    await drawer.locator('[data-a="chatFilter:all"]').click();
    await choose("g." + group);
    await noOverflow();
    assert.equal(await drawer.locator(".conversation-sidebar").isVisible(), false);
    if (output && width === 390)
      await page.screenshot({ path: join(output, "poetree-conversations-mobile.png") });
    await drawer.getByRole("button", { name: "All conversations", exact: true }).click();
    await drawer.locator(".conversation-sidebar").waitFor({ state: "visible" });
    await drawer.locator('[data-a="acceptGroup:' + invitation + '"]').click();
    await page.getByRole("heading", { name: "Nature notebook", exact: true }).waitFor();
    // Only accept the invitation once; reset the fixture for the next viewport.
    joined = false;
  }
  stage = "message report";
  await page.locator(".conversation-message-menu summary").first().click();
  await page.getByRole("button", { name: "Report message", exact: true }).first().click();
  await page.locator("#report-content select").selectOption("other");
  await page.locator("#report-content button[type=submit]").click();
  await page.getByRole("heading", { name: "Report received", exact: true }).waitFor();
  assert.equal(reports.length, 1);
  assert.equal(reports[0].kind, "message");
  stage = "profile photos and scoped owner moderation";
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.locator('#left [data-a="nav:Chat rooms"]').click();
  await textarea.waitFor();
  await choose("r.cafe");
  assert.ok(await drawer.locator(".live-bubble.own .conversation-message-avatar img").count());
  assert.ok(
    await drawer.locator(".live-bubble:not(.own) .conversation-message-avatar img").count(),
  );
  messages("r.cafe")[1].hidden = true;
  messages("r.cafe")[1].hiddenAuthority = "site";
  await drawer.getByRole("button", { name: "Moderate messages", exact: true }).click();
  await page.getByText("Controlled by site moderation.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Hide message", exact: true }).first().click();
  await page.locator("#chat-moderation textarea").fill("Keep this room welcoming.");
  await page.locator("#chat-moderation button[type=submit]").click();
  await page.getByRole("button", { name: "Restore message", exact: true }).waitFor();
  await page.getByRole("button", { name: "Restore message", exact: true }).click();
  await page.locator("#chat-moderation textarea").fill("Reviewed and restored.");
  await page.locator("#chat-moderation button[type=submit]").click();
  await page.getByRole("button", { name: "Back to chat", exact: true }).click();
  await textarea.waitFor();
  assert.deepEqual(
    moderationActions.map((action) => action.action),
    ["hide", "restore"],
  );
  await choose("g." + group);
  await drawer.getByRole("button", { name: "Group info", exact: true }).click();
  await page.getByRole("button", { name: /Owner \/ moderator/ }).waitFor();
  await page.getByRole("button", { name: "Remove member", exact: true }).click();
  await page.getByRole("button", { name: "Remove member", exact: true }).click();
  await textarea.waitFor();
  assert.equal(removedMember, true);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator("#top .account").waitFor();
  await page.waitForFunction(() => !document.querySelector('#left [data-a="nav:Messages"] .badge'));
  stage = "default photo and new arrivals after reload";
  member.photo = "";
  await page.reload();
  await page.locator("#top .account").waitFor();
  await page.locator('#left [data-a="nav:Chat rooms"]').click();
  await textarea.waitFor();
  assert.equal(
    await drawer.locator(".live-bubble.own .conversation-message-avatar img").count(),
    0,
  );
  assert.ok(await drawer.locator(".live-bubble.own .conversation-message-avatar").count());
  incoming("d.mira.reader");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForFunction(
    () => document.querySelector('#left [data-a="nav:Messages"] .badge')?.textContent === "1",
  );
  await choose("d.mira.reader");
  await page.waitForFunction(() => !document.querySelector('#left [data-a="nav:Messages"] .badge'));
  assert.deepEqual(errors, []);
  console.log(
    "PASS isolated conversations UI: actual unread totals, per-chat clearing/retry/reload, profile photos, owner moderation/removal, right sidebar, rooms/groups/personal messages, search/filters, per-thread drafts, image send/view, privacy restrictions, group invitations, reporting, Escape and 320/390/1440px layouts. No AWS messages or users created.",
  );
})()
  .catch((error) => {
    console.error(
      "FAIL chat layout at " +
        stage +
        ": " +
        String(error.message).split("\n").slice(0, 5).join("\n"),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
  });
