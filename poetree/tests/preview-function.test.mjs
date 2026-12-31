import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { createRequire } from "node:module";
const authorization = "Basic " + Buffer.from("preview:test-only-password").toString("base64");
const digest = createHash("sha256").update(authorization).digest("hex");
const context = createContext({ require: createRequire(import.meta.url) });
runInContext(
  readFileSync(new URL("../aws/preview-function.js", import.meta.url), "utf8").replace(
    "__PREVIEW_AUTH_DIGEST__",
    digest,
  ),
  context,
);
function invoke(uri, value) {
  return context.handler({ request: { uri, headers: value ? { authorization: { value } } : {} } });
}
test("the private preview denies anonymous and incorrect credentials before cached assets", () => {
  for (const uri of ["/", "/src/app.js", "/policies.html", "/assets/lora.woff2"])
    for (const value of [undefined, "Basic incorrect"])
      assert.equal(invoke(uri, value).statusCode, 401);
});
test("authorized requests strip preview credentials before the origin and preserve policy snapshots", () => {
  for (const [input, output] of [
    ["/", "/index.html"],
    ["/policies", "/policies.html"],
    ["/policies/preview-2026-12-29-v1.html", "/policies/preview-2026-12-29-v1.html"],
    ["/src/app.js", "/src/app.js"],
  ]) {
    const result = invoke(input, authorization);
    assert.equal(result.uri, output);
    assert.equal(result.headers.authorization, undefined);
  }
});
