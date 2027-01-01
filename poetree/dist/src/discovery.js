export const poemThemes = {
  love: "Love",
  pain: "Pain",
  grief: "Grief",
  nature: "Nature",
  hope: "Hope",
  life: "Life",
  friendship: "Friendship",
  family: "Family",
  spirituality: "Spirituality",
  identity: "Identity",
  "social-justice": "Social justice",
  dreams: "Dreams",
  memories: "Memories",
  death: "Death",
  humor: "Humor",
  lgbtq: "LGBTQ+",
  christian: "Christian",
  christmas: "Christmas",
  haiku: "Haiku",
  rhyme: "Rhyme",
  sad: "Sad",
  society: "Society",
  adulthood: "Adulthood",
  "teen-life": "Teen life",
  other: "Other",
};
export const languages = [
  "English",
  "Hindi",
  "Bengali",
  "Urdu",
  "Spanish",
  "French",
  "Arabic",
  "Portuguese",
  "Chinese",
  "Japanese",
  "Russian",
  "Tamil",
  "Telugu",
  "Marathi",
  "Punjabi",
  "German",
  "Italian",
  "Korean",
  "Turkish",
];
export function themeFields(selected = []) {
  return (
    '<fieldset class="theme-picker"><legend>Themes · optional, choose up to 3</legend><div>' +
    Object.entries(poemThemes)
      .map(
        ([id, label]) =>
          '<label><input type="checkbox" name="themes" value="' +
          id +
          '"' +
          (selected.includes(id) ? " checked" : "") +
          ">" +
          label +
          "</label>",
      )
      .join("") +
    "</div></fieldset>"
  );
}

export function createDiscovery({ request, button, safe, redraw, reveal, account, poetry }) {
  const initial = () => ({ q: "", kind: "poems", language: "", theme: "" });
  let draft = initial(),
    applied = initial(),
    active = false,
    rows = [],
    cursor = null,
    loading = false,
    error = "",
    generation = 0;
  const country = new Intl.DisplayNames(["en"], { type: "region" });
  function reset() {
    generation++;
    draft = initial();
    applied = initial();
    active = false;
    rows = [];
    cursor = null;
    loading = false;
    error = "";
  }
  function capture(form) {
    draft = {
      q: form.elements.q.value,
      kind: form.elements.kind.value,
      language: form.elements.language.value,
      theme: form.elements.theme.value,
    };
    if (draft.kind === "poets") {
      draft.language = "";
      draft.theme = "";
    }
  }
  async function search(more = false) {
    if (more && (loading || !cursor)) return;
    const ticket = ++generation;
    if (!more) {
      applied = { ...draft, q: draft.q.trim(), language: draft.language.trim() };
      rows = [];
      cursor = null;
    }
    active = true;
    loading = true;
    error = "";
    if (more) redraw();
    else reveal(applied.q);
    try {
      const data = await request(
        "/search?" + new URLSearchParams({ ...applied, ...(more && cursor ? { cursor } : {}) }),
      );
      if (ticket !== generation) return;
      rows = [
        ...new Map(
          (more ? [...rows, ...data[applied.kind]] : data[applied.kind]).map((item) => [
            item.id,
            item,
          ]),
        ).values(),
      ];
      cursor = data.cursor;
    } catch (failure) {
      if (ticket === generation) error = failure.message;
    } finally {
      if (ticket === generation) {
        loading = false;
        redraw();
      }
    }
  }
  function html() {
    const poets = draft.kind === "poets";
    const controls =
      '<section class="card search-controls"><h2>Find your next connection</h2><form id="aws-search" class="form"><label>Search poems and poets<input name="q" type="search" dir="auto" maxlength="100" value="' +
      safe(draft.q) +
      '" placeholder="Words, a title, a pen name…"></label><div class="search-filters"><label>Search for<select name="kind"><option value="poems"' +
      (!poets ? " selected" : "") +
      '>Poems</option><option value="poets"' +
      (poets ? " selected" : "") +
      '>Poets</option></select></label><label>Language<input name="language" list="search-languages" maxlength="40" placeholder="All languages" value="' +
      safe(draft.language) +
      '"' +
      (poets ? " disabled" : "") +
      '></label><label>Theme<select name="theme"' +
      (poets ? " disabled" : "") +
      '><option value="">All themes</option>' +
      Object.entries(poemThemes)
        .map(
          ([id, label]) =>
            '<option value="' +
            id +
            '"' +
            (id === draft.theme ? " selected" : "") +
            ">" +
            label +
            "</option>",
        )
        .join("") +
      '</select></label></div><datalist id="search-languages">' +
      languages.map((label) => '<option value="' + label + '"></option>').join("") +
      "</datalist><p>" +
      (poets
        ? "Search public pen names and bios. Language and theme filters apply to poems."
        : "Search titles, poem text and published author names. Poem results are newest first.") +
      '</p><div class="poem-actions"><button class="primary" type="submit">Search</button>' +
      (active ? button("clearAwsSearch", "Clear search", "link") : "") +
      '</div></form><details class="theme-browser"><summary>Browse themes</summary><nav aria-label="Poem themes">' +
      Object.entries(poemThemes)
        .map(([id, label]) => button("searchTheme:" + id, label, "link"))
        .join("") +
      "</nav></details></section>";
    if (!active) return controls + poetry.feedHTML(true);
    const hidden = [...(account()?.ignoredUsers || []), ...(account()?.blockedUsers || [])];
    const visible = rows.filter(
      (item) => !hidden.includes(applied.kind === "poets" ? item.id : item.authorId),
    );
    return (
      controls +
      '<div class="search-status" role="status" aria-live="polite">' +
      (loading ? "Searching…" : visible.length + " " + applied.kind + " in these results") +
      "</div>" +
      (error
        ? '<section class="card box"><p role="alert">' +
          safe(error) +
          "</p>" +
          button("retryAwsSearch", "Try again", "outline") +
          "</section>"
        : "") +
      visible
        .map((item) =>
          applied.kind === "poems"
            ? '<article class="card poem-card"><header class="poem-byline">' +
              button("publicProfile:" + item.authorId, safe(item.authorName), "poem-author") +
              "<small>" +
              safe(item.language) +
              '</small></header><h2 dir="auto">' +
              button("readPoem:" + item.id, safe(item.title)) +
              '</h2><p class="poem-excerpt" dir="auto">' +
              safe(item.body ?? item.excerpt) +
              '</p><div class="poem-themes">' +
              (item.themes || [])
                .map((tag) => "<span>" + safe(poemThemes[tag] || tag) + "</span>")
                .join("") +
              "</div>" +
              button("readComments:" + item.id, "Comments and details", "outline") +
              "</article>"
            : '<article class="card box poet-search-result"><h2>' +
              button("publicProfile:" + item.id, safe(item.name)) +
              "</h2><p>" +
              safe(item.country ? country.of(item.country) : "") +
              " · Level " +
              item.level +
              '</p><p dir="auto">' +
              safe(item.bio || "A poet rooted in words.") +
              "</p><p>" +
              item.followerCount +
              " followers · " +
              item.followingCount +
              " following</p>" +
              button("publicProfile:" + item.id, "View profile", "outline") +
              "</article>",
        )
        .join("") +
      (!loading && !visible.length && !error
        ? '<section class="card box"><h2>No matches' +
          (cursor ? " in this batch" : "") +
          "</h2><p>" +
          (cursor
            ? "Continue searching older records, or adjust your filters."
            : "Try different words or clear a filter.") +
          "</p></section>"
        : "") +
      (cursor
        ? button("moreAwsSearch", loading ? "Searching…" : "Continue search", "outline more-poems")
        : "")
    );
  }
  return {
    html,
    reset,
    capture,
    submit: (form) => {
      capture(form);
      return search();
    },
    start: (q) => {
      draft.q = q;
      return search();
    },
    changeKind: (form) => {
      capture(form);
      return search();
    },
    actions: {
      browsePoets: () => {
        draft = { ...initial(), kind: "poets" };
        return search();
      },
      moreAwsSearch: () => search(true),
      retryAwsSearch: () => search(Boolean(cursor)),
      clearAwsSearch: () => {
        reset();
        reveal("");
        void poetry.load();
      },
      searchTheme: (theme) => {
        draft = { ...draft, kind: "poems", theme };
        return search();
      },
    },
  };
}
