import test from "node:test";
import assert from "node:assert/strict";
import { conversationRows, filterConversations } from "../dist/src/chat-list.js";

const data = {
  conversations: [{ id: "d.reader.poet", name: "Mira", poet: "poet" }],
  groups: [
    { id: "joined", name: "Ink Circle", joined: true },
    { id: "invited", name: "Invitation", joined: false },
  ],
  rooms: [
    { id: "r.cafe", name: "Poetree Café", official: true },
    { id: "p.public", name: "Nature", official: false },
  ],
};
test("one directory includes personal messages, joined groups and both public-room types", () => {
  const rows = conversationRows(data);
  assert.equal(rows.length, 4);
  assert.equal(rows.find((row) => row.id === "g.joined").kind, "group");
  assert.equal(rows.find((row) => row.id === "d.reader.poet").kind, "direct");
  assert.equal(
    rows.some((row) => row.name === "Invitation"),
    false,
  );
  assert.ok(rows.every((row) => row.updatedAt === undefined));
});
test("only fetched activity changes ordering; filtering combines type and multilingual names", () => {
  const rows = conversationRows(data, new Map([["r.cafe", { updatedAt: "2026-12-31T10:00:00Z" }]]));
  assert.equal(rows[0].id, "r.cafe");
  assert.equal(filterConversations(rows, "CAFÉ", "room").length, 1);
  assert.equal(filterConversations(rows, "Mira", "group").length, 0);
  assert.equal(filterConversations(rows, "", "direct")[0].name, "Mira");
});
