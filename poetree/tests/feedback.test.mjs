import test from "node:test";
import assert from "node:assert/strict";
import { buildFeedbackDraft } from "../dist/src/feedback.js";
test("feedback targets the support inbox and safely encodes multilingual text", () => {
  for (const kind of ["Bug report", "Suggestion"]) {
    const draft = buildFeedbackDraft(
      { kind, title: "कविता & layout?", details: "Line one\nWords + symbols & = #" },
      "https://poetree.example/",
    );
    const url = new URL(draft.url);
    assert.equal(url.pathname, "poetreecaptain@gmail.com");
    assert.equal(
      url.searchParams.get("subject"),
      "Poetree " + kind.toLowerCase() + ": कविता & layout?",
    );
    assert.equal(url.searchParams.get("body"), draft.body);
    assert.ok(draft.body.includes("Words + symbols & = #"));
  }
});
test("feedback page context excludes credentials, OAuth queries and private hashes", () => {
  const draft = buildFeedbackDraft(
    { kind: "Bug report", title: "Login", details: "It failed" },
    "https://name:secret@poetree.example/path?code=private&state=secret#private-thread",
  );
  assert.equal(draft.body, "It failed\n\nPage: https://poetree.example/path");
  for (const secret of ["name", "secret", "private", "code="])
    assert.ok(!draft.text.includes(secret));
});
test("feedback validates limits and keeps header-like text inside encoded fields", () => {
  const fields = { kind: "Bug report", title: "A\r\nB", details: "Useful detail" };
  assert.equal(
    buildFeedbackDraft(fields, "https://poetree.example").subject,
    "Poetree bug report: A B",
  );
  for (const change of [
    { kind: "Other" },
    { title: " " },
    { details: " " },
    { title: "x".repeat(121) },
    { details: "x".repeat(1501) },
  ])
    assert.throws(() => buildFeedbackDraft({ ...fields, ...change }, "https://poetree.example"));
});
