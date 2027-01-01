const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

// Called by deployed-flow after disposable readers and a moderator are ready.
async function classicEngagement({
  p,
  admin,
  call,
  read,
  anonymous,
  home,
  poems,
  reports,
  output,
}) {
  const poem = poems[0],
    path = "/poems/" + poem.engagementId;
  const before = read(await call(p, "/account"));
  const initial = read(await call(p, path + "/comments"));
  assert.equal(read(await call(p, path + "/like")).liked, false);
  assert.equal(
    read(await call(p, path + "/like", "PUT", { liked: true })).likeCount,
    initial.likeCount + 1,
  );
  assert.equal(
    read(await call(p, path + "/like", "PUT", { liked: true })).likeCount,
    initial.likeCount + 1,
  );
  await p.goto(home + "#classic-" + poem.id);
  // Likes above were changed through the API. Hash navigation keeps the UI's
  // short-lived cache, so reload before asserting the external mutation.
  await p.reload();
  const article = p.locator('[data-classic="' + poem.id + '"]');
  await article.locator(".classic-like[aria-pressed=true]").waitFor();
  assert.deepEqual(await article.locator(".classic-verse p").allTextContents(), poem.stanzas);
  const body = "Classic imagery QA " + randomUUID();
  const sent = p.waitForRequest(
    (req) => req.url().endsWith(path + "/comments") && req.method() === "POST",
  );
  await article.locator("textarea").fill(body);
  await article.getByRole("button", { name: "Post comment", exact: true }).click();
  const payload = (await sent).postDataJSON();
  await article.locator(".public-comment p").filter({ hasText: body }).waitFor();
  await article.locator("textarea:not([disabled])").waitFor();
  // A background comments refresh can display the new comment before the
  // submit handler finishes its account refresh and final paint.
  await p.waitForFunction(
    (id) => document.querySelector('[data-classic="' + id + '"] textarea')?.value === "",
    poem.id,
  );
  assert.equal(await article.locator("textarea").inputValue(), "");
  const account = read(await call(p, "/account"));
  assert.equal(account.leaves, before.leaves + 5);
  assert.equal(account.xp, before.xp + 10);
  const retry = read(await call(p, path + "/comments", "POST", payload));
  assert.equal(retry.earned, 0);
  const second = read(
    await call(p, path + "/comments", "POST", {
      id: randomUUID(),
      body: "Second reflection QA " + randomUUID(),
    }),
  );
  assert.equal(second.earned, 0);
  assert.equal(second.leaves, account.leaves);
  let visible = read(await anonymous(path + "/comments"));
  assert.ok(visible.comments.some((comment) => comment.id === retry.comment.id));
  assert.equal(
    (await anonymous(path + "/comments", "POST", { id: randomUUID(), body: "Unauthorized" }))
      .status,
    401,
  );
  // Filters are personal: public comments remain public for other readers.
  for (const action of ["ignore", "block"]) {
    read(await call(admin, "/relationships/" + before.id, "PUT", { action, enabled: true }));
    await admin.goto(home + "#classic-" + poem.id);
    // Hash-only navigation does not reload the account after this out-of-band API change.
    await admin.reload();
    const otherArticle = admin.locator('[data-classic="' + poem.id + '"]');
    await otherArticle.locator(".classic-like[aria-pressed]").waitFor();
    assert.equal(
      await otherArticle.locator('[data-comment-id="' + retry.comment.id + '"]').count(),
      0,
      action + " should hide this reader's comments",
    );
    read(await call(admin, "/relationships/" + before.id, "PUT", { action, enabled: false }));
  }
  const reportId = randomUUID();
  reports.push(reportId);
  read(
    await call(admin, "/reports", "POST", {
      id: reportId,
      kind: "comment",
      target: { poemId: poem.engagementId, entry: retry.comment.entry },
      reason: "other",
      details: "Disposable classic comment moderation QA.",
    }),
  );
  for (const action of ["hide", "restore"]) {
    const report = read(await call(admin, "/admin/reports/" + reportId)).report;
    read(
      await call(admin, "/admin/reports/" + reportId, "POST", {
        id: randomUUID(),
        revision: report.revision,
        action,
        note: "Classic comment QA " + action,
      }),
    );
    visible = read(await anonymous(path + "/comments"));
    assert.equal(
      visible.comments.some((comment) => comment.id === retry.comment.id),
      action === "restore",
    );
    assert.equal(visible.commentCount, initial.commentCount + (action === "restore" ? 2 : 1));
  }
  await p.reload();
  await article.locator(".public-comment p").filter({ hasText: body }).waitFor();
  await article.locator(".classic-like[aria-pressed=true]").waitFor();
  assert.equal(read(await call(p, "/account")).leaves, account.leaves);
  if (output) await p.screenshot({ path: output });
  await article.locator(".classic-like").click();
  await article.locator(".classic-like[aria-pressed=false]").waitFor();
  assert.equal(read(await call(p, path + "/comments")).likeCount, initial.likeCount);
  console.log(
    "PASS live classic likes/unlikes, idempotent retries, public comments, first-comment 5 Leaves/10 XP only, reload, ignore/block filtering and moderator hide/restore.",
  );
}

// Remove only known disposable users' engagement, adjusting shared counters atomically.
function cleanupClassicEngagement({ aws, poems, engagementTable, poemTable, users }) {
  const members = new Set(users.map((user) => user.id));
  for (const poem of poems) {
    let cursor;
    do {
      const page = aws("dynamodb", "query", {
        TableName: engagementTable,
        ConsistentRead: true,
        KeyConditionExpression: "poemId = :id",
        ExpressionAttributeValues: { ":id": { S: poem.engagementId } },
        ...(cursor ? { ExclusiveStartKey: cursor } : {}),
      });
      cursor = page.LastEvaluatedKey;
      for (const row of page.Items) {
        const entry = row.entry.S;
        const own =
          members.has(row.authorId?.S) ||
          [...members].some(
            (id) => entry === "L#" + id || entry === "E#" + id || entry.startsWith("R#" + id + "#"),
          );
        if (!own) continue;
        const actions = [
          {
            Delete: {
              TableName: engagementTable,
              Key: { poemId: row.poemId, entry: row.entry },
              ConditionExpression: "attribute_exists(#e)",
              ExpressionAttributeNames: { "#e": "entry" },
            },
          },
        ];
        const field = entry.startsWith("L#")
          ? "likeCount"
          : entry.startsWith("C#") && !row.hidden?.BOOL
            ? "commentCount"
            : null;
        if (field)
          actions.push({
            Update: {
              TableName: poemTable,
              Key: { id: { S: poem.engagementId } },
              UpdateExpression: "ADD #c :minus",
              ConditionExpression: "#c >= :one AND kind = :kind",
              ExpressionAttributeNames: { "#c": field },
              ExpressionAttributeValues: {
                ":minus": { N: "-1" },
                ":one": { N: "1" },
                ":kind": { S: "classic" },
              },
            },
          });
        aws("dynamodb", "transact-write-items", { TransactItems: actions });
      }
    } while (cursor);
  }
}
module.exports = { classicEngagement, cleanupClassicEngagement };
