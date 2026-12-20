// Real-browser e2e test: loads the built Chrome extension into a real
// Chromium and drives it against live sites. Requires `npm run build:all`
// first. Uses channel:"chromium" (full build) because the headless shell
// does not load extensions.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const EXT_PATH = path.join(ROOT, "build", "chrome");
const SHOT_DIR = path.join(ROOT, "test-artifacts", "e2e");
const results = [];
const check = (name, fn) => results.push([name, fn]);

await fs.mkdir(SHOT_DIR, { recursive: true });

async function withExtensionPage(url, fn) {
  const profileDir = await fs.mkdtemp(path.join(os.tmpdir(), "noalg-e2e-"));
  const ctx = await chromium.launchPersistentContext(profileDir, {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${EXT_PATH}`,
      `--load-extension=${EXT_PATH}`,
      "--no-sandbox"
    ],
    timeout: 60000
  });
  try {
    const page = ctx.pages()[0] || (await ctx.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await fn(page);
  } finally {
    await ctx.close();
    await fs.rm(profileDir, { recursive: true, force: true }).catch(() => {});
  }
}

check("youtube: extension active on watch page", async () => {
  await withExtensionPage("https://www.youtube.com/watch?v=aqz-KE-bpKQ", async (page) => {
    await page.waitForSelector("#noalg-page-timer", { timeout: 15000 });
    await page.screenshot({ path: path.join(SHOT_DIR, "youtube-live.png") });
  });
});

check("github: trending page gets focus overlay", async () => {
  await withExtensionPage("https://github.com/trending", async (page) => {
    await page.waitForSelector("#noalg-github-focus", { timeout: 15000 });
    await page.waitForFunction(
      () => document.querySelector("main")?.classList.contains("noalg-hidden"),
      { timeout: 10000 }
    );
    await page.screenshot({ path: path.join(SHOT_DIR, "github-trending-live.png") });
  });
});

check("github: repo page stays untouched", async () => {
  await withExtensionPage("https://github.com/WarreTh/No-Algorithms", async (page) => {
    await page.waitForSelector("#noalg-page-timer", { timeout: 15000 });
    const overlay = await page.$("#noalg-github-focus");
    assert.ok(!overlay, "no overlay on repo pages");
    const readme = await page.$("main");
    assert.ok(readme, "repo main content present");
  });
});

check("snapchat: consumer spotlight redirected to /web", async () => {
  await withExtensionPage("https://www.snapchat.com/spotlight", async (page) => {
    await page.waitForURL(/\/web/, { timeout: 20000 });
  });
});

check("twitch: directory redirects to following", async () => {
  await withExtensionPage("https://www.twitch.tv/directory", async (page) => {
    await page.waitForURL(/\/directory\/following/, { timeout: 20000 });
  });
});

check("twitch: channel page stays untouched", async () => {
  await withExtensionPage("https://www.twitch.tv/esl_csgo", async (page) => {
    await page.waitForSelector("#noalg-page-timer", { timeout: 20000 });
    assert.ok(!page.url().includes("following"), "channel page not redirected");
  });
});

check("pinterest: today page gets focus overlay", async () => {
  await withExtensionPage("https://www.pinterest.com/today/", async (page) => {
    await page.waitForSelector("#noalg-pinterest-focus", { timeout: 20000 });
  });
});

check("pinterest: profile page stays clean", async () => {
  await withExtensionPage("https://www.pinterest.com/github/", async (page) => {
    await page.waitForSelector("#noalg-page-timer", { timeout: 20000 });
    const overlay = await page.$("#noalg-pinterest-focus");
    assert.ok(!overlay, "no overlay on profiles");
  });
});

check("threads: home feed gets focus overlay (or login stays usable)", async () => {
  await withExtensionPage("https://www.threads.net/", async (page) => {
    await page.waitForSelector("#noalg-page-timer", { timeout: 20000 });
    const pathname = new URL(page.url()).pathname;
    if (pathname.startsWith("/login")) {
      const overlay = await page.$("#noalg-threads-focus");
      assert.ok(!overlay, "login page must stay usable when redirected unauthenticated");
      return;
    }
    await page.waitForSelector("#noalg-threads-focus", { timeout: 20000 });
  });
});

let failed = 0;
for (const [name, fn] of results) {
  try {
    await fn();
    console.log(`e2e ok   - ${name}`);
  } catch (err) {
    failed++;
    console.error(`e2e FAIL - ${name}: ${err.message.split("\n")[0]}`);
  }
}
if (failed > 0) process.exit(1);
console.log("e2e.test: done");
