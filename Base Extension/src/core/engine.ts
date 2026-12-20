import type { Settings, SiteRule } from "./types.ts";
import {
  type CompiledPathRules,
  compilePathRules,
  isPathBlocked,
  matchesDomains,
  shouldRewriteLink
} from "./paths.ts";
import { getSettingsForRules } from "./site-settings.ts";

/**
 * Site engine: resolves bundled site settings, redirects immediately at
 * document_start, watches SPA route changes even across isolated worlds,
 * and dispatches to the active site rules via a single debounced observer.
 */
export class Engine {
  private settings: Settings | null = null;
  private rules: CompiledPathRules | null = null;
  private homeUrl = "/";
  private readonly activeRules: SiteRule[];
  private readonly activeDomains: string[];
  private debounceTimer: number | null = null;
  private routePollTimer: number | null = null;
  private observer: MutationObserver | null = null;
  private lastUrl = "";
  private startedDom = false;
  private stopped = false;

  constructor(
    private readonly location: Location,
    activeRules: SiteRule[],
    private readonly settingsOverride?: Settings | null
  ) {
    this.activeRules = activeRules;
    this.activeDomains = activeRules.flatMap((r) => (Array.isArray(r.domain) ? r.domain : [r.domain]));
  }

  start(): void {
    this.stopped = false;
    this.settings = this.settingsOverride !== undefined
      ? this.settingsOverride
      : getSettingsForRules(this.activeRules);

    if (this.settings) {
      this.rules = compilePathRules(this.settings);
      this.homeUrl = this.location.origin + this.settings.home_path;
      this.redirectIfBlocked();
    }

    this.lastUrl = this.currentUrl();

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", this.initDomPhase, { once: true });
    } else {
      this.initDomPhase();
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.routePollTimer !== null) {
      window.clearInterval(this.routePollTimer);
      this.routePollTimer = null;
    }
    this.observer?.disconnect();
    this.observer = null;
    document.removeEventListener("DOMContentLoaded", this.initDomPhase);
    document.removeEventListener("click", this.forceReroutedClicks, true);
    window.removeEventListener("popstate", this.checkRouteChange);
    window.removeEventListener("hashchange", this.checkRouteChange);
    window.removeEventListener("yt-navigate-finish", this.checkRouteChange);
    const nav = (window as Window & { navigation?: EventTarget }).navigation;
    nav?.removeEventListener?.("currententrychange", this.checkRouteChange);
  }

  private initDomPhase = (): void => {
    if (this.stopped || this.startedDom) return;
    this.startedDom = true;

    for (const rule of this.activeRules) rule.onInit?.();

    this.watchRoute();
    this.observeMutations();
    this.applyCustomTitle();
    this.rewriteLinks();
    for (const rule of this.activeRules) rule.onMutation?.();
    this.scheduleMutationBatch();
  };

  private currentUrl(): string {
    return (this.location.pathname || "/") + (this.location.search || "");
  }

  // --- Redirection -----------------------------------------------------

  private redirectIfBlocked(): void {
    if (!this.settings || !this.rules) return;
    if (this.currentUrl() === this.settings.home_path) return;
    if (isPathBlocked(this.location.pathname, this.rules, this.location.search)) {
      this.location.replace(this.homeUrl);
    }
  }

  // --- Link rewriting ---------------------------------------------------

  /** Rewrite anchor targets that point at blocked paths to the home path.
   *  Tracks the last evaluated href so SPA-recycled anchors are re-checked. */
  private rewriteLinks(root: ParentNode = document): void {
    if (!this.settings || !this.rules || this.activeDomains.length === 0) return;
    const anchors = root.querySelectorAll<HTMLAnchorElement>("a[href]");
    for (const link of anchors) {
      const href = link.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript:")) continue;

      if (link.dataset.noalgLastHref === href) continue;
      if (link.dataset.noalgHome === "1" && href === this.settings.home_path) continue;

      let url: URL;
      try {
        url = new URL(href, this.location.origin);
      } catch {
        link.dataset.noalgLastHref = href;
        continue;
      }

      const isSameSite =
        url.hostname === this.location.hostname ||
        matchesDomains(url.hostname, this.activeDomains);

      if (isSameSite && shouldRewriteLink(url.pathname, this.rules, url.search)) {
        link.setAttribute("og_href", href);
        link.setAttribute("href", this.settings.home_path);
        link.dataset.noalgHome = "1";
        link.dataset.noalgLastHref = this.settings.home_path;
      } else {
        if (link.dataset.noalgHome === "1") {
          delete link.dataset.noalgHome;
          link.removeAttribute("og_href");
        }
        link.dataset.noalgLastHref = href;
      }
    }
  }

  /** Force full navigation for links we rewrote (SPA sites would otherwise
   *  intercept the click and restore the original target). */
  private forceReroutedClicks = (event: MouseEvent): void => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const path = event.composedPath() as EventTarget[];
    const link = path.find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement);
    if (!link || link.dataset.noalgHome !== "1") return;
    event.preventDefault();
    event.stopPropagation();
    this.location.assign(link.href);
  };

  // --- Title ------------------------------------------------------------

  private applyCustomTitle(): void {
    if (!this.settings?.custom_path_titles) return;
    for (const t of this.settings.custom_path_titles) {
      if (this.location.pathname === t.path && document.title !== t.title) {
        document.title = t.title;
        return;
      }
    }
  }

  // --- Route + mutation plumbing ----------------------------------------

  private checkRouteChange = (): void => {
    if (this.stopped) return;
    const next = this.currentUrl();
    if (next === this.lastUrl) return;
    this.lastUrl = next;
    this.onRouteChange();
  };

  private onRouteChange(): void {
    this.redirectIfBlocked();
    for (const rule of this.activeRules) rule.onRouteChange?.(this.location.pathname);
    this.applyCustomTitle();
    this.scheduleMutationBatch();
  }

  private watchRoute(): void {
    const engine = this;
    const { pushState, replaceState } = history;
    history.pushState = function (this: History, ...args: Parameters<typeof pushState>) {
      const result = pushState.apply(this, args);
      engine.checkRouteChange();
      return result;
    };
    history.replaceState = function (this: History, ...args: Parameters<typeof replaceState>) {
      const result = replaceState.apply(this, args);
      engine.checkRouteChange();
      return result;
    };

    window.addEventListener("popstate", this.checkRouteChange);
    window.addEventListener("hashchange", this.checkRouteChange);
    window.addEventListener("yt-navigate-finish", this.checkRouteChange);

    const nav = (window as Window & { navigation?: EventTarget }).navigation;
    nav?.addEventListener?.("currententrychange", this.checkRouteChange);

    // Fallback for MAIN-world history updates that isolated content scripts cannot intercept.
    this.routePollTimer = window.setInterval(this.checkRouteChange, 400);
  }

  private observeMutations(): void {
    document.addEventListener("click", this.forceReroutedClicks, true);
    if (!document.documentElement) return;
    this.observer = new MutationObserver(() => {
      this.checkRouteChange();
      this.scheduleMutationBatch();
    });
    this.observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  /** One shared 150ms debounce + rAF for every mutation burst. */
  private scheduleMutationBatch(): void {
    if (this.stopped || this.debounceTimer !== null) return;
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      if (this.stopped) return;
      requestAnimationFrame(() => this.runMutationBatch());
    }, 150);
  }

  private runMutationBatch(): void {
    if (this.stopped) return;
    this.checkRouteChange();
    this.rewriteLinks();
    this.applyCustomTitle();
    for (const rule of this.activeRules) rule.onMutation?.();
  }
}
