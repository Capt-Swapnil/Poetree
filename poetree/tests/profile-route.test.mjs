import test from "node:test";
import assert from "node:assert/strict";
import { profileIdFromHash } from "../dist/src/profile-page.js";
test("shareable profile routes accept stable account IDs and reject malformed paths", () => {
  assert.equal(
    profileIdFromHash("#poet-11111111-1111-4111-8111-111111111111"),
    "11111111-1111-4111-8111-111111111111",
  );
  for (const value of [
    "#poet-",
    "#poet-../account",
    "#poet-<script>",
    "#poet-" + "a".repeat(129),
    "#classic-keats-bright-star",
  ])
    assert.equal(profileIdFromHash(value), null);
});
