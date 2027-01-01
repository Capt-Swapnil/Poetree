// Isolated profile fixtures. All AWS traffic is intercepted; no users/data are changed.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { readFileSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");
const config = JSON.parse(readFileSync(join(__dirname, "../netlify/public-config.json")));
const home = process.env.POETREE_QA_ORIGIN || "http://127.0.0.1:4173/";
const ids = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
];
let browser,
  stage = "setup";
(async () => {
  const errors = [];
  const socialPosts = [];
  const aliases = new Set();
  const likes = new Map(),
    comments = new Map();
  const member = {
    id: "reader",
    name: "Layout Reader",
    country: "IN",
    setup: true,
    bio: "My own writing room.",
    photo: "",
    leaves: 50,
    policyAcceptance: { required: false },
    ignoredUsers: [],
    blockedUsers: [],
    followingUsers: [],
  };
  const relation = { following: false, ignored: false, blocked: false, blockedByOther: false };
  const poems = ["Under the Neem", "The Empty Platform", "Paper Boats", "A Small Light"].map(
    (title, index) => ({
      id: ids[index],
      title,
      language: "English",
      createdAt: new Date(Date.UTC(2026, 11, 31 - index)).toISOString(),
      body: "Morning settles on the window.\nA cup grows quiet in my hands.\nThe street begins another story.\nI leave a little room for words.\nThe final line remains visible.",
      likeCount: 9 - index,
      commentCount: index + 1,
    }),
  );
  const photo =
    "data:image/jpeg;base64," +
    readFileSync(join(__dirname, "../dist/assets/8.jpg")).toString("base64");
  async function fixtures(route) {
    const req = route.request(),
      url = new URL(req.url()),
      rawPath = url.pathname;
    let path = rawPath;
    if (path === "/usernames/mira_words") path = "/profiles/mira";
    if (aliases.has(path.slice("/usernames/".length)) && path.startsWith("/usernames/"))
      path = "/profiles/reader";
    let data = {},
      status = 200;
    if (path === "/account") data = member;
    else if (path === "/account/settings") {
      if (req.method() === "PUT") Object.assign(member, req.postDataJSON());
      data = {
        email: "fictional@example.com",
        dmPolicy: member.dmPolicy || "everyone",
        groupInvites: "everyone",
        privateImages: true,
        recentAuthentication: false,
      };
    } else if (path === "/account/username" && req.method() === "PUT") {
      const username = req.postDataJSON().username;
      if (username === "taken_name") {
        status = 409;
        data = { error: "That username is unavailable." };
      } else {
        aliases.add(username);
        member.username = username;
        data = member;
      }
    } else if (path === "/account/profile" && req.method() === "PUT") {
      Object.assign(member, req.postDataJSON());
      data = member;
    } else if (path === "/notifications") data = { notifications: [] };
    else if (path === "/poems" && req.method() === "POST") {
      const post = {
        ...req.postDataJSON(),
        authorId: member.id,
        authorName: member.name,
        createdAt: new Date().toISOString(),
        likeCount: 0,
        commentCount: 0,
      };
      socialPosts.unshift(post);
      data = { poem: post };
    } else if (path === "/poems")
      data = {
        poems: [
          ...socialPosts,
          {
            ...poems[0],
            authorId: "mira",
            authorName: "Mira Anand",
            excerpt: "Morning settles on the window.",
          },
        ],
        cursor: null,
      };
    else if (path === "/profiles/mira" || path === "/profiles/reader") {
      const own = path.endsWith("reader");
      data = {
        id: own ? "reader" : "mira",
        username: own ? member.username : "mira_words",
        posts: own ? socialPosts : [],
        name: own ? member.name : "Mira Anand",
        country: "IN",
        bio: own
          ? member.bio
          : "Collecting small moments, one poem at a time.\nWriting in English and Hindi.",
        photo: own ? member.photo : photo,
        followerCount: own ? 2 : 9 + Number(relation.following),
        followingCount: own ? 1 : 23,
        xp: 370,
        level: 3,
        levelName: "Seedling",
        levelStart: 300,
        nextLevelXp: 600,
        banner: "parchment",
        layout: "default",
        poems: own ? [] : url.searchParams.has("cursor") ? poems.slice(2) : poems.slice(0, 3),
        cursor: !own && !url.searchParams.has("cursor") ? "next-fixture" : null,
      };
    } else if (path === "/relationships/mira") {
      if (req.method() === "PUT") {
        const value = req.postDataJSON(),
          key = { follow: "following", ignore: "ignored", block: "blocked" }[value.action];
        relation[key] = value.enabled;
        if (value.action === "block" && value.enabled) relation.following = false;
        member.ignoredUsers = relation.ignored ? ["mira"] : [];
        member.blockedUsers = relation.blocked ? ["mira"] : [];
      }
      data = relation;
    } else if (/^\/poems\/.+\/comments$/.test(path)) {
      const poem = poems.find((row) => path.includes(row.id)) || poems[0];
      if (req.method() === "POST") {
        const payload = req.postDataJSON(),
          comment = {
            ...payload,
            authorId: "reader",
            authorName: member.name,
            entry: "C#fixture",
            createdAt: new Date().toISOString(),
          };
        comments.set(poem.id, [comment]);
        poem.commentCount++;
        member.leaves += 5;
        data = {
          comment,
          earned: 5,
          leaves: member.leaves,
          commentCount: poem.commentCount,
          likeCount: poem.likeCount,
        };
      } else
        data = {
          comments: comments.get(poem.id) || [],
          likeCount: poem.likeCount,
          commentCount: poem.commentCount,
        };
    } else if (/^\/poems\/.+\/like$/.test(path)) {
      const poem = poems.find((row) => path.includes(row.id)) || poems[0];
      if (req.method() === "PUT") {
        const next = req.postDataJSON().liked;
        if (Boolean(likes.get(poem.id)) !== next) poem.likeCount += next ? 1 : -1;
        likes.set(poem.id, next);
      }
      data = {
        liked: Boolean(likes.get(poem.id)),
        likeCount: poem.likeCount,
        commentCount: poem.commentCount,
      };
    } else if (path.startsWith("/poems/"))
      data = { poem: { ...poems[0], authorId: "mira", authorName: "Mira Anand" } };
    else {
      status = 404;
      data = { error: "Profile unavailable." };
    }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
  }
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await context.addInitScript(() =>
    sessionStorage.setItem("poetree.account.session", "isolated-profile-fixture"),
  );
  await context.route(config.accountOrigin + "/**", fixtures);
  const local = ["127.0.0.1", "localhost"].includes(new URL(home).hostname);
  if (local)
    await context.route(new URL(home).origin + "/**", async (route) => {
      if (
        route.request().resourceType() === "document" &&
        /^\/(?:[a-z0-9_]+|profiles\/[A-Za-z0-9_-]+)$/.test(new URL(route.request().url()).pathname)
      )
        return route.fulfill({
          contentType: "text/html",
          body: readFileSync(join(__dirname, "../dist/index.html")),
        });
      return route.continue();
    });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  const heading = page.locator("#feed h1"),
    rows = page.locator(".poet-publication");
  const noOverflow = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  stage = "profile click opens a page";
  await page.goto(home);
  await page.locator("#top .account").waitFor();
  await page.locator('.poem-card [data-a="publicProfile:mira"]').click();
  await heading.filter({ hasText: "Mira Anand" }).waitFor();
  assert.ok(page.url().endsWith("/mira_words"));
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.equal(await rows.count(), 3);
  assert.ok((await rows.first().textContent()).includes("The final line remains visible."));
  assert.ok((await page.locator(".poet-info").textContent()).includes("India"));
  assert.equal(await page.locator(".poet-photo img").count(), 1);
  stage = "profile poem likes and comments";
  await rows.first().locator(".poem-like").click();
  await rows.first().locator('.poem-like[aria-pressed="true"]').waitFor();
  assert.ok((await rows.first().locator("footer").textContent()).includes("10 likes"));
  await rows.first().locator('[data-a^="readComments:"]').click();
  await page.locator("#poem-comment textarea").fill("A thoughtful closing line.");
  await page.locator("#poem-comment button[type=submit]").click();
  await page
    .locator(".public-comment p")
    .filter({ hasText: "A thoughtful closing line." })
    .waitFor();
  await page.keyboard.press("Escape");
  assert.ok((await rows.first().locator("footer").textContent()).includes("2 comments"));
  stage = "pagination, titles, search and ordering";
  await page.getByRole("button", { name: "Load more writing", exact: true }).click();
  await rows.nth(3).waitFor();
  assert.equal(await rows.count(), 4);
  await page.locator('[data-a="poetTab:titles"]').click();
  assert.equal(await page.locator(".poet-publication .poem-verse").count(), 0);
  await page.locator("#profile-poem-search input").fill("platform");
  await page.locator("#profile-poem-search button").click();
  assert.equal(await rows.count(), 1);
  assert.ok((await rows.first().textContent()).includes("The Empty Platform"));
  await page.locator("#profile-poem-search input").fill("");
  await page.locator("#profile-poem-search select").selectOption("title");
  await page.locator("#profile-poem-search button").click();
  assert.ok((await rows.first().textContent()).includes("A Small Light"));
  await page.locator('[data-a="poetTab:about"]').click();
  await page.getByRole("heading", { name: "About Mira Anand", exact: true }).waitFor();
  stage = "follow, ignore and block";
  await page.getByRole("button", { name: "Follow", exact: true }).click();
  await page.getByRole("button", { name: "Following", exact: true }).waitFor();
  assert.ok((await page.locator(".poet-counts").textContent()).includes("10 followers"));
  await page.locator(".poet-more summary").click();
  await page.getByRole("button", { name: "Ignore poet", exact: true }).click();
  await heading.filter({ hasText: "Mira Anand" }).waitFor();
  await page.locator(".poet-more summary").click();
  await page.getByRole("button", { name: "Unignore poet", exact: true }).waitFor();
  await page.getByRole("button", { name: "Block poet", exact: true }).click();
  await page.locator(".poet-contact-note").waitFor();
  assert.equal(await page.locator('.poet-actions [data-a="liveDm:mira"]').count(), 0);
  await page.locator(".poet-more summary").click();
  await page.getByRole("button", { name: "Unblock poet", exact: true }).click();
  await page.getByRole("button", { name: "Follow", exact: true }).waitFor();
  stage = "share, history and reload";
  await page.getByRole("button", { name: "Copy profile link", exact: true }).click();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    new URL(home).origin + "/mira_words",
  );
  await page.locator('.poet-breadcrumb [data-a="nav:Home"]').click();
  assert.equal(new URL(page.url()).hash, "");
  await page.goBack();
  await heading.filter({ hasText: "Mira Anand" }).waitFor();
  await page.reload();
  await heading.filter({ hasText: "Mira Anand" }).waitFor();
  const output = process.env.POETREE_QA_OUTPUT;
  if (output) mkdirSync(output, { recursive: true });
  for (const width of [1440, 390, 320]) {
    stage = "layout at " + width;
    await page.setViewportSize({ width, height: 1000 });
    await noOverflow();
    assert.ok(await page.locator(".poet-info").isVisible());
    if (output && width !== 320)
      await page.screenshot({ path: join(output, "poetree-profile-page-" + width + ".png") });
  }
  stage = "own profile click without username";
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(home);
  await page.locator('#left [data-a="nav:My profile"]').click();
  await page.waitForURL((url) => url.pathname === "/profiles/reader");
  await page.reload();
  stage = "owner editing";
  await heading.filter({ hasText: "Layout Reader" }).waitFor();
  await page.getByRole("button", { name: "Choose username", exact: true }).click();
  await page.locator("#choose-username input").fill("taken_name");
  await page.locator("#choose-username button[type=submit]").click();
  await page.locator("#choose-username [role=alert]").waitFor();
  await page.locator("#choose-username input").fill("layout_reader");
  await page.locator("#choose-username button[type=submit]").click();
  await page.waitForURL((url) => url.pathname === "/layout_reader");
  await page.locator("#edit").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  await page.locator("#edit textarea").fill("An updated profile bio.");
  await page.locator("#edit button[type=submit], #edit button.primary").first().click();
  await page.locator(".poet-bio").filter({ hasText: "An updated profile bio." }).waitFor();
  stage = "own profile and AWS-backed social post UI";
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#top [data-a="write:Poem"]').click();
  await page.locator('#poem-studio input[name="title"]').fill("An unfinished poem");
  await page.locator("#poem-studio textarea").fill("Keep my poem draft while I publish a post.");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Write a post", exact: true }).click();
  await page.locator("#poem-studio textarea").fill("A new public update from my writing desk.");
  await page.getByRole("button", { name: "Review post", exact: true }).click();
  await page.getByRole("button", { name: "Publish post", exact: true }).click();
  await page
    .locator(".poem-card .social-post-body")
    .filter({ hasText: "A new public update" })
    .waitFor();
  await page.locator('#top [data-a="write:Poem"]').click();
  assert.equal(
    await page.locator('#poem-studio input[name="title"]').inputValue(),
    "An unfinished poem",
  );
  assert.equal(
    await page.locator("#poem-studio textarea").inputValue(),
    "Keep my poem draft while I publish a post.",
  );
  await page.keyboard.press("Escape");
  await page.locator('#left [data-a="nav:My profile"]').click();
  await page.waitForURL((url) => url.pathname === "/layout_reader");
  await page.locator('[data-a="poetTab:posts"]').click();
  await page
    .locator(".poet-publication .social-post-body")
    .filter({ hasText: "A new public update" })
    .waitFor();
  await page.reload();
  await heading.filter({ hasText: "Layout Reader" }).waitFor();
  await page.locator('[data-a="poetTab:posts"]').click();
  await page
    .locator(".poet-publication .social-post-body")
    .filter({ hasText: "A new public update" })
    .waitFor();
  if (output) await page.screenshot({ path: join(output, "poetree-own-profile-posts.png") });
  stage = "dedicated settings and username changes";
  await page.locator('#left [data-a="nav:Settings"]').click();
  await page.waitForURL((url) => url.pathname === "/settings");
  await page.locator("#account-preferences").waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await page.reload();
  await page.locator("#account-preferences").waitFor();
  await page.locator('[name="dmPolicy"]').selectOption("following");
  await page.getByRole("button", { name: "Save privacy settings", exact: true }).click();
  await page.getByText("Privacy settings saved.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Change username", exact: true }).click();
  await page.locator("#choose-username input").fill("taken_name");
  await page.locator("#choose-username button[type=submit]").click();
  await page.locator("#choose-username [role=alert]").waitFor();
  await page.locator("#choose-username input").fill("reader_poetry");
  await page.locator("#choose-username button[type=submit]").click();
  await page.getByText("Username updated. Your old links still work.", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/settings");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    await noOverflow();
    if (output && width !== 320)
      await page.screenshot({ path: join(output, "poetree-settings-" + width + ".png") });
  }
  await page.goto(home + "layout_reader");
  await page.waitForURL((url) => url.pathname === "/reader_poetry");
  await heading.filter({ hasText: "Layout Reader" }).waitFor();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#left [data-a="nav:Settings"]').click();
  await page.locator("#account-preferences").waitFor();
  await page.goBack();
  await heading.filter({ hasText: "Layout Reader" }).waitFor();
  await page.goForward();
  await page.locator("#account-preferences").waitFor();
  stage = "anonymous direct link and unavailable profile";
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await guestContext.route(config.accountOrigin + "/**", fixtures);
  if (local)
    await guestContext.route(new URL(home).origin + "/**", async (route) => {
      if (
        route.request().resourceType() === "document" &&
        /^\/(?:[a-z0-9_]+|profiles\/[A-Za-z0-9_-]+)$/.test(new URL(route.request().url()).pathname)
      )
        return route.fulfill({
          contentType: "text/html",
          body: readFileSync(join(__dirname, "../dist/index.html")),
        });
      return route.continue();
    });
  const guest = await guestContext.newPage();
  guest.on("pageerror", (error) => errors.push(error.message));
  await guest.goto(home + "settings");
  await guest.locator("#feed").getByText("Sign in to manage", { exact: false }).waitFor();
  assert.equal(await guest.locator("#account-preferences").count(), 0);
  assert.equal(await guest.getByText("fictional@example.com").count(), 0);
  await guest.goto(home + "#poet-mira");
  await guest.locator("#feed h1").filter({ hasText: "Mira Anand" }).waitFor();
  await guest.getByRole("button", { name: "Follow", exact: true }).click();
  await guest.getByRole("heading", { name: "Welcome to Poetree", exact: true }).waitFor();
  await guest.goto(home + "#poet-missing");
  await guest.locator("#feed h1").filter({ hasText: "Profile unavailable" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS isolated profile pages: author click, clean username URL/deep link/reload/history, own username claim/change/conflict/old alias, dedicated private settings URL/reload/history/privacy save, social post publishing/visibility, full poems and pagination, titles/search/order, public country and counts, follow/ignore/block, owner editing, anonymous login gate, missing profile and 320/390/1440px layouts. No AWS data changed.",
  );
})()
  .catch((error) => {
    console.error(
      "FAIL profile UI at " +
        stage +
        ": " +
        String(error.message).split("\n").slice(0, 5).join("\n"),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
  });
