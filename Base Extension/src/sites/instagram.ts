import type { SiteRule } from "../core/types.ts";

/**
 * Instagram: keep the followed feed, DMs, stories, profiles, search, and
 * single reel permalinks opened from DMs. Remove Reels tab, Explore, Audio,
 * suggested/sponsored/collab posts, caught-up suggested sections, right-rail
 * account suggestions, and inline Threads promo cards.
 */

const HIDE_ATTR = "data-noalg-hide";
const VERDICT_ATTR = "data-noalg-verdict";
const PENDING_ATTR = "data-noalg-pending";
const REEL_VIEW_CLASS = "noalg-reel-view";
const CAUGHT_UP_ID = "noalg-ig-caught-up";

const SUGGESTED_RE =
  /(suggested for you|suggested posts?|voorgesteld voor jou|voorgestelde berichten|vorschläge für dich|vorgeschlagene beiträge|suggestions pour vous|publications suggérées|sugerencias para ti|publicaciones sugeridas|sugestões para você|publicações sugeridas|suggerimenti per te|post suggeriti)/i;

const SUGGESTED_DIVIDER_RE =
  /^(suggested posts?|voorgestelde berichten|vorgeschlagene beiträge|publications suggérées|publicaciones sugeridas|publicações sugeridas|post suggeriti)$/i;

const CAUGHT_UP_RE =
  /(you['’]re all caught up|je bent helemaal bij|du bist auf dem neuesten stand|vous avez tout vu|estás al día|você viu tudo|sei in pari)/i;

const SPONSORED_RE =
  /^(sponsored|gesponsord|gesponsert|sponsorisé|sponsorise|publicidad|patrocinado|sponsorizzato)$/i;

const PAID_RE =
  /^(paid partnership|betaald partnerschap|bezahlte partnerschaft|partenariat rémunéré|colaboración pagada|parceria paga|partnership retribuita)\b/i;

const AD_RE = /^(Ad|Adv\.?|Anzeige|Pub)$/;

const FOLLOW_RE =
  /^(follow|follow back|volgen|terugvolgen|folgen|zurückfolgen|suivre|seguir|segui|segui anche tu)$/i;

const FOLLOWING_RE =
  /^(following|requested|volgend|aangevraagd|angefragt|abonniert|suivi\(e\)|siguiendo|seguindo|segui già)$/i;

const AD_CTA_RE =
  /^(learn more|shop now|install now|download|sign up|subscribe now|order now|book now|apply now|get offer|meer informatie|nu winkelen|nu installeren|downloaden|registreren|mehr erfahren|jetzt kaufen|herunterladen|en savoir plus|acheter|télécharger|más información|comprar ahora|descargar|saiba mais|compre agora|baixar|scopri di più|acquista ora|scarica)$/i;

const THREADS_PROMO_RE = /\bthreads\b/i;

/** Time (ms) a new article must age before its verdict is trusted without <time>. */
const SETTLE_MS = 400;

/** Hard ceiling so a post whose markers never render still gets judged. */
const MAX_SETTLE_MS = 3000;

let pendingRetryTimer: number | null = null;

function isHomePath(pathname: string): boolean {
  return pathname === "/" || pathname === "";
}

function isReelPermalink(pathname: string): boolean {
  return /^\/reels?\/[^/]+/.test(pathname);
}

function isSuggested(article: Element): boolean {
  const header = article.querySelector("header");
  if (header && SUGGESTED_RE.test(header.textContent || "")) return true;
  const top = (article.textContent || "").slice(0, 400);
  // Require the phrase in a compact non-caption element or at the top of the article.
  if (SUGGESTED_RE.test(top)) {
    const caption = article.querySelector("h1, ul, [data-testid='post-comment-root-composer']");
    if (!caption) return true;
    for (const el of article.querySelectorAll("span, div, h2, h3, h4")) {
      if (el.closest("h1, ul, p")) continue;
      const t = (el.textContent || "").trim();
      if (t.length <= 60 && SUGGESTED_RE.test(t)) return true;
    }
  }
  return false;
}

function isSponsored(article: Element): boolean {
  const header = article.querySelector("header");
  if (header) {
    for (const el of header.querySelectorAll("span, div, a, [aria-label]")) {
      const t = (el.textContent || "").trim();
      if (t.length > 0 && t.length <= 4 && AD_RE.test(t)) return true;
      if (t.length > 0 && t.length <= 24 && SPONSORED_RE.test(t)) return true;
      if (t.length > 0 && t.length <= 48 && PAID_RE.test(t)) return true;
      const al = (el.getAttribute("aria-label") || "").trim();
      if (al && (SPONSORED_RE.test(al) || PAID_RE.test(al))) return true;
    }
  }

  for (const el of article.querySelectorAll("[aria-label]")) {
    const al = (el.getAttribute("aria-label") || "").trim();
    if (SPONSORED_RE.test(al) || PAID_RE.test(al)) return true;
  }

  // Fallback for sponsored cards where the label sits outside <header>.
  for (const el of article.querySelectorAll("a, button, [role='button']")) {
    if (el.closest("p, ul, h1")) continue;
    const t = (el.textContent || "").trim();
    if (t.length > 0 && t.length <= 28 && AD_CTA_RE.test(t)) return true;
  }

  if (!header) {
    for (const el of article.querySelectorAll("span, div, a")) {
      if (el.closest("p, ul, h1")) continue;
      const t = (el.textContent || "").trim();
      if (t.length > 0 && t.length <= 4 && AD_RE.test(t)) return true;
      if (t.length > 0 && t.length <= 24 && SPONSORED_RE.test(t)) return true;
      if (t.length > 0 && t.length <= 48 && PAID_RE.test(t)) return true;
    }
  }

  return false;
}

/** "Follow" CTA in the post header is rendered only for accounts you do not follow. */
function hasFollowCta(article: Element): boolean {
  const header = article.querySelector("header");
  const scopes: Element[] = header
    ? [header]
    : Array.from(article.children).slice(0, 1);

  for (const scope of scopes) {
    for (const el of scope.querySelectorAll("button, [role='button'], div, span, a")) {
      if (el.closest("p, ul, h1")) continue;
      const t = (el.textContent || "").trim();
      if (!t || t.length > 20) continue;
      if (FOLLOW_RE.test(t) && !FOLLOWING_RE.test(t)) return true;
    }
  }
  return false;
}

/** Collab posts ("alice and bob•2h") arrive unlabelled in the header byline. */
function isCollab(article: Element): boolean {
  const header = article.querySelector("header");
  if (!header) return false;
  const txt = header.textContent || "";
  const dot = txt.indexOf("•");
  if (dot === -1 || dot > 120) return false;
  return /\sand\s/i.test(txt.slice(0, dot));
}

function isThreadsPromo(article: Element): boolean {
  const links = article.querySelectorAll('a[href*="threads.net"], a[href*="threads.com"]');
  if (links.length === 0) return false;
  return THREADS_PROMO_RE.test((article.textContent || "").slice(0, 240));
}

/** Byline marker: <time> renders after the header byline. */
function bylineReady(article: Element): boolean {
  return article.querySelector("time") !== null;
}

export function classifyArticle(article: Element): boolean {
  return (
    isSuggested(article) ||
    isSponsored(article) ||
    hasFollowCta(article) ||
    isCollab(article) ||
    isThreadsPromo(article)
  );
}

/** Hide the smallest wrapper that is solely for this article (parent with
 *  1-2 children) to avoid half-post artifacts and infinite spinners. */
function hideArticle(article: Element): void {
  article.setAttribute(HIDE_ATTR, "true");
  const parent = article.parentElement;
  if (parent && parent.tagName !== "MAIN" && parent.childElementCount <= 2) {
    parent.setAttribute(HIDE_ATTR, "true");
  }
}

function mountCaughtUpBanner(beforeEl: Element): void {
  if (document.getElementById(CAUGHT_UP_ID)) return;
  const banner = document.createElement("div");
  banner.id = CAUGHT_UP_ID;
  banner.className = "noalg-caught-up";

  const heading = document.createElement("h2");
  heading.textContent = "You are all caught up";

  const body = document.createElement("p");
  body.textContent = "Suggested posts below this point are hidden.";

  banner.append(heading, body);
  beforeEl.parentElement?.insertBefore(banner, beforeEl);
}

function hideFollowingSiblings(start: Element): void {
  let node: Element | null = start;
  while (node) {
    if (node.id !== CAUGHT_UP_ID) {
      node.setAttribute(HIDE_ATTR, "true");
    }
    node = node.nextElementSibling;
  }
}

/** Hide the "You're all caught up" / "Suggested Posts" divider and every
 *  subsequent post in the home feed. */
function handleHomeDividers(): void {
  if (!isHomePath(location.pathname)) {
    document.getElementById(CAUGHT_UP_ID)?.remove();
    return;
  }

  const main = document.querySelector("main") || document.body;
  if (!main) return;

  const candidates = main.querySelectorAll("div, section, h2, h3, h4, span");
  for (const el of candidates) {
    if (el.id === CAUGHT_UP_ID || el.closest(`#${CAUGHT_UP_ID}`)) continue;
    if (el.closest("article")) continue;
    if (el.childElementCount > 4) continue;
    const text = (el.textContent || "").trim();
    if (!text || text.length > 100) continue;
    if (!CAUGHT_UP_RE.test(text) && !SUGGESTED_DIVIDER_RE.test(text)) continue;

    // Walk up to the feed-level sibling block if wrapped tightly.
    let block: Element = el;
    while (
      block.parentElement &&
      block.parentElement !== main &&
      block.parentElement.tagName !== "BODY" &&
      !block.parentElement.querySelector("article") &&
      block.parentElement.childElementCount <= 3
    ) {
      block = block.parentElement;
    }

    mountCaughtUpBanner(block);
    hideFollowingSiblings(block);

    // Also hide any <article> placed after this divider in document order.
    for (const article of main.querySelectorAll("article")) {
      const pos = block.compareDocumentPosition(article);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) {
        article.setAttribute(VERDICT_ATTR, "blocked");
        hideArticle(article);
      }
    }
    return;
  }
}

/** Hide right-rail "Suggested for you" account lists and inline carousels. */
function hideSuggestionModules(): void {
  if (location.pathname.startsWith("/direct/")) return;

  const elements = document.querySelectorAll(
    "aside div, aside section, aside span, aside strong, aside h2, aside h3, aside h4, h2, h3, h4, span, strong"
  );
  for (const el of elements) {
    if (el.closest("article") || el.closest(`#${CAUGHT_UP_ID}`)) continue;
    if (el.hasAttribute(HIDE_ATTR)) continue;
    const text = (el.textContent || "").trim();
    if (!text || text.length > 48 || !SUGGESTED_RE.test(text)) continue;

    // Only hide if this element is inside an <aside> or a compact non-feed module.
    const aside = el.closest("aside");
    if (aside) {
      aside.setAttribute(HIDE_ATTR, "true");
      continue;
    }

    let box: Element | null = el;
    for (let depth = 0; depth < 4 && box; depth++) {
      const parent: HTMLElement | null = box.parentElement;
      if (!parent || parent.tagName === "BODY" || parent.tagName === "MAIN" || parent.tagName === "NAV") break;
      if (parent.querySelector("article") || parent.querySelector("nav")) break;
      box = parent;
    }
    if (box && box.tagName !== "BODY" && box.tagName !== "MAIN" && !box.querySelector("article")) {
      box.setAttribute(HIDE_ATTR, "true");
    }
  }
}

/** Settle window per article: blocked verdicts latch forever; kept verdicts
 *  are re-checked on future mutations so late-hydrating ad labels get caught. */
function scanArticles(): void {
  if (location.pathname.startsWith("/direct/")) return;

  let needsRetryDelay: number | null = null;

  document.querySelectorAll("article").forEach((article) => {
    const existing = article.getAttribute(VERDICT_ATTR);
    if (existing === "blocked") return;

    if (existing === "kept") {
      if (classifyArticle(article)) {
        article.setAttribute(VERDICT_ATTR, "blocked");
        hideArticle(article);
      }
      return;
    }

    const ready = bylineReady(article);
    if (!article.hasAttribute(PENDING_ATTR)) {
      article.setAttribute(PENDING_ATTR, String(Date.now()));
    }
    const age = Date.now() - parseInt(article.getAttribute(PENDING_ATTR) || "0", 10);

    if (!ready && age < SETTLE_MS && age < MAX_SETTLE_MS) {
      const remaining = SETTLE_MS - age + 15;
      needsRetryDelay = needsRetryDelay === null ? remaining : Math.min(needsRetryDelay, remaining);
      return;
    }

    const blocked = classifyArticle(article);
    article.setAttribute(VERDICT_ATTR, blocked ? "blocked" : "kept");
    if (blocked) hideArticle(article);
  });

  if (needsRetryDelay !== null && pendingRetryTimer === null) {
    pendingRetryTimer = window.setTimeout(() => {
      pendingRetryTimer = null;
      scanArticles();
    }, needsRetryDelay);
  }
}

function updateReelView(pathname: string): void {
  document.body?.classList.toggle(REEL_VIEW_CLASS, isReelPermalink(pathname));
}

function hideProfileReelsTab(): void {
  document.querySelectorAll('a[href$="/reels/"]').forEach((link) => {
    if (link.closest("main")) link.classList.add("noalg-hidden");
  });
}

function isScrollNavigationKey(key: string): boolean {
  return ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(key);
}

export const instagramRule: SiteRule = {
  domain: "instagram.com",
  onInit: () => {
    window.addEventListener(
      "keydown",
      (e) => {
        if (document.body?.classList.contains(REEL_VIEW_CLASS) && isScrollNavigationKey(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );
    window.addEventListener(
      "wheel",
      (e) => {
        if (document.body?.classList.contains(REEL_VIEW_CLASS)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true, passive: false }
    );
    window.addEventListener(
      "touchmove",
      (e) => {
        if (document.body?.classList.contains(REEL_VIEW_CLASS)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true, passive: false }
    );
  },
  onRouteChange: (pathname) => {
    updateReelView(pathname);
    if (!isHomePath(pathname)) {
      document.getElementById(CAUGHT_UP_ID)?.remove();
    }
  },
  onMutation: () => {
    updateReelView(location.pathname);
    handleHomeDividers();
    hideSuggestionModules();
    scanArticles();
    hideProfileReelsTab();
  }
};
