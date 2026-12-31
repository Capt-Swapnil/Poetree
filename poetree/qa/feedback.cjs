const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const { redactError } = require("./navigation.cjs");
const home = "https://d1mcukhvhu108g.cloudfront.net/";
let browser,
  page,
  password = "",
  stage = "preview setup";
(async () => {
  try {
    const credentials = JSON.parse(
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
    password = credentials.password;
    browser = await chromium.launch({ channel: "chrome" });
    const context = await browser.newContext({
      httpCredentials: { ...credentials, origin: new URL(home).origin },
    });
    page = await context.newPage();
    const errors = [];
    page.on("pageerror", () => errors.push("Browser runtime error"));
    await page.goto(home);
    const output = process.env.POETREE_QA_OUTPUT;
    if (output) mkdirSync(output, { recursive: true });
    for (const width of [320, 390, 1440]) {
      stage = "feedback form at " + width + "px";
      await page.setViewportSize({ width, height: 950 });
      await page.getByRole("button", { name: "Feedback", exact: true }).click();
      const form = page.locator("#feedback-form");
      await form.waitFor();
      await form.locator('button[type="submit"]').click();
      assert.equal(await form.count(), 1);
      await form.locator('[name="title"]').fill("कविता & layout");
      await form
        .locator('[name="details"]')
        .fill("A test report with <script> & symbols.\nExpected a readable poem.");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (output && width === 390)
        await page.screenshot({ path: join(output, "poetree-feedback-mobile.png") });
      await form.locator('button[type="submit"]').click();
      const link = new URL(
        await page
          .getByRole("link", { name: "Open email draft", exact: true })
          .getAttribute("href"),
      );
      assert.equal(link.protocol, "mailto:");
      assert.equal(link.pathname, "poetreecaptain@gmail.com");
      assert.equal(link.searchParams.get("subject"), "Poetree bug report: कविता & layout");
      assert.ok(link.searchParams.get("body").includes("<script> & symbols."));
      assert.equal(await page.locator("dialog script").count(), 0);
      await page.getByText("Prefer to copy your feedback?", { exact: true }).click();
      assert.ok(await page.getByRole("textbox", { name: "Feedback to copy" }).inputValue());
      if (output && width === 1440)
        await page.screenshot({ path: join(output, "poetree-feedback-desktop.png") });
      await page.getByRole("button", { name: "Write another", exact: true }).click();
      await page.locator('[name="kind"]').selectOption("Suggestion");
      await page.locator('[name="title"]').fill("Reading idea");
      await page.locator('[name="details"]').fill("A suggestion from a beta tester.");
      await page.getByRole("button", { name: "Prepare email", exact: true }).click();
      const suggestion = new URL(
        await page
          .getByRole("link", { name: "Open email draft", exact: true })
          .getAttribute("href"),
      );
      assert.equal(suggestion.searchParams.get("subject"), "Poetree suggestion: Reading idea");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS feedback bugs/suggestions, validation, mailto recipient/encoding, copy fallback, Escape and 320/390/1440px layouts. No email was sent.",
    );
  } catch (error) {
    console.error(
      "FAIL feedback browser check during " +
        stage +
        ": " +
        redactError(error).replaceAll(password || "__NO_SECRET__", "[redacted]"),
    );
    if (page && process.env.POETREE_QA_OUTPUT)
      await page
        .screenshot({ path: join(process.env.POETREE_QA_OUTPUT, "poetree-feedback-failure.png") })
        .catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser?.close();
  }
})();
