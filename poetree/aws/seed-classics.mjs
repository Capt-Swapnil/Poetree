// Operator-only, idempotent catalog setup. Never overwrites content or counters.
import { classicPoems } from "../dist/src/classics-data.js";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "poetree-classics-"));
function aws(service, command, input) {
  const file = join(dir, "request.json");
  writeFileSync(file, JSON.stringify(input));
  const result = spawnSync("aws", [service, command, "--region", process.env.AWS_REGION || "us-east-1", "--cli-input-json", "file://" + file, "--output", "json", "--no-cli-pager"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(command + " failed: " + (result.stderr.match(/\([A-Za-z]+\)/)?.[0] || "AWS error"));
  return result.stdout ? JSON.parse(result.stdout) : {};
}
function typed(item) {
  return Object.fromEntries(Object.entries(item).map(([key, value]) => [key, typeof value === "number" ? { N: String(value) } : { S: value }]));
}
try {
  const resource = (name) => aws("cloudformation", "describe-stack-resource", { StackName: process.env.POETREE_STACK || "poetree-accounts", LogicalResourceId: name }).StackResourceDetail.PhysicalResourceId;
  const poems = resource("Poems"), messages = resource("Messages");
  for (const poem of classicPoems) {
    const key = typed({ id: poem.engagementId });
    const previous = aws("dynamodb", "get-item", { TableName: poems, Key: key, ConsistentRead: true }).Item;
    if (previous) {
      if (previous.kind?.S !== "classic" || previous.classicId?.S !== poem.id || previous.authorId?.S !== "poetree-classics") throw new Error("Catalog ID conflict; no data overwritten.");
      console.log("Already registered: " + poem.id);
      continue;
    }
    const body = poem.stanzas.join("\n\n");
    const item = { id: poem.engagementId, kind: "classic", classicId: poem.id, authorId: "poetree-classics", authorName: poem.author, title: poem.title, language: poem.language, body, excerpt: body, createdAt: "2026-12-31T00:00:00.000Z", likeCount: 0, commentCount: 0 };
    // No feed/chronology keys: curated readings stay out of member feeds and author indexes.
    aws("dynamodb", "transact-write-items", { TransactItems: [
      { Put: { TableName: messages, Item: typed({ thread: "POEMIDS", entry: poem.engagementId, kind: "classic" }), ConditionExpression: "attribute_not_exists(#e)", ExpressionAttributeNames: { "#e": "entry" } } },
      { Put: { TableName: poems, Item: typed(item), ConditionExpression: "attribute_not_exists(id)" } },
    ] });
    console.log("Registered: " + poem.id);
  }
} finally {
  rmSync(join(dir, "request.json"), { force: true });
  rmdirSync(dir);
}
