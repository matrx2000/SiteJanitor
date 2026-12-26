/**
 * Reading a web page without opening it: fetching its HTML, and turning that
 * into the text a person would read on it.
 *
 * This is for the assistant's research (research.ts), which reads many pages
 * that are not the one in the user's tab. Nothing here runs a page's
 * JavaScript or shows it: a page is fetched as a visitor who is not signed
 * in, parsed, and read.
 */

type Fetcher = typeof fetch;

/** Why a page could not be read, in words that finish "Could not read it: …". */
export class ReadError extends Error {}

/** The most of a page that is loaded: what comes after is cut off. */
export const MAX_PAGE_BYTES = 3_000_000;
/** How long a page is waited for. */
export const PAGE_PATIENCE = 20_000;

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** The encoding a page says it is written in, from its header or the start of its HTML. */
export function charsetOf(contentType: string, head: string): string {
  const named = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try {
    new TextDecoder(named);
    return named;
  } catch {
    return 'utf-8';
  }
}

export interface Fetched {
  /** Where the page really is, after any redirects. */
  url: string;
  html: string;
}

/**
 * Fetch a web page's HTML. Sent without cookies and without saying where the
 * request comes from: the site sees a visitor it does not know. Throws
 * ReadError for what is no page to read (a PDF, a picture, an error page).
 */
export async function fetchPage(url: string, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<Fetched> {
  const patience = AbortSignal.timeout(PAGE_PATIENCE);
  let response: Response;
  try {
    response = await fetcher(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'follow',
      headers: { Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8' },
      signal: signal ? AbortSignal.any([signal, patience]) : patience,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ReadError(patience.aborted ? 'the site took too long to answer' : 'the site did not answer');
  }
  if (!response.ok) throw new ReadError(`the site answered with an error (${response.status})`);
  const type = response.headers.get('content-type') ?? '';
  if (type && !/text\/html|application\/xhtml|text\/plain/i.test(type)) {
    throw new ReadError(`it is not a web page (${type.split(';')[0]!.trim() || 'unknown kind'})`);
  }

  // Read as far as MAX_PAGE_BYTES: a page that never ends must not fill the memory.
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const reader = response.body?.getReader();
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
        if (size >= MAX_PAGE_BYTES) {
          void reader.cancel().catch(() => {});
          break;
        }
      }
    } else {
      const all = new Uint8Array(await response.arrayBuffer());
      chunks.push(all.subarray(0, MAX_PAGE_BYTES));
      size = Math.min(all.length, MAX_PAGE_BYTES);
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ReadError('the site stopped answering in the middle of the page');
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk.subarray(0, size - at), at);
    at += Math.min(chunk.length, size - at);
  }
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const html = new TextDecoder(charsetOf(type, head)).decode(bytes);
  return { url: response.url || url, html };
}

/**
 * HTML as a document, with its links leading where they would on the real
 * page. Nothing in it runs or loads: a parsed document has no scripts going
 * and fetches no pictures.
 */
export function parseHtml(html: string, url: string): Document {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // The page's own <base> wins, as in a browser; without one, links are relative to where it was fetched from.
  if (!doc.querySelector('base[href]')) {
    const base = doc.createElement('base');
    base.setAttribute('href', url);
    doc.head.prepend(base);
  }
  return doc;
}

/** What is on a page without being its content. */
const NOT_CONTENT =
  'script, style, noscript, template, svg, canvas, iframe, object, embed, video, audio, picture, img, nav, aside, form, button, select, input, textarea, dialog, [hidden], [aria-hidden="true"], [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"], [role="dialog"], [role="search"]';
/** The top and bottom of a page, unless they belong to an article. */
const FRAME = 'header, footer';

export const BLOCKS = new Set([
  'address', 'article', 'blockquote', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'li', 'main', 'ol', 'p', 'pre',
  'section', 'summary', 'table', 'tbody', 'thead', 'tfoot', 'tr', 'ul',
]);

export interface PageText {
  title: string;
  /** Paragraphs, headings ("# …") and list entries ("- …"), one to a line. */
  text: string;
}

/**
 * The text of a page as a reader would read it: its main part, without
 * navigation, sidebars, forms, scripts and the like. The document is changed
 * on the way: give it one that is not needed afterwards.
 */
export function readableText(doc: Document): PageText {
  const title = squash(doc.querySelector('title')?.textContent) || squash(doc.querySelector('h1')?.textContent);
  for (const el of Array.from(doc.querySelectorAll(NOT_CONTENT))) el.remove();
  for (const el of Array.from(doc.querySelectorAll(FRAME))) {
    if (!el.closest('article, main, [role="main"]')) el.remove();
  }

  // The main part when the page marks one that holds most of its text; the whole body otherwise.
  const body = doc.body ?? doc.documentElement;
  const all = squash(body?.textContent).length;
  const marked = Array.from(doc.querySelectorAll('main, [role="main"], article')).map((el) => ({ el, size: squash(el.textContent).length }));
  marked.sort((a, b) => b.size - a.size);
  const main = marked[0] && marked[0].size >= 400 && marked[0].size >= all * 0.5 ? marked[0].el : body;
  if (!main) return { title, text: '' };

  const lines: string[] = [];
  let line = '';
  const end = () => {
    const done = squash(line);
    if (done && done !== lines[lines.length - 1]) lines.push(done);
    line = '';
  };
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      line += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = (node as Element).tagName.toLowerCase();
    if (tag === 'br') return end();
    const block = BLOCKS.has(tag);
    if (block) end();
    if (/^h[1-6]$/.test(tag)) line += '# ';
    else if (tag === 'li') line += '- ';
    for (const child of Array.from(node.childNodes)) walk(child);
    // The cells of a table row stay on one line, apart.
    if (tag === 'td' || tag === 'th') line += ' | ';
    if (block) end();
  };
  walk(main);
  end();
  return { title, text: lines.filter((entry) => entry !== '#' && entry !== '-').join('\n') };
}

const STOP_WORDS = new Set(
  'about above after again against all also and any are because been before being below between both but can could did does doing down during each few for from further had has have having her here hers him his how into its just more most not now off once only other our ours out over own same she should some such than that the their theirs them then there these they this those through too under until very was were what when where which while who whom why will with would you your yours der die das und oder nicht ein eine einen einem einer von mit für auf aus bei nach über unter wie was wer wo ist sind war sich auch noch nur'
    .split(' '),
);

/** The words of these texts that say what they are about: no "the" and "what", each once, in small letters. */
export function keyWords(...texts: string[]): string[] {
  const words = texts
    .join(' ')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  return [...new Set(words)];
}

/**
 * A long text cut down to `budget` characters, keeping what matters for a
 * question: its beginning (a third of the room), and after that the
 * paragraphs in which most of `words` appear, in the order they stand in.
 * A text that fits comes back whole.
 */
export function pickPassages(text: string, words: readonly string[], budget: number): string {
  if (text.length <= budget) return text;
  const lines = text.split('\n');
  const keep = new Set<number>();
  let used = 0;
  let at = 0;
  for (; at < lines.length && used + lines[at]!.length + 1 <= budget / 3; at++) {
    keep.add(at);
    used += lines[at]!.length + 1;
  }
  // The first paragraph alone is longer than the room for the beginning: its start is kept.
  if (!keep.size && lines.length) {
    return `${text.slice(0, Math.max(0, budget - 40))}\n[… the rest of the page is left out]`;
  }

  const scored = lines
    .map((entry, index) => {
      const lower = entry.toLowerCase();
      return { index, size: entry.length + 1, hits: words.reduce((sum, word) => sum + (lower.includes(word) ? 1 : 0), 0) };
    })
    .filter((entry) => entry.index >= at && entry.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.index - b.index);
  const room = budget - 60;
  for (const entry of scored) {
    if (used + entry.size > room) continue;
    keep.add(entry.index);
    used += entry.size;
    // The heading above a paragraph says what it is about.
    for (let above = entry.index - 1; above >= at && above >= entry.index - 3; above--) {
      if (!lines[above]!.startsWith('# ')) continue;
      if (!keep.has(above) && used + lines[above]!.length + 1 <= room) {
        keep.add(above);
        used += lines[above]!.length + 1;
      }
      break;
    }
  }
  // Nothing mentions the question's words: the page is read from its start, as far as there is room.
  if (keep.size === at) {
    for (; at < lines.length && used + lines[at]!.length + 1 <= room; at++) {
      keep.add(at);
      used += lines[at]!.length + 1;
    }
  }

  const out: string[] = [];
  let last = -1;
  for (const index of [...keep].sort((a, b) => a - b)) {
    if (index !== last + 1) out.push('[…]');
    out.push(lines[index]!);
    last = index;
  }
  if (last < lines.length - 1) out.push('[…]');
  return out.join('\n');
}
