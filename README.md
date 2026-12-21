# No Algorithms by WarreTh

[<img src="https://blog.mozilla.org/addons/files/2015/11/get-the-addon.png" alt="Get the add-on for Firefox" height="58">](https://addons.mozilla.org/en-US/firefox/addon/no-algorithms/) [<img src="https://developer.chrome.com/static/docs/webstore/branding/image/UV4C4ybeBTsZt43U4xis.png" alt="Available in the Chrome Web Store" height="58">](https://chromewebstore.google.com/detail/fcdiiaodicmddljfoceilmacapeppomi)

Inspired by [No-Algorithms](https://github.com/thejoeman23/No-Algorithms) by thejoeman23.

A browser extension that removes short-form video and algorithmic feeds from social media websites while keeping the useful parts intact.

## Supported sites

| Site | What gets removed | What stays usable |
| --- | --- | --- |
| **YouTube** | Home feed (redirects to Subscriptions), Shorts across desktop and mobile, comments, recommendation sidebar (replaced by a "What next? YOU decide." card), endscreen video walls, Trending/Music/Gaming/Sports/News/Courses/Podcasts/Playables | Subscriptions, search, watch pages, playlists, live chat, channels |
| **Instagram** | Reels tab, Explore, Audio pages, suggested posts, sponsored ads, paid partnerships, collab recommendations, right-rail suggestions, inline Threads promo cards, and suggested posts after the "You're all caught up" divider | Followed feed, stories, DMs, profiles, search, and single shared reel permalinks (with next/prev scrolling disabled) |
| **Reddit** | Home feed, /best, /hot, /new, /top, /rising, /r/popular, /r/all (focus overlay), sidebars, old/new/sh redirect | Deliberate subreddits (/r/name), post pages (/comments/), user profiles, search |
| **TikTok** | The entire For You feed (focus overlay and paused background media) | None |
| **Facebook** | Ranked home feed (focus overlay), Reels, Watch, Gaming, Meta AI, comment boxes, suggested and sponsored posts | Profiles, groups, events |
| **GitHub** | Trending, Explore, Topics, Collections, Events, Sponsors explore, home "For you" feed, right-rail recommendations, repo Pulse | Repos, issues, PRs, notifications, search |
| **Snapchat** | Stories and Spotlight buttons on web.snapchat.com, story rail, consumer /spotlight, /discover, /explore, /lens pages | Chat/DMs, calls |
| **X (Twitter)** | For You ranked feed (auto-switches to Following), Explore/Trending, "Who to follow" and Trends sidebars, Premium/Grok upsells | Following timeline, posts, profiles, search, lists |
| **Threads** | Ranked "For you" home feed and Explore on threads.com and threads.net (focus overlay) | @profiles, post permalinks |
| **Pinterest** | Ranked home feed, Today articles, Ideas, videos, categories (focus overlay), and related "More ideas" pin grids | Pins, boards, profiles, search, following feed |
| **Twitch** | Ranked browse feed (home and /directory shelves redirect to /directory/following), recommended channels, downloads, Prime offers | /directory/following, followed channels, channel pages, search, clips |

## Toolbar popup

Site filters stay always on with no pause toggle. The toolbar popup only controls the corner page timer:

- **Show page timer**: turn the corner elapsed-time indicator on or off.
- **Grow timer over time**: turn the gradual size increase (every 3 minutes) on or off while keeping the timer visible.
- **Browser lock guide**: opens the onboarding page with instructions to lock the extension using browser enterprise policies.

Preferences are stored locally via `chrome.storage.sync` (with fallback to `chrome.storage.local`).

## Screenshots

### YouTube

**Before** | **After**
:---:|:---:
![YouTube Before](Assets/Screenshots/yt-before.png) | ![YouTube After](Assets/Screenshots/yt-after.png)

### Instagram

**Before** | **After**
:---:|:---:
![Instagram Before](Assets/Screenshots/insta-before.png) | ![Instagram After](Assets/Screenshots/insta-after.png)

## Installation

Install from the buttons at the top. Pre-release builds are available on the [Releases](https://github.com/WarreTh/No-Algorithms/releases) page:

- **Google Chrome:** download `chrome-extension-[VERSION].zip`, unzip it, open `chrome://extensions`, enable Developer mode, and load the unzipped folder.
- **Mozilla Firefox:** download `firefox-extension-[VERSION].xpi` and drag it into a Firefox window to install.

## Privacy

This extension runs locally on your device and does not collect or transmit any user data. See [PRIVACY.md](PRIVACY.md).

## License

Licensed under the GNU Affero General Public License v3.0 (AGPLv3). See [LICENSE](LICENSE).
