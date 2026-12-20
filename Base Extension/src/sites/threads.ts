import type { SiteRule } from "../core/types.ts";
import { mountFocusOverlay, pauseBackgroundMedia, removeFocusOverlay } from "../core/overlay.ts";

/**
 * Threads: the whole home feed is ranked "For you" with no chronological
 * alternative, so the feed surface is replaced by the focus overlay.
 * Profiles (@user) and post permalinks stay fully usable.
 */

const OVERLAY_ID = "noalg-threads-focus";

function isFeedPage(pathname: string): boolean {
  return pathname === "/" || pathname === "" || pathname === "/feed" || pathname.startsWith("/explore");
}

function syncThreadsState(pathname: string): void {
  const blocked = isFeedPage(pathname);
  document.body?.classList.toggle("noalg-threads-blocked", blocked);
  if (blocked) {
    mountFocusOverlay(OVERLAY_ID);
    pauseBackgroundMedia();
  } else {
    removeFocusOverlay(OVERLAY_ID);
  }
}

export const threadsRule: SiteRule = {
  domain: ["threads.com", "threads.net"],
  onRouteChange: (pathname) => syncThreadsState(pathname),
  onInit: () => syncThreadsState(location.pathname),
  onMutation: () => syncThreadsState(location.pathname)
};
