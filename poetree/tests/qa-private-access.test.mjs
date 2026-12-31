import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const { waitForPrivateAccess } = createRequire(import.meta.url)("../qa/private-access.cjs");
const home = "https://poetree.example/";

function scenario(statuses) {
  let clock = 0;
  const calls = [];
  return {
    calls,
    options: {
      home,
      token: "test-secret",
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      timeoutMs: 20,
      intervalMs: 10,
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return { status: statuses.shift() ?? 401, body: { cancel: async () => {} } };
      },
    },
  };
}

test("a valid token succeeds immediately and redirects are never followed", async () => {
  const run = scenario([200]);
  assert.deepEqual(await waitForPrivateAccess(run.options), { attempts: 1, status: 200 });
  assert.equal(run.calls[0].url, home);
  assert.equal(run.calls[0].options.redirect, "manual");
  assert.equal(run.calls[0].options.headers["OAI-Sites-Authorization"], "Bearer test-secret");
});

test("AWS previews use Basic credentials only for the requested preview origin", async () => {
  const run = scenario([200]);
  await waitForPrivateAccess({ ...run.options, accessMode: "basic" });
  assert.equal(run.calls[0].url, home);
  assert.equal(run.calls[0].options.headers.Authorization, "Basic test-secret");
  assert.equal(run.calls[0].options.headers["OAI-Sites-Authorization"], undefined);
});

test("a transient post-rotation 401 can recover without a new token", async () => {
  const run = scenario([401, 200]);
  assert.equal((await waitForPrivateAccess(run.options)).attempts, 2);
  assert.equal(run.calls.length, 2);
  assert.equal(run.calls[1].options.headers["OAI-Sites-Authorization"], "Bearer test-secret");
});

test("persistent 401 fails within the bounded window without disclosing the token", async () => {
  const run = scenario([401, 401, 401]);
  await assert.rejects(waitForPrivateAccess(run.options), (error) => {
    assert.match(error.message, /bounded retry window/);
    assert.equal(error.message.includes("test-secret"), false);
    return true;
  });
  assert.equal(run.calls.length, 2);
});

test("permission errors and redirects fail immediately", async () => {
  for (const status of [403, 302]) {
    const run = scenario([status, 200]);
    await assert.rejects(waitForPrivateAccess(run.options), new RegExp("HTTP " + status));
    assert.equal(run.calls.length, 1);
  }
});

test("Bearer-prefixed or malformed input never reaches the network", async () => {
  for (const token of ["Bearer test-secret", "", "test\nsecret"]) {
    const run = scenario([200]);
    await assert.rejects(
      waitForPrivateAccess({ ...run.options, token }),
      /without a Bearer prefix/,
    );
    assert.equal(run.calls.length, 0);
  }
});
