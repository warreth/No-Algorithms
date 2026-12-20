/**
 * The single focus overlay used by every blocked surface. Uniform design
 * tokens live in sites/shared/overlay.css which the build inlines per site.
 */
const OVERLAY_CLASS = "noalg-overlay";

export function createFocusOverlay(id: string): HTMLDivElement | null {
  const existing = document.getElementById(id);
  if (existing) return null;

  const overlay = document.createElement("div");
  overlay.id = id;
  overlay.className = OVERLAY_CLASS;

  const title = document.createElement("h1");
  title.textContent = "Time to Focus";

  const subtitle = document.createElement("p");
  subtitle.textContent = "Read a book, learn something new, or build your dream project.";

  const sponsorLink = document.createElement("a");
  sponsorLink.className = "noalg-sponsor-link";
  sponsorLink.href = "https://github.com/sponsors/WarreTh";
  sponsorLink.target = "_blank";
  sponsorLink.rel = "noopener noreferrer";
  sponsorLink.textContent = "Support No Algorithms";

  overlay.append(title, subtitle, sponsorLink);
  return overlay;
}

/** Convenience: create and append to body in one call. */
export function mountFocusOverlay(id: string): void {
  if (!document.body) return;
  const overlay = createFocusOverlay(id);
  if (overlay) document.body.appendChild(overlay);
}

/** Remove an existing focus overlay by ID if present. */
export function removeFocusOverlay(id: string): void {
  document.getElementById(id)?.remove();
}

/** Pause and mute any playing video/audio elements hidden behind an overlay. */
export function pauseBackgroundMedia(root: ParentNode = document): void {
  root.querySelectorAll<HTMLMediaElement>("video, audio").forEach((media) => {
    try {
      if (!media.paused) media.pause();
      if (!media.muted) media.muted = true;
    } catch {
      // Ignore media elements that reject programmatic pause in test doubles.
    }
  });
}
