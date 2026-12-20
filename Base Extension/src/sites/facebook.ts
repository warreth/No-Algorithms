import type { SiteRule } from "../core/types.ts";
import { createFocusOverlay, removeFocusOverlay } from "../core/overlay.ts";

const OVERLAY_ID = "noalg-fb-focus";
const ALGO_TEXT_RE =
  /(suggested for you|sponsored|reels and short videos|people you may know|groups you might like|voorgesteld voor jou|gesponsord)/i;

function isHomePath(pathname: string): boolean {
  return pathname === "/" || pathname === "/home" || pathname === "/home/";
}

function isAlgorithmicPost(post: Element): boolean {
  if (post.querySelector("[data-ad-preview], [data-ad-comet-preview]")) return true;
  if (post.querySelector('[aria-label="Open reel in Reels Viewer"]')) return true;
  const pagelet = (post as HTMLElement).dataset?.pagelet || "";
  if (pagelet.includes("Suggested") || pagelet.includes("Recommendation")) return true;

  const snippet = (post.textContent || "").slice(0, 320);
  if (ALGO_TEXT_RE.test(snippet)) {
    for (const el of post.querySelectorAll("span, div, h2, h3, h4, a")) {
      const t = (el.textContent || "").trim();
      if (t.length > 0 && t.length <= 40 && ALGO_TEXT_RE.test(t)) return true;
    }
  }
  return false;
}

function hideCommentBoxes(): void {
  document
    .querySelectorAll<HTMLElement>(
      'div[aria-label="Write a comment"], div[aria-label^="Leave a comment"], div[aria-label^="Comment"]'
    )
    .forEach((el) => {
      const wrapper = el.closest("form") || el.parentElement?.parentElement;
      if (wrapper) wrapper.classList.add("noalg-hidden");
    });
}

function injectFeedOverlay(): void {
  if (document.getElementById(OVERLAY_ID)) return;
  const feedContainer = document.querySelector<HTMLElement>('[role="feed"]');
  if (!feedContainer) return;

  const overlay = createFocusOverlay(OVERLAY_ID);
  if (!overlay) return;
  overlay.classList.add("noalg-overlay--inline");
  feedContainer.prepend(overlay);

  feedContainer
    .querySelectorAll<HTMLElement>(':scope > div[data-pagelet^="FeedUnit_"], :scope > div[aria-posinset]')
    .forEach((post) => post.classList.add("noalg-hidden"));
}

function processPosts(): void {
  if (isHomePath(location.pathname)) {
    injectFeedOverlay();
  } else {
    removeFocusOverlay(OVERLAY_ID);
  }

  document
    .querySelectorAll<HTMLElement>('div[data-pagelet^="FeedUnit_"], div[aria-posinset]')
    .forEach((post) => {
      if (!post.classList.contains("noalg-hidden") && isAlgorithmicPost(post)) {
        post.classList.add("noalg-hidden");
      }
    });

  // Profile timelines stay visible except reels.
  document
    .querySelectorAll<HTMLElement>('[data-pagelet="ProfileTimeline"] [aria-label="Open reel in Reels Viewer"]')
    .forEach((reel) => {
      reel.closest<HTMLElement>('[data-pagelet^="FeedUnit_"], [aria-posinset]')?.classList.add("noalg-hidden");
    });

  hideCommentBoxes();
}

/** Facebook: remove the ranked feed, reels, watch, gaming; keep profiles and groups. */
export const facebookRule: SiteRule = {
  domain: "facebook.com",
  onInit: () => {
    if (/^\/(reel|reels|watch|gaming)(\/|$)/.test(location.pathname)) {
      location.replace("/");
      return;
    }
    processPosts();
  },
  onRouteChange: (pathname) => {
    if (/^\/(reel|reels|watch|gaming)(\/|$)/.test(pathname)) {
      location.replace("/");
      return;
    }
    if (!isHomePath(pathname)) {
      removeFocusOverlay(OVERLAY_ID);
    }
  },
  onMutation: () => processPosts()
};
