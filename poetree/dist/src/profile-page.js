export function profileIdFromHash(hash) {
  const match = /^#poet-([A-Za-z0-9_-]{1,128})$/.exec(hash);
  return match?.[1] || null;
}

export function createProfilePage({
  request,
  safe,
  button,
  icon,
  account,
  panel,
  activate,
  active,
  redraw,
  levelMarkup,
  likeButton,
  toast,
}) {
  let id = "",
    data = null,
    relation = null,
    loading = false,
    moreLoading = false,
    error = "",
    generation = 0;
  let tab = "poems",
    query = "",
    queryDraft = "",
    sort = "newest",
    sortDraft = "newest";
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
  function country(code) {
    try {
      return new Intl.DisplayNames(undefined, { type: "region" }).of(code);
    } catch {
      return code || "Not provided";
    }
  }
  function profile() {
    return data;
  }
  async function open(nextId, push = true) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(nextId)) return;
    const changed = nextId !== id;
    if (changed) {
      tab = "poems";
      query = queryDraft = "";
      sort = sortDraft = "newest";
    }
    id = nextId;
    if (push && location.hash !== "#poet-" + id) history.pushState(null, "", "#poet-" + id);
    panel.close();
    activate();
    const ticket = ++generation;
    loading = true;
    moreLoading = false;
    error = "";
    data = null;
    relation = null;
    redraw();
    window.scrollTo(0, 0);
    try {
      const result = await request("/profiles/" + encodeURIComponent(nextId));
      let relationship = null;
      if (account() && account().id !== nextId) {
        try {
          relationship = await request("/relationships/" + nextId, { authenticated: true });
        } catch {
          if (ticket === generation)
            error =
              "Connection controls could not be refreshed. Sign in again if your session has expired.";
        }
      }
      if (ticket !== generation) return;
      data = result;
      relation = relationship;
    } catch (failure) {
      if (ticket === generation) error = failure.message;
    } finally {
      if (ticket === generation) {
        loading = false;
        if (active()) redraw();
      }
    }
  }
  function controls(own) {
    const blocked = relation?.blocked || relation?.blockedByOther;
    if (own)
      return (
        button("edit", icon("Feather", 17) + "Edit profile", "outline") +
        button("wallet", "Profile styles", "outline")
      );
    return (
      (!blocked
        ? button(
            "socialFollow:" + id,
            relation?.following ? "Following" : "Follow",
            relation?.following ? "outline" : "primary",
          ) + button("liveDm:" + id, icon("MessageCircle", 17) + "Message", "outline")
        : '<span class="poet-contact-note">Contact is unavailable between these accounts.</span>') +
      '<details class="poet-more"><summary>More options</summary><div>' +
      (!blocked
        ? button("walletGift:" + id, "Gift Leaves", "link") +
          button("inviteToGroup:" + id, "Invite to group", "link")
        : "") +
      button("socialIgnore:" + id, relation?.ignored ? "Unignore poet" : "Ignore poet", "link") +
      button("socialBlock:" + id, relation?.blocked ? "Unblock poet" : "Block poet", "link") +
      "</div></details>"
    );
  }
  function publications(poet) {
    if (poet.poems === null)
      return (
        '<div class="poet-empty"><h3>Publications are temporarily unavailable</h3>' +
        button("reloadPoet", "Try again", "outline") +
        "</div>"
      );
    const term = query.toLocaleLowerCase();
    let rows = (poet.poems || []).filter(
      (poem) =>
        !term ||
        (poem.title + " " + poem.language + " " + (poem.body || ""))
          .toLocaleLowerCase()
          .includes(term),
    );
    if (sort === "title") rows = [...rows].sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "likes") rows = [...rows].sort((a, b) => b.likeCount - a.likeCount);
    return (
      '<form id="profile-poem-search" class="poet-search"><label>Search loaded poems<input type="search" name="query" placeholder="Find a title or a line…" value="' +
      safe(queryDraft) +
      '"></label><label>Order<select name="sort">' +
      [
        ["newest", "Newest first"],
        ["title", "Title A–Z"],
        ["likes", "Most liked"],
      ]
        .map(
          ([value, label]) =>
            '<option value="' +
            value +
            '"' +
            (sortDraft === value ? " selected" : "") +
            ">" +
            label +
            "</option>",
        )
        .join("") +
      '</select></label><button class="outline" type="submit">Search</button></form>' +
      (poet.cursor
        ? '<p class="poet-loaded-note">' +
          (poet.poems || []).length +
          " poems loaded. Load more to include older work in this search.</p>"
        : "") +
      '<div class="poet-publications">' +
      (rows
        .map(
          (poem) =>
            '<article class="card poet-publication"><header><h3 dir="auto">' +
            button("readPoem:" + poem.id, safe(poem.title)) +
            "</h3><span>" +
            safe(poem.language) +
            (poem.createdAt ? " · " + safe(date.format(new Date(poem.createdAt))) : "") +
            "</span></header>" +
            (tab === "poems" && poem.body
              ? '<p class="poem-verse" dir="auto">' + safe(poem.body) + "</p>"
              : "") +
            "<footer>" +
            likeButton(poem) +
            button(
              "readComments:" + poem.id,
              icon("MessageCircle", 15) + (poem.commentCount ?? 0) + " comments",
              "link",
            ) +
            "</footer></article>",
        )
        .join("") ||
        '<div class="card poet-empty"><h3>' +
          ((poet.poems || []).length ? "No matching poems" : "A page waiting for its first poem") +
          "</h3><p>" +
          ((poet.poems || []).length
            ? "Try a different title or line."
            : "Published poems will appear here.") +
          "</p></div>") +
      "</div>"
    );
  }
  function html() {
    if (loading)
      return '<section class="card poet-empty" role="status"><p class="eyebrow">Poetree profiles</p><h1>Opening this poet’s page…</h1></section>';
    if (!data)
      return (
        '<section class="card poet-empty"><h1>Profile unavailable</h1><p role="alert">' +
        safe(error || "This profile could not be found.") +
        "</p>" +
        button("reloadPoet", "Try again", "outline") +
        button("nav:Home", "Back to Home", "link") +
        "</section>"
      );
    const poet = profile(),
      own = account()?.id === id;
    const banner = ["parchment", "midnight-forest"].includes(poet.banner) ? poet.banner : "default";
    const layout = ["bookshelf", "creative-wall"].includes(poet.layout) ? poet.layout : "default";
    const photo = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(poet.photo)
      ? '<img src="' + safe(poet.photo) + '" alt="' + safe(poet.name) + '’s profile picture">'
      : '<span aria-hidden="true">P</span>';
    return (
      '<div class="poet-page" data-layout="' +
      layout +
      '" data-tab="' +
      tab +
      '"><nav class="poet-breadcrumb" aria-label="Profile navigation">' +
      button("nav:Home", icon("ArrowLeft", 16) + "Reading room", "link") +
      button("sharePoet", icon("Share2", 16) + "Copy profile link", "link") +
      "</nav>" +
      '<header class="card poet-cover"><div class="profile-banner" data-banner="' +
      banner +
      '" aria-hidden="true"></div><div class="poet-identity"><span class="poet-photo">' +
      photo +
      '</span><div class="poet-heading"><p class="eyebrow">A voice in Poetree</p><h1 dir="auto">' +
      safe(poet.name) +
      "</h1>" +
      (poet.bio
        ? '<p class="poet-bio" dir="auto">' + safe(poet.bio) + "</p>"
        : '<p class="poet-bio poet-bio-empty">Rooted in words, connected by stories.</p>') +
      '<p class="poet-counts"><span><b>' +
      (poet.followerCount ?? 0) +
      "</b> followers</span><span><b>" +
      (poet.followingCount ?? 0) +
      '</b> following</span></p></div></div><div class="poet-actions">' +
      controls(own) +
      "</div></header>" +
      '<div class="poet-columns"><section class="poet-writing"><div class="poet-tabs" role="group" aria-label="Profile sections">' +
      [
        ["poems", own ? "My poems" : "Poems"],
        ["titles", "Titles"],
        ["about", "About"],
      ]
        .map(
          ([key, name]) =>
            '<button type="button" data-a="poetTab:' +
            key +
            '" aria-pressed="' +
            (tab === key) +
            '">' +
            name +
            "</button>",
        )
        .join("") +
      "</div>" +
      (tab === "about"
        ? '<section class="card poet-about"><h2>About ' +
          safe(poet.name) +
          '</h2><p dir="auto">' +
          safe(poet.bio || "This poet hasn’t added a bio yet.") +
          "</p><p><strong>Country</strong> · " +
          safe(country(poet.country)) +
          "</p></section>"
        : publications(poet)) +
      (error ? '<p role="alert">' + safe(error) + "</p>" : "") +
      (poet.cursor && tab !== "about"
        ? '<button type="button" class="outline poet-more-poems" data-a="morePoetPoems"' +
          (moreLoading ? " disabled" : "") +
          ">" +
          (moreLoading ? "Loading poems…" : "Load more poems") +
          "</button>"
        : "") +
      "</section>" +
      '<aside class="poet-info card" aria-label="Poet information"><h2>Poet information</h2><dl><div><dt>Country</dt><dd>' +
      safe(country(poet.country)) +
      "</dd></div><div><dt>Followers</dt><dd>" +
      (poet.followerCount ?? 0) +
      "</dd></div><div><dt>Following</dt><dd>" +
      (poet.followingCount ?? 0) +
      "</dd></div></dl>" +
      levelMarkup(poet) +
      '<p class="poet-info-note">A growing collection of words and stories.</p></aside></div></div>'
    );
  }
  async function more() {
    if (moreLoading || !data?.cursor) return;
    moreLoading = true;
    error = "";
    const ticket = generation;
    redraw();
    try {
      const next = await request(
        "/profiles/" + id + "?" + new URLSearchParams({ cursor: data.cursor }),
      );
      if (ticket !== generation) return;
      data = {
        ...next,
        poems: [
          ...new Map(
            [...(data.poems || []), ...(next.poems || [])].map((poem) => [poem.id, poem]),
          ).values(),
        ],
      };
    } catch (failure) {
      if (ticket === generation) error = failure.message;
    } finally {
      if (ticket === generation) {
        moreLoading = false;
        if (active()) redraw();
      }
    }
  }
  function capture(form) {
    const fields = new FormData(form);
    queryDraft = String(fields.get("query") || "").slice(0, 160);
    sortDraft = String(fields.get("sort") || "newest");
  }
  function search(form) {
    capture(form);
    query = queryDraft.trim();
    sort = sortDraft;
    redraw();
  }
  async function share() {
    const url = location.origin + location.pathname + "#poet-" + id;
    try {
      await navigator.clipboard.writeText(url);
      toast("Profile link copied");
    } catch {
      toast("Profile link: " + url);
    }
  }
  return {
    open,
    html,
    capture,
    search,
    refreshOwn: () => {
      if (active() && id === account()?.id) return open(id, false);
    },
    title: () => profile()?.name || "Poet profile",
    isOwn: () => Boolean(id && account()?.id === id),
    changeCounts: (poemId, updates) => {
      const poem = data?.poems?.find((row) => row.id === poemId);
      if (poem) Object.assign(poem, updates);
    },
    actions: {
      reloadPoet: () => open(id, false),
      morePoetPoems: more,
      sharePoet: share,
      poetTab: (value) => {
        if (["poems", "titles", "about"].includes(value)) {
          tab = value;
          redraw();
        }
      },
    },
  };
}
