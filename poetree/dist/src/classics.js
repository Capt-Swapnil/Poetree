import { classicPoems, findClassics } from "./classics-data.js";

export function createClassics({
  safe,
  button,
  request,
  account,
  accountMenu,
  verifyCountry,
  policyGate,
  toast,
  setLeaves,
  navigate,
  enabled,
}) {
  let query = "",
    author = "all",
    draftQuery = "",
    draftAuthor = "all";
  const records = new Map(),
    drafts = new Map(),
    pending = new Set();
  const find = (id) => classicPoems.find((poem) => poem.id === id);
  const path = (poem) => "/poems/" + poem.engagementId;
  const viewer = () => account()?.id || "";
  function state(poem) {
    const key = poem.id + ":" + viewer();
    if (!records.has(key)) records.set(key, { comments: [], loaded: false, loading: false, at: 0 });
    return records.get(key);
  }
  function commentMarkup(comment, poem) {
    return (
      '<article class="public-comment" data-comment-id="' +
      safe(comment.id) +
      '"><header>' +
      button("publicProfile:" + comment.authorId, safe(comment.authorName), "poem-author") +
      "<small>" +
      safe(new Date(comment.createdAt).toLocaleDateString()) +
      '</small></header><p dir="auto">' +
      safe(comment.body) +
      "</p>" +
      button(
        "reportContent:" +
          encodeURIComponent(
            JSON.stringify({
              kind: "comment",
              target: { poemId: poem.engagementId, entry: comment.entry },
            }),
          ),
        "Report comment",
        "link",
      ) +
      "</article>"
    );
  }
  function discussion(poem) {
    const data = state(poem),
      blocked = [...(account()?.ignoredUsers || []), ...(account()?.blockedUsers || [])];
    return (
      "<h3>Public comments (" +
      (data.commentCount ?? "…") +
      ')</h3><div class="classic-comment-list">' +
      (data.comments
        .filter((comment) => !blocked.includes(comment.authorId))
        .map((comment) => commentMarkup(comment, poem))
        .join("") ||
        (data.loaded
          ? "<p>No visible comments yet.</p>"
          : '<p role="status">Loading comments…</p>')) +
      "</div>" +
      (data.error
        ? '<p role="alert">' +
          safe(data.error) +
          "</p>" +
          button("classicRefresh:" + poem.id, "Try again", "outline")
        : "") +
      (data.cursor ? button("classicMore:" + poem.id, "More comments", "outline") : "")
    );
  }
  function likeButton(poem) {
    const data = state(poem);
    return (
      '<button type="button" class="outline classic-like" data-a="classicLike:' +
      poem.id +
      '"' +
      (typeof data.liked === "boolean" ? ' aria-pressed="' + data.liked + '"' : "") +
      (pending.has("like:" + poem.id) ? " disabled" : "") +
      ">" +
      (data.liked ? "♥ " : "♡ ") +
      (data.likeCount ?? "…") +
      " likes</button>"
    );
  }
  function capture() {
    for (const form of document.querySelectorAll("form[data-classic-comment]")) {
      const key = form.dataset.classicComment + ":" + form.dataset.viewer;
      const body = form.elements.body.value;
      if (drafts.get(key)?.body !== body) drafts.set(key, { body, id: crypto.randomUUID() });
    }
  }
  function paint(poem) {
    for (const article of document.querySelectorAll('[data-classic="' + poem.id + '"]')) {
      article.querySelector(".classic-like").outerHTML = likeButton(poem);
      article.querySelector(".classic-discussion").innerHTML = discussion(poem);
    }
  }
  async function load(poem, more = false, force = false) {
    if (!enabled) return;
    const data = state(poem),
      owner = viewer(),
      revision = data.revision || 0;
    if (data.loading || (!more && !force && Date.now() - data.at < 15000)) return;
    data.loading = true;
    try {
      const result = await request(
        path(poem) +
          "/comments" +
          (more && data.cursor ? "?" + new URLSearchParams({ cursor: data.cursor }) : ""),
      );
      if ((data.revision || 0) !== revision) return;
      data.comments = [
        ...new Map(
          [...(more ? data.comments : []), ...result.comments].map((comment) => [
            comment.id,
            comment,
          ]),
        ).values(),
      ];
      Object.assign(data, {
        likeCount: result.likeCount,
        commentCount: result.commentCount,
        cursor: result.cursor,
        loaded: true,
        error: "",
        at: Date.now(),
      });
      if (owner) {
        const liked = await request(path(poem) + "/like", { authenticated: true });
        if ((data.revision || 0) === revision) Object.assign(data, liked);
      }
    } catch (error) {
      data.error = error.message;
    } finally {
      data.loading = false;
      if (viewer() === owner) {
        paint(poem);
        if ((data.revision || 0) !== revision) queueMicrotask(() => void load(poem, false, true));
      }
    }
  }
  function card(poem) {
    if (enabled) queueMicrotask(() => void load(poem));
    const draft = drafts.get(poem.id + ":" + viewer());
    return (
      '<article class="card classic-card" id="classic-' +
      poem.id +
      '" data-classic="' +
      poem.id +
      '"><span class="classic-label">Classic · Public domain</span><h2 tabindex="-1">' +
      safe(poem.title) +
      '</h2><p class="classic-author">' +
      safe(poem.author) +
      '</p><p class="classic-note">' +
      safe(poem.note) +
      '</p><div class="classic-verse" lang="en">' +
      poem.stanzas.map((stanza) => "<p>" + safe(stanza) + "</p>").join("") +
      '</div><div class="poem-themes">' +
      poem.themes.map((theme) => "<span>" + safe(theme) + "</span>").join("") +
      "</div>" +
      source(poem) +
      (enabled
        ? '<div class="poem-actions">' +
          likeButton(poem) +
          '</div><section class="classic-discussion" aria-label="Public comments on ' +
          safe(poem.title) +
          '">' +
          discussion(poem) +
          "</section>" +
          (account()?.country
            ? '<form data-classic-comment="' +
              poem.id +
              '" data-viewer="' +
              safe(viewer()) +
              '" class="form"><label>Your public comment<textarea name="body" rows="2" maxlength="800" dir="auto" required' +
              (pending.has("comment:" + poem.id) ? " disabled" : "") +
              ">" +
              safe(draft?.body || "") +
              '</textarea></label><small>Earn 5 Leaves for your first comment on this classic. Further comments are welcome without extra rewards.</small><p class="comment-error" role="alert" hidden></p><button type="submit" class="primary"' +
              (pending.has("comment:" + poem.id) ? " disabled" : "") +
              ">Post comment</button></form>"
            : button(
                account() ? "country" : "account",
                account() ? "Verify your country to comment" : "Log in to like or comment",
                "outline",
              ))
        : "") +
      "</article>"
    );
  }
  function homeHTML() {
    return (
      '<section class="classics-home"><header class="row"><div><p class="classic-label">Poetree Classics</p><h2>Words that stay with us</h2><p>A curated reading collection, credited to the original poets.</p></div>' +
      button("nav:Classics", "Browse classics", "outline") +
      '</header><div class="classic-grid">' +
      classicPoems.slice(0, 2).map(card).join("") +
      "</div></section>"
    );
  }
  function html() {
    const found = findClassics(query, author);
    return (
      '<header class="reading-room-header"><p class="classic-label">Poetree Classics</p><h1>A little room for the greats</h1><p>Read public-domain poetry from historic editions, selected and credited by Poetree.</p></header><form id="classic-search" class="card box classic-search" role="search"><label>Search classic poetry<input name="query" type="search" value="' +
      safe(draftQuery) +
      '" placeholder="Poem, poet or theme"></label><label>Poet<select name="author"><option value="all">All poets</option>' +
      [...new Set(classicPoems.map((p) => p.author))]
        .map(
          (name) =>
            "<option" + (name === draftAuthor ? " selected" : "") + ">" + safe(name) + "</option>",
        )
        .join("") +
      '</select></label><button class="primary" type="submit">Search classics</button></form><p class="classic-count" role="status">' +
      found.length +
      " poem" +
      (found.length === 1 ? "" : "s") +
      '</p><div class="classic-grid">' +
      (found.map(card).join("") ||
        '<section class="card box"><h2>No matching classics</h2><p>Try another poet, title or theme.</p>' +
          button("resetClassics", "Show all classics", "outline") +
          "</section>") +
      "</div>"
    );
  }
  function source(poem) {
    const notice =
      poem.sourceName === "Project Gutenberg"
        ? '<p class="classic-source-notice">This eBook is for the use of anyone anywhere in the United States and most other parts of the world at no cost and with almost no restrictions whatsoever. You may copy it, give it away or re-use it under the terms of the <a href="https://www.gutenberg.org/policy/license.html" target="_blank" rel="noopener">Project Gutenberg License</a> included with this eBook or online at www.gutenberg.org. If you are not located in the United States, you will have to check the laws of the country where you are located before using this eBook.</p>'
        : "";
    return (
      '<section class="classic-source"><h3>Source edition</h3><p>' +
      safe(poem.edition) +
      '</p><a href="' +
      safe(poem.source) +
      '" target="_blank" rel="noopener">Read the source at ' +
      safe(poem.sourceName) +
      "</a>" +
      notice +
      "</section>"
    );
  }
  function open(id) {
    if (!find(id)) return;
    reset();
    navigate();
    history.replaceState(null, "", "#classic-" + id);
    const article = document.getElementById("classic-" + id);
    article?.scrollIntoView({ block: "start" });
    article?.querySelector("h2").focus({ preventScroll: true });
  }
  function ready() {
    if (!account()) {
      accountMenu();
      return false;
    }
    if (!account().country) {
      verifyCountry();
      return false;
    }
    return true;
  }
  async function toggleLike(id) {
    const poem = find(id),
      key = "like:" + id;
    if (!poem || pending.has(key) || !ready()) return;
    const data = state(poem),
      owner = viewer();
    data.revision = (data.revision || 0) + 1;
    pending.add(key);
    paint(poem);
    try {
      const before = (await request(path(poem) + "/like", { authenticated: true })).liked;
      const result = await request(path(poem) + "/like", {
        method: "PUT",
        authenticated: true,
        body: { liked: !before },
      });
      data.revision = (data.revision || 0) + 1;
      Object.assign(data, result);
    } catch (error) {
      toast(error.message);
    } finally {
      pending.delete(key);
      if (owner === viewer()) paint(poem);
    }
  }
  async function postComment(form) {
    const poem = find(form.dataset.classicComment),
      owner = viewer(),
      key = "comment:" + poem?.id;
    if (!poem || pending.has(key) || !ready() || !policyGate()) return;
    capture();
    const draft = drafts.get(poem.id + ":" + owner),
      body = draft.body.trim();
    if (!body) return;
    pending.add(key);
    state(poem).revision = (state(poem).revision || 0) + 1;
    for (const field of form.elements) field.disabled = true;
    const errorLabel = form.querySelector(".comment-error");
    errorLabel.hidden = true;
    try {
      const result = await request(path(poem) + "/comments", {
        method: "POST",
        authenticated: true,
        body: { id: draft.id, body },
      });
      const data = state(poem);
      data.revision = (data.revision || 0) + 1;
      data.comments = [
        result.comment,
        ...data.comments.filter((comment) => comment.id !== result.comment.id),
      ];
      Object.assign(data, {
        commentCount: result.commentCount,
        likeCount: result.likeCount,
        loaded: true,
      });
      drafts.delete(poem.id + ":" + owner);
      form.elements.body.value = "";
      // A concurrent comments refresh may have replaced the submitted form.
      // Clear the connected copy before a wallet refresh captures drafts.
      for (const current of document.querySelectorAll("form[data-classic-comment]"))
        if (current.dataset.classicComment === poem.id && current.dataset.viewer === owner)
          current.elements.body.value = "";
      pending.delete(key);
      if (owner === viewer()) {
        try {
          Object.assign(account(), await request("/account", { authenticated: true }));
        } catch {
          /* Refresh on the next account load. */
        }
        setLeaves(result.leaves);
        paint(poem);
      }
      toast(result.earned ? "+" + result.earned + " Leaves earned" : "Comment posted");
    } catch (error) {
      if (form.isConnected) {
        errorLabel.textContent = error.message;
        errorLabel.hidden = false;
      } else toast(error.message);
    } finally {
      pending.delete(key);
      for (const field of form.elements) field.disabled = false;
    }
  }
  function captureSearch(form) {
    const fields = new FormData(form);
    draftQuery = String(fields.get("query") || "").slice(0, 160);
    draftAuthor = String(fields.get("author") || "all");
  }
  function search(form) {
    captureSearch(form);
    query = draftQuery;
    author = draftAuthor;
  }
  function reset() {
    query = "";
    author = "all";
    draftQuery = "";
    draftAuthor = "all";
  }
  return {
    html,
    homeHTML,
    open,
    search,
    captureSearch,
    reset,
    capture,
    postComment,
    actions: {
      classicLike: toggleLike,
      classicMore: (id) => {
        const poem = find(id);
        if (poem) void load(poem, true);
      },
      classicRefresh: (id) => {
        const poem = find(id);
        if (poem) void load(poem, false, true);
      },
    },
  };
}
