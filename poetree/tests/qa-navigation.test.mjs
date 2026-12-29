import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const { appReturn, policyReturn, redactError } = createRequire(import.meta.url)(
  "../qa/navigation.cjs",
);
const home = "https://poetree.example/";

test("private hosting parameters do not prevent a completed app return", () => {
  assert.equal(appReturn(home, home), true);
  assert.equal(appReturn(`${home}?__sites_verifying_access=1`, home), true);
});

test("an unconsumed OAuth code or error is not a completed return", () => {
  assert.equal(appReturn(`${home}?code=test&state=test`, home), false);
  assert.equal(appReturn(`${home}?error=access_denied`, home), false);
});

test("callback matching rejects other origins and paths", () => {
  assert.equal(appReturn("https://poetree.example.evil/", home), false);
  assert.equal(appReturn("https://other.example/", home), false);
  assert.equal(appReturn(`${home}policies.html`, home), false);
});

test("test failure output redacts query parameters", () => {
  const output = redactError(
    'Navigation to "https://poetree.example/?code=private&state=private" failed',
  );
  assert.equal(output.includes("private"), false);
  assert.equal(output.includes("?[redacted]"), true);
});

test("policy navigation accepts the host's clean URL redirect", () => {
  assert.equal(policyReturn(`${home}policies.html`, home), true);
  assert.equal(policyReturn(`${home}policies?__sites_verifying_access=1`, home), true);
  assert.equal(policyReturn(`${home}other`, home), false);
  assert.equal(policyReturn("https://other.example/policies", home), false);
});

test("request diagnostics redact authentication and cookie headers", () => {
  const result = redactError(
    "OAI-Sites-Authorization: Bearer secret\nAuthorization: Bearer access\nCookie: session=private\nSet-Cookie: session=private",
  );
  assert.equal(result.includes("secret"), false);
  assert.equal(result.includes("access"), false);
  assert.equal(result.includes("private"), false);
  assert.equal((result.match(/\[redacted\]/g) || []).length, 4);
});
