const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const home = "https://poetreecaptain.netlify.app/";
let browser,
  stage = "preview setup";
(async () => {
  try {
    const { classicPoems } = await import(
      pathToFileURL(join(__dirname, "../dist/src/classics-data.js"))
    );
    const credentials =
      process.env.POETREE_QA_PUBLIC === "1"
        ? null
        : JSON.parse(
            execFileSync(
              "aws",
              [
                "ssm",
                "get-parameter",
                "--name",
                "/poetree-web/private-preview",
                "--with-decryption",
                "--region",
                "us-east-1",
                "--query",
                "Parameter.Value",
                "--output",
                "text",
              ],
              { encoding: "utf8" },
            ),
          );
    browser = await chromium.launch({ channel: "chrome" });
    const context = await browser.newContext({
      ...(credentials ? { httpCredentials: { ...credentials, origin: new URL(home).origin } } : {}),
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", () => errors.push("Browser runtime error"));
    const output = process.env.POETREE_QA_OUTPUT;
    if (output) mkdirSync(output, { recursive: true });
    for (const width of [320, 390, 1440]) {
      stage = "classics at " + width + "px";
      await page.setViewportSize({ width, height: 950 });
      await page.goto(home, { waitUntil: "domcontentloaded" });
      await page.locator("#top .brand").waitFor();
      await page.getByRole("heading", { name: "Words that stay with us", exact: true }).waitFor();
      if (width < 780) {
        await page.locator('[data-a="menu"]').click();
        await page.locator('dialog [data-a="nav:Classics"]').click();
      } else await page.locator('#left [data-a="nav:Classics"]').click();
      await page.locator(".classic-card").first().waitFor();
      assert.equal(await page.locator(".classic-card").count(), 4);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (output && width === 1440)
        await page.screenshot({ path: join(output, "poetree-classics-desktop.png") });
      for (const poem of classicPoems) {
        const article = page.locator('[data-classic="' + poem.id + '"]');
        assert.deepEqual(await article.locator(".classic-verse p").allTextContents(), poem.stanzas);
        assert.ok((await article.locator(".classic-author").textContent()).includes(poem.author));
        assert.equal(
          await article.locator(".classic-source > a").getAttribute("href"),
          poem.source,
        );
        assert.equal(
          await article.getByRole("button", { name: "Read poem", exact: true }).count(),
          0,
        );
        await article.locator(".classic-like").waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (output && width === 390 && poem.id === "wordsworth-daffodils")
          await page.screenshot({ path: join(output, "poetree-classic-reader-mobile.png") });
      }
      await page.locator("#classic-search input").fill("autumn");
      await page.locator("#classic-search select").selectOption("Charles Dickens");
      await page.getByRole("button", { name: "Search classics", exact: true }).click();
      assert.equal(await page.locator(".classic-card").count(), 1);
      await page.locator("#classic-search input").fill("not-a-real-title");
      await page.getByRole("button", { name: "Search classics", exact: true }).click();
      await page.getByRole("heading", { name: "No matching classics", exact: true }).waitFor();
      await page.getByRole("button", { name: "Show all classics", exact: true }).click();
      assert.equal(await page.locator(".classic-card").count(), 4);
    }
    stage = "classic direct link";
    await page.goto(home + "#classic-keats-bright-star", { waitUntil: "domcontentloaded" });
    await page
      .locator('[data-classic="keats-bright-star"]')
      .getByRole("heading", { name: "Bright Star", exact: true })
      .waitFor();
    await page.locator('#left [data-a="nav:Explore"]').click();
    await page.getByText("Newest poems first", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS four complete inline classics, source credits, engagement controls, search/author filtering, mobile Menu, direct links and 320/390/1440px layouts; newest-member-poem Explore preserved.",
    );
  } catch (error) {
    console.error(
      "FAIL classics browser check at " +
        stage +
        ". " +
        (stage === "preview setup"
          ? "Private request diagnostics omitted."
          : String(error.message).split("\n").slice(0, 6).join("\n")),
    );
    process.exitCode = 1;
  } finally {
    await browser?.close();
  }
})();
