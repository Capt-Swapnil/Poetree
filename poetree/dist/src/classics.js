import { classicPoems, findClassics } from "./classics-data.js";

export function createClassics({ safe, button, show, beforeOpen }) {
  let query = "",
    author = "all";
  function card(poem) {
    return (
      '<article class="card classic-card"><span class="classic-label">Classic · Public domain</span><h2>' +
      button("readClassic:" + poem.id, safe(poem.title)) +
      '</h2><p class="classic-author">' +
      safe(poem.author) +
      '</p><p class="classic-excerpt">' +
      safe(poem.stanzas[0].split("\n").slice(0, 4).join("\n")) +
      '</p><div class="poem-themes">' +
      poem.themes.map((theme) => "<span>" + safe(theme) + "</span>").join("") +
      "</div>" +
      button("readClassic:" + poem.id, "Read poem", "outline") +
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
      safe(query) +
      '" placeholder="Poem, poet or theme"></label><label>Poet<select name="author"><option value="all">All poets</option>' +
      [...new Set(classicPoems.map((p) => p.author))]
        .map(
          (name) =>
            "<option" + (name === author ? " selected" : "") + ">" + safe(name) + "</option>",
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
  function open(id) {
    const poem = classicPoems.find((p) => p.id === id);
    if (!poem) return;
    beforeOpen();
    const notice =
      poem.sourceName === "Project Gutenberg"
        ? '<p class="classic-source-notice">This eBook is for the use of anyone anywhere in the United States and most other parts of the world at no cost and with almost no restrictions whatsoever. You may copy it, give it away or re-use it under the terms of the <a href="https://www.gutenberg.org/policy/license.html" target="_blank" rel="noopener">Project Gutenberg License</a> included with this eBook or online at www.gutenberg.org. If you are not located in the United States, you will have to check the laws of the country where you are located before using this eBook.</p>'
        : "";
    show(
      poem.title,
      '<article class="classic-reader"><p class="classic-label">Poetree Classics · Public domain</p><p class="classic-reader-author">By ' +
        safe(poem.author) +
        '</p><p class="classic-note">' +
        safe(poem.note) +
        '</p><div class="classic-verse" lang="en">' +
        poem.stanzas.map((stanza) => "<p>" + safe(stanza) + "</p>").join("") +
        '</div><section class="classic-source"><h3>Source edition</h3><p>' +
        safe(poem.edition) +
        '</p><a href="' +
        safe(poem.source) +
        '" target="_blank" rel="noopener">Read the source at ' +
        safe(poem.sourceName) +
        "</a>" +
        notice +
        "</section></article>",
      "classic-dialog",
    );
    history.replaceState(null, "", "#classic-" + poem.id);
  }
  function search(form) {
    const fields = new FormData(form);
    query = String(fields.get("query") || "").slice(0, 160);
    author = String(fields.get("author") || "all");
  }
  function reset() {
    query = "";
    author = "all";
  }
  return { html, homeHTML, open, search, reset };
}
