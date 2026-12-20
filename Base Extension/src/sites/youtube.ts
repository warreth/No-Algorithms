import type { SiteRule } from "../core/types.ts";

const BLUR_STYLE_ID = "no-alg-blur-style";
const INFO_CARD_ID = "info-card";

function cleanupWatchUi(): void {
  document.getElementById(BLUR_STYLE_ID)?.remove();
  document.getElementById(INFO_CARD_ID)?.remove();
}

function updateWatchPage(): void {
  if (!location.pathname.startsWith("/watch")) {
    cleanupWatchUi();
    return;
  }

  const videoEl = document.querySelector("ytd-watch-flexy");
  const sidebarEl = document.querySelector("#secondary-inner");
  if (!videoEl || !sidebarEl) return;

  const isPlaylist = videoEl.hasAttribute("playlist");
  const hasLiveChat = sidebarEl.contains(document.querySelector("#chat-container"));
  const isTheater = videoEl.hasAttribute("theater");
  const blurNeeded = !isPlaylist && !hasLiveChat;

  const existingBlur = document.getElementById(BLUR_STYLE_ID);
  if (blurNeeded && !isTheater && !existingBlur) {
    const style = document.createElement("style");
    style.id = BLUR_STYLE_ID;
    style.textContent =
      "#related, ytd-watch-next-secondary-results-renderer { filter: blur(10px) !important; pointer-events: none !important; }";
    document.head.appendChild(style);
  } else if ((!blurNeeded || isTheater) && existingBlur) {
    existingBlur.remove();
  }

  const existingCard = document.getElementById(INFO_CARD_ID);
  if (!blurNeeded) {
    existingCard?.remove();
    return;
  }

  if (!existingCard) {
    const infoEl = document.createElement("div");
    infoEl.id = INFO_CARD_ID;
    infoEl.classList.add("noalg-info-card");

    const top = document.createElement("span");
    top.textContent = "What next?";
    top.id = "info-card-top-text";

    const main = document.createElement("span");
    main.textContent = "YOU decide.";
    main.id = "info-card-main-text";

    const button = document.createElement("button");
    button.textContent = "Search";
    button.id = "info-card-button";
    button.type = "button";
    button.addEventListener("click", () => {
      (document.querySelector('[name="search_query"]') as HTMLElement | null)?.focus();
    });

    const sponsorLink = document.createElement("a");
    sponsorLink.className = "noalg-sponsor-link";
    sponsorLink.href = "https://github.com/sponsors/WarreTh";
    sponsorLink.target = "_blank";
    sponsorLink.rel = "noopener noreferrer";
    sponsorLink.textContent = "Support No Algorithms";

    infoEl.append(top, main, button, sponsorLink);
    sidebarEl.insertBefore(infoEl, sidebarEl.firstChild);
  }
}

/** YouTube: subscriptions-only browsing. */
export const youtubeRule: SiteRule = {
  domain: "youtube.com",
  onRouteChange: (pathname) => {
    if (!pathname.startsWith("/watch")) cleanupWatchUi();
  },
  onMutation: () => updateWatchPage()
};
