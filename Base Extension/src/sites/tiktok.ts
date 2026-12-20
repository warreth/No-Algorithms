import type { SiteRule } from "../core/types.ts";
import { mountFocusOverlay, pauseBackgroundMedia } from "../core/overlay.ts";

const OVERLAY_ID = "noalg-tiktok-focus";

function blockTikTok(): void {
  mountFocusOverlay(OVERLAY_ID);
  pauseBackgroundMedia();
}

/** TikTok: entirely algorithmic; the whole app is replaced by the overlay. */
export const tiktokRule: SiteRule = {
  domain: "tiktok.com",
  onInit: () => blockTikTok(),
  onMutation: () => blockTikTok()
};
