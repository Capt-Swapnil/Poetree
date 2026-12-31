import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import preview, { config } from "../netlify/edge-functions/private-preview.js";

test("Netlify gate denies missing configuration, anonymous requests and wrong credentials", async () => {
  const previous = globalThis.Netlify;
  let configured;
  globalThis.Netlify = { env: { get: () => configured } };
  let served = false;
  const context = {
    next: async () => {
      served = true;
      return new Response("private");
    },
  };
  try {
    assert.equal((await preview(new Request("https://example.netlify.app/"), context)).status, 503);
    configured = createHash("sha256").update("Basic expected-test-value").digest("hex");
    for (const path of [
      "/",
      "/src/app.js",
      "/assets/tree.svg",
      "/policies.html",
      "/policies/preview-2026-12-29-v3.html",
    ]) {
      assert.equal(
        (await preview(new Request("https://example.netlify.app" + path), context)).status,
        401,
      );
      assert.equal(
        (
          await preview(
            new Request("https://example.netlify.app" + path, {
              headers: { authorization: "Basic wrong" },
            }),
            context,
          )
        ).status,
        401,
      );
    }
    assert.equal(served, false);
  } finally {
    globalThis.Netlify = previous;
  }
});
test("Netlify gate strips credentials, disables caching and fails closed on runtime errors", async () => {
  const previous = globalThis.Netlify;
  const value = "Basic expected-test-value";
  globalThis.Netlify = { env: { get: () => createHash("sha256").update(value).digest("hex") } };
  const request = () =>
    new Request("https://example.netlify.app/?code=callback", {
      headers: { authorization: value },
    });
  try {
    const result = await preview(request(), {
      next: async (req) => {
        assert.equal(req.headers.get("authorization"), null);
        assert.equal(new URL(req.url).searchParams.get("code"), "callback");
        return new Response("private", { headers: { "cache-control": "public,max-age=500" } });
      },
    });
    assert.equal(await result.text(), "private");
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    assert.equal(result.headers.get("netlify-cdn-cache-control"), "no-store");
    assert.equal(config.path, "/*");
    assert.equal(config.onError, "fail");
    assert.equal(config.cache, undefined);
    await assert.rejects(
      preview(request(), {
        next: async () => {
          throw Error("runtime unavailable");
        },
      }),
    );
  } finally {
    globalThis.Netlify = previous;
  }
});
