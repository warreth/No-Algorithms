import type { SiteRule } from "../core/types.ts";
import { mountFocusOverlay, removeFocusOverlay } from "../core/overlay.ts";

/**
 * Pinterest: keep pins, boards, profiles, search, and the following feed;
 * replace the ranked home feed (/), Today articles, Ideas pages, and the
 * video/category discovery feeds with the focus overlay.
 */

const OVERLAY_ID = "noalg-pinterest-focus";
const BLOCKED_ROUTES = /^\/(today|ideas|videos|categories)(\/|$)/;

function isBlockedRoute(pathname: string): boolean {
  const norm = pathname || "/";
  return norm === "/" || BLOCKED_ROUTES.test(norm);
}

function syncPinterestState(pathname: string): void {
  const blocked = isBlockedRoute(pathname);
  document.documentElement.classList.toggle("noalg-pinterest-blocked", blocked);
  if (blocked) {
    mountFocusOverlay(OVERLAY_ID);
  } else {
    removeFocusOverlay(OVERLAY_ID);
  }
}

export const pinterestRule: SiteRule = {
  domain: "pinterest.com",
  onRouteChange: (pathname) => syncPinterestState(pathname),
  onInit: () => syncPinterestState(location.pathname),
  onMutation: () => syncPinterestState(location.pathname)
};
