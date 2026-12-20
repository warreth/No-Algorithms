import type { SiteRule } from "../core/types.ts";
import { mountFocusOverlay, removeFocusOverlay } from "../core/overlay.ts";

/**
 * X (Twitter): keep the Following timeline, posts, profiles, and search;
 * hide the For You ranked feed, Explore, Trending, sidebar recommendations,
 * and Premium/Grok upsells. Automatically switches to Following when present.
 */

const OVERLAY_ID = "noalg-x-focus";
const OVERLAY_ROUTES = /^\/(explore|i\/trending)(\/|$)/;
const FOLLOWING_LABEL_RE = /^(following|volgend|folge ich|abonnements|siguiendo|seguindo|seguiti)$/i;

let switchedForPath = "";

function isHomePath(pathname: string): boolean {
  return pathname === "/" || pathname === "/home";
}

function getHomeTabs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"]'));
}

function isFollowingTab(tab: Element): boolean {
  return FOLLOWING_LABEL_RE.test((tab.textContent || "").trim());
}

/** True on the home page while the For You (ranked) tab is selected. */
function isForYouFeed(): boolean {
  if (!isHomePath(location.pathname)) return false;
  const selectedTab = document.querySelector('[role="tablist"] [role="tab"][aria-selected="true"]');
  if (!selectedTab) return false;
  return !isFollowingTab(selectedTab);
}

function maybeSwitchToFollowing(): void {
  if (!isHomePath(location.pathname)) {
    switchedForPath = "";
    return;
  }
  if (!isForYouFeed()) return;
  if (switchedForPath === location.pathname) return;

  const followingTab = getHomeTabs().find((tab) => isFollowingTab(tab));
  if (followingTab) {
    switchedForPath = location.pathname;
    followingTab.click();
  }
}

function hideSurfaces(): void {
  maybeSwitchToFollowing();
  document.body?.classList.toggle("noalg-x-foryou", isForYouFeed());

  document
    .querySelectorAll('[data-testid="sidebarColumn"]')
    .forEach((el) => el.classList.add("noalg-hidden"));
}

function syncXState(pathname: string): void {
  if (OVERLAY_ROUTES.test(pathname)) {
    document.documentElement.classList.add("noalg-x-blocked");
    mountFocusOverlay(OVERLAY_ID);
  } else {
    document.documentElement.classList.remove("noalg-x-blocked");
    removeFocusOverlay(OVERLAY_ID);
  }
  hideSurfaces();
}

export const xRule: SiteRule = {
  domain: ["x.com", "twitter.com"],
  onRouteChange: (pathname) => {
    switchedForPath = "";
    syncXState(pathname);
  },
  onInit: () => syncXState(location.pathname),
  onMutation: () => syncXState(location.pathname)
};
