// Unit tests for the path-rule compiler and domain matcher. Run: npm test
import assert from "node:assert/strict";
import type { Settings } from "../src/core/types.ts";
import {
  compilePathRules,
  isPathBlocked,
  matchesDomains,
  shouldRewriteLink
} from "../src/core/paths.ts";
import { getActiveRules } from "../src/core/registry.ts";

function rulesFor(partial: Partial<Settings>): ReturnType<typeof compilePathRules> {
  const settings: Settings = {
    website_name: "test",
    home_path: "/home",
    blocked_paths: [],
    remove_links_to_path: [],
    ...partial
  };
  return compilePathRules(settings);
}

// --- blocked paths -------------------------------------------------------

{
  const r = rulesFor({ blocked_paths: ["exact:/reels/", "exact:/reels", "/explore"] });

  assert.ok(isPathBlocked("/reels", r));
  assert.ok(isPathBlocked("/reels/", r));
  assert.ok(!isPathBlocked("/reels/Cx123/", r), "exact must not be a prefix");
  assert.ok(!isPathBlocked("/reels123", r), "exact must not substring-match");
  assert.ok(!isPathBlocked("/reel/Cx123/", r), "single reel permalink stays allowed");

  assert.ok(isPathBlocked("/explore", r));
  assert.ok(isPathBlocked("/explore/", r));
  assert.ok(isPathBlocked("/explore/people", r), "prefix covers subpaths");
  assert.ok(!isPathBlocked("/explorer", r), "prefix must respect segment boundary");

  assert.ok(!isPathBlocked("/direct/inbox", r));
  assert.ok(!isPathBlocked("/p/Cx123", r));
}

{
  // root blocking (YouTube-style)
  const r = rulesFor({ blocked_paths: ["/shorts", "/"] });
  assert.ok(isPathBlocked("/", r), "bare root must be blocked");
  assert.ok(isPathBlocked("/shorts", r));
  assert.ok(isPathBlocked("/shorts/abc123", r));
  assert.ok(!isPathBlocked("/feed/subscriptions", r));
}

{
  // separated blockedRoot vs removeLinksRoot (Reddit-style)
  const r = rulesFor({
    blocked_paths: [],
    remove_links_to_path: ["exact:/", "exact:/?feed=home", "/r/popular", "/r/all"]
  });
  assert.ok(!isPathBlocked("/", r), "remove_links_to_path root must NOT trigger redirect");
  assert.ok(shouldRewriteLink("/", r), "root link still rewrites");
  assert.ok(shouldRewriteLink("/", r, "?feed=home"), "query-string exact rule matches");
  assert.ok(shouldRewriteLink("/r/popular", r));
  assert.ok(shouldRewriteLink("/r/all/comments/xyz", r));
  assert.ok(!shouldRewriteLink("/r/programming", r));

  // query-only rule without bare root does not match other query values
  const q = rulesFor({ remove_links_to_path: ["exact:/?feed=home"] });
  assert.ok(shouldRewriteLink("/", q, "?feed=home"));
  assert.ok(!shouldRewriteLink("/", q, "?feed=latest"), "different query must not match");
  assert.ok(!shouldRewriteLink("/", q, ""), "bare root must not match query-only rule");
}

{
  // query string in blocked_paths
  const r = rulesFor({ blocked_paths: ["exact:/?tab=foryou", "/feed?mode=ranked"] });
  assert.ok(isPathBlocked("/", r, "?tab=foryou"));
  assert.ok(!isPathBlocked("/", r, "?tab=following"));
  assert.ok(!isPathBlocked("/", r, ""));
  assert.ok(isPathBlocked("/feed", r, "?mode=ranked"));
  assert.ok(isPathBlocked("/feed", r, "?mode=ranked&sort=top"));
  assert.ok(!isPathBlocked("/feed", r, "?mode=chrono"));
}

{
  // regex metacharacters in paths are escaped
  const r = rulesFor({ blocked_paths: ["/r/all", "/a.b"] });
  assert.ok(isPathBlocked("/r/all", r));
  assert.ok(!isPathBlocked("/r/xll", r));
  assert.ok(isPathBlocked("/a.b", r));
  assert.ok(!isPathBlocked("/axb", r));
}

// --- link rewriting ------------------------------------------------------

{
  const r = rulesFor({
    remove_links_to_path: ["exact:/", "/r/popular", "/r/all", "exact:/sponsors/explore", "exact:/trending"]
  });

  assert.ok(shouldRewriteLink("/", r), "root link rewrite");
  assert.ok(shouldRewriteLink("/r/popular", r));
  assert.ok(shouldRewriteLink("/r/all/comments/xyz", r));
  assert.ok(shouldRewriteLink("/sponsors/explore", r));
  assert.ok(shouldRewriteLink("/trending", r));
  assert.ok(!shouldRewriteLink("/trending/developers", r), "exact rule must not prefix-match");
  assert.ok(!shouldRewriteLink("/user/repo", r));
  assert.ok(!shouldRewriteLink("/r/python", r));
}

// --- empty rules ---------------------------------------------------------

{
  const r = rulesFor({});
  assert.ok(!isPathBlocked("/", r));
  assert.ok(!isPathBlocked("/anything", r));
  assert.ok(!shouldRewriteLink("/", r));
}

// --- matchesDomains ------------------------------------------------------

{
  assert.ok(matchesDomains("youtube.com", "youtube.com"));
  assert.ok(matchesDomains("WWW.YOUTUBE.COM", "youtube.com"));
  assert.ok(matchesDomains("m.youtube.com", "youtube.com"));
  assert.ok(!matchesDomains("evil-youtube.com", "youtube.com"));
  assert.ok(!matchesDomains("youtube.com.evil.tld", "youtube.com"));
  assert.ok(matchesDomains("twitter.com", ["x.com", "twitter.com"]));
  assert.ok(matchesDomains("mobile.x.com", ["x.com", "twitter.com"]));
}

// --- registry ------------------------------------------------------------

{
  const yt = getActiveRules("www.youtube.com");
  assert.equal(yt.length, 1);
  assert.equal(yt[0].domain, "youtube.com");

  assert.equal(getActiveRules("youtube.com").length, 1);
  assert.equal(getActiveRules("evil-youtube.com").length, 0);
  assert.equal(getActiveRules("youtube.com.evil.tld").length, 0);
  assert.equal(getActiveRules("notyoutube.com").length, 0);

  assert.equal(getActiveRules("web.snapchat.com").length, 1);
  assert.equal(getActiveRules("www.snapchat.com").length, 1);

  assert.equal(getActiveRules("x.com").length, 1);
  assert.equal(getActiveRules("twitter.com").length, 1);
  assert.equal(getActiveRules("threads.com").length, 1);
  assert.equal(getActiveRules("www.threads.net").length, 1, "threads.net matches threads rule");
  assert.equal(getActiveRules("www.pinterest.com").length, 1);
  assert.equal(getActiveRules("pinterest.co.uk").length, 0);
  assert.equal(getActiveRules("www.twitch.tv").length, 1);
  assert.equal(getActiveRules("evil-twitch.tv").length, 0);
}

console.log("paths.test: all assertions passed");
