// DOM integration tests: run the real dist/main.js and dist/popup.js bundles
// in jsdom against realistic per-site HTML fixtures. Run: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const mainBundle = readFileSync(new URL("../dist/main.js", import.meta.url), "utf8");
const popupBundle = readFileSync(new URL("../dist/popup.js", import.meta.url), "utf8");
const popupHtml = readFileSync(new URL("../sites/popup/index.html", import.meta.url), "utf8");

function makeChromeStorageStub(initial = {}) {
  const store = { ...initial };
  const listeners = [];
  return {
    store,
    api: {
      runtime: {
        id: "test-extension-id",
        getURL: (p) => "chrome-extension://noalg.test/" + p.replace(/^\//, ""),
        lastError: null
      },
      tabs: {
        create: () => {}
      },
      storage: {
        sync: {
          get: (key, cb) => cb(key in store ? { [key]: store[key] } : {}),
          set: (items, cb) => {
            const changes = {};
            for (const [k, v] of Object.entries(items)) {
              changes[k] = { oldValue: store[k], newValue: v };
              store[k] = v;
            }
            for (const fn of listeners) fn(changes, "sync");
            cb?.();
          }
        },
        onChanged: {
          addListener: (fn) => listeners.push(fn),
          removeListener: (fn) => {
            const i = listeners.indexOf(fn);
            if (i >= 0) listeners.splice(i, 1);
          }
        }
      }
    }
  };
}

function boot(dom, storageInitial) {
  const stub = makeChromeStorageStub(storageInitial);
  dom.window.chrome = stub.api;
  dom.window.eval(mainBundle);
  return stub;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, ms = 3000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (fn()) return true;
    await sleep(40);
  }
  return Boolean(fn());
}

function makeDom(url, html) {
  return new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true });
}

// --------------------------------------------------------------------------
// 1. Reddit: home, /r/popular, /r/all show overlay; subreddits and posts stay.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://www.reddit.com/", `<!doctype html><html><body>
    <div id="main-content"><shreddit-feed>home posts</shreddit-feed></div>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => doc.getElementById("noalg-reddit-focus")), "overlay mounted on home");
  assert.ok(doc.body.classList.contains("noalg-reddit-blocked"), "home marked blocked");

  // Navigate to a deliberate subreddit: overlay removed.
  dom.window.history.pushState({}, "", "/r/programming/");
  assert.ok(await waitFor(() => !doc.getElementById("noalg-reddit-focus")), "overlay removed on subreddit");
  assert.ok(!doc.body.classList.contains("noalg-reddit-blocked"), "subreddit unblocked");

  // Navigate to /r/popular: overlay returns.
  dom.window.history.pushState({}, "", "/r/popular/");
  assert.ok(await waitFor(() => doc.getElementById("noalg-reddit-focus")), "overlay on /r/popular");
  assert.ok(doc.body.classList.contains("noalg-reddit-blocked"), "/r/popular blocked");

  // Navigate to post page: overlay removed.
  dom.window.history.pushState({}, "", "/r/programming/comments/abc/title/");
  assert.ok(await waitFor(() => !doc.getElementById("noalg-reddit-focus")), "overlay removed on post page");
  assert.ok(!doc.body.classList.contains("noalg-reddit-blocked"), "post page unblocked");

  // Navigate to /r/all: overlay returns.
  dom.window.history.pushState({}, "", "/r/all/");
  assert.ok(await waitFor(() => doc.getElementById("noalg-reddit-focus")), "overlay on /r/all");
  console.log("reddit DOM test passed");
}

// --------------------------------------------------------------------------
// 2. Instagram: caption false-positive protection, multi-lang ads/suggested,
//    late hydration, caught-up divider, right rail, reel wheel/arrow block.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://www.instagram.com/", `<!doctype html><html><body>
    <nav>
      <a href="/">Home</a>
      <a href="/explore/">Explore</a>
      <a href="/reels/">Reels</a>
      <a href="/direct/inbox/">DMs</a>
    </nav>
    <main>
      <div class="feed-list">
        <article id="friend-caption">
          <header><span>friend_user</span><time>2h</time></header>
          <p>Follow my dog account and see more photos from our trip!</p>
        </article>
        <article id="suggested-en">
          <header><span>other_user</span><span>Suggested for you</span><time>3h</time></header>
        </article>
        <article id="sponsored-nl">
          <header><span>shop_nl</span><span>Gesponsord</span><time>1h</time></header>
        </article>
        <article id="follow-de">
          <header><span>creator_de</span><button>Folgen</button><time>5h</time></header>
        </article>
        <article id="collab-post">
          <header><span>alice and bob•2h</span><time>2h</time></header>
        </article>
        <article id="late-ad">
          <header><span>brand_user</span><time>10m</time></header>
          <p>Product photo</p>
        </article>
        <div id="divider"><h2>You're all caught up</h2></div>
        <article id="after-divider">
          <header><span>random_user</span><time>4h</time></header>
        </article>
      </div>
    </main>
    <aside id="right-rail">
      <div><span>Suggested for you</span><button>Follow</button></div>
    </aside>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;

  assert.ok(
    await waitFor(() => [...doc.querySelectorAll("article")].every((a) => a.getAttribute("data-noalg-verdict")), 4000),
    "all articles judged"
  );

  const verdict = (id) => doc.getElementById(id).getAttribute("data-noalg-verdict");
  assert.equal(verdict("friend-caption"), "kept", "friend post mentioning Follow and see more stays kept");
  assert.equal(verdict("suggested-en"), "blocked", "EN Suggested for you blocked");
  assert.equal(verdict("sponsored-nl"), "blocked", "NL Gesponsord blocked");
  assert.equal(verdict("follow-de"), "blocked", "DE Folgen CTA in header blocked");
  assert.equal(verdict("collab-post"), "blocked", "collab header blocked");
  assert.equal(verdict("late-ad"), "kept", "unlabelled post initially kept");

  // Caught-up divider hides itself and subsequent articles, mounts banner.
  assert.ok(doc.getElementById("noalg-ig-caught-up"), "caught-up banner mounted");
  assert.equal(doc.getElementById("divider").getAttribute("data-noalg-hide"), "true", "divider hidden");
  assert.equal(verdict("after-divider"), "blocked", "article after caught-up divider blocked");

  // Right-rail suggestions hidden.
  assert.equal(doc.getElementById("right-rail").getAttribute("data-noalg-hide"), "true", "right rail hidden");

  // Late-hydrating Sponsored label flips kept -> blocked.
  const lateLabel = doc.createElement("span");
  lateLabel.textContent = "Sponsored";
  doc.querySelector("#late-ad header").appendChild(lateLabel);
  assert.ok(await waitFor(() => verdict("late-ad") === "blocked", 2000), "late-hydrating ad caught");

  // Links rewritten properly; DMs untouched.
  assert.equal(doc.querySelector('a[og_href="/reels/"]').getAttribute("href"), "/");
  assert.equal(doc.querySelector('a[og_href="/explore/"]').getAttribute("href"), "/");
  assert.equal(doc.querySelector('a[href="/direct/inbox/"]').getAttribute("og_href"), null);

  // Single reel permalink activates reel-view class and blocks arrow/wheel scrolling.
  dom.window.history.pushState({}, "", "/reel/Cx123/");
  assert.ok(await waitFor(() => doc.body.classList.contains("noalg-reel-view")), "reel view active");
  const keyEvt = new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true, bubbles: true });
  doc.body.dispatchEvent(keyEvt);
  assert.ok(keyEvt.defaultPrevented, "ArrowDown prevented in reel view");
  const wheelEvt = new dom.window.WheelEvent("wheel", { cancelable: true, bubbles: true });
  doc.body.dispatchEvent(wheelEvt);
  assert.ok(wheelEvt.defaultPrevented, "wheel scroll prevented in reel view");

  // Leaving reel view restores normal keyboard navigation.
  dom.window.history.pushState({}, "", "/direct/t/thread123/");
  assert.ok(await waitFor(() => !doc.body.classList.contains("noalg-reel-view")), "reel view cleared on DMs");
  console.log("instagram DOM test passed");
}

// --------------------------------------------------------------------------
// 3. YouTube: shorts/playables link rewriting, info card + playlist cleanup.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://www.youtube.com/watch?v=abc", `<!doctype html><html><body>
    <ytd-watch-flexy>
      <div id="secondary-inner"><div id="related">recs</div></div>
    </ytd-watch-flexy>
    <a href="/shorts/xyz">a short</a>
    <a href="/playables">playables</a>
    <a href="https://m.youtube.com/shorts/mob">mobile short</a>
    <a href="/watch?v=next">next video</a>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => doc.querySelector('a[og_href="/shorts/xyz"]')), "shorts link rewritten");
  assert.ok(doc.querySelector('a[og_href="/playables"]'), "playables link rewritten");
  assert.ok(doc.querySelector('a[og_href="https://m.youtube.com/shorts/mob"]'), "subdomain shorts rewritten");
  assert.equal(doc.querySelector('a[href="/watch?v=next"]').getAttribute("og_href"), null);
  assert.ok(doc.getElementById("info-card"), "info card mounted on watch page");
  assert.ok(doc.getElementById("no-alg-blur-style"), "blur style injected");

  // Playlist watch page removes blur and info card.
  doc.querySelector("ytd-watch-flexy").setAttribute("playlist", "");
  const trigger = doc.createElement("span");
  doc.body.appendChild(trigger);
  assert.ok(await waitFor(() => !doc.getElementById("info-card")), "info card removed on playlist");
  assert.ok(!doc.getElementById("no-alg-blur-style"), "blur style removed on playlist");
  console.log("youtube DOM test passed");
}

// --------------------------------------------------------------------------
// 4. Facebook: overlay ID standardized, route cleanup, text algo markers.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://www.facebook.com/", `<!doctype html><html><body>
    <div role="feed">
      <div data-pagelet="FeedUnit_1"><span>Suggested for you</span></div>
      <div data-pagelet="FeedUnit_2">Friend update</div>
    </div>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => doc.getElementById("noalg-fb-focus")), "facebook home overlay mounted");
  assert.ok(doc.querySelector('[data-pagelet="FeedUnit_1"]').classList.contains("noalg-hidden"), "feed unit hidden");

  dom.window.history.pushState({}, "", "/groups/coding");
  assert.ok(await waitFor(() => !doc.getElementById("noalg-fb-focus")), "overlay removed on group page");
  console.log("facebook DOM test passed");
}

// --------------------------------------------------------------------------
// 5. GitHub: overlay + SPA cleanup when leaving /trending and /pulse.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://github.com/trending", `<!doctype html><html><body>
    <main id="js-repo-pjax-container"><div class="repository-content">trending</div></main>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => doc.getElementById("noalg-github-focus")), "overlay on trending");
  assert.ok(doc.querySelector("main").classList.contains("noalg-hidden"), "main hidden on trending");

  dom.window.history.pushState({}, "", "/WarreTh/No-Algorithms");
  assert.ok(await waitFor(() => !doc.getElementById("noalg-github-focus")), "overlay removed on repo");
  assert.ok(!doc.querySelector("main").classList.contains("noalg-hidden"), "main restored on repo");

  dom.window.history.pushState({}, "", "/WarreTh/No-Algorithms/pulse");
  assert.ok(await waitFor(() => doc.querySelector(".repository-content").classList.contains("noalg-hidden")), "pulse hidden");
  dom.window.history.pushState({}, "", "/WarreTh/No-Algorithms/issues");
  assert.ok(await waitFor(() => !doc.querySelector(".repository-content").classList.contains("noalg-hidden")), "issues restored");
  console.log("github DOM test passed");
}

// --------------------------------------------------------------------------
// 6. Snapchat web & consumer.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://web.snapchat.com/", `<!doctype html><html><body>
    <div id="root">
      <div class="tCfts"><button title="View stories">Stories</button></div>
      <div class="chat-list"><div class="conversation">Friend chat</div></div>
      <div class="WGPER" title="Open Spotlight"></div>
    </div>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => !doc.querySelector(".tCfts")));
  assert.ok(doc.querySelector(".conversation"));

  const dom2 = makeDom("https://www.snapchat.com/spotlight", `<!doctype html><html><body>
    <div data-testid="page-frame"><div id="main-content">feed</div></div>
  </body></html>`);
  boot(dom2);
  const doc2 = dom2.window.document;
  assert.ok(await waitFor(() => doc2.getElementById("noalg-snapchat-focus")));
  assert.ok(doc2.documentElement.classList.contains("noalg-snap-blocked"));
  console.log("snapchat DOM test passed");
}

// --------------------------------------------------------------------------
// 7. X: auto-switches For You -> Following and supports multi-language tabs.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://x.com/home", `<!doctype html><html><body>
    <div data-testid="primaryColumn">
      <div role="tablist">
        <button role="tab" aria-selected="true" id="tab-foryou">Voor jou</button>
        <button role="tab" aria-selected="false" id="tab-following">Volgend</button>
      </div>
      <div aria-label="Timeline: Your home timeline"><article>post</article></div>
    </div>
    <div data-testid="sidebarColumn"></div>
  </body></html>`);
  const doc = dom.window.document;
  let clicked = false;
  doc.getElementById("tab-following").addEventListener("click", () => {
    clicked = true;
    doc.getElementById("tab-foryou").setAttribute("aria-selected", "false");
    doc.getElementById("tab-following").setAttribute("aria-selected", "true");
  });

  boot(dom);
  assert.ok(await waitFor(() => clicked), "auto-switched to localized Following tab");
  assert.ok(await waitFor(() => !doc.body.classList.contains("noalg-x-foryou")), "following timeline visible");
  assert.ok(doc.querySelector('[data-testid="sidebarColumn"]').classList.contains("noalg-hidden"));
  console.log("x DOM test passed");
}

// --------------------------------------------------------------------------
// 8. Threads: works on both threads.net and threads.com, cleans up on profile.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://www.threads.net/", `<!doctype html><html><body>
    <div role="feed"><article>thread</article></div>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => doc.getElementById("noalg-threads-focus")), "overlay on threads.net home");
  assert.ok(doc.body.classList.contains("noalg-threads-blocked"));

  dom.window.history.pushState({}, "", "/@github");
  assert.ok(await waitFor(() => !doc.getElementById("noalg-threads-focus")), "overlay gone on profile");
  assert.ok(!doc.body.classList.contains("noalg-threads-blocked"));
  console.log("threads DOM test passed");
}

// --------------------------------------------------------------------------
// 9. Pinterest: home feed (/) and /today blocked; profiles stay clean.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://www.pinterest.com/", `<!doctype html><html><body>
    <div data-test-id="homefeed-feed"><article>pin</article></div>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => doc.getElementById("noalg-pinterest-focus")), "overlay on pinterest root");
  assert.ok(doc.documentElement.classList.contains("noalg-pinterest-blocked"));

  dom.window.history.pushState({}, "", "/github/");
  assert.ok(await waitFor(() => !doc.getElementById("noalg-pinterest-focus")), "overlay gone on profile");
  assert.ok(!doc.documentElement.classList.contains("noalg-pinterest-blocked"));
  console.log("pinterest DOM test passed");
}

// --------------------------------------------------------------------------
// 10. Twitch: link rewrite + Recommended Channels hidden.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://www.twitch.tv/directory/following", `<!doctype html><html><body>
    <nav>
      <a href="/">Home</a>
      <a href="/directory">Browse</a>
      <a href="/esl_csgo">esl_csgo</a>
      <div aria-label="Recommended Channels">rec</div>
    </nav>
  </body></html>`);
  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => doc.querySelector('a[og_href="/"]')));
  assert.equal(doc.querySelector('a[og_href="/"]').getAttribute("href"), "/directory/following");
  assert.equal(doc.querySelector('a[og_href="/directory"]').getAttribute("href"), "/directory/following");
  assert.equal(doc.querySelector('a[href="/esl_csgo"]').getAttribute("og_href"), null);
  assert.ok(doc.querySelector('[aria-label="Recommended Channels"]').classList.contains("noalg-hidden"));
  console.log("twitch DOM test passed");
}

// --------------------------------------------------------------------------
// 11. TikTok: overlay mounts and background video pauses/mutes.
// --------------------------------------------------------------------------
{
  const dom = makeDom("https://www.tiktok.com/", `<!doctype html><html><body>
    <div id="app"><video id="vid"></video></div>
  </body></html>`);
  const video = dom.window.document.getElementById("vid");
  let paused = false;
  Object.defineProperty(video, "paused", { get: () => paused });
  video.pause = () => { paused = true; };

  boot(dom);
  const doc = dom.window.document;
  assert.ok(await waitFor(() => doc.getElementById("noalg-tiktok-focus")));
  assert.ok(await waitFor(() => doc.getElementById("noalg-page-timer")));
  assert.ok(paused, "tiktok video paused");
  assert.equal(video.muted, true, "tiktok video muted");
  console.log("tiktok DOM test passed");
}

// --------------------------------------------------------------------------
// 12. Popup UI: toggling controls updates chrome.storage and disables grow.
// --------------------------------------------------------------------------
{
  const dom = new JSDOM(popupHtml, { url: "chrome-extension://noalg.test/sites/popup/index.html", runScripts: "outside-only" });
  const stub = makeChromeStorageStub({
    noalg_timer_settings: { enabled: true, growOverTime: true }
  });
  dom.window.chrome = stub.api;
  dom.window.eval(popupBundle);
  await sleep(60);

  const doc = dom.window.document;
  const enabled = doc.getElementById("toggle-timer-enabled");
  const grow = doc.getElementById("toggle-timer-grow");

  assert.equal(enabled.checked, true);
  assert.equal(grow.checked, true);
  assert.equal(grow.disabled, false);

  enabled.checked = false;
  enabled.dispatchEvent(new dom.window.Event("change"));
  await sleep(40);
  assert.deepEqual({ ...stub.store.noalg_timer_settings }, { enabled: false, growOverTime: true });
  assert.equal(grow.disabled, true, "grow toggle disabled when timer is off");

  enabled.checked = true;
  enabled.dispatchEvent(new dom.window.Event("change"));
  await sleep(40);
  assert.equal(grow.disabled, false, "grow toggle re-enabled when timer is on");

  grow.checked = false;
  grow.dispatchEvent(new dom.window.Event("change"));
  await sleep(40);
  assert.deepEqual({ ...stub.store.noalg_timer_settings }, { enabled: true, growOverTime: false });
  console.log("popup DOM test passed");
}

console.log("dom.test: all assertions passed");
process.exit(0);
