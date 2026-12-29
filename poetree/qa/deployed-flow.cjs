const { appReturn, policyReturn, redactError } = require("./navigation.cjs");
const { chromium } = require("playwright");
const { randomBytes } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const cfgPath = require("node:url").pathToFileURL(join(__dirname, "../dist/src/aws-config.js"));
const tmp = mkdtempSync(join(tmpdir(), "poetree-poem-qa-"));
const stack = process.env.POETREE_STACK || "poetree-accounts";
const home =
  new URL(
    process.env.POETREE_QA_ORIGIN || "https://poetree-reading-room.guidingborage64.chatgpt.site/",
  ).origin + "/";
const userPool = aws("cloudformation", "describe-stack-resource", {
  StackName: stack,
  LogicalResourceId: "Users",
}).StackResourceDetail.PhysicalResourceId;
const group = "cognito-idp";
const accountTable = aws("cloudformation", "describe-stack-resource", {
  StackName: stack,
  LogicalResourceId: "Accounts",
}).StackResourceDetail.PhysicalResourceId;
function aws(service, cmd, input) {
  const f = join(tmp, "input.json");
  writeFileSync(f, JSON.stringify(input));
  const p = spawnSync(
    "aws",
    [
      service,
      cmd,
      "--region",
      process.env.AWS_REGION || "us-east-1",
      "--no-cli-pager",
      "--output",
      "json",
      "--cli-input-json",
      "file://" + f,
    ],
    { encoding: "utf8" },
  );
  if (p.status !== 0) throw Error(cmd + " failed: " + p.stderr.match(/\(\w+\)/)?.[0]);
  return p.stdout ? JSON.parse(p.stdout) : null;
}
const users = [];
function fixture() {
  const name = "poetree-qa-" + randomBytes(8).toString("hex") + "@example.com";
  const password = "QA!" + randomBytes(30).toString("hex");
  const user = aws(group, "admin-create-user", {
    UserPoolId: userPool,
    Username: name,
    MessageAction: "SUPPRESS",
    UserAttributes: [
      { Name: "email", Value: name },
      { Name: "email_verified", Value: "true" },
    ],
  }).User;
  const item = {
    name,
    password,
    poolUsername: user.Username,
    id: user.Attributes.find((attr) => attr.Name === "sub").Value,
  };
  users.push(item);
  aws(group, "admin-set-user-password", {
    UserPoolId: userPool,
    Username: name,
    Password: password,
    Permanent: true,
  });
  return item;
}
async function signIn(page, member, loginOrigin) {
  await page.goto(home);
  await page.locator("[data-a=account]").click();
  await page.locator("[data-a=login]").click();
  await page.waitForURL((url) => url.origin === loginOrigin && url.pathname === "/login");
  await page.locator("input[name=username]:visible").first().fill(member.name);
  await page.locator("input[type=password]:visible").first().fill(member.password);
  await page.locator("input[type=submit]:visible, button[type=submit]:visible").first().click();
  await page.waitForURL((url) => appReturn(url, home));
  await page.locator("#verify-country").waitFor();
}
async function api(page, cfg, path, method = "GET", payload, authenticated = false) {
  return page.evaluate(
    async ({ base, path, method, payload, authenticated }) => {
      const headers = authenticated
        ? { authorization: "Bearer " + sessionStorage.getItem("poetree.account.session") }
        : {};
      if (payload) headers["Content-Type"] = "application/json";
      const res = await fetch(base + path, {
        method,
        headers,
        body: payload ? JSON.stringify(payload) : undefined,
      });
      return { status: res.status, data: await res.json() };
    },
    { base: cfg.accountOrigin, path, method, payload, authenticated },
  );
}

async function hiddenLine() {
  return new Promise((resolve, reject) => {
    let input = "";
    const tty = process.stdin.isTTY;
    const done = (e) => {
      process.stdin.removeListener("data", onData);
      process.stdin.removeListener("end", onEnd);
      if (tty) process.stdin.setRawMode(false);
      process.stdin.pause();
      e ? reject(e) : resolve(input.trim());
    };
    const onData = (chunk) => {
      input += chunk;
      if (input.includes("\u0003")) done(Error("Cancelled"));
      else if (input.length > 65536) done(Error("Input too long"));
      else if (input.includes("\n") || input.includes("\r")) done();
    };
    const onEnd = () => done(Error("Input closed"));
    if (tty) process.stdin.setRawMode(true);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", onData);
    process.stdin.once("end", onEnd);
    process.stdin.resume();
  });
}
(async () => {
  const fixtureOnly = process.env.POETREE_QA_FIXTURE_ONLY === "1";
  if (!fixtureOnly && !process.env.POETREE_QA_EMAIL)
    throw Error(
      "Set POETREE_QA_EMAIL to an unregistered address you control, or POETREE_QA_FIXTURE_ONLY=1.",
    );
  const screenshotDir =
    process.env.POETREE_QA_OUTPUT || mkdtempSync(join(tmpdir(), "poetree-qa-shots-"));
  mkdirSync(screenshotDir, { recursive: true });
  console.log("READY_FOR_PRIVATE_TEST_TOKEN");
  const config = JSON.parse(await hiddenLine()),
    token = config.token;
  assert.ok(token);
  const access = await fetch(home, {
    headers: { "OAI-Sites-Authorization": "Bearer " + token },
    redirect: "manual",
  });
  if (access.status !== 200)
    throw Error(
      "Private Site access check returned HTTP " +
        access.status +
        ". Confirm authorized token access before running browser checks.",
    );
  const cfg = (await import(cfgPath)).default,
    browser = await chromium.launch({ channel: "chrome" });
  let failed,
    shuttingDown = false;
  const ids = [],
    reports = [];
  let signup,
    signupCreated = false;
  const resource = (id) =>
    aws("cloudformation", "describe-stack-resource", { StackName: stack, LogicalResourceId: id })
      .StackResourceDetail.PhysicalResourceId;
  const chat = resource("Messages"),
    poemTable = resource("Poems"),
    engage = resource("Engagement"),
    notice = resource("Notifications"),
    leaves = resource("LeavesLedger");
  const pending = new Map(),
    drop = (table, key) => {
      if (!pending.has(table)) pending.set(table, []);
      pending.get(table).push({ DeleteRequest: { Key: key } });
    };
  const query = (table, key, value) =>
    aws("dynamodb", "query", {
      TableName: table,
      KeyConditionExpression: "#k=:v",
      ExpressionAttributeNames: { "#k": key },
      ExpressionAttributeValues: { ":v": { S: value } },
    }).Items;
  const call = (p, path, method = "GET", payload) => api(p, cfg, path, method, payload, true);
  const ok = (r) => assert.ok(r.status >= 200 && r.status < 300, JSON.stringify(r));
  const read = (r) => {
    ok(r);
    return r.data;
  };
  const errors = [];
  async function page(width = 390) {
    const context = await browser.newContext({ viewport: { width, height: 950 } });
    await context.route("**/*", async (route) => {
      try {
        if (new URL(route.request().url()).origin === new URL(home).origin) {
          const headers = {
            ...route.request().headers(),
            "OAI-Sites-Authorization": "Bearer " + token,
          };
          const response = await route.fetch({ headers, maxRedirects: 0 });
          await route.fulfill({ response });
        } else await route.continue();
      } catch {
        if (!shuttingDown) errors.push("A browser request failed during the deployed test.");
        try {
          await route.abort();
        } catch {
          /* The page may already have closed. */
        }
      }
    });
    const p = await context.newPage();
    p.setDefaultTimeout(30000);
    p.on("pageerror", (e) => errors.push(e.message));
    return p;
  }
  async function close(p) {
    if (await p.locator("dialog[open]").count())
      await p.getByRole("button", { name: "Close", exact: true }).click();
  }
  async function settings(p) {
    if (await p.locator("#account-preferences").isVisible()) return;
    await close(p);
    await p.locator("[data-a=account].account").click();
    await p.locator('dialog [data-a="nav:Settings"]').click();
    await p.locator("#account-preferences").waitFor();
  }
  async function login(p, u, wrong = false) {
    await close(p);
    await p.locator("[data-a=account]").click();
    await p.locator("dialog [data-a=login]").click();
    await p.waitForURL((url) => url.origin === cfg.loginOrigin && url.pathname === "/login");
    if (wrong) {
      await p.locator("input[name=username]:visible").first().fill(u.name);
      await p
        .locator("input[type=password]:visible")
        .first()
        .fill("Wrong!" + randomBytes(15).toString("hex"));
      await p.locator("input[type=submit]:visible,button[type=submit]:visible").first().click();
      await p
        .getByText(/Incorrect username or password/i)
        .first()
        .waitFor();
    }
    await p.locator("input[name=username]:visible").first().fill(u.name);
    await p.locator("input[type=password]:visible").first().fill(u.password);
    await p.locator("input[type=submit]:visible,button[type=submit]:visible").first().click();
    await p.waitForURL((url) => appReturn(url, home));
    await p.locator("[data-a=account].account").waitFor();
  }
  try {
    const p = await page(),
      admin = await page(1440);
    if (fixtureOnly) {
      signup = fixture();
      await signIn(p, signup, cfg.loginOrigin);
      await p.locator("#verify-country button.primary").click();
      await p.locator("#edit [data-a=skip]").click();
      await p.locator("dialog:not([open])").waitFor({ state: "attached" });
      const originalId = signup.id;
      await p.reload();
      await p.locator("[data-a=account].account").waitFor();
      assert.equal(read(await call(p, "/account")).id, originalId);
      await close(p);
      await p.locator("[data-a=account].account").click();
      await Promise.all([
        p.waitForNavigation({ waitUntil: "domcontentloaded" }),
        p.locator("dialog [data-a=logout]").click(),
      ]);
      await p.waitForURL((url) => appReturn(url, home));
      await p.locator("header .auth-entry").waitFor();
      assert.equal(await p.evaluate(() => sessionStorage.getItem("poetree.account.session")), null);
      await login(p, signup, true);
      assert.equal(read(await call(p, "/account")).id, originalId);
      console.log(
        "PASS deployed logout, cleared session, incorrect-password rejection, login and stable account identity using a disposable fixture.",
      );
    } else {
      const existing = aws(group, "list-users", {
        UserPoolId: userPool,
        Filter: 'email = "' + process.env.POETREE_QA_EMAIL + '"',
      });
      if (existing.Users.length)
        throw Error("The QA email already belongs to an account; choose another.");
      await p.goto(home);
      await p.locator("[data-a=account]").click();
      await p.locator("dialog [data-a=signup]").click();
      await p.waitForURL((url) => url.origin === cfg.loginOrigin && url.pathname === "/signup");
      signup = {
        name: process.env.POETREE_QA_EMAIL,
        password: "SignupQA!" + randomBytes(25).toString("hex"),
      };
      const email = p
        .locator("input[name=email]:visible,input[type=email]:visible,input[name=username]:visible")
        .first();
      await email.fill(signup.name);
      for (const password of await p.locator("input[type=password]:visible").all())
        await password.fill(signup.password);
      await p.locator("input[type=submit]:visible,button[type=submit]:visible").first().click();
      const codeField = p
        .locator(
          "input[name=confirmation_code]:visible,input[name=confirmationCode]:visible,input[name=code]:visible",
        )
        .first();
      await codeField.waitFor();
      signupCreated = true;
      console.log("READY_FOR_REAL_SIGNUP_CODE");
      const code = await hiddenLine();
      assert.match(code, /^\d{6}$/);
      await codeField.fill(String((Number(code) + 1) % 1000000).padStart(6, "0"));
      await p.locator("input[type=submit]:visible,button[type=submit]:visible").first().click();
      await p
        .getByText(/Invalid verification code|incorrect verification|code.*invalid/i)
        .first()
        .waitFor();
      await codeField.fill(code);
      await p.locator("input[type=submit]:visible,button[type=submit]:visible").first().click();
      await p.waitForURL((url) => url.origin === new URL(home).origin || url.pathname === "/login");
      if (new URL(p.url()).origin === cfg.loginOrigin) {
        await p.locator("input[name=username]:visible").first().fill(signup.name);
        await p.locator("input[type=password]:visible").first().fill(signup.password);
        await p.locator("input[type=submit]:visible,button[type=submit]:visible").first().click();
        await p.waitForURL((url) => appReturn(url, home));
      }
      await p.locator("#verify-country").waitFor();
      let account = read(await call(p, "/account"));
      signup.id = account.id;
      signup.poolUsername = account.id;
      users.push(signup);
      assert.ok(account.suggestedCountry);
      const wrong = account.suggestedCountry === "US" ? "IN" : "US";
      await p.locator("#verify-country select").selectOption(wrong);
      await p.locator("#verify-country button.primary").click();
      await p
        .getByText("This country differs from your connection’s location.", { exact: true })
        .waitFor();
      assert.equal(await p.locator("#verify-country select").inputValue(), wrong);
      await p.locator("#verify-country select").selectOption(account.suggestedCountry);
      await p.locator("#verify-country button.primary").click();
      await p.locator("#edit").waitFor();
      await p.locator("#edit [data-a=skip]").click();
      await p.locator("dialog:not([open])").waitFor({ state: "attached" });
      account = read(await call(p, "/account"));
      assert.equal(account.photo, "");
      assert.equal(account.bio, "");
      assert.equal(account.setup, true);
      const originalId = account.id;
      const publicProfile = read(await call(p, "/profiles/" + account.id));
      assert.equal(publicProfile.country, account.suggestedCountry);
      await p.reload();
      assert.equal(read(await call(p, "/account")).id, originalId);
      await close(p);
      await p.locator("[data-a=account].account").click();
      await Promise.all([
        p.waitForNavigation({ waitUntil: "domcontentloaded" }),
        p.locator("dialog [data-a=logout]").click(),
      ]);
      await p.waitForURL((url) => appReturn(url, home));
      await p.locator("header .auth-entry").waitFor();
      assert.equal(await p.evaluate(() => sessionStorage.getItem("poetree.account.session")), null);
      await login(p, signup, true);
      assert.equal(read(await call(p, "/account")).id, originalId);
      console.log(
        "PASS deployed real-email signup, invalid-code rejection, verified email, country mismatch/retry, skipped picture/bio, public country, reload, logout, wrong-password rejection and login.",
      );
    }
    const moderator = fixture();
    await signIn(admin, moderator, cfg.loginOrigin);
    await admin.locator("#verify-country button.primary").click();
    await admin.locator("#edit [data-a=skip]").click();
    await admin.locator("dialog:not([open])").waitFor({ state: "attached" });
    assert.equal((await call(p, "/admin/accounts/" + moderator.id)).status, 403);
    await close(p);
    await p.locator("[data-a=account].account").click();
    assert.equal(await p.locator("[data-a=accountModeration]").count(), 0);
    await close(p);
    const grant = spawnSync(
      process.execPath,
      [join(__dirname, "../aws/set-moderator.mjs"), moderator.id, "grant"],
      { encoding: "utf8" },
    );
    assert.equal(grant.status, 0, grant.stderr);
    await admin.reload();
    async function review(action) {
      await close(admin);
      await admin.locator("[data-a=account].account").click();
      await admin.locator("dialog [data-a=accountModeration]").click();
      await admin.locator("#account-review-lookup input").fill(signup.id);
      await admin.locator("#account-review-lookup button").click();
      await admin.locator("#account-review-action").waitFor();
      await admin.locator("#account-review-action select").selectOption(action);
      await admin
        .locator("#account-review-action textarea")
        .fill("Deployed preview QA " + action + " review.");
      await admin.locator("#account-review-action button[type=submit]").click();
      await admin
        .getByText(
          "Status: " + { suspend: "suspended", ban: "banned", restore: "active" }[action],
          { exact: true },
        )
        .waitFor();
    }
    await review("suspend");
    assert.equal((await call(p, "/chat")).status, 403);
    await p.reload();
    await settings(p);
    await p.getByRole("heading", { name: "Account suspended", exact: true }).waitFor();
    assert.ok(
      (await p.locator("dialog").textContent()).includes("Deployed preview QA suspend review."),
    );
    await review("ban");
    assert.equal(read(await call(p, "/account")).restriction.state, "banned");
    await review("restore");
    assert.equal((await call(p, "/chat")).status, 401);
    await p.reload();
    await login(p, signup);
    assert.equal(read(await call(p, "/account")).restriction.state, "active");
    const audit = read(await call(admin, "/admin/accounts/" + signup.id));
    assert.equal(audit.history.length, 3);
    await admin.screenshot({ path: join(screenshotDir, "poetree-live-moderation-desktop.png") });
    await admin.setViewportSize({ width: 390, height: 950 });
    assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await admin.screenshot({ path: join(screenshotDir, "poetree-live-moderation-mobile.png") });
    console.log(
      "PASS deployed moderation UI suspend/ban/restore, restriction notice, restored login, moderator-only access and review history.",
    );

    await close(admin);
    const poemId = require("node:crypto").randomUUID();
    ids.push(poemId);
    ok(
      await call(p, "/poems", "POST", {
        id: poemId,
        title: "Deployed moderation test",
        body: "A quiet leaf crosses the evening.",
        language: "English",
      }),
    );
    const reportId = require("node:crypto").randomUUID();
    reports.push(reportId);
    ok(
      await call(admin, "/reports", "POST", {
        id: reportId,
        kind: "poem",
        target: { id: poemId },
        reason: "other",
        details: "A disposable deployed moderation test.",
      }),
    );
    await admin.locator("[data-a=account].account").click();
    await admin.locator("dialog [data-a=adminReports]").click();
    await admin.locator('[data-a="moderationReport:' + reportId + '"]').click();
    await admin.locator("#moderation-decision").waitFor();
    await admin.locator("#moderation-decision select").selectOption("hide");
    await admin.locator("#moderation-decision textarea").fill("Hide the disposable QA poem.");
    await admin.locator("#moderation-decision button[type=submit]").click();
    await admin.getByText("Content hidden", { exact: true }).waitFor();
    assert.equal((await call(p, "/poems/" + poemId)).status, 404);
    await admin.locator("#moderation-decision select").selectOption("restore");
    await admin.locator("#moderation-decision textarea").fill("Restore the disposable QA poem.");
    await admin.locator("#moderation-decision button[type=submit]").click();
    await admin.getByText("Content restored", { exact: true }).waitFor();
    ok(await call(p, "/poems/" + poemId));
    console.log(
      "PASS deployed content-report queue, hide/restore decisions, private evidence and public poem visibility.",
    );
    const policy = await page(320);
    await policy.goto(home);
    const policyLink = policy.getByRole("link", {
      name: "Privacy, age and community policy drafts",
    });
    const entry = new URL(await policyLink.getAttribute("href"), home);
    assert.equal(policyReturn(entry, home), true);
    const policyResponse = await policy.context().request.get(entry.href, {
      headers: { "OAI-Sites-Authorization": "Bearer " + token },
      maxRedirects: 0,
    });
    assert.ok([200, 301, 302, 307, 308].includes(policyResponse.status()));
    const destination = new URL(policyResponse.headers().location || entry.href, entry);
    assert.equal(policyReturn(destination, home), true);
    // Authenticate each same-origin hop explicitly; never forward a private token through redirects.
    await policy.goto(destination.href);
    await policy.waitForURL((url) => policyReturn(url, home));
    await policy
      .getByRole("heading", { name: "Privacy and community safety", exact: true })
      .waitFor();
    for (const [label, id] of [
      ["Privacy", "privacy"],
      ["Children and teens", "age"],
      ["Community rules", "community"],
      ["Terms", "terms"],
    ]) {
      await policy.getByRole("link", { name: label, exact: true }).click();
      assert.equal(new URL(policy.url()).hash, "#" + id);
    }
    assert.ok(
      (await policy.locator("main").textContent()).includes("not the final launch policies"),
    );
    assert.ok(await policy.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await policy.screenshot({ path: join(screenshotDir, "poetree-live-policy-mobile.png") });
    await policy.getByRole("link", { name: "Back to Poetree", exact: false }).click();
    await policy.waitForURL((url) => appReturn(url, home));
    assert.deepEqual(errors, []);
    console.log(
      "PASS deployed policy footer URL and redirect target, all section links, draft disclosures, mobile layout and return navigation; no browser runtime errors.",
    );
  } catch (e) {
    failed = e;
    console.error("FAIL", redactError(e));
  } finally {
    shuttingDown = true;
    for (const context of browser.contexts()) await context.unrouteAll({ behavior: "wait" });
    await browser.close();
    if (signupCreated && signup && !signup.id) {
      try {
        const u = aws(group, "admin-get-user", { UserPoolId: userPool, Username: signup.name });
        signup.id = u.UserAttributes.find((a) => a.Name === "sub").Value;
        signup.poolUsername = u.Username;
        users.push(signup);
      } catch (e) {
        if (!e.message.includes("UserNotFound")) console.error("Signup cleanup lookup failed.");
      }
    }

    for (const id of reports) {
      const rows = query(chat, "thread", "REPORT#" + id),
        meta = rows.find((row) => row.entry.S === "META");
      if (meta) drop(chat, { thread: { S: "REPORTS" }, entry: meta.queueEntry });
      for (const row of rows) drop(chat, { thread: row.thread, entry: row.entry });
    }
    for (const id of ids) {
      const row = aws("dynamodb", "get-item", {
        TableName: poemTable,
        Key: { id: { S: id } },
      })?.Item;
      if (row) drop(chat, { thread: { S: "SEARCH#POEMS" }, entry: row.chronology });
      drop(poemTable, { id: { S: id } });
      drop(chat, { thread: { S: "POEMIDS" }, entry: { S: id } });
      for (const row of query(engage, "poemId", id))
        drop(engage, { poemId: row.poemId, entry: row.entry });
    }
    for (const u of users) {
      for (const thread of [
        "ABUSE#" + u.id,
        "ACCOUNTREVIEW#" + u.id,
        "ACCOUNTRECEIPT#" + u.id,
        "REPORTER#" + u.id,
        "REPORTLIMIT#" + u.id,
      ])
        for (const row of query(chat, "thread", thread))
          drop(chat, { thread: row.thread, entry: row.entry });
      drop(chat, { thread: { S: "SEARCH#POETS" }, entry: { S: u.id } });
      for (const row of query(notice, "recipient", u.id))
        drop(notice, { recipient: row.recipient, entry: row.entry });
      for (const row of query(leaves, "memberId", u.id))
        drop(leaves, { memberId: row.memberId, entry: row.entry });
      drop(accountTable, { id: { S: u.id } });
      try {
        aws(group, "admin-delete-user", { UserPoolId: userPool, Username: u.poolUsername || u.id });
      } catch (e) {
        if (!e.message.includes("UserNotFound")) throw e;
      }
    }
    for (const [table, list] of pending) {
      const unique = [
        ...new Map(list.map((row) => [JSON.stringify(row.DeleteRequest.Key), row])).values(),
      ];
      for (let i = 0; i < unique.length; i += 25) {
        let request = { [table]: unique.slice(i, i + 25) };
        for (let n = 0; n < 5 && Object.keys(request).length; n++) {
          request =
            aws("dynamodb", "batch-write-item", { RequestItems: request }).UnprocessedItems || {};
          if (Object.keys(request).length) await sleep(500);
        }
        assert.equal(Object.keys(request).length, 0);
      }
    }
    rmSync(tmp, { recursive: true, force: true });
    console.log("Disposable deployed-flow accounts and records cleaned.");
  }
  if (failed) process.exitCode = 1;
})().catch((e) => {
  console.error(redactError(e));
  rmSync(tmp, { recursive: true, force: true });
  process.exitCode = 1;
});
