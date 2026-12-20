// Real-browser visual and CSS verification: loads the built Chrome extension
// from build/chrome into Playwright Chromium, routes realistic HTML fixtures
// for all 11 sites so real manifest content scripts and inlined CSS execute,
// checks computed styles/bounding boxes, tests live popup timer toggles, and
// saves screenshots to test-artifacts/visual/ for inspection.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const EXT_PATH = path.join(ROOT, "build", "chrome");
const SHOT_DIR = path.join(ROOT, "test-artifacts", "visual");

const FIXTURES = {
  "https://www.instagram.com/": `<!doctype html><html><head><title>Instagram</title><style>
    body { margin: 0; font-family: -apple-system, sans-serif; background: #fafafa; color: #111; }
    .layout { display: flex; gap: 32px; max-width: 960px; margin: 0 auto; padding: 20px; }
    nav { width: 180px; display: flex; flex-direction: column; gap: 12px; }
    nav a { color: #111; text-decoration: none; padding: 8px 12px; border-radius: 8px; background: #eee; }
    main { flex: 1; display: flex; flex-direction: column; gap: 16px; }
    article { background: #fff; border: 1px solid #ddd; border-radius: 10px; padding: 16px; }
    article header { display: flex; justify-content: space-between; font-weight: 600; margin-bottom: 10px; }
    .photo { height: 140px; border-radius: 8px; background: #dfe7ef; display: flex; align-items: center; justify-content: center; color: #445; }
    aside { width: 220px; background: #fff; border: 1px solid #ddd; border-radius: 10px; padding: 14px; height: fit-content; }
  </style></head><body>
    <div class="layout">
      <nav>
        <a href="/" id="ig-home">Home</a>
        <a href="/explore/" id="ig-explore">Explore</a>
        <a href="/reels/" id="ig-reels">Reels</a>
        <a href="/direct/inbox/" id="ig-dms">Messages</a>
      </nav>
      <main>
        <article id="ig-friend">
          <header><span>sam_friend</span><time>2h</time></header>
          <div class="photo">Followed friend photo</div>
          <p>Follow along and see more photos from our weekend hike.</p>
        </article>
        <article id="ig-suggested">
          <header><span>random_creator</span><span>Suggested for you</span><time>3h</time></header>
          <div class="photo">Suggested post (should be hidden)</div>
        </article>
        <article id="ig-ad">
          <header><span>big_brand</span><span>Sponsored</span><time>1h</time></header>
          <div class="photo">Ad (should be hidden)</div>
        </article>
        <div id="ig-divider"><h2>You're all caught up</h2></div>
        <article id="ig-after">
          <header><span>after_user</span><time>5h</time></header>
          <div class="photo">Post after caught up (should be hidden)</div>
        </article>
      </main>
      <aside id="ig-rail"><strong>Suggested for you</strong><p>account_1</p></aside>
    </div>
  </body></html>`,

  "https://www.youtube.com/watch?v=demo123": `<!doctype html><html><head><title>YouTube Watch</title><style>
    body { margin: 0; font-family: -apple-system, sans-serif; background: #fff; color: #111; }
    ytd-watch-flexy { display: grid; grid-template-columns: 1fr 340px; gap: 24px; padding: 24px; max-width: 1100px; margin: 0 auto; }
    .player { background: #111; color: #fff; height: 340px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-size: 20px; }
    #comments { margin-top: 16px; padding: 16px; background: #f2f2f2; border-radius: 8px; }
  </style></head><body>
    <header style="padding:12px 24px;border-bottom:1px solid #e5e5e5;display:flex;gap:16px;align-items:center;">
      <strong>YouTube</strong>
      <input name="search_query" placeholder="Search" style="padding:6px 12px;border:1px solid #ccc;border-radius:999px;width:280px;">
      <a href="/shorts/abc" id="yt-short-link">Shorts</a>
    </header>
    <ytd-watch-flexy>
      <div>
        <div class="player">Video Player</div>
        <h2 style="margin:14px 0 6px;">Demo Video Title</h2>
        <div id="comments">Comments section (should be hidden)</div>
      </div>
      <div id="secondary-inner">
        <div id="related">
          <ytd-watch-next-secondary-results-renderer>Recommended videos</ytd-watch-next-secondary-results-renderer>
        </div>
      </div>
    </ytd-watch-flexy>
  </body></html>`,

  "https://www.reddit.com/": `<!doctype html><html><head><title>Reddit</title><style>
    body { margin: 0; font-family: -apple-system, sans-serif; background: #fff; }
  </style></head><body>
    <div id="main-content"><shreddit-feed>Home feed (should be hidden)</shreddit-feed></div>
    <reddit-sidebar-nav>Sidebar</reddit-sidebar-nav>
  </body></html>`,

  "https://www.reddit.com/r/programming/": `<!doctype html><html><head><title>r/programming</title><style>
    body { margin: 0; font-family: -apple-system, sans-serif; background: #f6f7f8; color: #111; padding: 24px; }
    #main-content { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #ddd; border-radius: 10px; padding: 20px; }
  </style></head><body>
    <div id="main-content">
      <h1>r/programming</h1>
      <article id="rd-sub-post">Deliberate subreddit post stays visible.</article>
    </div>
    <div id="right-sidebar-container">Right sidebar (should be hidden)</div>
  </body></html>`,

  "https://www.tiktok.com/": `<!doctype html><html><head><title>TikTok</title></head><body>
    <div id="app">For You Feed (should be hidden)</div>
  </body></html>`,

  "https://www.facebook.com/": `<!doctype html><html><head><title>Facebook</title><style>
    body { margin: 0; font-family: -apple-system, sans-serif; padding: 24px; background: #f0f2f5; }
    [role="feed"] { max-width: 560px; margin: 0 auto; }
  </style></head><body>
    <div role="feed">
      <div data-pagelet="FeedUnit_1" id="fb-post">Ranked feed unit</div>
    </div>
    <div aria-label="Reels" id="fb-reels">Reels tab</div>
  </body></html>`,

  "https://github.com/trending": `<!doctype html><html><head><title>Trending</title></head><body>
    <main id="js-repo-pjax-container">Trending repositories (should be hidden)</main>
  </body></html>`,

  "https://web.snapchat.com/": `<!doctype html><html><head><title>Snapchat</title></head><body>
    <div class="tCfts" id="snap-rail">Stories rail</div>
    <div class="chat-list" id="snap-chat">Active friend chats</div>
  </body></html>`,

  "https://x.com/home": `<!doctype html><html><head><title>X</title><style>
    body { margin: 0; font-family: -apple-system, sans-serif; padding: 24px; }
    [role="tablist"] { display: flex; gap: 16px; margin-bottom: 16px; }
    [role="tab"] { padding: 8px 16px; border: 1px solid #ddd; border-radius: 999px; background: #fff; cursor: pointer; }
    [role="tab"][aria-selected="true"] { background: #111; color: #fff; }
  </style></head><body>
    <div data-testid="primaryColumn">
      <div role="tablist">
        <button role="tab" aria-selected="true" id="x-foryou">For you</button>
        <button role="tab" aria-selected="false" id="x-following">Following</button>
      </div>
      <div aria-label="Timeline: Your home timeline" id="x-timeline">Home timeline posts</div>
    </div>
    <div data-testid="sidebarColumn" id="x-sidebar">Who to follow</div>
  </body></html>`,

  "https://www.threads.com/": `<!doctype html><html><head><title>Threads</title></head><body>
    <div role="feed" id="th-feed">Ranked feed</div>
  </body></html>`,

  "https://www.pinterest.com/": `<!doctype html><html><head><title>Pinterest</title></head><body>
    <div data-test-id="homefeed-feed" id="pin-home">Ranked pins</div>
    <div data-test-id="related-pins-grid" id="pin-related">More ideas</div>
  </body></html>`,

  "https://www.twitch.tv/directory/following": `<!doctype html><html><head><title>Twitch</title></head><body>
    <div aria-label="Followed Channels" id="tw-followed">Followed streamers</div>
    <div aria-label="Recommended Channels" id="tw-rec">Recommended streamers</div>
  </body></html>`
};

await fs.mkdir(SHOT_DIR, { recursive: true });
const profileDir = await fs.mkdtemp(path.join(os.tmpdir(), "noalg-visual-"));

let ctx;
try {
  ctx = await chromium.launchPersistentContext(profileDir, {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${EXT_PATH}`,
      `--load-extension=${EXT_PATH}`,
      "--no-sandbox"
    ],
    timeout: 60000
  });

  // Intercept only our fixture URLs and serve realistic HTML so the real
  // extension manifest injects JS and CSS just like on the live web.
  await ctx.route("**/*", async (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith("chrome-extension://") || reqUrl.startsWith("chrome://")) {
      await route.continue();
      return;
    }
    const html = FIXTURES[reqUrl];
    if (html) {
      await route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
      return;
    }
    await route.fulfill({ status: 204, body: "" });
  });

  let [sw] = ctx.serviceWorkers();
  if (!sw) {
    sw = await ctx.waitForEvent("serviceworker", { timeout: 15000 });
  }
  const extId = new URL(sw.url()).host;
  assert.ok(extId, "resolved real extension id from service worker");

  const isHidden = async (page, selector) =>
    page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return true;
      const st = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return st.display === "none" || st.visibility === "hidden" || rect.width === 0 || rect.height === 0;
    }, selector);

  const page = await ctx.newPage();

  // 1. Instagram
  await page.goto("https://www.instagram.com/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-ig-caught-up", { timeout: 10000 });
  await page.waitForSelector("#noalg-page-timer", { timeout: 10000 });
  assert.equal(await isHidden(page, "#ig-friend"), false, "IG friend post visible");
  assert.equal(await isHidden(page, "#ig-suggested"), true, "IG suggested post hidden");
  assert.equal(await isHidden(page, "#ig-ad"), true, "IG ad hidden");
  assert.equal(await isHidden(page, "#ig-after"), true, "IG post after caught-up hidden");
  assert.equal(await isHidden(page, "#ig-rail"), true, "IG right rail hidden");
  assert.equal(await isHidden(page, "#ig-reels"), true, "IG reels tab hidden");
  assert.equal(await isHidden(page, "#ig-explore"), true, "IG explore tab hidden");
  assert.equal(await isHidden(page, "#ig-dms"), false, "IG DMs tab visible");
  await page.screenshot({ path: path.join(SHOT_DIR, "instagram.png") });
  console.log("visual ok - instagram");

  // 2. YouTube watch page (keep open for live popup timer test)
  const ytPage = await ctx.newPage();
  await ytPage.goto("https://www.youtube.com/watch?v=demo123", { waitUntil: "domcontentloaded" });
  await ytPage.waitForSelector("#info-card", { timeout: 10000 });
  await ytPage.waitForSelector("#noalg-page-timer", { timeout: 10000 });
  assert.equal(await isHidden(ytPage, "#info-card"), false, "YT info card visible");
  assert.equal(await isHidden(ytPage, "#comments"), true, "YT comments hidden");
  assert.equal(await isHidden(ytPage, "ytd-watch-next-secondary-results-renderer"), true, "YT recs hidden");
  assert.equal(await isHidden(ytPage, "#yt-short-link"), false, "YT shorts link rewritten to subscriptions");
  const shortHref = await ytPage.getAttribute("#yt-short-link", "href");
  assert.equal(shortHref, "/feed/subscriptions", "YT shorts link points to subscriptions");
  await ytPage.screenshot({ path: path.join(SHOT_DIR, "youtube.png") });
  console.log("visual ok - youtube");

  // 3. Reddit home & subreddit
  await page.goto("https://www.reddit.com/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-reddit-focus", { timeout: 10000 });
  assert.equal(await isHidden(page, "#noalg-reddit-focus"), false, "Reddit overlay visible on home");
  assert.equal(await isHidden(page, "#main-content"), true, "Reddit home feed hidden");
  await page.screenshot({ path: path.join(SHOT_DIR, "reddit-home.png") });

  await page.goto("https://www.reddit.com/r/programming/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-page-timer", { timeout: 10000 });
  assert.equal(await page.$("#noalg-reddit-focus"), null, "No overlay on subreddit");
  assert.equal(await isHidden(page, "#rd-sub-post"), false, "Subreddit post visible");
  assert.equal(await isHidden(page, "#right-sidebar-container"), true, "Reddit sidebar hidden");
  await page.screenshot({ path: path.join(SHOT_DIR, "reddit-subreddit.png") });
  console.log("visual ok - reddit");

  // 4. TikTok
  await page.goto("https://www.tiktok.com/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-tiktok-focus", { timeout: 10000 });
  assert.equal(await isHidden(page, "#app"), true, "TikTok app hidden");
  assert.equal(await isHidden(page, "#noalg-tiktok-focus"), false, "TikTok overlay visible");
  await page.screenshot({ path: path.join(SHOT_DIR, "tiktok.png") });
  console.log("visual ok - tiktok");

  // 5. Facebook
  await page.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-fb-focus", { timeout: 10000 });
  assert.equal(await isHidden(page, "#fb-post"), true, "FB ranked feed hidden");
  assert.equal(await isHidden(page, "#fb-reels"), true, "FB reels tab hidden");
  assert.equal(await isHidden(page, "#noalg-fb-focus"), false, "FB inline overlay visible");
  console.log("visual ok - facebook");

  // 6. GitHub
  await page.goto("https://github.com/trending", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-github-focus", { timeout: 10000 });
  assert.equal(await isHidden(page, "main"), true, "GitHub trending hidden");
  console.log("visual ok - github");

  // 7. Snapchat
  await page.goto("https://web.snapchat.com/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-page-timer", { timeout: 10000 });
  assert.equal(await page.$("#snap-rail"), null, "Snapchat stories rail removed");
  assert.equal(await isHidden(page, "#snap-chat"), false, "Snapchat chat intact");
  console.log("visual ok - snapchat");

  // 8. X
  await page.goto("https://x.com/home", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-page-timer", { timeout: 10000 });
  assert.equal(await isHidden(page, "#x-sidebar"), true, "X sidebar hidden");
  assert.equal(await isHidden(page, "#x-foryou"), false, "X tabs remain visible");
  await page.screenshot({ path: path.join(SHOT_DIR, "x-home.png") });
  console.log("visual ok - x");

  // 9. Threads
  await page.goto("https://www.threads.com/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-threads-focus", { timeout: 10000 });
  assert.equal(await isHidden(page, "#th-feed"), true, "Threads feed hidden");
  console.log("visual ok - threads");

  // 10. Pinterest
  await page.goto("https://www.pinterest.com/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-pinterest-focus", { timeout: 10000 });
  assert.equal(await isHidden(page, "#pin-home"), true, "Pinterest home feed hidden");
  assert.equal(await isHidden(page, "#pin-related"), true, "Pinterest related pins hidden");
  await page.screenshot({ path: path.join(SHOT_DIR, "pinterest.png") });
  console.log("visual ok - pinterest");

  // 11. Twitch
  await page.goto("https://www.twitch.tv/directory/following", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#noalg-page-timer", { timeout: 10000 });
  assert.equal(await isHidden(page, "#tw-followed"), false, "Twitch followed kept");
  assert.equal(await isHidden(page, "#tw-rec"), true, "Twitch recommended hidden");
  console.log("visual ok - twitch");

  // 12. Popup live control test against open YouTube tab
  const popupPage = await ctx.newPage();
  await popupPage.setViewportSize({ width: 320, height: 320 });
  await popupPage.goto(`chrome-extension://${extId}/sites/popup/index.html`, { waitUntil: "load" });
  await popupPage.waitForSelector("#toggle-timer-enabled", { timeout: 5000 });
  await popupPage.screenshot({ path: path.join(SHOT_DIR, "popup.png") });

  // Turn timer OFF -> disappears live on ytPage.
  await popupPage.click('label[for="toggle-timer-enabled"]');
  await ytPage.waitForFunction(() => !document.getElementById("noalg-page-timer"), { timeout: 5000 });
  assert.equal(await popupPage.isDisabled("#toggle-timer-grow"), true, "grow toggle disabled when timer off");
  await popupPage.screenshot({ path: path.join(SHOT_DIR, "popup-timer-off.png") });

  // Set YouTube tab timer start to 10 minutes ago, then re-enable timer with growth OFF.
  await ytPage.evaluate(() => {
    sessionStorage.setItem("noalg_timer_start", String(Date.now() - 600_000));
  });
  await popupPage.click('label[for="toggle-timer-enabled"]');
  await popupPage.click('label[for="toggle-timer-grow"]');
  await popupPage.waitForTimeout(100);
  await ytPage.reload({ waitUntil: "domcontentloaded" });
  await ytPage.waitForFunction(() => {
    const el = document.getElementById("noalg-page-timer");
    return el && el.getAttribute("data-noalg-grow") === "0";
  }, { timeout: 10000 });
  const scaleOff = await ytPage.evaluate(() => getComputedStyle(document.getElementById("noalg-page-timer")).transform);
  assert.ok(scaleOff === "none" || scaleOff === "matrix(1, 0, 0, 1, 0, 0)", `expected scale 1, got ${scaleOff}`);

  // Turn growth ON -> scales up live on ytPage.
  await popupPage.click('label[for="toggle-timer-grow"]');
  await ytPage.waitForFunction(() => {
    const el = document.getElementById("noalg-page-timer");
    return el && el.getAttribute("data-noalg-grow") === "1";
  }, { timeout: 5000 });
  const scaleOn = await ytPage.evaluate(() => document.getElementById("noalg-page-timer").style.transform);
  assert.notEqual(scaleOn, "scale(1)", `expected scaled timer > 1, got ${scaleOn}`);
  console.log("visual ok - popup live timer toggles");

  // 13. Welcome page visual check
  const welcomePage = await ctx.newPage();
  await welcomePage.goto(`chrome-extension://${extId}/sites/welcome/index.html`, { waitUntil: "load" });
  await welcomePage.waitForTimeout(350);
  await welcomePage.screenshot({ path: path.join(SHOT_DIR, "welcome.png") });
  console.log("visual ok - welcome page");

  console.log(`visual.test: all assertions passed. Screenshots saved to ${SHOT_DIR}`);
} finally {
  if (ctx) await ctx.close();
  await fs.rm(profileDir, { recursive: true, force: true }).catch(() => {});
}
