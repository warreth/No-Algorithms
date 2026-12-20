// Engine redirect and route-polling tests. The real bundled dist/main.js
// runs inside a vm context with a controllable Location.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const bundle = readFileSync(new URL("../dist/main.js", import.meta.url), "utf8");

async function bootEngine(url, { readyState = "complete" } = {}) {
  let u = new URL(url);
  const replacements = [];
  const assignments = [];
  const eventListeners = new Map();

  const location = {
    get origin() { return u.origin; },
    get protocol() { return u.protocol; },
    get host() { return u.host; },
    get hostname() { return u.hostname; },
    get port() { return u.port; },
    get pathname() { return u.pathname; },
    get search() { return u.search; },
    get href() { return u.href; },
    replace: (x) => replacements.push(x),
    assign: (x) => assignments.push(x)
  };

  const ctx = {
    location,
    replacements,
    assignments,
    setUrl: (nextUrl) => { u = new URL(nextUrl, u.origin); },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    URL,
    RegExp,
    JSON,
    Promise,
    Math,
    Number,
    String,
    Object,
    Array,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    history: { pushState() {}, replaceState() {} },
    addEventListener(type, fn) {
      if (!eventListeners.has(type)) eventListeners.set(type, []);
      eventListeners.get(type).push(fn);
    },
    removeEventListener() {},
    sessionStorage: {
      _s: {},
      getItem(k) { return this._s[k] ?? null; },
      setItem(k, v) { this._s[k] = String(v); }
    },
    document: {
      readyState,
      title: "",
      head: { appendChild() {} },
      body: {
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        appendChild() {},
        contains: () => true
      },
      documentElement: {
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
      },
      createElement: () => ({
        style: {},
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        dataset: {},
        append() {},
        setAttribute() {},
        removeAttribute() {},
        getAttribute: () => null,
        appendChild() {},
        addEventListener() {},
        remove() {}
      }),
      addEventListener() {},
      removeEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null
    }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;

  vm.createContext(ctx);
  vm.runInContext(bundle, ctx);
  await new Promise((r) => setTimeout(r, 80));
  return ctx;
}

// --- document_start instant redirect (before DOMContentLoaded) -------------
{
  const ctx = await bootEngine("https://www.youtube.com/shorts/instant", { readyState: "loading" });
  assert.equal(
    ctx.replacements[0],
    "https://www.youtube.com/feed/subscriptions",
    "redirects synchronously at document_start even while loading"
  );
}

// --- YouTube ---------------------------------------------------------------
{
  const ctx = await bootEngine("https://www.youtube.com/");
  assert.equal(ctx.replacements[0], "https://www.youtube.com/feed/subscriptions");
}
{
  const ctx = await bootEngine("https://www.youtube.com/shorts/abc123");
  assert.equal(ctx.replacements[0], "https://www.youtube.com/feed/subscriptions");
}
{
  const ctx = await bootEngine("https://www.youtube.com/playables");
  assert.equal(ctx.replacements[0], "https://www.youtube.com/feed/subscriptions");
}
{
  const ctx = await bootEngine("https://www.youtube.com/feed/trending");
  assert.equal(ctx.replacements[0], "https://www.youtube.com/feed/subscriptions");
}
{
  const ctx = await bootEngine("https://www.youtube.com/feed/music");
  assert.equal(ctx.replacements[0], "https://www.youtube.com/feed/subscriptions");
}
{
  const ctx = await bootEngine("https://www.youtube.com/watch?v=abc");
  assert.equal(ctx.replacements.length, 0);
}
{
  const ctx = await bootEngine("https://www.youtube.com/@somechannel");
  assert.equal(ctx.replacements.length, 0);
}

// --- MAIN-world SPA route change detected via fallback polling -------------
{
  const ctx = await bootEngine("https://www.youtube.com/watch?v=abc");
  assert.equal(ctx.replacements.length, 0);
  // Mutate URL without calling history.pushState (simulates MAIN-world SPA router).
  ctx.setUrl("https://www.youtube.com/shorts/fromMainWorld");
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(
    ctx.replacements[0],
    "https://www.youtube.com/feed/subscriptions",
    "isolated-world polling catches MAIN-world navigation to blocked path"
  );
}

// --- Instagram -------------------------------------------------------------
{
  const ctx = await bootEngine("https://www.instagram.com/reels/");
  assert.equal(ctx.replacements[0], "https://www.instagram.com/", "reels feed tab redirects home");
}
{
  const ctx = await bootEngine("https://www.instagram.com/reels");
  assert.equal(ctx.replacements[0], "https://www.instagram.com/", "reels tab without slash redirects home");
}
{
  const ctx = await bootEngine("https://www.instagram.com/explore/");
  assert.equal(ctx.replacements[0], "https://www.instagram.com/", "explore redirects home");
}
{
  const ctx = await bootEngine("https://www.instagram.com/audio/123/");
  assert.equal(ctx.replacements[0], "https://www.instagram.com/", "audio redirects home");
}
{
  const ctx = await bootEngine("https://www.instagram.com/reel/Cx123/");
  assert.equal(ctx.replacements.length, 0, "single reel permalink stays allowed");
}
{
  const ctx = await bootEngine("https://www.instagram.com/reels/Cx123/");
  assert.equal(ctx.replacements.length, 0, "single /reels/<id> permalink stays allowed");
}
{
  const ctx = await bootEngine("https://www.instagram.com/direct/t/abc/");
  assert.equal(ctx.replacements.length, 0, "DMs never redirected");
}
{
  const ctx = await bootEngine("https://www.instagram.com/p/Cx123/");
  assert.equal(ctx.replacements.length, 0, "post permalinks never redirected");
}

// --- Reddit ----------------------------------------------------------------
{
  const ctx = await bootEngine("https://www.reddit.com/");
  assert.equal(ctx.replacements.length, 0, "reddit root handled by overlay, not redirect");
}
{
  const ctx = await bootEngine("https://www.reddit.com/r/popular");
  assert.equal(ctx.replacements.length, 0, "reddit popular handled by overlay, not redirect");
}

// --- Facebook --------------------------------------------------------------
{
  const ctx = await bootEngine("https://www.facebook.com/watch/");
  assert.equal(ctx.replacements[0], "https://www.facebook.com/", "facebook watch redirected");
}
{
  const ctx = await bootEngine("https://www.facebook.com/reel/123");
  assert.equal(ctx.replacements[0], "https://www.facebook.com/", "facebook reel redirected");
}

// --- Snapchat --------------------------------------------------------------
{
  const ctx = await bootEngine("https://www.snapchat.com/spotlight");
  assert.ok(ctx.replacements.includes("https://www.snapchat.com/web"));
}
{
  const ctx = await bootEngine("https://web.snapchat.com/");
  assert.equal(ctx.replacements.length, 0);
}

// --- X ---------------------------------------------------------------------
{
  const ctx = await bootEngine("https://x.com/explore");
  assert.equal(ctx.replacements.length, 0, "explore handled by overlay");
}
{
  const ctx = await bootEngine("https://twitter.com/warreth/status/123");
  assert.equal(ctx.replacements.length, 0);
}

// --- Threads ---------------------------------------------------------------
{
  const ctx = await bootEngine("https://www.threads.com/");
  assert.equal(ctx.replacements.length, 0);
}
{
  const ctx = await bootEngine("https://www.threads.net/");
  assert.equal(ctx.replacements.length, 0);
}
{
  const ctx = await bootEngine("https://www.threads.com/@github");
  assert.equal(ctx.replacements.length, 0);
}

// --- Pinterest -------------------------------------------------------------
{
  const ctx = await bootEngine("https://www.pinterest.com/");
  assert.equal(ctx.replacements.length, 0, "pinterest root handled by overlay");
}
{
  const ctx = await bootEngine("https://www.pinterest.com/today/");
  assert.equal(ctx.replacements.length, 0);
}
{
  const ctx = await bootEngine("https://www.pinterest.com/pin/12345/");
  assert.equal(ctx.replacements.length, 0);
}

// --- Twitch ----------------------------------------------------------------
{
  const ctx = await bootEngine("https://www.twitch.tv/");
  assert.equal(ctx.replacements[0], "https://www.twitch.tv/directory/following");
}
{
  const ctx = await bootEngine("https://www.twitch.tv/directory");
  assert.equal(ctx.replacements[0], "https://www.twitch.tv/directory/following");
}
{
  const ctx = await bootEngine("https://www.twitch.tv/directory/following");
  assert.equal(ctx.replacements.length, 0);
}
{
  const ctx = await bootEngine("https://www.twitch.tv/directory/category/just-chatting");
  assert.equal(ctx.replacements[0], "https://www.twitch.tv/directory/following");
}
{
  const ctx = await bootEngine("https://www.twitch.tv/esl_csgo");
  assert.equal(ctx.replacements.length, 0);
}

console.log("engine.test: all assertions passed");
process.exit(0);
