// Trusted operator utility. Never expose this command through a browser endpoint.
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [member, until] = process.argv.slice(2);
if (!/^[A-Za-z0-9_-]{1,128}$/.test(member || "") || !until) {
  throw Error("Usage: node aws/set-premium.mjs <Cognito-sub> <ISO-expiry|revoke>");
}
const expiry = until === "revoke" ? 0 : Math.floor(Date.parse(until) / 1000);
if (until !== "revoke" && (!Number.isSafeInteger(expiry) || expiry <= Date.now() / 1000)) {
  throw Error("Choose a future ISO date with an explicit timezone.");
}
if (until !== "revoke" && !/(Z|[+-]\d{2}:\d{2})$/.test(until)) throw Error("Include a timezone in the expiry.");
const region = process.env.AWS_REGION || "us-east-1";
const stack = process.env.POETREE_STACK || "poetree-accounts";
const dir = mkdtempSync(join(tmpdir(), "poetree-premium-"));
function aws(service, operation, input) {
  const file = join(dir, "request.json");
  writeFileSync(file, JSON.stringify(input));
  const result = spawnSync("aws", [service, operation, "--region", region, "--no-cli-pager", "--output", "json", "--cli-input-json", "file://" + file], { encoding: "utf8" });
  if (result.status !== 0) throw Error(result.stderr || "AWS command failed");
  return JSON.parse(result.stdout || "null");
}
try {
  const resource = (name) => aws("cloudformation", "describe-stack-resource", { StackName: stack, LogicalResourceId: name }).StackResourceDetail.PhysicalResourceId;
  const accounts = resource("Accounts"), ledger = resource("LeavesLedger");
  const profile = aws("dynamodb", "get-item", { TableName: accounts, Key: { id: { S: member } }, ConsistentRead: true }).Item;
  if (!profile?.verifiedAt) throw Error("The member must have a verified Poetree profile.");
  const operator = aws("sts", "get-caller-identity", {}).Arn;
  const now = new Date().toISOString();
  const values = { ":until": { N: String(expiry) } };
  if (profile.premiumUntil) values[":old"] = profile.premiumUntil;
  aws("dynamodb", "transact-write-items", { TransactItems: [
    { Update: { TableName: accounts, Key: { id: { S: member } },
      UpdateExpression: "SET premiumUntil = :until", ConditionExpression: "attribute_exists(verifiedAt) AND " + (profile.premiumUntil ? "premiumUntil = :old" : "attribute_not_exists(premiumUntil)"), ExpressionAttributeValues: values } },
    { Put: { TableName: ledger, Item: { memberId: { S: member }, entry: { S: "PREMIUM#" + now + "#" + randomUUID() },
      kind: { S: "membership" }, createdAt: { S: now }, operator: { S: operator }, premiumUntil: { N: String(expiry) } } } },
  ] });
  console.log(until === "revoke" ? "Premium revoked." : "Premium granted until " + new Date(expiry * 1000).toISOString());
} finally { rmSync(dir, { recursive: true, force: true }); }
