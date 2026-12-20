import type { SiteRule } from "../core/types.ts";
import { mountFocusOverlay, removeFocusOverlay } from "../core/overlay.ts";

const OVERLAY_ID = "noalg-reddit-focus";
const BLOCKED_CLASS = "noalg-reddit-blocked";
const BLOCKED_ROUTES = /^\/(best|hot|new|top|rising|r\/popular|r\/all)(\/|$)/i;

function isBlockedRoute(pathname: string): boolean {
  const norm = pathname || "/";
  return norm === "/" || BLOCKED_ROUTES.test(norm);
}

function syncRedditState(pathname: string): void {
  const blocked = isBlockedRoute(pathname);
  document.body?.classList.toggle(BLOCKED_CLASS, blocked);
  if (blocked) {
    mountFocusOverlay(OVERLAY_ID);
  } else {
    removeFocusOverlay(OVERLAY_ID);
  }
}

/** Reddit: allow deliberate subreddits, posts, profiles, and search;
 *  replace home, /best, /hot, /new, /top, /rising, /r/popular, and /r/all. */
export const redditRule: SiteRule = {
  domain: "reddit.com",
  onInit: () => {
    if (["old.reddit.com", "new.reddit.com", "sh.reddit.com"].includes(location.hostname)) {
      location.hostname = "www.reddit.com";
      return;
    }
    syncRedditState(location.pathname);
  },
  onRouteChange: (pathname) => syncRedditState(pathname),
  onMutation: () => syncRedditState(location.pathname)
};
