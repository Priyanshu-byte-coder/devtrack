import { isValidGitHubUsername } from "@/lib/validate-github-username";

/**
 * Where a visitor first came from. TOUCH_SCRIPT notes it in a cookie in the
 * browser, because signed-out pages come from the CDN and the server never
 * sees their UTM tags. lib/signup-source.ts reads it once, at sign-in.
 */
export const TOUCH_COOKIE = "dt_src";

/**
 * Runs in <head> on every full page load. The first tagged visit (UTM tags or
 * ?ref=<login>) wins for 30 days; a tagged visit replaces an untagged one,
 * never the reverse. The value starts with "t" (tagged) or "r".
 *
 * String.raw, so that the backslashes reach the browser.
 */
export const TOUCH_SCRIPT = String.raw`(function(){try{
var l=location,q=new URLSearchParams(l.search),path=l.pathname;
if(navigator.webdriver||navigator.globalPrivacyControl)return;
// European law asks for consent first. We don't ask, so we don't set it there.
if(/^(Europe\/|Arctic\/|Africa\/Ceuta|Asia\/(Nicosia|Famagusta)|Atlantic\/(Azores|Canary|Faroe|Madeira|Reykjavik))/
  .test(Intl.DateTimeFormat().resolvedOptions().timeZone))return;
// Whoever sees the dashboard already has an account.
if(/^\/(admin|dashboard)(\/|$)/.test(path))return;
// A tagged /dashboard link arrives as /auth/signin?callbackUrl=/dashboard?utm_...
if(!q.get('utm_source')&&!q.get('ref')&&q.get('callbackUrl')){
  var b=new URL(q.get('callbackUrl'),l.origin);
  if(b.origin===l.origin){q=b.searchParams;path=b.pathname}
  if(/^\/admin(\/|$)/.test(path))return;
}
var tag=function(k){var v=(q.get(k)||'').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,39}$/.test(v)?v:''};
var login=function(v){return /^[a-z0-9-]{1,39}$/i.test(v||'')?v:''};
var via=login(q.get('ref')),s=tag('utm_source')||(via?'referral':''),host='';
// Untagged, these are the way back from GitHub's sign-in page.
if(!s&&/^\/(auth|claim)(\/|$)/.test(l.pathname))return;
if(document.referrer){
  var r=new URL(document.referrer);
  if(r.host!==l.host)host=r.hostname.slice(0,80);
  else if(!s)return;
}
via=via||login((/^\/u\/([^\/]+)/.exec(path)||[])[1]);
if(!s&&!host&&!via)return;
var old=/(?:^|; )dt_src=([^;]*)/.exec(document.cookie);
if(old&&(!s||old[1][0]==='t'))return;
var v=new URLSearchParams({s:s,m:tag('utm_medium'),c:tag('utm_campaign'),
  n:tag('utm_content'),h:host,p:path.split('/')[1].slice(0,20),u:via});
document.cookie='dt_src='+(s?'t':'r')+encodeURIComponent(v)
  +';path=/;max-age=2592000;samesite=lax'+(l.protocol==='https:'?';secure':'');
}catch(e){}})()`;

/** A type, not an interface, so it fits the database's Json argument. */
export type Touch = {
  /** Null when only the member's profile is known. Never "direct". */
  source: string | null;
  medium: string | null;
  campaign: string | null;
  /** utm_content: the code of a short link, if it came through one. */
  content: string | null;
  referrer_host: string | null;
  landing: string;
  /** The member whose profile or personal link brought them. */
  via_login: string | null;
};

const SITES: Record<string, string> = {
  "t.co": "x",
  "x.com": "x",
  "twitter.com": "x",
  "com.twitter.android": "x",
  "lnkd.in": "linkedin",
  "linkedin.com": "linkedin",
  "com.linkedin.android": "linkedin",
  "wa.me": "whatsapp",
  "whatsapp.com": "whatsapp",
  "com.whatsapp": "whatsapp",
  "instagram.com": "instagram",
  "facebook.com": "facebook",
  "reddit.com": "reddit",
  "com.reddit.frontpage": "reddit",
  "discord.com": "discord",
  "t.me": "telegram",
  "org.telegram.messenger": "telegram",
  "youtube.com": "youtube",
  "github.com": "github",
  "news.ycombinator.com": "hackernews",
  "mail.google.com": "email",
  "com.google.android.gm": "email",
  "com.google.android.googlequicksearchbox": "google",
  "bing.com": "bing",
  "duckduckgo.com": "duckduckgo",
  "chatgpt.com": "chatgpt",
  "perplexity.ai": "perplexity",
};

/** "l.instagram.com" is instagram; a site that isn't listed is its own source. */
function sourceName(host: string): string {
  for (let site = host; site.includes(".");) {
    if (Object.hasOwn(SITES, site)) return SITES[site];
    site = site.slice(site.indexOf(".") + 1);
  }
  return /(^|\.)google(\.[a-z]{2,3}){1,2}$/.test(host) ? "google" : host;
}

const LANDINGS = new Set([
  "u",
  "leaderboard",
  "compare",
  "wrapped",
  "top",
  "guides",
  "dashboard",
  "claim",
]);

/**
 * Reads the cookie's (decoded) value. Anyone can put anything in a cookie, so
 * every check is made again here. Null when it says nothing useful.
 */
export function parseTouch(raw: string | null | undefined): Touch | null {
  if (!raw || raw.length > 600 || !/^[tr]/.test(raw)) return null;
  const given = new URLSearchParams(raw.slice(1));
  const read = (key: string, allowed: RegExp) => {
    const value = (given.get(key) ?? "").toLowerCase();
    return allowed.test(value) ? value : null;
  };
  const tag = (key: string) => read(key, /^[a-z0-9][a-z0-9._-]{0,39}$/);

  const host =
    read("h", /^(?=.{1,80}$)[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)+$/)?.replace(
      /^www\./,
      ""
    ) ?? null;
  // ChatGPT tags its links utm_source=chatgpt.com, so tags are named too.
  const from = tag("s") ?? host;
  const source = from && sourceName(from);
  const login = given.get("u") ?? "";
  const via_login = isValidGitHubUsername(login) ? login : null;
  if (!source && !via_login) return null;

  const page = given.get("p") ?? "";
  return {
    source,
    medium: tag("m"),
    campaign: tag("c"),
    content: tag("n"),
    referrer_host: host,
    landing: page === "" ? "home" : LANDINGS.has(page) ? page : "other",
    via_login,
  };
}
