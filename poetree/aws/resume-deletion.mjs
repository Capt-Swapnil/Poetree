// Trusted operator recovery for a deletion whose stream retry window has expired.
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const member = process.argv[2];
if (!/^[A-Za-z0-9_-]{1,128}$/.test(member || "")) throw Error("Usage: node aws/resume-deletion.mjs <Cognito-sub>");
const region = process.env.AWS_REGION || "us-east-1", stack = process.env.POETREE_STACK || "poetree-accounts";
const dir = mkdtempSync(join(tmpdir(), "poetree-deletion-"));
function aws(service, operation, payload) {
  const file = join(dir, "request.json"); writeFileSync(file, JSON.stringify(payload));
  const result = spawnSync("aws", [service, operation, "--region", region, "--no-cli-pager", "--output", "json", "--cli-input-json", "file://" + file], { encoding: "utf8" });
  if (result.status !== 0) throw Error(result.stderr || "AWS operation failed");
  return JSON.parse(result.stdout || "null");
}
try {
  const resource = id => aws("cloudformation", "describe-stack-resource", { StackName: stack, LogicalResourceId: id }).StackResourceDetail.PhysicalResourceId;
  const accounts = resource("Accounts"), messages = resource("Messages");
  const profile = aws("dynamodb", "get-item", { TableName: accounts, Key: { id: { S: member } }, ConsistentRead: true }).Item;
  if (!profile?.deleting?.BOOL) throw Error("This account has no pending deletion.");
  const oldJob = aws("dynamodb", "get-item", { TableName: messages, Key: { thread: { S: "DELETEJOBS" }, entry: profile.deletionJob }, ConsistentRead: true }).Item;
  if (!oldJob || oldJob.processed?.BOOL) throw Error("The current deletion checkpoint is unavailable or already processed.");
  const entry = member + "#resume#" + randomUUID();
  const job = { ...oldJob, entry: { S: entry }, processed: { BOOL: false } };
  aws("dynamodb", "transact-write-items", { TransactItems: [
    { Put: { TableName: messages, Item: job, ConditionExpression: "attribute_not_exists(#e)", ExpressionAttributeNames: { "#e": "entry" } } },
    { Update: { TableName: messages, Key: { thread: { S: "DELETEJOBS" }, entry: profile.deletionJob },
      UpdateExpression: "SET #processed = :yes REMOVE username", ConditionExpression: "#processed = :no",
      ExpressionAttributeNames: { "#processed": "processed" }, ExpressionAttributeValues: { ":yes": { BOOL: true }, ":no": { BOOL: false } } } },
    { Update: { TableName: accounts, Key: { id: { S: member } }, UpdateExpression: "SET deletionJob = :next",
      ConditionExpression: "deleting = :yes AND deletionJob = :current", ExpressionAttributeValues: { ":yes": { BOOL: true }, ":next": { S: entry }, ":current": profile.deletionJob } } },
  ] });
  console.log("Account deletion resumed from its current checkpoint.");
} finally { rmSync(dir, { recursive: true, force: true }); }
