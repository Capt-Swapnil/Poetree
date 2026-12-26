import test from "node:test";
import assert from "node:assert/strict";
import {
  initial,
  writings,
  comment,
  spend,
  me,
  moderate,
  flip,
  visible,
} from "../dist/src/data.mjs";

test("following is immediate and ignoring is reversible without unfollowing", () => {
  const state = initial();
  flip(state.following, 0);
  assert.ok(state.following.includes(0));
  moderate(state, 0, "ignored");
  assert.equal(visible(state, 0), false);
  moderate(state, 0, "ignored");
  assert.equal(visible(state, 0), true);
  assert.ok(state.following.includes(0));
});
test("blocking clears the follow and does not restore it on unblock", () => {
  const state = initial();
  moderate(state, 3, "blocked");
  assert.equal(visible(state, 3), false);
  assert.ok(!state.following.includes(3));
  moderate(state, 3, "blocked");
  assert.equal(visible(state, 3), true);
  assert.ok(!state.following.includes(3));
});
test("only the first comment on another writer’s poem earns Leaves", () => {
  const state = initial();
  assert.equal(comment(state, writings[0], " "), 0);
  assert.equal(comment(state, writings[0], "I like this stanza"), 5);
  assert.equal(comment(state, writings[0], "And the last one"), 0);
  assert.equal(comment(state, writings[1], "Nice photo"), 0);
  assert.equal(comment(state, { id: 10, author: me, type: "Poem" }, "Mine"), 0);
  assert.equal(state.comments[0].length, 2);
  assert.equal(state.leaves, 490);
});
test("the wallet rejects invalid transfers and spending preserves XP", () => {
  const state = initial();
  for (const n of [0, -1, NaN, 0.5, 486]) assert.equal(spend(state, n), false);
  assert.equal(spend(state, 485), true);
  assert.equal(state.leaves, 0);
  assert.equal(state.xp, initial().xp);
});
