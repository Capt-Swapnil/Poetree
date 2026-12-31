import test from "node:test";
import assert from "node:assert/strict";
import { classicPoems, findClassics } from "../dist/src/classics-data.js";
import { createClassics } from "../dist/src/classics.js";
test("classics have unique IDs, historic editions, attribution and intact stanza structures", () => {
  assert.equal(new Set(classicPoems.map((p) => p.id)).size, 4);
  assert.equal(new Set(classicPoems.map((p) => p.engagementId)).size, 4);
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
    assert.match(
      poem.engagementId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  }
});
test("home and library render complete poems inline with attribution and no read-more control", () => {
  const safe = (text) =>
    text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const classics = createClassics({
    safe,
    button: (action, text) => `<button data-a="${action}">${text}</button>`,
    account: () => null,
    enabled: false,
  });
  for (const [html, poems] of [
    [classics.html(), classicPoems],
    [classics.homeHTML(), classicPoems.slice(0, 2)],
  ]) {
    for (const poem of poems) {
      for (const stanza of poem.stanzas) assert.ok(html.includes(safe(stanza)));
      assert.ok(html.includes(safe(poem.source)));
    }
    assert.ok(!html.includes("Read poem"));
  }
});
test("classic search combines author filtering with title, theme and text matching", () => {
  assert.equal(findClassics("daffodils")[0].author, "William Wordsworth");
  assert.equal(findClassics("childhood", "Charles Dickens")[0].title, "Autumn Leaves");
  assert.deepEqual(findClassics("hope", "John Keats"), []);
  assert.equal(findClassics("Love", "John Keats")[0].id, "keats-bright-star");
  assert.equal(findClassics("", "all").length, 4);
});
test("a slow initial comment load cannot overwrite a newer interaction or leave comments loading forever", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { querySelectorAll: () => [] };
  const poem = classicPoems[0];
  let release,
    reads = 0,
    liked = false;
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  const safe = (value) => String(value);
  const classics = createClassics({
    safe,
    button: (action, text) => `<button data-a="${action}">${text}</button>`,
    account: () => ({ id: "reader", country: "IN" }),
    enabled: true,
    request: async (url, options = {}) => {
      if (url.endsWith("/like")) {
        if (options.method === "PUT") liked = options.body.liked;
        return { liked, likeCount: Number(liked), commentCount: 1 };
      }
      if (!url.includes(poem.engagementId)) return { comments: [], likeCount: 0, commentCount: 0 };
      reads++;
      if (reads === 1)
        return new Promise((resolve) => {
          release = resolve;
        });
      return {
        likeCount: 1,
        commentCount: 1,
        comments: [
          {
            id: "comment",
            authorId: "poet",
            authorName: "Poet",
            entry: "entry",
            body: "A fresh reflection",
            createdAt: "2026-12-31T00:00:00Z",
          },
        ],
      };
    },
    toast: (message) => assert.fail(message),
  });
  try {
    classics.homeHTML();
    await turn();
    await classics.actions.classicLike(poem.id);
    release({ comments: [], likeCount: 0, commentCount: 0 });
    await turn();
    await turn();
    const html = classics.homeHTML();
    assert.ok(html.includes("A fresh reflection"));
    assert.ok(html.includes("♥ 1 likes"));
    assert.equal(reads, 2);
    await turn();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
