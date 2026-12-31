const poemId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
import { poemThemes, themeFields, languages } from "./discovery.js";
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function createPoetry({
  request,
  button,
  icon,
  safe,
  show,
  toast,
  panel,
  redraw,
  save,
  state,
  account,
  accountMenu,
  verifyCountry,
  policyGate = () => true,
  goHome,
  setLeaves,
}) {
  let poems = [];
  let cursor = null;
  let loading = false;
  let loaded = false;
  let failure = "";
  let draft = { id: "", title: "", language: "English", body: "", themes: [] };
  let review = false;
  let promptText = "";
  let publishing = false;
  let followingOnly = false;
  let rankedPoems = [],
    rankingCursor = null,
    rankingLoading = false;
  const likes = new Map();
  const pendingLikes = new Set();
  const pendingComments = new Map();
  const commentDrafts = new Map();

  const storedPoems = () => (state().savedPoems ??= {});
  const publicationPath = (id) => "/poems/" + encodeURIComponent(id);
  const countryName = new Intl.DisplayNames(["en"], { type: "region" });
  const hiddenAuthor = (id) =>
    [...(account()?.ignoredUsers || []), ...(account()?.blockedUsers || [])].includes(id);

  function author(poem) {
    return button("publicProfile:" + poem.authorId, safe(poem.authorName), "poem-author");
  }

  async function refreshProgress() {
    if (!account()) return;
    try {
      Object.assign(account(), await request("/account", { authenticated: true }));
      redraw();
    } catch {
      /* The next profile load retrieves the saved progress. */
    }
  }

  function levelMarkup(profile) {
    const xp = profile.xp ?? 0,
      start = profile.levelStart ?? 0,
      next = profile.nextLevelXp;
    const percent = next ? Math.min(100, Math.max(0, ((xp - start) / (next - start)) * 100)) : 100;
    return (
      '<section class="poet-level"><strong>Level ' +
      (profile.level ?? 1) +
      " · " +
      safe(profile.levelName || "Seed") +
      "</strong><span>" +
      xp +
      " XP</span>" +
      '<progress aria-label="Progress to next level" max="100" value="' +
      percent +
      '"></progress>' +
      "<small>" +
      (next ? next - xp + " XP to the next level" : "Highest level reached") +
      "</small></section>"
    );
  }

  async function leaderboard(more = false) {
    if (rankingLoading) return;
    rankingLoading = true;
    if (!more) {
      rankedPoems = [];
      rankingCursor = null;
      show("Most-liked poems", '<p role="status">Loading ranking…</p>', "leaderboard-dialog");
    }
    const heading = panel.querySelector("#heading");
    try {
      const data = await request(
        "/leaderboard" +
          (more && rankingCursor ? "?" + new URLSearchParams({ cursor: rankingCursor }) : ""),
      );
      if (!heading.isConnected || !panel.open) return;
      rankedPoems = more ? [...rankedPoems, ...data.poems] : data.poems;
      rankingCursor = data.cursor;
      show(
        "Most-liked poems",
        "<p>All-time ranking · Poems with at least one like</p>" +
          (rankedPoems
            .filter((poem) => !hiddenAuthor(poem.authorId))
            .map(
              (poem, index) =>
                '<article class="ranking-poem"><span class="ranking-position">' +
                (index + 1) +
                "</span><div><h3>" +
                button("readPoem:" + poem.id, safe(poem.title)) +
                "</h3>" +
                author(poem) +
                "</div><strong>" +
                poem.likeCount +
                " <span>likes</span></strong></article>",
            )
            .join("") || "<p>No liked poems yet.</p>") +
          (rankingCursor ? button("moreRanking", "Load more poems", "outline") : ""),
        "leaderboard-dialog",
      );
    } catch (error) {
      if (heading.isConnected)
        show(
          "Most-liked poems",
          '<p role="alert">' +
            safe(error.message) +
            "</p>" +
            button("liveLeaderboard", "Try again", "outline"),
        );
    } finally {
      rankingLoading = false;
    }
  }

  function bookmarkControl(poem) {
    const saved = Boolean(storedPoems()[poem.id]);
    return button(
      "bookmarkPoem:" + poem.id,
      icon("Bookmark", 17) + (saved ? "Saved" : "Save"),
      "outline poem-bookmark",
    );
  }

  function card(poem) {
    return `<article class="card poem-card">
      <header class="poem-byline">${author(poem)}<small>${safe(poem.language)} · ${date.format(new Date(poem.createdAt))}</small></header>
      <h2 dir="auto">${button("readPoem:" + poem.id, safe(poem.title))}</h2>
      <p class="poem-excerpt" dir="auto">${safe(poem.body ?? poem.excerpt)}</p>
      <div class="poem-themes">${(poem.themes || []).map((tag) => "<span>" + safe(poemThemes[tag] || tag) + "</span>").join("")}</div>
      <div class="poem-actions">
        ${likeButton(poem)}
        ${button("readComments:" + poem.id, icon("MessageCircle", 17) + countText(poem.commentCount, "comment"), "outline")}
        ${bookmarkControl(poem)}
      </div>
    </article>`;
  }

  function countText(number = 0, word) {
    return number + " " + word + (number === 1 ? "" : "s");
  }

  function likeButton(poem) {
    const liked = likes.get(poem.id);
    return `<button type="button" class="outline poem-like" data-a="likePoem:${poem.id}"
      ${liked !== undefined ? 'aria-pressed="' + liked + '"' : ""} ${pendingLikes.has(poem.id) ? "disabled" : ""}>
      ${icon("Heart", 17)}<span>${countText(poem.likeCount, "like")}</span></button>`;
  }

  function changeCounts(id, updates) {
    const card = poems.find((poem) => poem.id === id);
    if (card) Object.assign(card, updates);
    if (panel.dataset.poem === id) {
      const reader = panel.querySelector(".full-poem");
      if (reader && updates.likeCount !== undefined) {
        reader.querySelector(".poem-like").outerHTML = likeButton({
          id,
          likeCount: updates.likeCount,
        });
      }
      const heading = panel.querySelector("#poem-comments-heading");
      if (heading && updates.commentCount !== undefined) {
        heading.textContent = "Public comments (" + updates.commentCount + ")";
      }
    }
    redraw();
  }

  async function toggleLike(id) {
    if (!poemId.test(id) || pendingLikes.has(id)) return;
    if (!account()) return accountMenu();
    if (!account().country) return verifyCountry();
    pendingLikes.add(id);
    for (const control of document.querySelectorAll('[data-a="likePoem:' + id + '"]'))
      control.disabled = true;
    const path = publicationPath(id) + "/like";
    try {
      const existing = likes.has(id)
        ? likes.get(id)
        : (await request(path, { authenticated: true })).liked;
      const result = await request(path, {
        method: "PUT",
        body: { liked: !existing },
        authenticated: true,
      });
      likes.set(id, result.liked);
      pendingLikes.delete(id);
      changeCounts(id, { likeCount: result.likeCount });
    } catch (error) {
      toast(error.message);
    } finally {
      pendingLikes.delete(id);
      for (const control of document.querySelectorAll('[data-a="likePoem:' + id + '"]'))
        control.disabled = false;
    }
  }

  function feedHTML(explore = false) {
    if (failure)
      return `<div class="card box"><p role="alert">${safe(failure)}</p>${button("refreshPoems", "Try again", "outline")}</div>`;
    if (!loaded) return '<p class="empty" role="status">Loading poems…</p>';
    if (!poems.length)
      return `<section class="card box poetry-empty"><h2>No member poems published yet</h2><p>Share the first original poem with the reading room.</p>${button("write:Poem", "Write a poem", "outline")}</section>`;
    return (
      poems
        .filter(
          (poem) =>
            !hiddenAuthor(poem.authorId) &&
            (explore || !followingOnly || account()?.followingUsers?.includes(poem.authorId)),
        )
        .map(card)
        .join("") +
      (cursor
        ? button("morePoems", loading ? "Loading…" : "Load more poems", "outline more-poems")
        : "")
    );
  }

  async function load(more = false) {
    if (loading || (more && !cursor)) return;
    loading = true;
    try {
      const path = more ? "/poems?" + new URLSearchParams({ cursor }) : "/poems";
      const result = await request(path);
      const items = more ? [...poems, ...result.poems] : result.poems;
      poems = [...new Map(items.map((poem) => [poem.id, poem])).values()];
      cursor = result.cursor;
      loaded = true;
      failure = "";
    } catch {
      if (more) toast("Couldn’t load more poems. Try again.");
      else failure = "The reading room couldn’t load. Try again in a moment.";
    } finally {
      loading = false;
      redraw();
    }
  }

  function read(poem, focusComments = false) {
    const name = `<div class="poem-attribution">${author(poem)}<small>${safe(poem.language)}</small></div>`;
    show(
      "Read poem",
      `<article class="full-poem">
        <div class="poem-rule"></div>
        <h1 dir="auto">${safe(poem.title)}</h1>${name}
        <p class="poem-verse" dir="auto">${safe(poem.body)}</p>
        <div class="poem-themes">${(poem.themes || []).map((tag) => "<span>" + safe(poemThemes[tag] || tag) + "</span>").join("")}</div>
        <div class="poem-actions">
          ${likeButton(poem)}
          ${button("poemText", "Larger text", "outline")}
          ${bookmarkControl(poem)}
          ${button("sharePoem:" + poem.id, icon("Share2", 17) + "Share", "outline")}
          ${button("reportContent:" + encodeURIComponent(JSON.stringify({ kind: "poem", target: { id: poem.id } })), "Report poem", "link")}
          ${account()?.id !== poem.authorId ? button("walletGift:" + poem.authorId, icon("Gift", 17) + "Gift Leaves", "outline") : ""}
          ${account()?.id === poem.authorId ? button("confirmPoemDelete:" + poem.id, "Delete poem", "link") : ""}
          ${account()?.id === poem.authorId ? button("editPoemThemes:" + poem.id, "Edit themes", "link") : ""}
        </div>
        <section class="public-comments" aria-labelledby="poem-comments-heading">
          <h2 id="poem-comments-heading">Public comments (${poem.commentCount ?? 0})</h2>
          ${
            account()?.country
              ? `<form id="poem-comment" class="form" data-id="${poem.id}">
              <label>Your comment<textarea name="body" rows="2" maxlength="800" dir="auto" required></textarea></label>
              ${account().id === poem.authorId ? "" : "<small>Earn 5 Leaves for your first comment on another poet’s poem.</small>"}
              <p class="comment-error" role="alert" hidden></p>
              <button class="primary" type="submit">Post comment</button>
            </form>`
              : button(
                  account() ? "country" : "account",
                  account() ? "Verify country to comment" : "Log in to comment",
                  "outline",
                )
          }
          <div class="public-comment-list" aria-live="polite"></div>
          <div class="comment-more"></div>
        </section>
      </article>`,
      "reader live-reader",
    );
    panel.dataset.poem = poem.id;
    const textarea = panel.querySelector("#poem-comment textarea");
    if (textarea) textarea.value = commentDrafts.get(poem.id)?.body ?? "";
    if (focusComments) panel.querySelector(".public-comments").scrollIntoView({ block: "start" });
    void loadComments(poem.id);
    if (account()) void loadLike(poem.id);
  }

  async function open(id, focusComments = false) {
    if (!poemId.test(id)) return;
    show("Read poem", '<p role="status">Loading poem…</p>', "reader live-reader");
    const heading = panel.querySelector("#heading");
    try {
      const { poem } = await request(publicationPath(id));
      if (heading.isConnected && panel.open) read(poem, focusComments);
    } catch (error) {
      if (heading.isConnected && panel.open)
        show("Read poem", `<p role="alert">${safe(error.message)}</p>`);
    }
  }

  async function loadLike(id) {
    const current = panel.querySelector(".full-poem .poem-like");
    try {
      const result = await request(publicationPath(id) + "/like", { authenticated: true });
      if (pendingLikes.has(id) || !current?.isConnected) return;
      likes.set(id, result.liked);
      changeCounts(id, { likeCount: result.likeCount });
    } catch {
      // A user can still retry by pressing Like.
    }
  }

  function commentMarkup(comment, poemId) {
    return `<article class="public-comment" data-comment-id="${comment.id}">
      <header>${button("publicProfile:" + comment.authorId, safe(comment.authorName), "poem-author")}
      <small>${date.format(new Date(comment.createdAt))}</small></header>
      <p dir="auto">${safe(comment.body)}</p>${button("reportContent:" + encodeURIComponent(JSON.stringify({ kind: "comment", target: { poemId, entry: comment.entry } })), "Report comment", "link")}</article>`;
  }

  async function loadComments(id, cursor = "") {
    const list = panel.querySelector(".public-comment-list");
    const more = panel.querySelector(".comment-more");
    if (!list || !more || panel.dataset.poem !== id) return;
    if (!cursor && !list.children.length)
      list.innerHTML = '<p class="comment-placeholder" role="status">Loading comments…</p>';
    const loadingButton = more.querySelector("button");
    if (loadingButton) loadingButton.disabled = true;
    try {
      const result = await request(
        publicationPath(id) + "/comments" + (cursor ? "?" + new URLSearchParams({ cursor }) : ""),
      );
      if (!list.isConnected || !panel.open) return;
      if (!cursor) list.querySelector(".comment-placeholder")?.remove();
      const shown = new Set(
        [...list.querySelectorAll("[data-comment-id]")].map((node) => node.dataset.commentId),
      );
      list.insertAdjacentHTML(
        "beforeend",
        result.comments
          .filter((c) => !shown.has(c.id) && !hiddenAuthor(c.authorId))
          .map((comment) => commentMarkup(comment, id))
          .join(""),
      );
      if (!list.children.length)
        list.innerHTML = '<p class="comment-placeholder">No comments yet.</p>';
      more.innerHTML = result.cursor
        ? button("moreComments:" + id + ":" + result.cursor, "Load older comments", "outline")
        : "";
      changeCounts(id, {
        commentCount: Math.max(
          result.commentCount,
          list.querySelectorAll("[data-comment-id]").length,
        ),
      });
    } catch {
      if (!list.isConnected || !panel.open) return;
      if (!cursor)
        list.innerHTML = '<p class="comment-placeholder" role="alert">Comments couldn’t load.</p>';
      more.innerHTML = button("moreComments:" + id + ":" + cursor, "Try again", "outline");
    } finally {
      if (loadingButton) loadingButton.disabled = false;
    }
  }

  async function postComment(id) {
    const form = panel.querySelector("#poem-comment");
    if (!form || pendingComments.has(id) || panel.dataset.poem !== id) return;
    const text = form.elements.body.value.trim();
    if (!text) return;
    const errorLabel = form.querySelector(".comment-error");
    errorLabel.hidden = true;
    const draft = commentDrafts.get(id);
    const requestId = draft?.body === text ? draft.id : crypto.randomUUID();
    commentDrafts.set(id, { id: requestId, body: text });
    pendingComments.set(id, form);
    for (const field of form.elements) field.disabled = true;
    try {
      const result = await request(publicationPath(id) + "/comments", {
        method: "POST",
        body: { id: requestId, body: text },
        authenticated: true,
      });
      commentDrafts.delete(id);
      setLeaves(result.leaves);
      if (result.earned) await refreshProgress();
      if (form.isConnected && panel.open) {
        form.reset();
        const list = panel.querySelector(".public-comment-list");
        list.querySelector(".comment-placeholder")?.remove();
        if (!list.querySelector('[data-comment-id="' + result.comment.id + '"]')) {
          list.insertAdjacentHTML("afterbegin", commentMarkup(result.comment, id));
        }
      }
      changeCounts(id, { commentCount: result.commentCount });
      toast(result.earned ? "+" + result.earned + " Leaves earned" : "Comment posted");
    } catch (error) {
      if (form.isConnected && panel.open) {
        errorLabel.textContent = error.message;
        errorLabel.hidden = false;
      } else toast(error.message);
    } finally {
      pendingComments.delete(id);
      for (const field of form.elements) field.disabled = false;
    }
  }

  async function openProfile(id) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return;
    show("Poet profile", '<p role="status">Loading profile…</p>');
    const heading = panel.querySelector("#heading");
    try {
      const profile = await request("/profiles/" + encodeURIComponent(id));
      const relation =
        account() && account().id !== id
          ? await request("/relationships/" + id, { authenticated: true })
          : null;
      if (!heading.isConnected || !panel.open) return;
      const photo = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(profile.photo)
        ? '<img alt="" src="' + safe(profile.photo) + '">'
        : "";
      const own = account()?.id === id;
      const banner = ["parchment", "midnight-forest"].includes(profile.banner)
        ? profile.banner
        : "default";
      const layout = ["bookshelf", "creative-wall"].includes(profile.layout)
        ? profile.layout
        : "default";
      const links = (profile.poems || [])
        .map((poem) =>
          button(
            "readPoem:" + poem.id,
            "<span>" + safe(poem.title) + "</span><small>" + safe(poem.language) + "</small>",
            "profile-poem",
          ),
        )
        .join("");
      show(
        "Poet profile",
        `<div class="profile-room" data-layout="${layout}">
          <div class="profile-banner" data-banner="${banner}" aria-hidden="true"></div>
          <div class="profile-identity"><span class="avatar" style="--size:72px">
            ${photo || '<span aria-hidden="true">P</span>'}</span>
            <div><h2>${safe(profile.name)}</h2><p><strong>Country</strong> · ${safe(countryName.of(profile.country))}</p></div>
          </div>
          <p><b>${profile.followerCount ?? 0}</b> followers · <b>${profile.followingCount ?? 0}</b> following</p>
          ${levelMarkup(profile)}
          <div class="profile-controls">
            ${!own && !relation?.blocked && !relation?.blockedByOther ? button("liveDm:" + id, "Message", "primary") : ""}
            ${!own && !relation?.blocked && !relation?.blockedByOther ? button("inviteToGroup:" + id, "Invite to group", "outline") : ""}
            ${
              own
                ? button("edit", "Edit profile", "outline") +
                  button("wallet", "Profile styles", "primary")
                : button("walletGift:" + id, icon("Gift", 17) + "Gift Leaves", "outline")
            }
          </div>
          ${
            relation
              ? '<div class="profile-controls">' +
                (relation.blocked || relation.blockedByOther
                  ? ""
                  : button(
                      "socialFollow:" + id,
                      relation.following ? "Unfollow" : "Follow",
                      "primary",
                    )) +
                button("socialIgnore:" + id, relation.ignored ? "Unignore" : "Ignore", "outline") +
                button("socialBlock:" + id, relation.blocked ? "Unblock" : "Block", "outline") +
                "</div>"
              : ""
          }
          <div class="profile-sections">
            ${profile.bio ? '<section class="profile-about"><h3>About</h3><p dir="auto">' + safe(profile.bio) + "</p></section>" : ""}
            <section class="profile-publications"><h3>Published poems</h3>
              ${links ? '<div class="profile-poems">' + links + "</div>" : profile.poems === null ? "<p>Publications are temporarily unavailable.</p>" : "<p>No poems published yet.</p>"}
            </section>
          </div>
        </div>`,
        "live-profile",
      );
    } catch (error) {
      if (heading.isConnected && panel.open)
        show("Poet profile", `<p role="alert">${safe(error.message)}</p>`);
    }
  }

  let savingRelationship = false;
  async function changeRelationship(id, action) {
    if (savingRelationship) return;
    savingRelationship = true;
    try {
      const current = await request("/relationships/" + id, { authenticated: true });
      const field = { follow: "following", ignore: "ignored", block: "blocked" }[action];
      await request("/relationships/" + id, {
        method: "PUT",
        authenticated: true,
        body: { action, enabled: !current[field] },
      });
      const fresh = await request("/account", { authenticated: true });
      Object.assign(account(), fresh);
      redraw();
      await openProfile(id);
    } catch (error) {
      toast(error.message);
    } finally {
      savingRelationship = false;
    }
  }

  function bookmarks() {
    return Object.entries(storedPoems())
      .map(([id, entry]) =>
        button("readPoem:" + id, icon("Bookmark", 18) + safe(entry.title), "list"),
      )
      .join("");
  }

  function write(prompt = "") {
    if (!account()) return accountMenu();
    if (!account().country) return verifyCountry();
    if (!policyGate()) return;
    promptText = prompt;
    review = false;
    drawStudio();
  }

  function drawStudio(error = "") {
    show(
      "Writing studio",
      `<form id="poem-studio" class="form">
        ${promptText ? "<blockquote>" + safe(promptText) + "</blockquote>" : ""}
        <div class="poem-actions">
          ${button("editDraft", "Write", review ? "outline" : "primary")}
          ${button("reviewDraft", "Preview", review ? "primary" : "outline")}
          <small>Draft</small>
        </div>
        ${
          review
            ? `<article class="studio-preview"><div class="poem-rule"></div>
          <h2 dir="auto">${safe(draft.title || "Untitled poem")}</h2>
          <p class="poem-verse" dir="auto">${safe(draft.body || "Your poem will appear here.")}</p></article>`
            : `<label>Title<input name="title" maxlength="100" value="${safe(draft.title)}" required></label>
          <label>Poem<textarea name="body" rows="8" maxlength="15000" dir="auto" required></textarea></label>`
        }
        <label>Language<input name="language" list="poem-languages" maxlength="40" value="${safe(draft.language)}" required></label>
        <datalist id="poem-languages">${languages.map((label) => '<option value="' + label + '"></option>').join("")}</datalist>
        ${themeFields(draft.themes)}
        ${error ? '<p class="account-error" role="alert">' + safe(error) + "</p>" : ""}
        <div class="poem-actions"><span>Public · Free to publish</span>
          <button class="primary">${review ? "Publish poem" : "Review poem"}</button></div>
      </form>`,
      "writer live-studio",
    );
    if (!review) panel.querySelector("textarea").value = draft.body;
  }

  function capture() {
    const form = panel.querySelector("#poem-studio");
    if (!form) return;
    const fields = form.elements;
    const next = {
      title: fields.title?.value ?? draft.title,
      body: fields.body?.value ?? draft.body,
      language: fields.language?.value ?? draft.language,
      themes: [...form.querySelectorAll('input[name="themes"]:checked')].map(
        (input) => input.value,
      ),
    };
    const changed = Object.keys(next).some(
      (key) => JSON.stringify(draft[key]) !== JSON.stringify(next[key]),
    );
    draft = { id: changed ? "" : draft.id, ...next };
  }

  async function publish() {
    if (publishing) return;
    capture();
    if (draft.themes.length > 3) {
      drawStudio("Choose up to three themes.");
      return;
    }
    if (!review) {
      review = true;
      drawStudio();
      return;
    }
    if (!draft.title.trim() || !draft.body.trim() || !draft.language.trim()) {
      review = false;
      drawStudio("Enter a title, your poem and its language.");
      return;
    }
    if (!draft.id) draft.id = crypto.randomUUID();
    const form = panel.querySelector("#poem-studio");
    publishing = true;
    for (const element of form.elements) element.disabled = true;
    try {
      const { poem } = await request("/poems", {
        method: "POST",
        body: draft,
        authenticated: true,
      });
      poems = [poem, ...poems.filter((item) => item.id !== poem.id)];
      loaded = true;
      failure = "";
      draft = { id: "", title: "", language: "English", body: "", themes: [] };
      if (form.isConnected && panel.open) panel.close();
      goHome();
      await refreshProgress();
      toast("Poem published");
    } catch (error) {
      if (form.isConnected && panel.open) drawStudio(error.message);
      else toast(error.message);
    } finally {
      publishing = false;
      for (const element of form.elements) element.disabled = false;
    }
  }

  async function editThemes(id) {
    if (!account()) return accountMenu();
    try {
      const { poem } = await request(publicationPath(id));
      if (poem.authorId !== account().id) return;
      show(
        "Edit poem themes",
        '<form id="poem-themes" class="form" data-id="' +
          id +
          '">' +
          themeFields(poem.themes || []) +
          '<p class="account-error" role="alert" hidden></p><button type="submit" class="primary">Save themes</button></form>',
        "writer",
      );
    } catch (error) {
      toast(error.message);
    }
  }
  async function saveThemes(form) {
    const themes = [...form.querySelectorAll('input[name="themes"]:checked')].map(
      (input) => input.value,
    );
    const label = form.querySelector('[role="alert"]');
    if (themes.length > 3) {
      label.hidden = false;
      label.textContent = "Choose up to three themes.";
      return;
    }
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const result = await request(publicationPath(form.dataset.id) + "/themes", {
        method: "PUT",
        authenticated: true,
        body: { themes },
      });
      changeCounts(form.dataset.id, { themes: result.themes });
      if (form.isConnected) await open(form.dataset.id);
    } catch (error) {
      if (form.isConnected) {
        label.hidden = false;
        label.textContent = error.message;
      }
    } finally {
      submit.disabled = false;
    }
  }
  async function deletePoem(id) {
    try {
      await request(publicationPath(id), { method: "DELETE", authenticated: true });
      poems = poems.filter((poem) => poem.id !== id);
      delete storedPoems()[id];
      save();
      panel.close();
      redraw();
      toast("Poem deleted");
    } catch (error) {
      toast(error.message);
    }
  }

  async function toggleBookmark(id) {
    const existing = storedPoems()[id];
    try {
      if (existing) delete storedPoems()[id];
      else {
        const poem = poems.find((p) => p.id === id) || (await request(publicationPath(id))).poem;
        storedPoems()[id] = { title: poem.title };
      }
      save();
      redraw();
      for (const control of document.querySelectorAll('[data-a="bookmarkPoem:' + id + '"]')) {
        control.innerHTML = icon("Bookmark", 17) + (existing ? "Save" : "Saved");
      }
      toast(existing ? "Bookmark removed" : "Poem saved");
    } catch (error) {
      toast(error.message);
    }
  }

  function share(id) {
    const url = new URL(location.href);
    url.hash = "poem-" + id;
    return navigator.clipboard
      .writeText(url.href)
      .then(() => toast("Poem link copied"))
      .catch(() =>
        show(
          "Share poem",
          '<input aria-label="Poem link" readonly value="' + safe(url.href) + '">',
        ),
      );
  }

  const actions = {
    editPoemThemes: editThemes,
    liveLeaderboard: () => leaderboard(),
    moreRanking: () => leaderboard(true),
    followingPoems: () => {
      followingOnly = !followingOnly;
      redraw();
    },
    socialFollow: (id) => changeRelationship(id, "follow"),
    socialIgnore: (id) => changeRelationship(id, "ignore"),
    socialBlock: (id) => changeRelationship(id, "block"),
    refreshPoems: () => load(),
    morePoems: () => load(true),
    readPoem: open,
    readComments: (id) => open(id, true),
    likePoem: toggleLike,
    moreComments: (id, cursor) => loadComments(id, cursor),
    publicProfile: openProfile,
    bookmarkPoem: toggleBookmark,
    sharePoem: share,
    editDraft: () => {
      capture();
      review = false;
      drawStudio();
    },
    reviewDraft: () => {
      capture();
      review = true;
      drawStudio();
    },
    poemText: () => {
      const article = panel.querySelector(".full-poem");
      const large = article.classList.toggle("large-verse");
      article.querySelector('[data-a="poemText"]').textContent = large
        ? "Default text size"
        : "Larger text";
    },
    confirmPoemDelete: (id) =>
      show(
        "Delete poem?",
        "<p>Delete this poem from the public feed?</p>" +
          button("deletePoem:" + id, "Delete poem", "primary"),
      ),
    deletePoem,
  };

  return {
    feedHTML,
    load,
    bookmarks,
    write,
    publish,
    postComment,
    capture,
    saveThemes,
    open,
    openProfile,
    actions,
  };
}
