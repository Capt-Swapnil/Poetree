import { randomBytes, createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const officialRoomOwner = JSON.parse(readFileSync(new URL("./official-room-owner.json", import.meta.url), "utf8"));
if (!/^[A-Za-z0-9_-]{1,128}$/.test(officialRoomOwner.memberId)) throw new Error("Configure the verified official-room owner account ID.");
const policyCatalog = JSON.parse(readFileSync(new URL("../dist/policies/manifest.json", import.meta.url), "utf8"));
const policySnapshot = readFileSync(new URL("../dist/policies/" + policyCatalog.bundleVersion + ".html", import.meta.url), "utf8").replaceAll("\r\n", "\n");
if (createHash("sha256").update(policySnapshot).digest("hex") !== policyCatalog.contentHash) throw new Error("Policy snapshot hash differs. Create a new immutable policy version.");
const region = process.env.AWS_REGION || "us-east-1";
const stackName = process.env.POETREE_STACK || "poetree-accounts";
const site = new URL(process.env.POETREE_SITE || "https://poetreecaptain.netlify.app");
const browserOrigins = [...new Set([site.origin, "https://d1mcukhvhu108g.cloudfront.net", "https://poetree-reading-room.guidingborage64.chatgpt.site", "http://localhost:4173", "http://127.0.0.1:4173"])];
const callbacks = browserOrigins.map((origin) => origin + "/");
const ref = (name) => ({ Ref: name });
const get = (name, attribute) => ({ "Fn::GetAtt": [name, attribute] });
const sub = (template) => ({ "Fn::Sub": template });
const resource = (Type, Properties, other = {}) => ({ Type, Properties, ...other });
const retained = { DeletionPolicy: "Retain", UpdateReplacePolicy: "Retain" };

function aws(args, acceptMissing = false) {
  const result = spawnSync("aws", [...args, "--region", region, "--no-cli-pager", "--output", "json"],
    { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (acceptMissing && /Stack with id .* does not exist/iu.test(result.stderr || "")) return null;
  if (result.status !== 0) throw new Error(result.stderr || result.error?.message || "AWS CLI failed");
  return JSON.parse(result.stdout || "null");
}

const identity = aws(["sts", "get-caller-identity"]);
const domain = "poetree-" + identity.Account + "-" + region;
const issuer = sub("https://cognito-idp.${AWS::Region}.${AWS::URLSuffix}/${Users}");
const resources = {
  Users: resource("AWS::Cognito::UserPool", {
    UserPoolName: stackName,
    UserPoolTier: "LITE",
    DeletionProtection: "ACTIVE",
    UsernameAttributes: ["email"],
    UsernameConfiguration: { CaseSensitive: false },
    AutoVerifiedAttributes: ["email"],
    EmailConfiguration: { EmailSendingAccount: "COGNITO_DEFAULT", ReplyToEmailAddress: "poetreecaptain@gmail.com" },
    UserAttributeUpdateSettings: { AttributesRequireVerificationBeforeUpdate: ["email"] },
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: false },
    AccountRecoverySetting: { RecoveryMechanisms: [{ Name: "verified_email", Priority: 1 }] },
    VerificationMessageTemplate: {
      DefaultEmailOption: "CONFIRM_WITH_CODE",
      EmailSubject: "Verify your Poetree email",
      EmailMessage: "Your Poetree verification code is {####}.",
    },
    Policies: { PasswordPolicy: { MinimumLength: 12 } },
  }, retained),
  Client: resource("AWS::Cognito::UserPoolClient", {
    UserPoolId: ref("Users"),
    ClientName: "Poetree Web",
    GenerateSecret: false,
    PreventUserExistenceErrors: "ENABLED",
    AllowedOAuthFlowsUserPoolClient: true,
    AllowedOAuthFlows: ["code"],
    AllowedOAuthScopes: ["openid", "email", "aws.cognito.signin.user.admin"],
    SupportedIdentityProviders: ["COGNITO"],
    CallbackURLs: callbacks,
    LogoutURLs: callbacks,
    ExplicitAuthFlows: ["ALLOW_REFRESH_TOKEN_AUTH"],
    EnableTokenRevocation: true,
    IdTokenValidity: 1,
    AccessTokenValidity: 5,
    RefreshTokenValidity: 1,
    TokenValidityUnits: { IdToken: "hours", AccessToken: "minutes", RefreshToken: "days" },
  }),
  LoginDomain: resource("AWS::Cognito::UserPoolDomain", {
    Domain: domain, UserPoolId: ref("Users"), ManagedLoginVersion: 1,
  }),
  Accounts: resource("AWS::DynamoDB::Table", {
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: [{ AttributeName: "id", AttributeType: "S" }],
    KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
    DeletionProtectionEnabled: true,
  }, retained),
  Poems: resource("AWS::DynamoDB::Table", {
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: [
      { AttributeName: "id", AttributeType: "S" },
      { AttributeName: "feed", AttributeType: "S" },
      { AttributeName: "chronology", AttributeType: "S" },
      { AttributeName: "authorId", AttributeType: "S" },
    ],
    KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
    GlobalSecondaryIndexes: [{
      IndexName: "Latest",
      KeySchema: [
        { AttributeName: "feed", KeyType: "HASH" },
        { AttributeName: "chronology", KeyType: "RANGE" },
      ],
      Projection: { ProjectionType: "INCLUDE", NonKeyAttributes: [
        "authorId", "authorName", "title", "language", "createdAt", "excerpt",
      ] },
    }, {
      IndexName: "ByAuthor",
      KeySchema: [
        { AttributeName: "authorId", KeyType: "HASH" },
        { AttributeName: "chronology", KeyType: "RANGE" },
      ],
      Projection: { ProjectionType: "INCLUDE", NonKeyAttributes: ["title", "language"] },
    }],
    DeletionProtectionEnabled: true,
  }, retained),
  Engagement: resource("AWS::DynamoDB::Table", {
    StreamSpecification: { StreamViewType: "NEW_AND_OLD_IMAGES" },
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: [
      { AttributeName: "poemId", AttributeType: "S" },
      { AttributeName: "entry", AttributeType: "S" },
    ],
    KeySchema: [
      { AttributeName: "poemId", KeyType: "HASH" },
      { AttributeName: "entry", KeyType: "RANGE" },
    ],
    DeletionProtectionEnabled: true,
  }, retained),
  LeavesLedger: resource("AWS::DynamoDB::Table", {
    StreamSpecification: { StreamViewType: "NEW_AND_OLD_IMAGES" },
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: [
      { AttributeName: "memberId", AttributeType: "S" },
      { AttributeName: "entry", AttributeType: "S" },
    ],
    KeySchema: [
      { AttributeName: "memberId", KeyType: "HASH" },
      { AttributeName: "entry", KeyType: "RANGE" },
    ],
    DeletionProtectionEnabled: true,
  }, retained),
  Messages: resource("AWS::DynamoDB::Table", {
    TimeToLiveSpecification: { AttributeName: "expires", Enabled: true },
    StreamSpecification: { StreamViewType: "NEW_AND_OLD_IMAGES" },
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: [{ AttributeName: "thread", AttributeType: "S" }, { AttributeName: "entry", AttributeType: "S" }],
    KeySchema: [{ AttributeName: "thread", KeyType: "HASH" }, { AttributeName: "entry", KeyType: "RANGE" }],
    DeletionProtectionEnabled: true,
  }, retained),
  ChatImages: resource("AWS::S3::Bucket", {
    PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true },
    BucketEncryption: { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] },
  }, retained),
  Notifications: resource("AWS::DynamoDB::Table", {
    BillingMode:"PAY_PER_REQUEST",
    AttributeDefinitions:[{AttributeName:"recipient",AttributeType:"S"},{AttributeName:"entry",AttributeType:"S"}],
    KeySchema:[{AttributeName:"recipient",KeyType:"HASH"},{AttributeName:"entry",KeyType:"RANGE"}],
    DeletionProtectionEnabled:true,
  }, retained),
  Logs: resource("AWS::Logs::LogGroup", {
    LogGroupName: "/aws/lambda/" + stackName, RetentionInDays: 7,
  }),
  Role: resource("AWS::IAM::Role", {
    AssumeRolePolicyDocument: { Version: "2012-10-17", Statement: [{
      Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole",
    }] },
    Policies: [{ PolicyName: "AccountStorageAndLogs", PolicyDocument: { Version: "2012-10-17", Statement: [
      { Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:BatchGetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"], Resource: get("Accounts", "Arn") },
      { Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:UpdateItem", "dynamodb:BatchGetItem", "dynamodb:ConditionCheckItem"], Resource: get("Poems", "Arn") },
      { Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"], Resource: get("Engagement", "Arn") },
      { Effect: "Allow", Action: "dynamodb:Query", Resource: [sub("${Poems.Arn}/index/Latest"), sub("${Poems.Arn}/index/ByAuthor")] },
      { Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:DeleteItem"], Resource: get("LeavesLedger", "Arn") },
      { Effect:"Allow", Action:["dynamodb:GetItem","dynamodb:PutItem","dynamodb:Query","dynamodb:UpdateItem","dynamodb:DeleteItem"], Resource:get("Notifications","Arn") },
      { Effect: "Allow", Action: "dynamodb:Scan", Resource: [get("Poems", "Arn"), get("Engagement", "Arn"), get("Messages", "Arn"), get("LeavesLedger", "Arn"), get("Notifications", "Arn")] },
      { Effect: "Allow", Action: ["cognito-idp:AdminDisableUser", "cognito-idp:AdminDeleteUser", "cognito-idp:AdminUserGlobalSignOut"], Resource: get("Users", "Arn") },
      { Effect:"Allow", Action:["dynamodb:DescribeStream","dynamodb:GetRecords","dynamodb:GetShardIterator"], Resource:[get("Messages","StreamArn"),get("Engagement","StreamArn"),get("LeavesLedger","StreamArn")] },
      { Effect:"Allow", Action:"dynamodb:ListStreams", Resource:"*" },
      { Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:ConditionCheckItem"], Resource: get("Messages", "Arn") },
      { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource: sub("${ChatImages.Arn}/chat/*") },
      { Effect: "Allow", Action: "dynamodb:ConditionCheckItem", Resource: get("LeavesLedger", "Arn") },
      { Effect: "Allow", Action: ["logs:CreateLogStream", "logs:PutLogEvents"], Resource: get("Logs", "Arn") },
    ] } }],
  }),
  Function: resource("AWS::Lambda::Function", {
    FunctionName: stackName,
    Role: get("Role", "Arn"),
    Runtime: "python3.13",
    MemorySize: 384,
    Layers: [ref("ImageDecoder")],
    Handler: "index.handler",
    Timeout: 60,
    Environment: { Variables: { USER_POOL_ID: ref("Users"), ACCOUNT_TABLE: ref("Accounts"), POEM_TABLE: ref("Poems"), ENGAGEMENT_TABLE: ref("Engagement"), LEAVES_LEDGER: ref("LeavesLedger"), CHAT_TABLE: ref("Messages"), CHAT_BUCKET: ref("ChatImages"), NOTIFICATIONS_TABLE:ref("Notifications"), ORIGIN_KEY: ref("OriginKey"), OFFICIAL_ROOM_OWNER_ID: officialRoomOwner.memberId } },
    Code: { ZipFile: "import zlib, base64\nexec(compile(zlib.decompress(base64.b64decode('" +
      deflateSync(Buffer.from(["poems.py", "engagement.py", "wallet.py", "social.py", "groups.py", "unread.py", "room-moderation.py", "chat.py", "competitions.py", "progression.py", "notifications.py", "premium.py", "moderation.py", "search.py", "settings.py", "deletion.py", "images.py", "safety.py", "policies.py", "profiles.py", "usernames.py", "account.py"].map(path =>
        readFileSync(new URL(path, import.meta.url), "utf8").replace("json.loads('__POLICY_CATALOG_JSON__')", "json.loads(" + JSON.stringify(JSON.stringify(policyCatalog)) + ")")).join("\n"))).toString("base64") +
      "')), 'poetree.py', 'exec'))\n" },
  }),
  Api: resource("AWS::ApiGatewayV2::Api", {
    Name: stackName,
    ProtocolType: "HTTP",
    CorsConfiguration: {
      AllowOrigins: browserOrigins,
      AllowMethods: ["GET", "PUT", "POST", "DELETE", "OPTIONS"],
      AllowHeaders: ["authorization", "content-type"],
      MaxAge: 300,
    },
  }),
  Stage: resource("AWS::ApiGatewayV2::Stage", {
    ApiId: ref("Api"), StageName: "$default", AutoDeploy: true,
    DefaultRouteSettings: { ThrottlingBurstLimit: 15, ThrottlingRateLimit: 10 },
  }),
  Auth: resource("AWS::ApiGatewayV2::Authorizer", {
    ApiId: ref("Api"), AuthorizerType: "JWT", Name: "PoetreeVerifiedAccount",
    IdentitySource: ["$request.header.Authorization"],
    JwtConfiguration: { Issuer: issuer, Audience: [ref("Client")] },
  }),
  Integration: resource("AWS::ApiGatewayV2::Integration", {
    ApiId: ref("Api"), IntegrationType: "AWS_PROXY",
    IntegrationUri: get("Function", "Arn"), PayloadFormatVersion: "2.0",
  }),
  Invoke: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/account*"),
  }),
  InvokePoems: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/poems*"),
  }),
  InvokeProfiles: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/GET/profiles/*"),
  }),
  InvokeUsernames: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/GET/usernames/*"),
  }),
  InvokeRelationships: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/relationships/*"),
  }),
  InvokeChat: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/chat*"),
  }),
  InvokeGroups: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/groups*"),
  }),
  InvokeRooms: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/rooms*"),
  }),
  InvokeReports: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/POST/reports"),
  }),
  InvokeSearch: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/GET/search"),
  }),
  InvokeModeration: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/admin/reports*"),
  }),
  InvokeAccountModeration: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/admin/accounts/*"),
  }),
  InvokeCompetitions: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/competitions*"),
  }),
  InvokeLeaderboard: resource("AWS::Lambda::Permission", {
    FunctionName: ref("Function"), Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com",
    SourceArn: sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/GET/leaderboard"),
  }),
  InvokeNotifications: resource("AWS::Lambda::Permission",{
    FunctionName:ref("Function"),Action:"lambda:InvokeFunction",Principal:"apigateway.amazonaws.com",
    SourceArn:sub("arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/notifications*"),
  }),
  Cache: resource("AWS::CloudFront::CachePolicy", {
    CachePolicyConfig: {
      Name: stackName + "-no-cache", DefaultTTL: 0, MaxTTL: 1, MinTTL: 0,
      ParametersInCacheKeyAndForwardedToOrigin: {
        CookiesConfig: { CookieBehavior: "none" },
        HeadersConfig: { HeaderBehavior: "whitelist", Headers: ["Authorization"] },
        QueryStringsConfig: { QueryStringBehavior: "none" },
        EnableAcceptEncodingGzip: false,
      },
    },
  }),
  OriginRequest: resource("AWS::CloudFront::OriginRequestPolicy", {
    OriginRequestPolicyConfig: {
      Name: stackName + "-account-location",
      CookiesConfig: { CookieBehavior: "none" },
      QueryStringsConfig: { QueryStringBehavior: "whitelist", QueryStrings: ["cursor", "status", "roomCursor", "kind", "q", "language", "theme"] },
      HeadersConfig: { HeaderBehavior: "whitelist",
        Headers: ["CloudFront-Viewer-Country", "Origin", "Access-Control-Request-Method", "Access-Control-Request-Headers"] },
    },
  }),
  Edge: resource("AWS::CloudFront::Distribution", {
    DistributionConfig: {
      Enabled: true,
      Comment: "Poetree country verification",
      Origins: [{
        Id: "accounts", DomainName: sub("${Api}.execute-api.${AWS::Region}.${AWS::URLSuffix}"),
        CustomOriginConfig: { OriginProtocolPolicy: "https-only", OriginSSLProtocols: ["TLSv1.2"] },
        OriginCustomHeaders: [{ HeaderName: "X-Poetree-Origin", HeaderValue: ref("OriginKey") }],
      }],
      DefaultCacheBehavior: {
        TargetOriginId: "accounts", ViewerProtocolPolicy: "https-only",
        AllowedMethods: ["GET", "HEAD", "OPTIONS", "PUT", "PATCH", "POST", "DELETE"],
        CachedMethods: ["GET", "HEAD"], CachePolicyId: ref("Cache"),
        OriginRequestPolicyId: ref("OriginRequest"),
      },
    },
  }),
};
for (const [name, path] of Object.entries({
  ClaimUsername: "PUT /account/username", ReadAccount: "GET /account", VerifyCountry: "POST /account/country", SaveProfile: "PUT /account/profile",
  ReadPolicyAcceptance: "GET /account/policies", AcceptPolicies: "POST /account/policies",
  ReadSettings: "GET /account/settings", SaveSettings: "PUT /account/settings", RevokeSessions: "POST /account/security/revoke",
  ReviewAccount: "GET /admin/accounts/{id}", RestrictAccount: "POST /admin/accounts/{id}",
  DeleteAccount: "POST /account/delete", DeletionStatus: "GET /account/deletion",
  PublishPoem: "POST /poems", DeletePoem: "DELETE /poems/{id}",
  EditPoemThemes: "PUT /poems/{id}/themes",
  GetLike: "GET /poems/{id}/like", SetLike: "PUT /poems/{id}/like", AddComment: "POST /poems/{id}/comments",
  ReadWallet: "GET /account/wallet", SendGift: "POST /account/wallet/gifts",
  ReadRelationship: "GET /relationships/{id}", WriteRelationship: "PUT /relationships/{id}",
  ChatModeration: "GET /chat/{thread}/moderation", ModerateChat: "PUT /chat/{thread}/moderation", ChatUnread: "GET /chat/unread", MarkChatRead: "PUT /chat/{thread}/read", ChatIndex: "GET /chat", ReadChat: "GET /chat/{thread}", SendChat: "POST /chat/{thread}",
  ReadMembership: "GET /account/membership", CreateRoom: "POST /rooms",
  ReportContent: "POST /reports", ModerationQueue: "GET /admin/reports",
  ModerationReport: "GET /admin/reports/{id}", ModerateReport: "POST /admin/reports/{id}",
  ModerationImage: "GET /admin/reports/{id}/image",
  ReadRoom: "GET /rooms/{id}", UpdateRoom: "PUT /rooms/{id}",
  CreateGroup: "POST /groups", ReadGroup: "GET /groups/{id}", UpdateGroup: "PUT /groups/{id}",
  HostCompetition: "POST /competitions", EnterCompetition: "POST /competitions/{id}/entries",
  ReadNotifications:"GET /notifications", MarkNotificationRead:"POST /notifications/read",
  AwardCompetition: "POST /competitions/{id}/awards", CancelCompetition: "POST /competitions/{id}/cancel",
  UploadChatImage: "POST /chat/{thread}/images", ReadChatImage: "GET /chat/{thread}/images/{id}",
  UnlockStyle: "POST /account/wallet/unlocks", ApplyStyle: "PUT /account/wallet/style",
})) {
  resources[name] = resource("AWS::ApiGatewayV2::Route", {
    ApiId: ref("Api"), RouteKey: path, Target: sub("integrations/${Integration}"),
    AuthorizationType: "JWT", AuthorizerId: ref("Auth"),
  });
}
for (const [name, path] of Object.entries({
  LatestPoems: "GET /poems", ReadPoem: "GET /poems/{id}", PublicProfile: "GET /profiles/{id}", UsernameProfile: "GET /usernames/{username}",
  PublicComments: "GET /poems/{id}/comments",
  ListCompetitions: "GET /competitions", ReadCompetition: "GET /competitions/{id}",
  CompetitionEntries: "GET /competitions/{id}/entries",
  ReadLeaderboard: "GET /leaderboard",
  SearchPublic: "GET /search",
})) {
  resources[name] = resource("AWS::ApiGatewayV2::Route", {
    ApiId: ref("Api"), RouteKey: path, Target: sub("integrations/${Integration}"),
    AuthorizationType: "NONE",
  });
}
for(const table of ["Messages","Engagement","LeavesLedger"]){
  resources[table+"Notifications"] = resource("AWS::Lambda::EventSourceMapping",{
    FunctionName:ref("Function"),EventSourceArn:get(table,"StreamArn"),
    StartingPosition:"LATEST",BatchSize:25,BisectBatchOnFunctionError:true,
  });
}
const template = {
  AWSTemplateFormatVersion: "2010-09-09",
  Description: "Poetree account and country verification API",
  Parameters: { OriginKey: { Type: "String", NoEcho: true, MinLength: 48 } },
  Resources: resources,
  Outputs: {
    clientId: { Value: ref("Client") },
    userPoolId: { Value: ref("Users") },
    loginOrigin: { Value: "https://" + domain + ".auth." + region + ".amazoncognito.com" },
    accountOrigin: { Value: sub("https://${Edge.DomainName}") },
    apiOrigin: { Value: get("Api", "ApiEndpoint") },
  },
};

const existing = aws(["cloudformation", "describe-stacks", "--stack-name", stackName], true);
if (process.argv.includes("--outputs")) {
  const output = Object.fromEntries(existing.Stacks[0].Outputs.map(({OutputKey, OutputValue}) => [OutputKey, OutputValue]));
  writeFileSync(new URL("../dist/src/aws-config.js", import.meta.url), "export default " +
    JSON.stringify({clientId: output.clientId, loginOrigin: output.loginOrigin, accountOrigin: output.accountOrigin}, null, 2) + ";\n");
  console.log(JSON.stringify(output));
} else {
  const temp = mkdtempSync(join(tmpdir(), "poetree-deploy-"));
  const input = join(temp, "stack.json");
  const templateFile = join(temp, "template.json");
  try {
    const bucket = process.env.POETREE_TEMPLATE_BUCKET || (existing && aws([
      "cloudformation", "describe-stack-resource", "--stack-name", stackName,
      "--logical-resource-id", "ChatImages",
    ]).StackResourceDetail.PhysicalResourceId);
    if (!bucket) throw Error("Set POETREE_TEMPLATE_BUCKET to an existing private S3 bucket.");
    const layerFile = join(temp, "images.zip");
    const build = spawnSync("python", [fileURLToPath(new URL("build-image-layer.py", import.meta.url)), layerFile], { encoding: "utf8" });
    if (build.status !== 0) throw Error(build.stderr || build.stdout || "Image layer build failed.");
    const layerKey = "infrastructure/layers/images-" + createHash("sha256").update(readFileSync(layerFile)).digest("hex") + ".zip";
    aws(["s3api", "put-object", "--bucket", bucket, "--key", layerKey, "--body", layerFile, "--server-side-encryption", "AES256"]);
    resources.ImageDecoder = resource("AWS::Lambda::LayerVersion", { CompatibleRuntimes: ["python3.13"], CompatibleArchitectures: ["x86_64"],
      Description: "Pillow 13.0.0 full JPEG validation", Content: { S3Bucket: bucket, S3Key: layerKey } });
    rmSync(layerFile);
    const body = JSON.stringify(template);
    let location = { TemplateBody: body };
    if (Buffer.byteLength(body) > 51200) {
      const bucket = process.env.POETREE_TEMPLATE_BUCKET || (existing && aws([
        "cloudformation", "describe-stack-resource", "--stack-name", stackName,
        "--logical-resource-id", "ChatImages",
      ]).StackResourceDetail.PhysicalResourceId);
      if (!bucket) throw Error("Set POETREE_TEMPLATE_BUCKET to an existing private S3 bucket for this initial deployment.");
      const object = "infrastructure/templates/" + createHash("sha256").update(body).digest("hex") + ".json";
      writeFileSync(templateFile, body);
      aws(["s3api", "put-object", "--bucket", bucket, "--key", object, "--body", templateFile,
        "--server-side-encryption", "AES256", "--content-type", "application/json"]);
      location = { TemplateURL: "https://" + bucket + ".s3." + region + ".amazonaws.com/" + object };
    }
    writeFileSync(input, JSON.stringify({
      StackName: stackName, ...location, Capabilities: ["CAPABILITY_IAM"],
      Parameters: [existing ? { ParameterKey: "OriginKey", UsePreviousValue: true } :
        { ParameterKey: "OriginKey", ParameterValue: randomBytes(32).toString("hex") }],
    }), {mode: 0o600});
    const action = existing ? "update-stack" : "create-stack";
    try {
      aws(["cloudformation", action, "--cli-input-json", "file://" + input]);
      console.log(stackName + " " + action + " accepted in " + region);
    } catch (error) {
      if (!error.message.includes("No updates are to be performed")) throw error;
      console.log(stackName + " is already up to date");
    }
  } finally {
    rmSync(input, {force: true});
    rmSync(templateFile, {force: true});
    rmdirSync(temp);
  }
}
