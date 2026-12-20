import type { Settings } from "./types.ts";

/**
 * Blocked-path rule semantics:
 *   "exact:/foo"        -> pathname must equal /foo (optional trailing slash)
 *   "exact:/?feed=home" -> pathname + search must match exactly
 *   "/foo"              -> pathname must start with /foo (segment boundary)
 *   "/foo?a=1"          -> pathname + search must match prefix/query
 *   "/"                 -> the site root only (treated as exact)
 *
 * Rules are compiled once into RegExps per settings object.
 */
export interface CompiledPathRules {
  /** True when the bare site root ("/") is blocked (triggers redirect). */
  blockedRoot: boolean;
  /** True when links to the bare site root ("/") should be rewritten. */
  removeLinksRoot: boolean;
  /** Matches any non-root path considered blocked. */
  blocked: RegExp | null;
  /** Matches any blocked rule containing a query string. */
  blockedWithQuery: RegExp | null;
  /** Matches any path whose links should be rewritten to the home path. */
  removeLinks: RegExp | null;
  /** Matches any link-rewrite rule containing a query string. */
  removeLinksWithQuery: RegExp | null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.+*?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSearch(search: string): string {
  if (!search) return "";
  return search.startsWith("?") ? search : `?${search}`;
}

function normalizePathname(pathname: string): string {
  return pathname || "/";
}

function compile(paths: string[]): {
  root: boolean;
  re: RegExp | null;
  queryRe: RegExp | null;
} {
  const exact: string[] = [];
  const prefixes: string[] = [];
  const queryParts: string[] = [];
  let root = false;

  for (const raw of paths) {
    if (raw === "exact:/" || raw === "/") {
      root = true;
      continue;
    }

    const isExact = raw.startsWith("exact:");
    const pattern = isExact ? raw.slice("exact:".length) : raw;

    if (pattern.includes("?")) {
      const qIndex = pattern.indexOf("?");
      const pathPart = escapeRegex(pattern.slice(0, qIndex).replace(/\/$/, "") || "/");
      const queryPart = escapeRegex(pattern.slice(qIndex));
      if (pathPart === "/") {
        queryParts.push(`^\\/${queryPart}${isExact ? "$" : "(&|$)"}`);
      } else {
        queryParts.push(`^${pathPart}\\/?${queryPart}${isExact ? "$" : "(&|$)"}`);
      }
      continue;
    }

    if (isExact) {
      const body = escapeRegex(pattern.replace(/\/$/, ""));
      exact.push(`^${body}\\/?$`);
    } else {
      const body = escapeRegex(pattern.replace(/\/$/, ""));
      prefixes.push(`^${body}(\\/|$)`);
    }
  }

  const parts = [...exact, ...prefixes];
  return {
    root,
    re: parts.length ? new RegExp(parts.join("|")) : null,
    queryRe: queryParts.length ? new RegExp(queryParts.join("|")) : null
  };
}

/** True when hostname matches any registered domain exactly or as a subdomain. */
export function matchesDomains(hostname: string, domains: string | string[]): boolean {
  const host = hostname.toLowerCase();
  const list = Array.isArray(domains) ? domains : [domains];
  return list.some((domain) => {
    const d = domain.toLowerCase();
    return host === d || host.endsWith("." + d);
  });
}

export function compilePathRules(settings: Settings): CompiledPathRules {
  const blocked = compile(settings.blocked_paths);
  const removeLinks = compile(settings.remove_links_to_path);
  return {
    blockedRoot: blocked.root,
    removeLinksRoot: removeLinks.root,
    blocked: blocked.re,
    blockedWithQuery: blocked.queryRe,
    removeLinks: removeLinks.re,
    removeLinksWithQuery: removeLinks.queryRe
  };
}

/** Is this pathname (and optional search) blocked (should redirect to home)? */
export function isPathBlocked(pathname: string, rules: CompiledPathRules, search = ""): boolean {
  const normPath = normalizePathname(pathname);
  const normSearch = normalizeSearch(search);

  if (normSearch && rules.blockedWithQuery && rules.blockedWithQuery.test(normPath + normSearch)) {
    return true;
  }
  if (normPath === "/") {
    return rules.blockedRoot;
  }
  return rules.blocked !== null && rules.blocked.test(normPath);
}

/** Should links to this pathname (and optional search) be rewritten to the home path? */
export function shouldRewriteLink(pathname: string, rules: CompiledPathRules, search = ""): boolean {
  const normPath = normalizePathname(pathname);
  const normSearch = normalizeSearch(search);

  if (normSearch && rules.removeLinksWithQuery && rules.removeLinksWithQuery.test(normPath + normSearch)) {
    return true;
  }
  if (normPath === "/") {
    return rules.removeLinksRoot;
  }
  return rules.removeLinks !== null && rules.removeLinks.test(normPath);
}
