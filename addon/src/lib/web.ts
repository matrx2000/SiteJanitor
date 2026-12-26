import { OWN_UI } from './clean';

/**
 * Leaving the page: the addresses the assistant may open in a new tab, the
 * search it uses, and how a page of search results is read.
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

/**
 * Where a search goes. DuckDuckGo's plain page: it needs no JavaScript and no
 * account, shows no consent wall, and its results are simple to read.
 */
export const SEARCH = {
  name: 'DuckDuckGo',
  host: 'html.duckduckgo.com',
  address: (query: string) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
};

export interface SearchResult {
  title: string;
  url: string;
  /** The few lines the search shows under the title. */
  text: string;
}

/** Where a result really leads: search pages wrap the address in one of their own. */
function unwrapped(href: string): string {
  try {
    const url = new URL(href);
    for (const name of ['uddg', 'q', 'url', 'u']) {
      const inner = url.searchParams.get(name);
      if (inner && /^https?:\/\//i.test(inner) && /(^|\.)(duckduckgo|google|bing|startpage)\./i.test(url.hostname) && /^\/(l\/|url|ck\/)/.test(url.pathname)) {
        return inner;
      }
    }
    return url.href;
  } catch {
    return href;
  }
}

/**
 * The results on a page of search results: title, address and the lines under
 * it. Made for DuckDuckGo's plain page; on any other page it falls back to the
 * headings that are links, which is how nearly every search shows a result.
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

  for (const result of Array.from(doc.querySelectorAll('.result, .web-result'))) {
    if (out.length >= limit) return out;
    // Adverts are results somebody paid for.
    if (result.matches('.result--ad, .result--ads') || result.querySelector('.badge--ad')) continue;
    add(result.querySelector('a.result__a, h2 a'), squash(result.querySelector('.result__snippet')?.textContent));
  }
  if (out.length) return out;

  for (const link of Array.from(doc.querySelectorAll('h2 a[href], h3 a[href], a[href] > h2, a[href] > h3'))) {
    if (out.length >= limit) break;
    const anchor = link.closest('a');
    const block = anchor?.closest('li, article, div');
    const around = squash(block?.textContent).replace(squash(anchor?.textContent), '').trim();
    add(anchor, around);
  }
  return out;
}
