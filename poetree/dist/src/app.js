import { profileIdFromPath, usernameFromPath } from "./username-routes.js";
import icons from "./icons.js";
import { createClassics } from "./classics.js";
import { createProfilePage, profileIdFromHash } from "./profile-page.js";
import { createFeedback } from "./feedback.js";
import { createPolicyAcceptance } from "./policy-acceptance.js";
async function request(...args) {
  try {
    return await apiRequest(...args);
  } catch (error) {
    if (error.code === "POLICY_ACCEPTANCE_REQUIRED" && account) {
      account.policyAcceptance = { required: true };
      setTimeout(() => {
        void policyAcceptance.open();
      }, 0);
    }
    throw error;
  }
}
import {
  countries,
  finishAuth,
  getAccount,
  hasBackend,
  hasSession,
  request as apiRequest,
  signOut,
  startAuth,
  settingsReturn,
} from "./auth.js";
import { createAccountSettings, accountNotice } from "./account-settings.js";
import { createAccountModeration } from "./account-moderation.js";
import { createPoetry } from "./poetry.js";
import { createWallet } from "./wallet.js";
import { createChat } from "./chat.js";
import { createModeration } from "./moderation.js";
import { createDiscovery } from "./discovery.js";
import { createCompetitions } from "./competitions.js";
import { createNotifications } from "./notifications.js";
import {
  people,
  me,
  rooms,
  prompts,
  writings,
  initial,
  visible,
  flip,
  moderate,
  comment,
  spend,
} from "./data.mjs";
const $ = (s) => document.querySelector(s),
  panel = $("#panel");
const demoKey = "poetree.preview.1";
let key = demoKey;
let state = Object.assign(initial(), JSON.parse(localStorage.getItem(key) || "{}"));
let account = null;
let accountBusy = false;
let settingsContent = "";
let renderedSettingsContent = null;
let page = "Home",
  homeSection = "latest",
  tab = "For you",
  order = "Latest",
  lang = "All languages",
  promptIndex = 0,
  timer,
  chatKey,
  attachment = "",
  selectedPhoto = "",
  query = "";
const imagePath = (n) => "./assets/" + n + ".jpg";
const all = () => [...state.posts, ...writings];
const item = (id) => all().find((p) => p.id === id);
const safe = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}
function button(act, html, css = "", label = "") {
  return `<button type="button" class="${css}" data-a="${act}" ${label ? 'aria-label="' + safe(label) + '" title="' + safe(label) + '"' : ""}>${html}</button>`;
}
const tool = (act, name, label, css = "") => button(act, icon(name), "tool " + css, label);
const tree = '<img src="./assets/tree.svg" alt="">';
const defaultAvatar = (size) =>
  `<span class="avatar avatar-default" style="--size:${size}px"><span aria-hidden="true">P</span></span>`;
const row = (a, b = "", cls = "") => `<div class="row ${cls}">${a}${b}</div>`;
const stack = (title, sub) => `<span class="stack"><b>${title}</b><small>${sub}</small></span>`;
const empty = (t) => `<p class="empty">${t}</p>`;
const allowed = (id) => visible(state, id);
const ids = () => people.map((_, i) => i).filter((i) => i !== me && allowed(i));
const likes = (p) => p.likes + Number(state.liked.includes(p.id));
function avatar(i, size = 42) {
  const src = i === me ? account?.photo : imagePath(i);
  return src
    ? `<span class="avatar" style="--size:${size}px"><img alt="" src="${safe(src)}"></span>`
    : defaultAvatar(size);
}
const displayName = (id) => (id === me && account ? account.name : people[id][0]);
const user = (i, size = 42, sub = "@" + people[i][1]) =>
  button("profile:" + i, avatar(i, size) + stack(safe(displayName(i)), sub), "person");
function follow(i) {
  const yes = state.following.includes(i);
  return i === me
    ? ""
    : button(
        "follow:" + i,
        (yes ? icon("Check", 15) : icon("Plus", 15)) + (yes ? "Following" : "Follow"),
        yes ? "following" : "follow",
      );
}
const leaves = (amount = account?.leaves ?? 0) => icon("Leaf", 18) + amount.toLocaleString("en-US");
const unread = (i) => [0, 1, 4].includes(i) && !state.read.includes(i) && allowed(i);
const countUnread = () => ids().filter(unread).length;
const badge = (n) => (n ? `<span class="badge">${n}</span>` : "");
const navigation = [
  ["Home", "House"],
  ["Explore", "Compass"],
  ["Classics", "BookOpen"],
  ["Messages", "MessageCircle"],
  ["Chat rooms", "MessagesSquare"],
  ["Bookmarks", "Bookmark"],
  ["Competitions", "Trophy"],
  ["Leaderboard", "ChartNoAxesColumn"],
  ["My profile", "UserRound"],
  ["Settings", "Settings"],
];
function nav() {
  return navigation
    .map(
      ([title, name]) =>
        (["Bookmarks", "My profile"].includes(title) ? "<hr>" : "") +
        button(
          "nav:" + title,
          icon(name, 22) +
            title +
            (title === "Messages"
              ? badge(hasBackend ? liveChat.unreadCount() : countUnread())
              : ""),
          title === page || (title === "My profile" && page === "Profile" && profiles.isOwn())
            ? "active"
            : "",
          title,
        ),
    )
    .join("");
}
function top() {
  $("#top").innerHTML = `<div class="bar">
 ${button("nav:Home", tree + "Poetree", "brand")}
 <form id="search" role="search">${icon("Search", 21)}<input aria-label="Search Poetree" placeholder="Search poems, people, and more..." value="${safe(query)}" type="search"><kbd>/</kbd></form>
 <div class="actions">${tool("search", "Search", "Search", "small-screen")}${account ? button("wallet", leaves(), "balance", "Leaves wallet") : hasBackend ? "" : button("demoWallet", leaves(state.leaves), "balance", "Demo Leaves wallet")}
 ${button("write:Poem", icon("Feather", 18) + "Write", "primary write")}
 ${tool("notifications", "Bell", "Notifications", account && liveNotifications.hasUnread() ? "new" : "")}${account ? button("account", avatar(me, 39) + icon("ChevronDown", 16), "account", "Account menu") : button("account", "Log in", "outline auth-entry")}</div></div>`;
  $("#left").innerHTML =
    `<nav aria-label="Main navigation">${nav()}</nav>${setup()}<div class="motto">Rooted in words,<br>connected by stories.</div>`;
  $("#mobile").innerHTML = [
    ["nav:Home", "House", "Home"],
    ["nav:Explore", "Compass", "Explore"],
    ["write:Poem", "Feather", "Write"],
    ["nav:Messages", "MessageCircle", "Messages"],
    ["menu", "Menu", "Menu"],
  ]
    .map(([a, n, t]) => button(a, icon(n, 21) + t, t === page ? "sel" : ""))
    .join("");
}
function setup() {
  if (!account) return "";
  if (!account.country)
    return `<div class="setup"><b>Finish setting up</b><p>Confirm your country.</p>${button("country", "Verify country", "outline")}</div>`;
  if (account.setup) return "";
  return `<div class="setup"><b>Make it yours</b><p>Add a profile picture and a short bio.</p>${button("edit", "Edit profile", "outline")}</div>`;
}
const roomIcon = (i) => `<span class="room r${i}">${icon(rooms[i][1], 21)}</span>`;
const roomRow = (i) =>
  button(
    "room:" + i,
    roomIcon(i) +
      `<b>${rooms[i][0]}</b><small>${hasBackend ? "Official" : '<i class="live"></i>' + rooms[i][2]}</small>`,
    "roomrow",
  );
function right() {
  $("#right").innerHTML =
    `<section class="card side">${row("<h2>Chat rooms</h2>", button("nav:Chat rooms", "View all", "link"))}
 ${rooms
   .slice(0, 4)
   .map((_, i) => roomRow(i))
   .join("")}</section>
 <section class="prompt card">${row(icon("Sparkles", 19) + "<b>Daily prompt</b>", tool("shuffle", "Shuffle", "Another prompt"))}
 <p>${prompts[promptIndex]}</p>${button("prompt", icon("Feather", 17) + "Write a poem", "link")}</section>
 <section class="card side">${row("<h2>Poets to follow</h2>", button("poets", "View all", "link"))}
 ${
   hasBackend
     ? poetry.poetsHTML()
     : [2, 4, 1, 0, 5, 3]
         .filter((i) => allowed(i) && !state.following.includes(i))
         .slice(0, 3)
         .map((i) => row(user(i, 38), follow(i), "suggest"))
         .join("") || empty("You follow everyone here.")
 }</section>`;
}
function composer() {
  return `<section class="card composer">
 ${row(avatar(me, 44), button("write:Post", "What’s on your mind?", "mind"))}
 <div class="choices">${[
   ["Poem", "Feather"],
   ["Story", "BookOpen"],
   ["Blog", "FileText"],
   ["Photo", "Image"],
 ]
   .map(([a, n]) => button("write:" + a, icon(n, 20) + a))
   .join("")}</div></section>`;
}
const tabs = ["For you", "Following", "Poetry", "Social"];
function tabsRow() {
  return `<div class="tabs">${tabs.map((t) => button("tab:" + t, t, tab === t ? "on" : "")).join("")}${tool("filter", "SlidersHorizontal", "Feed options", lang !== "All languages" || order !== "Latest" ? "sel" : "")}</div>`;
}
function post(p) {
  const { id, author: i, type, title, body, time, photo, language } = p;
  const liked = state.liked.includes(id),
    saved = state.saved.includes(id);
  const meta = [time + " ago", type, language]
    .map((s) => "<span>" + safe(s) + "</span>")
    .join("<em>·</em>");
  const lines = body.split("\n");
  const excerpt = type === "Poem" ? lines.slice(0, 4).join("\n") : body.slice(0, 200);
  const more = excerpt !== body;
  const commands =
    button(
      "like:" + id,
      icon("Heart", 21) + likes(p),
      liked ? "liked" : "",
      liked ? "Unlike" : "Like",
    ) +
    button(
      "comment:" + id,
      icon("MessageCircle", 21) + (p.count + (state.comments[id]?.length || 0)),
      "",
      "Comments",
    ) +
    (i !== me ? button("gift:" + i, icon("Gift", 21) + "<span>Gift</span>", "gift") : "") +
    tool("save:" + id, "Bookmark", saved ? "Remove bookmark" : "Bookmark", saved ? "saved" : "") +
    tool("share:" + id, "Share2", "Share");
  return `<article class="card post" id="post-${id}">
 ${row(user(i, 44, meta), follow(i) + tool("more:" + id, "Ellipsis", "More options"), "byline")}
 <div class="text ${id === 0 ? "art" : ""} ${type === "Poem" ? "verse" : ""}">
 ${title ? "<h2>" + button("read:" + id, safe(title)) + "</h2>" : ""}
 <p dir="auto">${safe(excerpt)}${more && type !== "Poem" ? "…" : ""}</p>
 ${more ? button("read:" + id, type === "Poem" ? "Read full poem" : "Continue reading", "read") : ""}
 </div>
 ${photo !== undefined ? button("read:" + id, '<img alt="Photo accompanying the ' + type.toLowerCase() + '" src="' + (typeof photo === "number" ? imagePath(photo) : photo) + '">', "postphoto") : ""}
 <div class="reactions">${commands}</div></article>`;
}
function render() {
  classics.capture();
  document.body.classList.toggle("viewing-profile", page === "Profile" || page === "Settings");
  top();
  right();
  if (page === "Settings") {
    if (!$("#feed .settings-page") || renderedSettingsContent !== settingsContent) {
      $("#feed").innerHTML =
        '<div class="settings-page"><header class="settings-page-header"><h1>Account settings</h1>' +
        button("copySettingsLink", "Copy settings link", "outline") +
        "</header><p>Manage your profile, privacy and account. Settings are private to the signed-in account.</p>" +
        settingsContent +
        "</div>";
      renderedSettingsContent = settingsContent;
    }
    document.title = "Poetree · Account settings";
    return;
  }
  if (page === "Profile") {
    $("#feed").innerHTML = profiles.html();
    document.title = "Poetree · " + profiles.title();
    return;
  }
  if (page === "Classics") {
    $("#feed").innerHTML = classics.html();
    document.title = "Poetree · Classics";
    return;
  }
  if (hasBackend && ((page === "Home" && homeSection === "latest") || page === "Explore")) {
    $("#feed").innerHTML = `<header class="reading-room-header">
      ${row("<h1>" + (page === "Explore" ? "Explore" : "Your reading room") + "</h1>", '<div class="writing-actions">' + button("write:Poem", icon("Feather", 17) + "Write a poem", "primary") + button("write:Post", "Write a post", "outline") + "</div>")}
      ${page === "Explore" ? "<p>Newest poems first</p>" + button("nav:Classics", "Browse classic poetry", "link") : '<div class="tabs">' + button("latestPoems", "Latest writing", "on") + button("followingPoems", "Following") + button("nav:Classics", "Classic poetry") + button("communityDemo", "Community demo") + "</div>"}
    </header>${setup()}${page === "Explore" ? discovery.html() : poetry.feedHTML(false) + classics.homeHTML()}`;
    document.title = "Poetree · " + page;
    return;
  }
  let content = "",
    posts = all().filter((p) => allowed(p.author));
  if (page === "Home") {
    content =
      (hasBackend
        ? '<div class="tabs">' +
          button("latestPoems", "Latest poems") +
          button("communityDemo", "Community demo", "on") +
          "</div>"
        : "") +
      composer() +
      tabsRow();
    if (tab === "Following") posts = posts.filter((p) => state.following.includes(p.author));
    if (tab === "Social") posts = posts.filter((p) => p.type === "Post");
    if (tab === "Poetry") posts = posts.filter((p) => p.type === "Poem");
    if (lang !== "All languages") posts = posts.filter((p) => p.language === lang);
    if (order === "Most liked") posts.sort((a, b) => likes(b) - likes(a));
  } else if (page === "Bookmarks") {
    content = "<h1>Bookmarks</h1>";
    const realBookmarks = poetry.bookmarks();
    if (realBookmarks) content += '<section class="card box">' + realBookmarks + "</section>";
    posts = posts.filter((p) => state.saved.includes(p.id));
  } else if (page === "Explore") {
    const match = (t) => t.toLowerCase().includes(query.toLowerCase());
    const authors = ids().filter((i) => match(people[i].join(" ")));
    content = `<section class="card box">${row("<h1>Explore</h1>", tool("search", "Search", "Search Poetree"))}
 ${query ? row("<span>Results for “" + safe(query) + "”</span>", button("clear", "Clear search", "link")) : ""}
 ${authors
   .slice(0, query ? 6 : 3)
   .map((i) => row(user(i), follow(i), "suggest"))
   .join("")}
 ${!query ? button("poets", "See all poets", "link") : ""}</section>`;
    posts = posts.filter((p) =>
      match([p.title, p.body, p.type, p.language, ...people[p.author]].join(" ")),
    );
  } else if (page === "Leaderboard") {
    posts.sort((a, b) => likes(b) - likes(a));
    content =
      '<section class="card box"><h1>Leaderboard</h1><p>Most liked publications · All time</p>' +
      posts
        .map((p, n) =>
          button(
            "read:" + p.id,
            "<strong>" +
              (n + 1) +
              "</strong>" +
              avatar(p.author, 36) +
              stack(safe(p.title || p.body.slice(0, 25) + "…"), people[p.author][0]) +
              icon("Heart", 17) +
              likes(p),
            "list rank",
          ),
        )
        .join("") +
      "</section>";
    posts = [];
  } else if (page === "Competitions") {
    content =
      `<section class="card box"><h1>Competitions</h1><p>Enter for free or host for 300 Leaves.</p>${button("host", "Host a competition", "primary")}</section>` +
      [...state.hosted, "When the Rain Remembers", "Letters from Home"]
        .map(
          (t, n) =>
            `<section class="card box contest"><h2>${safe(t)}</h2><p>Write a poem inspired by this title. All languages welcome.</p>${state.joined.includes(t) ? "<b>Entry submitted</b>" : button("enter:" + n, "Write an entry", "outline")}</section>`,
        )
        .join("");
    posts = [];
  }
  $("#feed").innerHTML =
    content +
    (posts.map((p, i) => post(p) + (i === 0 && page === "Home" ? setup() : "")).join("") ||
      (["Home", "Explore", "Bookmarks"].includes(page) &&
      !(page === "Bookmarks" && poetry.bookmarks())
        ? empty(
            page === "Bookmarks"
              ? "Bookmark a poem or post to find it here."
              : "No matching posts. Try another feed or explore more poets.",
          )
        : ""));
  document.title = "Poetree · " + page;
}
function toast(message) {
  clearTimeout(timer);
  const host = panel.open ? panel : document.body;
  host.append($("#toast"));
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  timer = setTimeout(() => $("#toast").classList.remove("show"), 2800);
}
function save() {
  try {
    localStorage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    toast("Browser storage is full. Try a smaller photo.");
    return false;
  }
}
function update() {
  save();
  render();
}
function show(title, body, kind = "") {
  document.body.append($("#toast"));
  panel.className = kind;
  panel.innerHTML =
    row('<h2 id="heading">' + safe(title) + "</h2>", tool("close", "X", "Close"), "cap") +
    '<div class="inside">' +
    body +
    "</div>";
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
}
const inputImage =
  '<input type="file" id="upload" accept="image/png,image/jpeg,image/webp" hidden>';
const pickImage = (label, withIcon = true) =>
  '<label class="upload" tabindex="0" aria-label="Upload photo">' +
  (withIcon ? icon("ImagePlus") : "") +
  label +
  inputImage +
  "</label>";
const select = (name, options, val) =>
  `<select name="${name}">${options.map((o) => "<option " + (val === o ? "selected" : "") + ">" + safe(o) + "</option>").join("")}</select>`;

function welcome(message = "") {
  show(
    "Welcome to Poetree",
    `<div class="form"><p>Rooted in words, connected by stories.</p>
     ${message ? '<p class="account-error" role="alert">' + safe(message) + "</p>" : ""}
     ${button("signup", "Create account", "primary")}
     ${button("login", "Log in", "outline")}</div>`,
    "account-dialog",
  );
}

const countryName = (code) => new Intl.DisplayNames(["en"], { type: "region" }).of(code);

function chooseUsername() {
  if (!account) return welcome();
  if (!account.country) return countryCheck();
  if (!policyAcceptance.ensure()) return;
  show(
    account.username ? "Change your username" : "Choose your username",
    '<form id="choose-username" class="form"><label>Username<input name="username" required minlength="3" maxlength="24" pattern="[a-z0-9][a-z0-9_]{1,22}[a-z0-9]" autocomplete="off" autocapitalize="none" placeholder="captain_swapnil" value="' +
      safe(account.username || "") +
      '"></label><p>Your public profile link will be ' +
      safe(location.origin) +
      '/username.</p><small>Use lowercase letters, numbers and underscores. Old username links keep opening your profile and stay reserved for you, including after account deletion. You can switch back to a username you previously used.</small><button class="primary" type="submit">Choose username</button></form>',
    "account-dialog",
  );
}

function countryCheck(error = "", selection = account?.suggestedCountry) {
  if (!account) return welcome();
  if (account.country) return editProfile();
  const message = error.startsWith("This country differs")
    ? "This country differs from your connection’s location."
    : error;
  const options = countries()
    .map(
      ([code, name]) =>
        `<option value="${code}" ${code === selection ? "selected" : ""}>${safe(name)}</option>`,
    )
    .join("");
  show(
    "Verify your country",
    `<form id="verify-country" class="form">
       <p>${error ? "Check your selection or try again on another network." : "Select the country you’re connecting from. We compare it with your network location."}</p>
       <label>Country<select name="country" required aria-describedby="country-help"><option value="">Choose a country</option>${options}</select></label>
       ${message ? '<p class="account-error" id="country-help" role="alert">' + safe(message) + "</p>" : ""}
       <button class="primary">${error ? "Try again" : "Verify country"}</button>
       ${error ? "" : '<small id="country-help">Your verified country will appear on your profile.</small>'}
     </form>`,
    "account-dialog",
  );
  if (error) $("#verify-country select").focus();
}

function editProfile() {
  if (!account) return welcome();
  if (!account.country) return countryCheck();
  selectedPhoto = account.photo;
  const editing = account.setup;
  show(
    editing ? "Edit profile" : "Make it yours",
    `<form id="edit" class="form">
     ${editing ? '<label>Pen name<input name="name" required maxlength="48" value="' + safe(account.name) + '"></label>' : "<p>Add a profile picture and a short bio, or skip this step.</p>"}
     <div class="username-setting"><strong>Profile link</strong>${account.username ? "<p>" + safe(location.origin + "/" + account.username) + "</p>" + button("chooseUsername", "Change username", "outline") : button("chooseUsername", "Choose a username", "outline")}</div>
     <div class="photo-field"><div id="preview">${avatar(me, 48)}</div>
     ${pickImage("Upload picture", false)}<span class="profile-reset" ${selectedPhoto ? "" : "hidden"}>${button("remove", "Use default", "link", "Use default picture")}</span></div>
     <label>Bio<textarea name="bio" dir="auto" placeholder="A few words about you…" maxlength="240" rows="1" aria-describedby="bio-help">${safe(account.bio)}</textarea><small id="bio-help">Optional · 240 characters</small></label>
     <button class="primary">Save profile</button>
     ${editing ? "" : button("skip", "Skip for now", "link skip-profile")}
     </form>`,
    "account-dialog",
  );
}

async function loadAccount() {
  if (accountBusy) return;
  accountBusy = true;
  try {
    await finishAuth();
    if (!hasSession()) return;
    account = await getAccount();
    liveNotifications.start();
    liveChat.startUnread();
    key = demoKey + "." + account.id;
    state = Object.assign(initial(), JSON.parse(localStorage.getItem(key) || "{}"));
    render();
    if (!account.country) countryCheck();
    else if (!account.setup) editProfile();
    else if (account.policyAcceptance?.required) void policyAcceptance.open();
    else if (panel.open && panel.querySelector("#heading")?.textContent === "Account unavailable")
      panel.close();
  } catch (error) {
    if (hasSession()) {
      show(
        "Account unavailable",
        "<p>" +
          safe(error.message) +
          "</p>" +
          row(button("logout", "Log out", "link"), button("retryAccount", "Try again", "primary")),
      );
    } else {
      welcome(error.message);
    }
  } finally {
    accountBusy = false;
  }
}

async function submitAccount(path, method, body, onSuccess) {
  if (accountBusy) return;
  accountBusy = true;
  const form = panel.querySelector("form");
  for (const control of form.elements) control.disabled = true;
  try {
    account = await getAccount(path, method, body);
    render();
    onSuccess();
  } catch (error) {
    if (!hasSession()) {
      account = null;
      key = demoKey;
      state = Object.assign(initial(), JSON.parse(localStorage.getItem(key) || "{}"));
      render();
      welcome(error.message);
    } else {
      if (form.id === "verify-country") {
        countryCheck(error.message, form.elements.country.value);
        return;
      }
      const message = form.querySelector("[role=alert]") || document.createElement("p");
      message.setAttribute("role", "alert");
      message.className = "account-error";
      message.textContent = error.message;
      form.insertBefore(message, form.querySelector("button[type=submit], button.primary"));
    }
  } finally {
    for (const control of form.elements) control.disabled = false;
    accountBusy = false;
  }
}

function verifyCountry(country) {
  return submitAccount("/country", "POST", { country }, editProfile);
}

function saveProfile(profile) {
  return submitAccount("/profile", "PUT", profile, () => {
    panel.close();
    toast("Profile ready");
    void profiles.refreshOwn();
    if (account.policyAcceptance?.required) void policyAcceptance.open();
  });
}

function profile(i) {
  if (i === me && !account) return welcome();
  if (i === me && hasBackend) {
    return account.country ? poetry.openProfile(account.id) : countryCheck();
  }
  if (!allowed(i)) return settings();
  const [name, handle, bio, followers, following] = people[i];
  const n = followers + Number(state.following.includes(i));
  show(
    displayName(i),
    `<div class="profile">${avatar(i, 84)}<h2>${safe(displayName(i))}</h2>${i === me ? "" : "<small>@" + handle + "</small>"}
 <p dir="auto">${safe(i === me ? account.bio : bio)}</p>
 ${i === me && account.country ? "<p><b>Country</b> · " + safe(countryName(account.country)) + "</p>" : ""}
 <p><b>${n.toLocaleString("en-US")}</b> followers &nbsp; <b>${i === me ? following + state.following.length : following}</b> following</p>
 ${i === me ? button("edit", "Edit profile", "primary") + "<p>Level 6 · Growing Tree · " + state.xp + " XP</p>" : row(follow(i) + button("dm:" + i, "Message", "primary"), tool("controls:" + i, "Ellipsis", "Account controls"))}</div>
 <hr><h3>Publications</h3>${
   all()
     .filter((p) => p.author === i)
     .map((p) =>
       button(
         "read:" + p.id,
         stack(safe(p.title || p.body.slice(0, 44)), p.type + " · " + likes(p) + " likes"),
         "list",
       ),
     )
     .join("") || empty("Your writing will appear here.")
 }`,
  );
}
function settings() {
  if (hasBackend) return accountSettings.open();
  show(
    "Settings",
    button("edit", icon("UserRound") + "Edit profile", "list") +
      ["ignored", "blocked"]
        .map(
          (k) =>
            "<h3>" +
            (k === "ignored" ? "Ignored" : "Blocked") +
            " accounts</h3>" +
            (state[k]
              .map((i) =>
                row(
                  avatar(i, 32) + people[i][0],
                  button(k + ":" + i, k === "ignored" ? "Unignore" : "Unblock", "outline"),
                  "suggest",
                ),
              )
              .join("") || "<p>None</p>"),
        )
        .join("") +
      "<hr><p>Poetree saves your account and profile on AWS. Feed activity, conversations and Leaves are part of this browser’s demo.</p>",
  );
}
function controls(i) {
  return (
    button("confirmIgnore:" + i, icon("EyeOff") + "Ignore " + people[i][0], "list") +
    button("confirmBlock:" + i, icon("Ban") + "Block " + people[i][0], "list red")
  );
}
function reader(id, comments = false) {
  const p = item(id);
  if (!p || !allowed(p.author)) return;
  const replies = state.comments[id] || [];
  const sample =
    id === 0
      ? [
          [4, "I read the last two lines twice. What a beautiful way to leave the lake."],
          [3, "“Sunlight learns to linger” sounds like the end of summer."],
        ]
      : [];
  show(
    comments ? "Comments" : p.type,
    `<div class="reading">
 ${row(user(p.author), follow(p.author), "byline")}
 ${comments ? "" : "<h1>" + safe(p.title) + '</h1><p dir="auto">' + safe(p.body) + "</p>" + (p.photo !== undefined ? '<img src="' + (typeof p.photo === "number" ? imagePath(p.photo) : p.photo) + '" alt="Attached photo">' : "")}
 ${comments ? button("read:" + id, safe(p.title || "Read post"), "link") : "<hr>"}
 <h3>Public comments</h3>
 ${
   [...sample, ...replies.map((r) => [me, r])]
     .filter(([n]) => allowed(n))
     .map(([i, r]) => row(avatar(i, 32), stack(people[i][0], safe(r)), "reply"))
     .join("") || empty("Share your thoughts on this piece.")
 }
 <form id="comment" data-id="${id}" class="row entry"><input name="body" placeholder="Write a public comment…" required maxlength="800" aria-label="Write a public comment"><button class="primary" aria-label="Comment">${icon("Send", 18)}</button></form></div>`,
    "reader",
  );
  if (comments) $("#comment input").focus();
}
let contest = "";
function write(type, prompt = "", entry = "") {
  attachment = "";
  contest = entry;
  show(
    entry ? "Competition entry" : "Create",
    `<form id="publish" class="form">
 ${prompt ? "<blockquote>" + safe(prompt) + "</blockquote>" : ""}
 ${row(select("type", entry ? ["Poem"] : ["Poem", "Post", "Story", "Blog"], type === "Photo" ? "Post" : type), '<input name="language" placeholder="Language" aria-label="Language" value="English" maxlength="40" required>')}
 <input name="title" maxlength="100" placeholder="Title" aria-label="Title">
 <textarea name="body" dir="auto" placeholder="Start writing…" maxlength="15000" rows="9" aria-label="Your writing"></textarea>
 <div id="preview"></div>
 ${row(pickImage("Photo"), '<button class="primary">' + (entry ? "Submit entry" : "Publish") + "</button>")}
 </form>`,
    "writer",
  );
  $("#publish select").setAttribute("aria-label", "Publication type");
  updateFields();
  if (type === "Photo") $("#upload").click();
}
function updateFields() {
  const f = $("#publish"),
    post = f.type.value === "Post";
  f.elements.title.hidden = post;
  f.elements.title.required = !post;
  f.body.placeholder = post ? "What’s on your mind?" : "Start writing…";
}
const greetings = [
  "Did you catch the last light on the lake?",
  "What are you working on today?",
  "Hello from Lisbon!",
  "Thanks for reading my story.",
  "I loved your last stanza.",
  "Do you keep a journal?",
];
function thread(k) {
  chatKey = k;
  attachment = "";
  const i = Number(k.slice(1)),
    dm = k.startsWith("d"),
    group = k.startsWith("g");
  if (dm && !allowed(i)) return settings();
  if (dm && !state.read.includes(i)) {
    state.read.push(i);
    update();
  }
  const title = dm ? people[i][0] : group ? state.groups[i].name : rooms[i][0];
  const sample = dm
    ? [[i, greetings[i]]]
    : group
      ? []
      : [
          [
            [0, 1, 3, 4, 5, 2][i],
            [
              "Where do you go to write when you need a change of scenery?",
              "Anyone else writing tonight?",
              "Can we share first drafts here?",
              "Two lines to start us off?",
              "How do you say “dusk” in your language?",
              "What book are you reading?",
            ][i],
          ],
          [
            [1, 3, 4, 5, 2, 0][i],
            [
              "There’s a table by the window at my local library.",
              "Just me and a blank page.",
              "Absolutely. I can read one now.",
              "On the edge of the sheet, a little universe opens.",
              "In Portuguese, we say “crepúsculo”.",
              "A collection of letters.",
            ][i],
          ],
        ];
  const messages = [...sample, ...(state.threads[k] || [])].filter(([i]) => allowed(i));
  show(
    title,
    `<div class="chatinfo">${button(dm || group ? "nav:Messages" : "nav:Chat rooms", dm || group ? "All messages" : "All rooms", "link")}${
      dm
        ? tool("controls:" + i, "Ellipsis", "Account controls")
        : group
          ? "Invited · " +
            state.groups[i].members
              .filter(allowed)
              .map((n) => people[n][0])
              .join(", ")
          : rooms[i][3]
    }</div>
 <div id="history">${messages.map(([id, body, img]) => row(button("profile:" + id, avatar(id, 33), "", people[id][0]), "<div><b>" + people[id][0] + '</b><p dir="auto">' + safe(body) + "</p>" + (img ? '<img alt="Shared photo" src="' + img + '">' : "") + "</div>", "bubble " + (id === me ? "mine" : ""))).join("")}</div>
 <form id="chat"><div id="preview"></div>${row(pickImage("") + '<input name="body" placeholder="Write a message…" maxlength="1500" aria-label="Message">', '<button class="primary" aria-label="Send message">' + icon("Send", 18) + "</button>", "entry")}</form>`,
    "chat",
  );
  $("#upload").setAttribute("aria-label", "Attach photo");
  $("#history").scrollTop = $("#history").scrollHeight;
  $("#chat input[name=body]").focus();
}
function navigate(where, refreshLive = true) {
  panel.close();
  if (hasBackend && where === "Competitions") return liveCompetitions.actions.liveCompetitions();
  if (hasBackend && where === "Leaderboard") return poetry.actions.liveLeaderboard();
  if (hasBackend && where === "Messages") return liveChat.index();
  if (hasBackend && where === "Chat rooms") return liveChat.index(true);
  if (where === "My profile") return profile(me);
  if (where === "Settings") return settings();
  if (where === "Chat rooms")
    return show(
      where,
      rooms.map((_, i) => roomRow(i)).join("") +
        button("plus", icon("Crown") + "Create a room with Poetree Plus", "list gold"),
    );
  if (where === "Messages")
    return show(
      where,
      row("<h3>Conversations</h3>", button("group", "New group", "outline")) +
        (state.groups || [])
          .map((g, i) => button("thread:g" + i, icon("Users") + safe(g.name), "list"))
          .join("") +
        ids()
          .map((i) =>
            button(
              "dm:" + i,
              avatar(i, 38) +
                stack(people[i][0], safe(state.threads["d" + i]?.at(-1)?.[1] ?? greetings[i])) +
                (unread(i) ? '<i class="live"></i>' : ""),
              "list dm",
            ),
          )
          .join(""),
    );
  if (location.pathname !== "/" || page === "Profile") history.pushState(null, "", "/");
  if (where === "Home") {
    homeSection = "latest";
    tab = "For you";
    lang = "All languages";
    order = "Latest";
  }
  query = "";
  if (where === "Explore" && hasBackend) discovery.reset();
  page = where;
  render();
  if (["Home", "Explore"].includes(where) && refreshLive && hasBackend) void poetry.load();
  window.scrollTo(0, 0);
}
function run(act) {
  if (act === "copySettingsLink") {
    void navigator.clipboard.writeText(location.origin + "/settings").then(
      () => toast("Settings link copied. Each visitor sees their own account."),
      () => toast("Copy this page’s address from your browser."),
    );
    return;
  }
  const [a, v, ...extra] = act.split(":"),
    i = Number(v),
    p = item(i);
  if (Object.hasOwn(policyAcceptance.actions, a)) return policyAcceptance.actions[a]();
  if (Object.hasOwn(poetry.actions, a)) return poetry.actions[a](v, extra.join(":"));
  if (Object.hasOwn(profiles.actions, a)) return profiles.actions[a](v);
  if (Object.hasOwn(wallet.actions, a)) return wallet.actions[a](v, extra.join(":"));
  if (Object.hasOwn(liveChat.actions, a)) return liveChat.actions[a](v, extra.join(":"));
  if (Object.hasOwn(liveCompetitions.actions, a)) return liveCompetitions.actions[a](v);
  if (Object.hasOwn(liveNotifications.actions, a)) return liveNotifications.actions[a](v);
  if (Object.hasOwn(moderation.actions, a)) return moderation.actions[a](v);
  if (Object.hasOwn(discovery.actions, a)) return discovery.actions[a](v);
  if (Object.hasOwn(accountSettings.actions, a)) return accountSettings.actions[a](v);
  if (Object.hasOwn(accountModeration.actions, a)) return accountModeration.actions[a](v);
  if (Object.hasOwn(classics.actions, a)) return classics.actions[a](v);
  switch (a) {
    case "readClassic":
      return classics.open(v);
    case "resetClassics":
      classics.reset();
      return render();
    case "feedback":
      return feedback.open();
    case "copyFeedback":
      return feedback.copy();
    case "latestPoems":
      homeSection = "latest";
      render();
      return poetry.load();
    case "communityDemo":
      homeSection = "demo";
      return render();
    case "login":
    case "signup":
      return startAuth(a).catch((error) => welcome(error.message));
    case "logout":
      return signOut();
    case "country":
      return countryCheck();
    case "retryAccount":
      return loadAccount();
    case "close":
      return panel.close();
    case "nav":
      return navigate(v);
    case "skip":
      return saveProfile({ name: account.name, bio: account.bio, photo: account.photo });
    case "menu":
      return show(
        "Poetree",
        "<nav>" +
          nav() +
          "</nav>" +
          setup() +
          button("wallet", icon("Leaf") + "Leaves wallet", "list") +
          '<div class="motto">Rooted in words, connected by stories.</div>',
      );
    case "account":
      if (!account) return hasSession() ? loadAccount() : welcome();
      return show(
        "My account",
        "<p>" +
          safe(account.name) +
          "</p>" +
          (account.country
            ? "<p>Verified country · " + safe(countryName(account.country)) + "</p>"
            : button("country", "Verify country", "list")) +
          button("edit", icon("Pencil") + "Edit profile", "list") +
          button("reviewPolicies", "Policies and acknowledgements", "list") +
          button("wallet", leaves() + " Leaves", "list") +
          button(
            hasBackend ? "liveMembership" : "plus",
            icon("Crown") + "Poetree Premium",
            "list gold",
          ) +
          (account.isModerator ? button("adminReports", "Moderation reports", "list") : "") +
          (account.isModerator ? button("accountModeration", "Account moderation", "list") : "") +
          (account.restriction?.state !== "active" && account.restriction?.state
            ? '<p role="alert">Your account is ' +
              safe(account.restriction.state) +
              ". Review Settings for details.</p>"
            : "") +
          button("nav:Settings", icon("Settings") + "Settings", "list") +
          button("logout", icon("LogOut") + "Log out", "list"),
      );
    case "notifications":
      if (hasBackend) return liveNotifications.open();
      state.notified = true;
      update();
      return show(
        "Notifications",
        [
          [0, "shared a new poem"],
          [1, "shared a new post"],
        ]
          .filter(([id]) => allowed(id))
          .map(([id, t]) => button("read:" + id, avatar(id, 34) + people[id][0] + " " + t, "list"))
          .join("") || empty("You’re all caught up."),
      );
    case "tab":
      tab = v;
      return render();
    case "search":
      show(
        "Search Poetree",
        '<form id="lookup" class="row entry"><input name="term" aria-label="Search" placeholder="Search poems, people, and more…" value="' +
          safe(query) +
          '"><button class="primary">Search</button></form>',
      );
      return $("#lookup input").focus();
    case "clear":
      if (hasBackend) return discovery.actions.clearAwsSearch();
      return navigate("Explore");
    case "filter":
      return show(
        "Feed options",
        '<form id="filters" class="form"><label>Sort by' +
          select("sort", ["Latest", "Most liked"], order) +
          "</label><label>Language" +
          select("language", ["All languages", ...new Set(all().map((p) => p.language))], lang) +
          '</label><button class="primary">Apply</button></form>',
      );
    case "edit":
      return editProfile();
    case "remove":
      selectedPhoto = "";
      $("#upload").value = "";
      $(".profile-reset").hidden = true;
      return ($("#preview").innerHTML = defaultAvatar(48));
    case "chooseUsername":
      return chooseUsername();
    case "profile":
      return profile(i);
    case "poets":
      if (hasBackend) return discovery.actions.browsePoets();
      return show(
        "Discover poets",
        ids()
          .map((id) => row(user(id), follow(id), "suggest"))
          .join("") || empty("No other poets to show."),
      );
    case "follow":
      flip(state.following, i);
      update();
      if (panel.open) {
        if ($("#heading").textContent === "Discover poets") run("poets");
        else if ($(".reading")) reader(Number($("#comment").dataset.id));
        else profile(i);
      }
      return toast(
        state.following.includes(i) ? "Following " + people[i][0] : "Unfollowed " + people[i][0],
      );
    case "read":
    case "comment":
      return reader(i, a === "comment");
    case "like":
    case "save":
      flip(a === "like" ? state.liked : state.saved, i);
      update();
      if (a === "save") toast(state.saved.includes(i) ? "Saved to Bookmarks" : "Bookmark removed");
      return;
    case "share":
      return show(
        "Share publication",
        "<p>" +
          safe(p.title || p.body.slice(0, 60)) +
          "</p>" +
          button(
            "copy:" + i,
            icon("Copy") + "Copy " + (p.author === me ? "text" : "link"),
            "list",
          ) +
          button("sendpost:" + i, icon("MessageCircle") + "Send in a message", "list"),
      );
    case "copy": {
      const url = new URL(location.href);
      url.hash = "read-" + i;
      const text = p.author === me ? [p.title, p.body].join("\n") : url.href;
      return navigator.clipboard
        .writeText(text)
        .then(() => {
          panel.close();
          toast("Copied");
        })
        .catch(() => show("Copy", "<textarea readonly>" + safe(text) + "</textarea>"));
    }
    case "sendpost":
      return show(
        "Send to",
        ids()
          .map((n) => button("sendto:" + i + ":" + n, avatar(n, 36) + people[n][0], "list"))
          .join(""),
      );
    case "sendto": {
      const n = Number(act.split(":")[2]);
      (state.threads["d" + n] ??= []).push([me, [p.title, p.body].join("\n")]);
      update();
      return thread("d" + n);
    }
    case "more":
      return show(
        "Publication options",
        button("profile:" + p.author, icon("UserRound") + "View profile", "list") +
          button("share:" + i, icon("Share2") + "Share", "list") +
          (p.author === me
            ? button("delete:" + i, icon("Trash2") + "Delete publication", "list red")
            : controls(p.author)),
      );
    case "delete":
      return show("Delete publication?", button("erase:" + i, "Confirm deletion", "primary"));
    case "erase":
      state.posts = state.posts.filter((x) => x.id !== i);
      update();
      return panel.close();
    case "controls":
      return show(
        people[i][0],
        button("profile:" + i, icon("UserRound") + "View profile", "list") + controls(i),
      );
    case "confirmIgnore":
    case "confirmBlock": {
      const ignore = a === "confirmIgnore";
      return show(
        (ignore ? "Ignore " : "Block ") + people[i][0] + "?",
        "<p>" +
          (ignore
            ? "Hide their posts, messages and comments without notifying them."
            : "Unfollow this person and hide their profile, posts and messages from your account.") +
          " You can undo this in Settings.</p>" +
          button((ignore ? "ignored:" : "blocked:") + i, ignore ? "Ignore" : "Block", "primary"),
      );
    }
    case "ignored":
    case "blocked":
      moderate(state, i, a);
      update();
      if (!state[a].includes(i)) return settings();
      panel.close();
      return toast("Account " + a);
    case "gift":
      return show(
        "Gift Leaves",
        user(i) +
          '<form class="form" id="gift" data-id="' +
          i +
          '"><p>Available · ' +
          state.leaves +
          ' Leaves</p><label>Leaves to give<input type="number" name="amount" required min="1" max="' +
          state.leaves +
          '" value="' +
          Math.min(10, state.leaves) +
          '"></label><button class="primary" ' +
          (!state.leaves ? "disabled" : "") +
          ">Send gift</button><small>Preview balance only. No real currency changes hands.</small></form>",
      );
    case "wallet":
      if (!hasBackend) return run("demoWallet");
      return wallet.open();
    case "demoWallet":
      return show(
        "Demo Leaves wallet",
        '<h1 class="gold">' +
          leaves(state.leaves) +
          " Leaves</h1><p>Earn 5 Leaves for your first comment on another writer’s poem. Gift Leaves to poets or host a competition.</p><h3>Gift history</h3>" +
          (state.gifts
            .map(([i, n]) => row(people[i][0], "<b>−" + n + "</b>", "suggest"))
            .join("") || empty("No gifts yet.")) +
          "<p>Purchases are unavailable in the design preview.</p>" +
          button("nav:Competitions", "Competitions", "outline"),
      );
    case "plus":
      if (hasBackend) return liveChat.actions.liveMembership();
      return show(
        "Poetree Plus",
        "<p>Members can create public chat rooms, personalize their profiles and read without ads. Joining official rooms is free.</p><small>Subscriptions are unavailable in this design preview.</small>",
      );
    case "room":
      if (hasBackend)
        return liveChat.open(
          "r." + ["cafe", "midnight", "writers", "open-mic", "global", "books"][i],
        );
      return thread("r" + i);
    case "dm":
      return thread("d" + i);
    case "thread":
      return thread(v);
    case "group":
      return show(
        "New group",
        '<form id="group" class="form"><input name="name" placeholder="Group name" aria-label="Group name" maxlength="40" required><b>Invite poets</b>' +
          ids()
            .map(
              (n) =>
                '<label><input type="checkbox" name="members" value="' +
                n +
                '"> ' +
                people[n][0] +
                "</label>",
            )
            .join("") +
          '<button class="primary">Create and invite</button></form>',
      );
    case "write":
      if (v === "Post" && hasBackend) return poetry.actions.writePost();
      if (v === "Poem" && hasBackend && homeSection === "latest") return poetry.write();
      return write(v);
    case "shuffle":
      promptIndex = (promptIndex + 1) % prompts.length;
      return right();
    case "prompt":
      if (hasBackend) return poetry.write(prompts[promptIndex]);
      return write("Poem", prompts[promptIndex]);
    case "enter": {
      const title = [...state.hosted, "When the Rain Remembers", "Letters from Home"][i];
      return write("Poem", title, title);
    }
    case "host":
      return show(
        "Host a competition",
        '<form id="host" class="form"><label>Poetry theme<input name="name" required maxlength="70"></label><p>Hosting costs 300 Leaves. Your balance is ' +
          state.leaves +
          '.</p><button class="primary" ' +
          (state.leaves < 300 ? "disabled" : "") +
          ">Host for 300 Leaves</button></form>",
      );
  }
}
panel.addEventListener("close", () => document.body.append($("#toast")));
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-a]");
  if (btn) run(btn.dataset.a);
  if (e.target === panel) {
    const b = panel.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      panel.close();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !panel.open && !e.target.matches("input,textarea")) {
    e.preventDefault();
    if (innerWidth < 780) run("search");
    else $("#search input").focus();
  }
  if (e.key === "Enter" && e.target.matches("label.upload")) $("#upload").click();
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.matches("form[data-classic-comment]")) return classics.postComment(e.target);
  const f = e.target,
    fd = new FormData(f),
    get = (n) => String(fd.get(n) || "").trim(),
    id = Number(f.dataset.id),
    body = get("body");
  switch (f.id) {
    case "chat-moderation":
      return liveChat.saveModeration(f);
    case "choose-username":
      return submitAccount("/username", "PUT", { username: get("username").toLowerCase() }, () => {
        void profiles.refreshOwn();
        if (page === "Settings") {
          panel.close();
          void accountSettings.open("Username updated. Your old links still work.");
        } else editProfile(Boolean(account.setup));
      });
    case "profile-poem-search":
      return profiles.search(f);
    case "classic-search":
      classics.search(f);
      return render();
    case "feedback-form":
      return feedback.prepare(f);
    case "policy-acceptance":
      return policyAcceptance.submit(f);
    case "lookup":
    case "search":
      query = f.id === "lookup" ? get("term") : $("#search input").value.trim();
      if (hasBackend) return discovery.start(query);
      page = "Explore";
      window.scrollTo(0, 0);
      break;
    case "filters":
      lang = get("language");
      order = get("sort");
      break;
    case "edit":
      return saveProfile({
        name: get("name") || account.name,
        photo: selectedPhoto,
        bio: get("bio"),
      });
    case "verify-country":
      return verifyCountry(get("country"));
    case "comment":
      if (!body) return;
      const reward = comment(state, item(id), body);
      update();
      reader(id, true);
      if (reward) toast("+5 Leaves for commenting");
      return;
    case "gift": {
      const amount = Number(get("amount"));
      if (!spend(state, amount)) return;
      state.gifts.unshift([id, amount]);
      toast("Gift sent to " + people[id][0]);
      break;
    }
    case "group": {
      const members = fd.getAll("members").map(Number);
      if (!members.length || !get("name"))
        return toast("Name your group and choose at least one poet.");
      (state.groups ??= []).push({ name: get("name"), members });
      save();
      return thread("g" + (state.groups.length - 1));
    }
    case "chat":
      if (!body && !attachment) return;
      (state.threads[chatKey] ??= []).push([me, body, attachment]);
      save();
      return thread(chatKey);
    case "host":
      if (!get("name") || !spend(state, 300)) return;
      state.hosted.unshift(get("name"));
      break;
    case "publish": {
      if (!body && !attachment) return toast("Add some writing or a photo.");
      const type = get("type");
      if (type !== "Post" && (!get("title") || !body))
        return toast("Add a title and your writing.");
      state.posts.unshift({
        author: me,
        type,
        title: type === "Post" ? "" : get("title"),
        body,
        photo: attachment || undefined,
        id: Date.now(),
        likes: 0,
        count: 0,
        time: "a moment",
        language: get("language") || "English",
      });
      if (contest) state.joined.push(contest);
      state.xp += type === "Poem" ? 15 : type === "Story" ? 20 : type === "Blog" ? 10 : 0;
      save();
      navigate("Home");
      return toast(contest ? "Entry submitted" : "Published to your feed");
    }
    case "poem-studio":
      return poetry.publish();
    case "poem-themes":
      return poetry.saveThemes(f);
    case "aws-search":
      return discovery.submit(f);
    case "account-preferences":
      return accountSettings.save(f);
    case "account-review-lookup":
      return accountModeration.lookup(f);
    case "account-review-action":
      return accountModeration.save(f);
    case "account-password":
      return accountSettings.security(f, "password");
    case "account-email":
      return accountSettings.security(f, "email");
    case "account-email-code":
      return accountSettings.security(f, "code");
    case "account-delete":
      return accountSettings.deleteAccount(f);
    case "poem-comment":
      return poetry.postComment(f.dataset.id);
    case "send-leaves":
      return wallet.send(f);
    case "live-message":
      return liveChat.send(f);
    case "create-live-group":
      return liveChat.create(f);
    case "create-public-room":
      return liveChat.publishRoom(f);
    case "report-content":
      return moderation.send(f);
    case "moderation-decision":
      return moderation.review(f);
    case "moderation-filter":
      return moderation.filter(f);
    case "host-live-competition":
      return liveCompetitions.host(f);
    case "enter-live-competition":
      return liveCompetitions.submit(f);
    case "award-live-competition":
      return liveCompetitions.award(f);
  }
  panel.close();
  update();
});
document.addEventListener("change", async (e) => {
  if (e.target.form?.id === "aws-search" && e.target.name === "kind")
    return discovery.changeKind(e.target.form);
  if (e.target.id === "chat-image-file") return liveChat.pick(e.target.files?.[0]);
  if (e.target.matches("#publish select")) return updateFields();
  const file = e.target.files?.[0];
  if (!file) return;
  const form = e.target.form;
  if (!["image/jpeg", "image/webp", "image/png"].includes(file.type) || file.size > 10000000)
    return toast("Choose a JPG, PNG or WebP under 10 MB.");
  try {
    const bitmap = await createImageBitmap(file);
    if (!form.isConnected) return bitmap.close();
    const canvas = document.createElement("canvas"),
      ratio = Math.min(
        1,
        (form.id === "edit" ? 360 : 1000) / Math.max(bitmap.width, bitmap.height),
      );
    canvas.width = bitmap.width * ratio;
    canvas.height = bitmap.height * ratio;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const result = canvas.toDataURL("image/jpeg", 0.83);
    if (form.id === "edit" && result.length > 145000)
      return toast("Choose a smaller profile photo.");
    if (form.id === "edit") {
      selectedPhoto = result;
      form.querySelector(".profile-reset").hidden = false;
    } else attachment = result;
    $("#preview").innerHTML = '<img src="' + result + '" alt="Selected photo">';
  } catch {
    toast("This photo could not be opened. Try another file.");
  }
});
const poetry = createPoetry({
  viewProfile: (id) => profiles.open(id),
  onPoemCounts: (id, updates) => profiles.changeCounts(id, updates),
  onPublicationDeleted: (id) => profiles.removePublication(id),
  request,
  button,
  icon,
  safe,
  show,
  toast,
  panel,
  redraw: render,
  save,
  state: () => state,
  account: () => account,
  accountMenu: () => run("account"),
  verifyCountry: countryCheck,
  policyGate: () => policyAcceptance.ensure(),
  goHome: () => navigate("Home", false),
  setLeaves: (value) => {
    if (account) account.leaves = value;
  },
});
const profiles = createProfilePage({
  request,
  safe,
  button,
  icon,
  account: () => account,
  panel,
  activate: () => {
    liveChat.stop();
    page = "Profile";
  },
  active: () => page === "Profile",
  redraw: render,
  levelMarkup: (profile) => poetry.levelMarkup(profile),
  likeButton: (poem) => poetry.likeButton(poem),
  toast,
});
const wallet = createWallet({
  request,
  button,
  icon,
  safe,
  show,
  toast,
  panel,
  account: () => account,
  accountMenu: () => run("account"),
  verifyCountry: countryCheck,
  setLeaves: (value) => {
    if (account) {
      account.leaves = value;
      render();
    }
  },
});
const liveChat = createChat({
  icon,
  request,
  unreadChanged: top,
  button,
  safe,
  show,
  toast,
  panel,
  account: () => account,
  accountMenu: () => run("account"),
  verifyCountry: countryCheck,
  policyGate: () => policyAcceptance.ensure(),
});
const liveCompetitions = createCompetitions({
  request,
  button,
  safe,
  show,
  toast,
  panel,
  account: () => account,
  accountMenu: () => run("account"),
  verifyCountry: countryCheck,
  setLeaves: (value) => {
    if (account) {
      account.leaves = value;
      render();
    }
  },
});
const liveNotifications = createNotifications({
  request,
  button,
  safe,
  show,
  panel,
  run,
  account: () => account,
  accountMenu: () => run("account"),
  redraw: render,
});
const moderation = createModeration({
  request,
  button,
  safe,
  show,
  panel,
  account: () => account,
  accountMenu: () => run("account"),
  verifyCountry: countryCheck,
});
const accountModeration = createAccountModeration({
  request,
  button,
  safe,
  show,
  panel,
  account: () => account,
});
const discovery = createDiscovery({
  request,
  button,
  safe,
  redraw: render,
  account: () => account,
  poetry,
  reveal: (q) => {
    if (location.pathname !== "/" || page === "Profile") history.pushState(null, "", "/");
    query = q;
    page = "Explore";
    panel.close();
    window.scrollTo(0, 0);
    render();
  },
});
const accountSettings = createAccountSettings({
  request,
  button,
  safe,
  show,
  panel,
  account: () => account,
  isPageActive: () => page === "Settings",
  showPage: (content) => {
    panel.close();
    liveChat.stop();
    if (location.pathname !== "/settings" || location.hash)
      history.pushState(null, "", "/settings");
    if (page !== "Settings") window.scrollTo(0, 0);
    page = "Settings";
    settingsContent = content;
    render();
  },
  onDeleted: () => {
    localStorage.removeItem(key);
    account = null;
    key = demoKey;
    state = initial();
  },
});
const policyAcceptance = createPolicyAcceptance({
  request,
  safe,
  button,
  show,
  panel,
  account: () => account,
  beforeOpen: () => {
    poetry.capture();
    liveChat.stop();
  },
  accepted: () => {
    render();
    toast("Policies acknowledged. You can publish and chat.");
    if (usernameFromPath(location.pathname) || profileIdFromHash(location.hash)) shared();
  },
});

const classics = createClassics({
  safe,
  button,
  request,
  enabled: hasBackend,
  account: () => account,
  accountMenu: () => run("account"),
  verifyCountry: countryCheck,
  policyGate: () => policyAcceptance.ensure(),
  toast,
  navigate: () => run("nav:Classics"),
  setLeaves: (leaves) => {
    if (account) account.leaves = leaves;
    render();
  },
});
const feedback = createFeedback({
  show,
  safe,
  button,
  panel,
  toast,
  beforeOpen: () => {
    poetry.capture();
    liveChat.stop();
  },
});
const feedbackButton = $("#feedback-button");
if (feedbackButton) feedbackButton.disabled = false;

document.addEventListener("input", (event) => {
  if (event.target.form?.id === "profile-poem-search") profiles.capture(event.target.form);
  if (event.target.form?.id === "classic-search") classics.captureSearch(event.target.form);
  if (event.target.form?.id === "aws-search") discovery.capture(event.target.form);
  if (event.target.form?.id === "poem-studio") poetry.capture();
});
render();
if (hasBackend) void poetry.load();
function shared() {
  if (/^\/settings\/?$/.test(location.pathname) && !location.hash) {
    void accountSettings.open();
    return;
  }
  const poetId = profileIdFromPath(location.pathname) || profileIdFromHash(location.hash);
  if (poetId) {
    void profiles.open(poetId, false);
    return;
  }
  if (location.hash.startsWith("#classic-")) {
    classics.open(location.hash.slice(9));
    return;
  }
  if (location.hash.startsWith("#poem-")) {
    if (hasBackend) void poetry.open(location.hash.slice(6));
    return;
  }
  const id = Number(location.hash.split("read-")[1]);
  if (Number.isInteger(id)) reader(id);
  else if (usernameFromPath(location.pathname))
    void profiles.openUsername(usernameFromPath(location.pathname));
  else if (["Profile", "Settings"].includes(page) && !location.hash) navigate("Home", false);
}
window.addEventListener("hashchange", shared);
window.addEventListener("popstate", () => {
  if (!location.hash) shared();
});
void loadAccount().then(() => {
  const notice = accountNotice();
  if (notice) {
    show("Account update", "<p>" + safe(notice) + "</p>" + button("login", "Sign in", "primary"));
    return;
  }
  if (settingsReturn() && account) {
    void accountSettings.open();
    return;
  }
  if (!panel.open) shared();
});
