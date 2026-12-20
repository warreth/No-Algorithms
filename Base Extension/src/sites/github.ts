import type { SiteRule } from "../core/types.ts";
import { mountFocusOverlay, removeFocusOverlay } from "../core/overlay.ts";

/**
 * GitHub: keep code, issues, PRs, notifications, and search; remove the
 * discovery surfaces (trending, explore, topics, collections, events,
 * sponsors explore), the repo Pulse page, and the home "For you" feed.
 */

const OVERLAY_ID = "noalg-github-focus";

const OVERLAY_ROUTES = /^\/(trending|topics|collections|events)(\/|$)/;
const REDIRECT_ROUTES = /^\/(sponsors\/explore|explore)(\/|$)/;

const FEED_SELECTORS = [
  "feed-container",
  "#dashboard > div > feed-container",
  '[data-target="feed-container.content"]',
  ".js-feed-container"
];

const SIDE_RAIL_SELECTORS = [
  ".feed-sidebar",
  '[aria-label="Explore repositories"]'
];

const BLOCKED_LINK_RE = /^\/(trending|topics|collections|events|sponsors\/explore|explore|feed)(\/|$)/;

function isPulsePage(pathname: string): boolean {
  return /^\/[^/]+\/[^/]+\/pulse\/?$/.test(pathname);
}

function suppressHomeFeed(): void {
  if (location.pathname !== "/") return;
  for (const sel of FEED_SELECTORS) {
    document.querySelectorAll(sel).forEach((el) => el.classList.add("noalg-hidden"));
  }
  for (const sel of SIDE_RAIL_SELECTORS) {
    document.querySelectorAll(sel).forEach((el) => el.classList.add("noalg-hidden"));
  }
}

function restoreMainContent(): void {
  document.querySelectorAll("main.noalg-hidden, #js-repo-pjax-container.noalg-hidden").forEach((el) => {
    el.classList.remove("noalg-hidden");
  });
}

function restorePulseContent(): void {
  document.querySelectorAll("[data-noalg-pulse-hidden='1']").forEach((el) => {
    el.classList.remove("noalg-hidden");
    el.removeAttribute("data-noalg-pulse-hidden");
  });
}

function hideBlockedLinks(): void {
  document
    .querySelectorAll<HTMLAnchorElement>("a[href]:not([data-noalg-link-seen])")
    .forEach((link) => {
      link.dataset.noalgLinkSeen = "1";
      let pathname: string;
      try {
        pathname = new URL(link.getAttribute("href") || "", location.origin).pathname;
      } catch {
        return;
      }
      if (BLOCKED_LINK_RE.test(pathname)) link.classList.add("noalg-hidden");
    });
}

function syncGitHubRoute(pathname: string): void {
  if (REDIRECT_ROUTES.test(pathname)) {
    location.replace("/");
    return;
  }

  if (OVERLAY_ROUTES.test(pathname)) {
    mountFocusOverlay(OVERLAY_ID);
    document.querySelectorAll("main, #js-repo-pjax-container").forEach((el) => {
      el.classList.add("noalg-hidden");
    });
  } else {
    removeFocusOverlay(OVERLAY_ID);
    restoreMainContent();
  }

  if (isPulsePage(pathname)) {
    document
      .querySelectorAll<HTMLElement>("main > div, .repository-content, [data-hpc]")
      .forEach((el) => {
        el.classList.add("noalg-hidden");
        el.setAttribute("data-noalg-pulse-hidden", "1");
      });
  } else {
    restorePulseContent();
  }
}

export const githubRule: SiteRule = {
  domain: "github.com",
  onRouteChange: (pathname) => syncGitHubRoute(pathname),
  onInit: () => syncGitHubRoute(location.pathname),
  onMutation: () => {
    syncGitHubRoute(location.pathname);
    suppressHomeFeed();
    hideBlockedLinks();
  }
};
