import test from "node:test";
import assert from "node:assert/strict";
import { validUsername, usernameFromPath, profileReturnPath } from "../dist/src/username-routes.js";
test("clean profile paths normalize case and reject reserved/static/private routes", () => {
  assert.equal(usernameFromPath("/Captain_Swapnil"), "captain_swapnil");
  assert.equal(usernameFromPath("/mira_words/"), "mira_words");
  for (const value of [
    "/assets",
    "/policies",
    "/admin",
    "/src",
    "/ab",
    "/_mira",
    "/mira_",
    "/mira/other",
    "/mira%2fother",
    "/mira.html",
  ])
    assert.equal(usernameFromPath(value), null);
  assert.equal(validUsername("a".repeat(24)), true);
  assert.equal(validUsername("a".repeat(25)), false);
});
test("login return targets allow only internal profile paths or legacy profile fragments", () => {
  assert.equal(profileReturnPath("/mira_words"), "/mira_words");
  assert.equal(profileReturnPath("/", "#poet-uuid"), "/#poet-uuid");
  for (const path of [
    "//evil.example",
    "https://evil.example",
    "/account",
    "/mira_words?code=secret",
    "/mira/child",
  ])
    assert.equal(profileReturnPath(path), "/");
});
