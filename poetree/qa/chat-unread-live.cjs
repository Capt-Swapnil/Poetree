// Called only by the explicitly authorized deployed-flow runner and its disposable accounts.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

async function chatUnreadLive({ p, admin, call, read, home, cleanupThreads, output }) {
  const owner = read(await call(p, "/account"));
  const other = read(await call(admin, "/account"));
  const expected = JSON.parse(readFileSync(join(__dirname, "../aws/official-room-owner.json")));
  const room = read(await call(p, "/chat/r.cafe"));
  assert.equal(room.owner, expected.memberId);
  assert.equal(room.canModerate, false);
  assert.equal((await call(p, "/chat/r.cafe/moderation")).status, 403);
  const photo = await p.evaluate(async () => {
    const image = new Image();
    image.src = new URL("/assets/1.jpg", location.origin).href;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    canvas.getContext("2d").drawImage(image, 0, 0, 128, 128);
    return canvas.toDataURL("image/jpeg", 0.75);
  });
  for (const [page, person] of [
    [p, owner],
    [admin, other],
  ]) {
    read(
      await call(page, "/account/profile", "PUT", {
        name: person.name,
        bio: "Disposable chat release QA.",
        photo,
      }),
    );
    read(
      await call(page, "/account/settings", "PUT", {
        dmPolicy: "everyone",
        privateImages: true,
        groupInvites: "everyone",
      }),
    );
  }
  const thread = "d." + [owner.id, other.id].sort().join(".");
  cleanupThreads.push({ thread, participants: [owner.id, other.id] });
  const send = async (page, target, body) => {
    const payload = { id: randomUUID(), body, createdAt: new Date().toISOString() };
    read(await call(page, "/chat/" + target, "POST", payload));
    return payload;
  };
  const first = await send(admin, thread, "Disposable incoming unread QA " + randomUUID());
  read(await call(admin, "/chat/" + thread, "POST", first));
  await send(admin, thread, "Another incoming unread QA " + randomUUID());
  assert.equal(read(await call(p, "/chat/unread")).unreadCounts[thread], 2);
  assert.equal(read(await call(admin, "/chat/unread")).unreadCounts[thread], 0);
  const preview = read(await call(p, "/chat/" + thread));
  assert.ok(preview.authorPhotos[other.id].startsWith("data:image/jpeg;base64,"));
  assert.equal(read(await call(p, "/chat/unread")).unreadCounts[thread], 2);
  await p.setViewportSize({ width: 1440, height: 950 });
  await p.goto(home);
  await p.locator("#top .account").waitFor();
  await p.waitForFunction(
    () => Number(document.querySelector('#left [data-a="nav:Messages"] .badge')?.textContent) >= 2,
  );
  await p.locator('#left [data-a="nav:Chat rooms"]').click();
  const row = p.locator('[data-a="liveThread:' + thread + '"]');
  await row.locator(".conversation-unread").waitFor();
  const firstAck = p.waitForResponse(
    (response) => response.url().endsWith("/" + thread + "/read") && response.status() === 200,
  );
  await row.click();
  await p.locator(".live-bubble").filter({ hasText: first.body }).waitFor();
  await firstAck;
  assert.equal(read(await call(p, "/chat/unread")).unreadCounts[thread], 0);
  await p.locator(".live-bubble:not(.own) .conversation-message-avatar img").first().waitFor();
  await send(p, thread, "Own message must not count as unread " + randomUUID());
  assert.equal(read(await call(p, "/chat/unread")).unreadCounts[thread], 0);
  await p.keyboard.press("Escape");
  await send(admin, thread, "A new arrival after closing " + randomUUID());
  const snapshot = read(await call(p, "/chat/" + thread));
  await send(admin, thread, "Concurrent arrival after the snapshot " + randomUUID());
  assert.equal(
    read(await call(p, "/chat/" + thread + "/read", "PUT", { through: snapshot.readThrough }))
      .unreadCount,
    1,
  );
  assert.equal(
    read(await call(p, "/chat/" + thread + "/read", "PUT", { through: snapshot.readThrough }))
      .unreadCount,
    1,
  );
  assert.equal(
    (await call(p, "/chat/" + thread + "/read", "PUT", { through: snapshot.readThrough + 100 }))
      .status,
    400,
  );
  await p.reload();
  await p.waitForFunction(
    () => Number(document.querySelector('#left [data-a="nav:Messages"] .badge')?.textContent) >= 1,
  );
  await p.locator('#left [data-a="nav:Chat rooms"]').click();
  const secondAck = p.waitForResponse(
    (response) => response.url().endsWith("/" + thread + "/read") && response.status() === 200,
  );
  await p.locator('[data-a="liveThread:' + thread + '"]').click();
  await secondAck;
  assert.equal(read(await call(p, "/chat/unread")).unreadCounts[thread], 0);
  if (output) await p.screenshot({ path: output });
  await p.keyboard.press("Escape");
  const groupId = randomUUID(),
    groupThread = "g." + groupId;
  cleanupThreads.push({ thread: groupThread, owner: owner.id });
  read(await call(p, "/groups", "POST", { id: groupId, name: "Disposable release QA group" }));
  read(await call(p, "/groups/" + groupId, "PUT", { action: "invite", poet: other.id }));
  assert.equal(
    (await call(admin, "/chat/" + groupThread + "/read", "PUT", { through: 0 })).status,
    403,
  );
  read(await call(admin, "/groups/" + groupId, "PUT", { action: "accept" }));
  const groupMessage = await send(admin, groupThread, "Scoped moderation QA " + randomUUID());
  const groupPage = read(await call(p, "/chat/" + groupThread));
  assert.equal(groupPage.canModerate, true);
  const entry = groupPage.messages.find((message) => message.id === groupMessage.id).entry;
  assert.equal((await call(admin, "/chat/" + groupThread + "/moderation")).status, 403);
  assert.equal(read(await call(p, "/chat/unread")).unreadCounts[groupThread], 1);
  for (const action of ["hide", "restore"]) {
    const decision = {
      id: randomUUID(),
      entry,
      action,
      note: "Disposable live owner-moderation QA.",
    };
    read(await call(p, "/chat/" + groupThread + "/moderation", "PUT", decision));
    read(await call(p, "/chat/" + groupThread + "/moderation", "PUT", decision));
    assert.equal(
      read(await call(p, "/chat/unread")).unreadCounts[groupThread],
      action === "hide" ? 0 : 1,
    );
  }
  read(await call(p, "/groups/" + groupId, "PUT", { action: "remove", poet: other.id }));
  assert.equal((await call(admin, "/chat/" + groupThread)).status, 403);
  assert.deepEqual(read(await call(p, "/groups/" + groupId)).moderators, [owner.id]);
  console.log(
    "PASS live unread totals/retry/snapshot race/reload/own-message exclusion, current profile photos, official-room owner binding, and scoped group moderation/removal.",
  );
}
module.exports = { chatUnreadLive };
