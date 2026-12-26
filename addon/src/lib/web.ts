import { OWN_UI } from './clean';

/**
 * Leaving the page: the addresses the assistant may open in a new tab, the
 * search engines it can use, and how a page of search results is read.
 *
 * Nothing here opens anything. That is done by the side panel, and only
 * after the user has said yes to that one address or that one search.
 */

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * An address as the model gave it, made into one a tab can be opened on:
 * web pages only (http and https). Null for anything else: code
 * (javascript:), files, the browser's own pages.
 */
export function webAddress(text: string): string | null {
  let address = text.trim();
  if (!address || /\s/.test(address)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(address)) address = `https://${address}`;
  try {
    const url = new URL(address);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** A search engine whose page of results the add-on can read. */
export interface SearchEngine {
  id: string;
  name: string;
  /** Where its results come from: such a page is a list of results, not a source to read. */
  host: string;
  /** The address of the results for these search words. */
  address(query: string): string;
}

/**
 * The search engines that are built in. They are the ones that hand their
 * results to a request made without JavaScript, without an account and
 * without a consent page in between: most engines do not (Google needs
 * JavaScript, others turn away what is not a person in a browser).
 */
export const ENGINES = {
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    host: 'html.duckduckgo.com',
    address: (query: string) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
  },
  bing: {
    id: 'bing',
    name: 'Bing',
    host: 'www.bing.com',
    address: (query: string) => `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
  },
} as const satisfies Record<string, SearchEngine>;

export type EngineId = keyof typeof ENGINES | 'custom';

/** Which search engine the user chose. `custom`: the address of another one, as typed, used when `engine` is "custom". */
export interface SearchChoice {
  engine: EngineId;
  custom: string;
}

export const DEFAULT_SEARCH: SearchChoice = { engine: 'duckduckgo', custom: '' };

/** What stands for the search words in the address of a search engine of one's own. */
export const QUERY_MARK = '%s';

/**
 * The address of another search engine, as typed, made into one a search can
 * go to: a web address with %s where the search words belong. An address
 * without one is taken as a SearXNG instance ("https://searx.example.org"),
 * or as an address that ends where the words go ("…/search?q="). Null for
 * anything else.
 */
export function customAddress(typed: string): string | null {
  let address = typed.trim();
  if (!address || /\s/.test(address)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(address)) address = `https://${address}`;
  let url: URL;
  try {
    url = new URL(address.replace(QUERY_MARK, 'words'));
  } catch {
    return null;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname || url.username || url.password) return null;
  if (address.includes(QUERY_MARK)) return address;
  if (address.endsWith('=')) return address + QUERY_MARK;
  if (url.pathname === '/' && !url.search && !url.hash) return `${url.origin}/search?q=${QUERY_MARK}`;
  return null;
}

/** The choice as it was stored; DuckDuckGo for anything that is none. */
export function readSearch(stored: unknown): SearchChoice {
  const given = (stored ?? {}) as Partial<SearchChoice>;
  const engine = given.engine === 'custom' || (typeof given.engine === 'string' && Object.hasOwn(ENGINES, given.engine)) ? given.engine : DEFAULT_SEARCH.engine;
  return { engine, custom: typeof given.custom === 'string' ? given.custom : '' };
}

/** The search engine a choice stands for. An address of one's own that is none yet falls back to DuckDuckGo. */
export function engineOf(choice: SearchChoice): SearchEngine {
  if (choice.engine !== 'custom') return ENGINES[choice.engine];
  const address = customAddress(choice.custom);
  if (!address) return ENGINES.duckduckgo;
  const host = new URL(address.replace(QUERY_MARK, 'words')).hostname;
  // A function, not a string: "$" in the search words would be read as a pattern otherwise.
  return { id: 'custom', name: host, host, address: (query) => address.replace(QUERY_MARK, () => encodeURIComponent(query)) };
}

export interface SearchResult {
  title: string;
  url: string;
  /** The few lines the search shows under the title. */
  text: string;
}

/** "a1aHR0cHM6Ly9…" as Bing writes the address a result leads to: "a1", then the address in base64. */
function fromBing(coded: string): string | null {
  if (!coded.startsWith('a1')) return null;
  try {
    const plain = atob(coded.slice(2).replace(/-/g, '+').replace(/_/g, '/'));
    return /^https?:\/\//i.test(plain) ? plain : null;
  } catch {
    return null;
  }
}

/** Where a result really leads: search pages wrap the address in one of their own. */
function unwrapped(href: string): string {
  try {
    const url = new URL(href);
    if (!/(^|\.)(duckduckgo|google|bing|startpage)\./i.test(url.hostname) || !/^\/(l\/|url|ck\/)/.test(url.pathname)) return url.href;
    for (const name of ['uddg', 'q', 'url', 'u']) {
      const inner = url.searchParams.get(name);
      if (inner && /^https?:\/\//i.test(inner)) return inner;
      const decoded = inner && name === 'u' ? fromBing(inner) : null;
      if (decoded) return decoded;
    }
    return url.href;
  } catch {
    return href;
  }
}

/**
 * How the search engines that are known write a result: the element around
 * one result, the link with its title inside it, and the lines under it.
 * `advert` and `advertMark`: what a result somebody paid for is, or holds;
 * those are left out.
 */
const LAYOUTS: { result: string; link: string; text: string; advert?: string; advertMark?: string }[] = [
  // DuckDuckGo's plain page.
  { result: '.result, .web-result', link: 'a.result__a, h2 a', text: '.result__snippet', advert: '.result--ad, .result--ads', advertMark: '.badge--ad' },
  // Bing: the lines sit under the title, or beside a small picture.
  { result: 'li.b_algo', link: 'h2 a', text: '.b_caption p, .b_imgcap_main p, p[class*="b_lineclamp"]' },
  // SearXNG.
  { result: 'article.result', link: 'h3 a', text: 'p.content' },
];

/** An element's text without the links in it ("Read more"), and without what is no text. */
function ownText(el: Element | null): string {
  if (!el) return '';
  const copy = el.cloneNode(true) as Element;
  for (const link of Array.from(copy.querySelectorAll('a, style, script'))) link.remove();
  return squash(copy.textContent);
}

/**
 * The results on a page of search results: title, address and the lines under
 * it. The pages of the search engines that are known are read as they are
 * built; any other page by its headings that are links, which is how nearly
 * every search shows a result.
 */
export function searchResults(doc: Document, limit = 8): SearchResult[] {
  const out: SearchResult[] = [];
  const seen = new Set<string>();
  const add = (link: Element | null, text: string) => {
    const href = (link as HTMLAnchorElement | null)?.href;
    const title = squash(link?.textContent);
    if (!href || !title || !/^https?:/i.test(href) || link!.closest(`[${OWN_UI}]`)) return;
    const url = unwrapped(href);
    if (seen.has(url)) return;
    seen.add(url);
    out.push({ title: clip(title, 120), url, text: clip(text, 240) });
  };

  for (const layout of LAYOUTS) {
    for (const result of Array.from(doc.querySelectorAll(layout.result))) {
      if (out.length >= limit) return out;
      if ((layout.advert && result.matches(layout.advert)) || (layout.advertMark && result.querySelector(layout.advertMark))) continue;
      const lines = result.querySelector(layout.text);
      // DuckDuckGo's lines are a link themselves; elsewhere a link in them is "Read more".
      add(result.querySelector(layout.link), lines?.matches('a') ? squash(lines.textContent) : ownText(lines));
    }
    if (out.length) return out;
  }

  for (const link of Array.from(doc.querySelectorAll('h2 a[href], h3 a[href], a[href] > h2, a[href] > h3'))) {
    if (out.length >= limit) break;
    const anchor = link.closest('a');
    const block = anchor?.closest('li, article, div');
    const around = squash(block?.textContent).replace(squash(anchor?.textContent), '').trim();
    add(anchor, around);
  }
  return out;
}

/** A page that came in place of results: the search engine wants to see that a person is asking. */
export const turnedAway = (doc: Document) => doc.querySelector('[class*="anomaly"], [id*="challenge"], [class*="captcha"], [id*="captcha"]') !== null;
