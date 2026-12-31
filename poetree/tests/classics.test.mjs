import test from "node:test";
import assert from "node:assert/strict";
import { classicPoems, findClassics } from "../dist/src/classics-data.js";
test("classics have unique IDs, historic editions, attribution and intact stanza structures", () => {
  assert.equal(new Set(classicPoems.map((p) => p.id)).size, 4);
  const expected = {
    "wordsworth-daffodils": [6, 6, 6, 6],
    "dickens-autumn-leaves": [8, 8],
    "keats-bright-star": [14],
    "dickinson-hope": [4, 4, 4],
  };
  for (const poem of classicPoems) {
    assert.ok(poem.editionYear <= 1930);
    assert.ok(poem.edition.includes(String(poem.editionYear)));
    assert.equal(new URL(poem.source).protocol, "https:");
    assert.deepEqual(
      poem.stanzas.map((s) => s.split("\n").length),
      expected[poem.id],
    );
    assert.equal(poem.authorId, undefined);
  }
});
test("classic search combines author filtering with title, theme and text matching", () => {
  assert.equal(findClassics("daffodils")[0].author, "William Wordsworth");
  assert.equal(findClassics("childhood", "Charles Dickens")[0].title, "Autumn Leaves");
  assert.deepEqual(findClassics("hope", "John Keats"), []);
  assert.equal(findClassics("Love", "John Keats")[0].id, "keats-bright-star");
  assert.equal(findClassics("", "all").length, 4);
});
