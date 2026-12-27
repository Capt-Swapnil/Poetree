// Run only as a trusted AWS operator. The website cannot assign moderator access.
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [member, command] = process.argv.slice(2);
if (!/^[A-Za-z0-9_-]{1,128}$/.test(member || "") || !["grant", "revoke"].includes(command)) {
  throw Error("Usage: node aws/set-moderator.mjs <Cognito-sub> <grant|revoke>");
}
const region = process.env.AWS_REGION || "us-east-1", stack = process.env.POETREE_STACK || "poetree-accounts";
const dir = mkdtempSync(join(tmpdir(), "poetree-moderator-"));
function aws(service, operation, input) {
  const file = join(dir, "request.json");
  writeFileSync(file, JSON.stringify(input));
  const result = spawnSync("aws", [service, operation, "--region", region, "--no-cli-pager", "--output", "json", "--cli-input-json", "file://" + file], { encoding: "utf8" });
  if (result.status !== 0) throw Error(result.stderr || "AWS command failed");
  return JSON.parse(result.stdout || "null");
}
try {
  const resource = name => aws("cloudformation", "describe-stack-resource", { StackName: stack, LogicalResourceId: name }).StackResourceDetail.PhysicalResourceId;
  const accounts = resource("Accounts"), ledger = resource("LeavesLedger");
  const profile = aws("dynamodb", "get-item", { TableName: accounts, Key: { id: { S: member } }, ConsistentRead: true }).Item;
  if (!profile?.verifiedAt) throw Error("The member must have a verified Poetree profile.");
  const operator = aws("sts", "get-caller-identity", {}).Arn;
  const now = new Date().toISOString(), enabled = command === "grant";
  const values = { ":enabled": { BOOL: enabled } };
  if (profile.moderator) values[":old"] = profile.moderator;
  aws("dynamodb", "transact-write-items", { TransactItems: [
    { Update: { TableName: accounts, Key: { id: { S: member } }, UpdateExpression: "SET moderator = :enabled",
      ConditionExpression: "attribute_exists(verifiedAt) AND " + (profile.moderator ? "moderator = :old" : "attribute_not_exists(moderator)"), ExpressionAttributeValues: values } },
    { Put: { TableName: ledger, Item: { memberId: { S: member }, entry: { S: "MODERATOR#" + now + "#" + randomUUID() },
      kind: { S: "moderator-access" }, createdAt: { S: now }, operator: { S: operator }, enabled: { BOOL: enabled } } } },
  ] });
  console.log("Moderator access " + (enabled ? "granted." : "revoked."));
} finally { rmSync(dir, { recursive: true, force: true }); }
