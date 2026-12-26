const poemId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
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
  goHome,
}) {
  let poems = [];
  let cursor = null;
  let loading = false;
  let loaded = false;
  let failure = "";
  let draft = { id: "", title: "", language: "English", body: "" };
  let review = false;
  let promptText = "";
  let publishing = false;

  const storedPoems = () => (state().savedPoems ??= {});
  const publicationPath = (id) => "/poems/" + encodeURIComponent(id);
  const countryName = new Intl.DisplayNames(["en"], { type: "region" });

  function author(poem) {
    return button("publicProfile:" + poem.authorId, safe(poem.authorName), "poem-author");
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
      <p class="poem-excerpt" dir="auto">${safe(poem.excerpt)}</p>
      <div class="poem-actions">${button("readPoem:" + poem.id, "Read full poem", "link")}${bookmarkControl(poem)}</div>
    </article>`;
  }

  function feedHTML() {
    if (failure)
      return `<div class="card box"><p role="alert">${safe(failure)}</p>${button("refreshPoems", "Try again", "outline")}</div>`;
    if (!loaded) return '<p class="empty" role="status">Loading poems…</p>';
    if (!poems.length)
      return `<section class="card box poetry-empty"><h2>No poems published yet</h2><p>Share the first poem with the reading room.</p>${button("write:Poem", "Write a poem", "outline")}</section>`;
    return (
      poems.map(card).join("") +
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

  function read(poem) {
    const name = `<div class="poem-attribution">${author(poem)}<small>${safe(poem.language)}</small></div>`;
    show(
      "Read poem",
      `<article class="full-poem">
        <div class="poem-rule"></div>
        <h1 dir="auto">${safe(poem.title)}</h1>${name}
        <p class="poem-verse" dir="auto">${safe(poem.body)}</p>
        <div class="poem-actions">
          ${button("poemText", "Larger text", "outline")}
          ${bookmarkControl(poem)}
          ${button("sharePoem:" + poem.id, icon("Share2", 17) + "Share", "outline")}
          ${account()?.id === poem.authorId ? button("confirmPoemDelete:" + poem.id, "Delete poem", "link") : ""}
        </div>
      </article>`,
      "reader live-reader",
    );
    panel.dataset.poem = poem.id;
  }

  async function open(id) {
    if (!poemId.test(id)) return;
    show("Read poem", '<p role="status">Loading poem…</p>', "reader live-reader");
    const heading = panel.querySelector("#heading");
    try {
      const { poem } = await request(publicationPath(id));
      if (heading.isConnected && panel.open) read(poem);
    } catch (error) {
      if (heading.isConnected && panel.open)
        show("Read poem", `<p role="alert">${safe(error.message)}</p>`);
    }
  }

  async function openProfile(id) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return;
    show("Poet profile", '<p role="status">Loading profile…</p>');
    const heading = panel.querySelector("#heading");
    try {
      const profile = await request("/profiles/" + encodeURIComponent(id));
      if (!heading.isConnected || !panel.open) return;
      const photo = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(profile.photo)
        ? '<img alt="" src="' + safe(profile.photo) + '">'
        : "";
      show(
        "Poet profile",
        `<div class="profile"><span class="avatar" style="--size:72px">
        ${photo || '<span aria-hidden="true">P</span>'}</span><h2>${safe(profile.name)}</h2>
        <p><strong>Country</strong> · ${safe(countryName.of(profile.country))}</p>
        ${profile.bio ? '<p dir="auto">' + safe(profile.bio) + "</p>" : ""}</div>`,
      );
    } catch (error) {
      if (heading.isConnected && panel.open)
        show("Poet profile", `<p role="alert">${safe(error.message)}</p>`);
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
        <label>Language<input name="language" maxlength="40" value="${safe(draft.language)}" required></label>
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
    };
    const changed = Object.keys(next).some((key) => draft[key] !== next[key]);
    draft = { id: changed ? "" : draft.id, ...next };
  }

  async function publish() {
    if (publishing) return;
    capture();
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
      draft = { id: "", title: "", language: "English", body: "" };
      if (form.isConnected && panel.open) panel.close();
      goHome();
      toast("Poem published");
    } catch (error) {
      if (form.isConnected && panel.open) drawStudio(error.message);
      else toast(error.message);
    } finally {
      publishing = false;
      for (const element of form.elements) element.disabled = false;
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
    refreshPoems: () => load(),
    morePoems: () => load(true),
    readPoem: open,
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

  return { feedHTML, load, bookmarks, write, publish, capture, open, actions };
}
