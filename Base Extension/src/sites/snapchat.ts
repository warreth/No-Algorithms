import type { SiteRule } from "../core/types.ts";
import { mountFocusOverlay, pauseBackgroundMedia, removeFocusOverlay } from "../core/overlay.ts";

/**
 * Snapchat: keep chat/DMs working on web.snapchat.com; remove the
 * Stories and Spotlight buttons, the story rail, and the consumer
 * /spotlight, /discover, /explore, and /lens routes on www.snapchat.com.
 */

const OVERLAY_ID = "noalg-snapchat-focus";
const CONSUMER_ROUTES = /^\/(spotlight|discover|explore|lens)(\/|$)/;

const WEB_RAIL_SELECTORS = [
  "div.tCfts",
  'div[title="View stories"]',
  'div[title="View Spotlight Stories"]',
  '[class*="WGPER"]',
  '[title="Open Spotlight"]'
];

const STORY_SELECTORS = [
  '[aria-label*="Stories" i]',
  '[class*="OwWqx"]'
];

const isChatWeb = () => location.hostname === "web.snapchat.com";

function removeWebRail(): void {
  if (!isChatWeb()) return;
  for (const sel of WEB_RAIL_SELECTORS) {
    document.querySelectorAll(sel).forEach((el) => el.remove());
  }
  for (const sel of STORY_SELECTORS) {
    document.querySelectorAll(sel).forEach((el) => {
      if (!el.closest("main")) el.remove();
    });
  }
}

function syncSnapchatState(pathname: string): void {
  if (!isChatWeb() && CONSUMER_ROUTES.test(pathname)) {
    document.documentElement.classList.add("noalg-snap-blocked");
    mountFocusOverlay(OVERLAY_ID);
    document
      .querySelectorAll('#app, #main-content, [data-testid="page-frame"]')
      .forEach((el) => el.classList.add("noalg-hidden"));
    pauseBackgroundMedia();
  } else {
    document.documentElement.classList.remove("noalg-snap-blocked");
    removeFocusOverlay(OVERLAY_ID);
    document
      .querySelectorAll('#app.noalg-hidden, #main-content.noalg-hidden, [data-testid="page-frame"].noalg-hidden')
      .forEach((el) => el.classList.remove("noalg-hidden"));
  }
}

export const snapchatRule: SiteRule = {
  domain: "snapchat.com",
  onRouteChange: (pathname) => syncSnapchatState(pathname),
  onInit: () => {
    removeWebRail();
    syncSnapchatState(location.pathname);
  },
  onMutation: () => {
    removeWebRail();
    syncSnapchatState(location.pathname);
  }
};
