import type { Settings, SiteRule } from "./types.ts";
import youtube from "../../sites/youtube/settings.json";
import instagram from "../../sites/instagram/settings.json";
import reddit from "../../sites/reddit/settings.json";
import tiktok from "../../sites/tiktok/settings.json";
import facebook from "../../sites/facebook/settings.json";
import github from "../../sites/github/settings.json";
import snapchat from "../../sites/snapchat/settings.json";
import x from "../../sites/x/settings.json";
import threads from "../../sites/threads/settings.json";
import pinterest from "../../sites/pinterest/settings.json";
import twitch from "../../sites/twitch/settings.json";

const SETTINGS_BY_SITE: Record<string, Settings> = {
  youtube,
  instagram,
  reddit,
  tiktok,
  facebook,
  github,
  snapchat,
  x,
  threads,
  pinterest,
  twitch
};

const SITE_FOLDERS = Object.keys(SETTINGS_BY_SITE);

/**
 * Resolve bundled settings.json for the active site rules.
 * A folder matches when one of the active rules' domains is the folder
 * plus a public suffix (e.g. x.com matches sites/x/).
 */
export function getSettingsForRules(activeRules: SiteRule[]): Settings | null {
  const domains = activeRules.flatMap((r) => (Array.isArray(r.domain) ? r.domain : [r.domain]));
  const folder = SITE_FOLDERS.find((f) =>
    domains.some((d) => d === f || d.endsWith("." + f) || d.startsWith(f + "."))
  );
  return folder ? SETTINGS_BY_SITE[folder] : null;
}
