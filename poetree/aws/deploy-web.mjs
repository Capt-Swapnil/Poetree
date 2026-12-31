import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const region = process.env.AWS_REGION || "us-east-1";
const stack = process.env.POETREE_WEB_STACK || "poetree-web";
const expectedAccount = process.env.POETREE_AWS_ACCOUNT || "078238935375";
const parameter = "/" + stack + "/private-preview";
const temporary = mkdtempSync(join(tmpdir(), "poetree-web-"));
function aws(service, command, input, missing = false) {
  const path = join(temporary, "input.json");
  writeFileSync(path, JSON.stringify(input), { mode: 0o600 });
  try {
    const result = spawnSync("aws", [service, command, "--cli-input-json", "file://" + path,
      "--region", region, "--no-cli-pager", "--output", "json"], { encoding: "utf8", maxBuffer: 4000000 });
    if (result.status !== 0) {
      if (missing && /ParameterNotFound|Stack with id .* does not exist/.test(result.stderr)) return null;
      if (/No updates are to be performed/.test(result.stderr)) return { unchanged: true };
      throw Error(command + " failed: " + (result.stderr.match(/\([A-Za-z]+\)/)?.[0] || "check AWS permissions"));
    }
    return result.stdout ? JSON.parse(result.stdout) : null;
  } finally { rmSync(path, { force: true }); }
}
function outputs() {
  const current = aws("cloudformation", "describe-stacks", { StackName: stack });
  if (!/^(CREATE_COMPLETE|UPDATE_COMPLETE)$/.test(current.Stacks[0].StackStatus))
    throw Error("Wait for the hosting stack to finish before uploading: " + current.Stacks[0].StackStatus);
  return Object.fromEntries(current.Stacks[0].Outputs.map(row => [row.OutputKey, row.OutputValue]));
}
try {
  if (aws("sts", "get-caller-identity", {}).Account !== expectedAccount) throw Error("The connected AWS account differs from the intended owner.");
  if (process.argv.includes("--publish")) {
    const result = outputs();
    const upload = spawnSync("aws", ["s3", "sync", fileURLToPath(new URL("../dist", import.meta.url)), "s3://" + result.bucket,
      "--region", region, "--cache-control", "public,max-age=300", "--only-show-errors"], { encoding: "utf8" });
    if (upload.status !== 0) throw Error("Static upload failed. Check S3 permissions.");
    const invalidation = aws("cloudfront", "create-invalidation", { DistributionId: result.distributionId,
      InvalidationBatch: { CallerReference: Date.now().toString(), Paths: { Quantity: 1, Items: ["/*"] } } });
    console.log(JSON.stringify({ ...result, invalidationId: invalidation.Invalidation.Id }));
  } else if (process.argv.includes("--outputs")) {
    console.log(JSON.stringify(outputs()));
  } else {
    let credentials = aws("ssm", "get-parameter", { Name: parameter, WithDecryption: true }, true);
    if (!credentials) {
      const value = { username: "preview", password: randomBytes(24).toString("base64url") };
      aws("ssm", "put-parameter", { Name: parameter, Type: "SecureString", Tier: "Standard", Value: JSON.stringify(value),
        Description: "Poetree private website preview credentials; not Poetree account credentials." });
      credentials = { Parameter: { Value: JSON.stringify(value) } };
    }
    const { username, password } = JSON.parse(credentials.Parameter.Value);
    if (!username || !password) throw Error("The private-preview parameter is invalid.");
    const digest = createHash("sha256").update("Basic " + Buffer.from(username + ":" + password).toString("base64")).digest("hex");
    const ref = name => ({ Ref: name });
    const get = (name, attr) => ({ "Fn::GetAtt": [name, attr] });
    const sub = value => ({ "Fn::Sub": value });
    const template = { AWSTemplateFormatVersion: "2010-09-09", Description: "Owner-controlled, password-protected Poetree static preview",
      Parameters: { PreviewAuthDigest: { Type: "String", NoEcho: true, AllowedPattern: "[a-f0-9]{64}" } },
      Resources: {
        Bucket: { Type: "AWS::S3::Bucket", DeletionPolicy: "Retain", UpdateReplacePolicy: "Retain", Properties: {
          BucketName: stack + "-" + expectedAccount + "-" + region,
          OwnershipControls: { Rules: [{ ObjectOwnership: "BucketOwnerEnforced" }] },
          PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
          BucketEncryption: { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] },
          VersioningConfiguration: { Status: "Enabled" },
          LifecycleConfiguration: { Rules: [{ Id: "ExpireOldVersions", Status: "Enabled", NoncurrentVersionExpiration: { NoncurrentDays: 14 } }] },
        } },
        OriginAccess: { Type: "AWS::CloudFront::OriginAccessControl", Properties: { OriginAccessControlConfig: {
          Name: stack, OriginAccessControlOriginType: "s3", SigningBehavior: "always", SigningProtocol: "sigv4" } } },
        PreviewGate: { Type: "AWS::CloudFront::Function", Properties: { Name: stack + "-preview", AutoPublish: true,
          FunctionConfig: { Comment: "Private preview access and static routes", Runtime: "cloudfront-js-2.0" },
          FunctionCode: sub(readFileSync(new URL("preview-function.js", import.meta.url), "utf8").replace("__PREVIEW_AUTH_DIGEST__", "${PreviewAuthDigest}")) } },
        SecurityHeaders: { Type: "AWS::CloudFront::ResponseHeadersPolicy", Properties: { ResponseHeadersPolicyConfig: {
          Name: stack + "-security", SecurityHeadersConfig: {
            ContentTypeOptions: { Override: true }, FrameOptions: { FrameOption: "DENY", Override: true },
            ReferrerPolicy: { ReferrerPolicy: "no-referrer", Override: true },
            StrictTransportSecurity: { AccessControlMaxAgeSec: 31536000, IncludeSubdomains: false, Preload: false, Override: true },
          } } } },
        Distribution: { Type: "AWS::CloudFront::Distribution", Properties: { DistributionConfig: {
          Enabled: true, Comment: "Poetree private preview in the owner's AWS account", HttpVersion: "http2and3", PriceClass: "PriceClass_100",
          DefaultRootObject: "index.html", ViewerCertificate: { CloudFrontDefaultCertificate: true },
          Origins: [{ Id: "site", DomainName: get("Bucket", "RegionalDomainName"), OriginAccessControlId: ref("OriginAccess"), S3OriginConfig: { OriginAccessIdentity: "" } }],
          DefaultCacheBehavior: { TargetOriginId: "site", ViewerProtocolPolicy: "redirect-to-https", AllowedMethods: ["GET", "HEAD", "OPTIONS"], CachedMethods: ["GET", "HEAD"], Compress: true,
            CachePolicyId: "658327ea-f89d-4fab-a63d-7e88639e58f6", ResponseHeadersPolicyId: ref("SecurityHeaders"),
            FunctionAssociations: [{ EventType: "viewer-request", FunctionARN: get("PreviewGate", "FunctionARN") }] },
        } } },
        BucketPolicy: { Type: "AWS::S3::BucketPolicy", Properties: { Bucket: ref("Bucket"), PolicyDocument: { Version: "2012-10-17", Statement: [
          { Effect: "Allow", Principal: { Service: "cloudfront.amazonaws.com" }, Action: "s3:GetObject", Resource: sub("${Bucket.Arn}/*"), Condition: { StringEquals: { "AWS:SourceArn": sub("arn:aws:cloudfront::${AWS::AccountId}:distribution/${Distribution}") } } },
          { Effect: "Deny", Principal: "*", Action: "s3:*", Resource: [get("Bucket", "Arn"), sub("${Bucket.Arn}/*")], Condition: { Bool: { "aws:SecureTransport": "false" } } },
        ] } } },
      }, Outputs: { siteOrigin: { Value: sub("https://${Distribution.DomainName}") }, bucket: { Value: ref("Bucket") },
        distributionId: { Value: ref("Distribution") }, credentialParameter: { Value: parameter } } };
    const existing = aws("cloudformation", "describe-stacks", { StackName: stack }, true);
    try {
      const change = aws("cloudformation", existing ? "update-stack" : "create-stack", { StackName: stack, TemplateBody: JSON.stringify(template),
        Parameters: [{ ParameterKey: "PreviewAuthDigest", ParameterValue: digest }] });
      console.log(change.unchanged ? stack + " is already up to date." : stack + " " + (existing ? "update" : "create") + " started; preview remains password-protected.");
    } catch (error) {
      // AWS does not include request bodies or credentials in this diagnostic.
      throw error;
    }
  }
} finally { rmdirSync(temporary); }
