import { OWN_UI } from './clean';
import { BLOCKS, keyWords, pickPassages } from './reading';

/**
 * The page in a tab as text a model can read: Markdown that keeps the
 * headings, lists, tables, code blocks and links, and leaves out what is not
 * content (navigation, sidebars, scripts, what is hidden).
 *
 * reading.ts does the same for a page that was fetched, as plain lines and
 * by changing the document. This reads the live page instead, as it is
 * shown, and changes nothing on it. It is what OpenCode mode reads with.
 */

/** What is on a page without being its content. Forms stay: some sites put the whole page in one. */
const NOT_CONTENT =
  'script, style, noscript, template, svg, canvas, iframe, object, embed, video, audio, picture, img, nav, aside, button, select, input, textarea, [hidden], [aria-hidden="true"], [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"], [role="search"]';

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** Not shown, as far as the page's styles say. */
function hidden(el: Element): boolean {
  try {
    const style = el.ownerDocument.defaultView?.getComputedStyle(el);
    return style?.display === 'none' || style?.visibility === 'hidden';
  } catch {
    return false;
  }
}

function skipped(el: Element): boolean {
  if (el.matches(NOT_CONTENT) || el.hasAttribute(OWN_UI)) return true;
  // The top and bottom of a page, unless they belong to an article.
  if ((el.localName === 'header' || el.localName === 'footer') && !el.closest('article, main, [role="main"]')) return true;
  return hidden(el);
}

/** Where a link leads, when that is worth writing down: another web page. */
function linkTarget(link: Element, doc: Document): string {
  const raw = link.getAttribute('href') ?? '';
  if (!raw || raw.startsWith('#')) return '';
  try {
    const url = new URL(raw, doc.baseURI);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    // A place further down the same page.
    const here = new URL(doc.baseURI);
    if (url.hash && url.origin === here.origin && url.pathname === here.pathname && url.search === here.search) return '';
    return url.href;
  } catch {
    return '';
  }
}

/** A link as Markdown writes it; the bare address when that is all its text says. */
const asLink = (text: string, href: string) =>
  !href ? text : text === href ? href : `[${text.replace(/[[\]]/g, '\\$&')}](${href.replace(/\(/g, '%28').replace(/\)/g, '%29')})`;

const inCode = (text: string) => {
  const ticks = text.includes('`') ? '``' : '`';
  return `${ticks}${ticks.length > 1 ? ' ' : ''}${text}${ticks.length > 1 ? ' ' : ''}${ticks}`;
};

/** What is written in an element, on one line: its text, with links and code marked. */
function inline(el: Element, doc: Document, links = true): string {
  let out = '';
  const walk = (node: Node, withLinks: boolean) => {
    if (node.nodeType === 3) {
      out += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== 1) return;
    const child = node as Element;
    if (skipped(child)) return;
    const tag = child.localName;
    if (tag === 'br') {
      out += ' ';
      return;
    }
    if (tag === 'code' || tag === 'kbd' || tag === 'samp') {
      const code = squash(child.textContent);
      if (code) out += inCode(code);
      return;
    }
    if (tag === 'a' && withLinks) {
      const before = out;
      out = '';
      for (const inner of Array.from(child.childNodes)) walk(inner, false);
      const text = squash(out);
      out = before + asLink(text, text ? linkTarget(child, doc) : '');
      return;
    }
    // Words in two blocks do not run into each other.
    const block = BLOCKS.has(tag) || tag === 'td' || tag === 'th';
    if (block) out += ' ';
    for (const inner of Array.from(child.childNodes)) walk(inner, withLinks);
    if (block) out += ' ';
  };
  for (const child of Array.from(el.childNodes)) walk(child, links);
  return squash(out);
}

/** The language a code block is written in, as its classes say. */
function languageOf(pre: Element): string {
  for (const el of [pre, pre.querySelector('code'), pre.parentElement]) {
    const found = /(?:^|\s)(?:language|lang|highlight-source|brush:)[-\s]?([\w+#-]+)/i.exec(el?.getAttribute('class') ?? '');
    if (found?.[1]) return found[1].toLowerCase();
  }
  return '';
}

function codeBlock(pre: Element): string[] {
  const code = (pre.textContent ?? '').replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
  if (!code) return [];
  const fence = code.includes('```') ? '````' : '```';
  return [fence + languageOf(pre), ...code.split('\n'), fence];
}

function table(el: Element, doc: Document): string[] {
  const lines: string[] = [];
  let width = 0;
  for (const row of Array.from(el.querySelectorAll('tr'))) {
    // Only this table's rows, not those of a table inside one of its cells.
    if (row.closest('table') !== el || skipped(row)) continue;
    const cells = Array.from(row.children)
      .filter((cell) => (cell.localName === 'td' || cell.localName === 'th') && !skipped(cell))
      .map((cell) => inline(cell, doc).replace(/\|/g, '\\|'));
    if (!cells.some(Boolean)) continue;
    lines.push(`| ${cells.join(' | ')} |`);
    if (lines.length === 1) {
      width = cells.length;
      lines.push(`|${' --- |'.repeat(width)}`);
    }
  }
  // One row of one cell is a box drawn with a table, not a table.
  return lines.length === 2 && width === 1 ? [lines[0]!.slice(2, -2)] : lines;
}

/**
 * The lines of what is in an element, as Markdown. Blank lines part paragraphs.
 * `entry`: it is an entry of a list, and a list inside it follows without a blank line.
 */
function render(root: Element, doc: Document, entry = false): string[] {
  const out: string[] = [];
  let line = '';
  const endLine = () => {
    const done = squash(line);
    if (done) out.push(done);
    line = '';
  };
  const gap = () => {
    endLine();
    if (out.length && out[out.length - 1] !== '') out.push('');
  };
  const put = (lines: string[]) => {
    if (!lines.length) return;
    gap();
    out.push(...lines);
    gap();
  };
  /** Lines set in under a mark: "- " for a list entry, "> " for a quotation. */
  const under = (lines: string[], first: string, rest: string) => {
    while (lines.length && lines[0] === '') lines.shift();
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines.map((entry, at) => (entry === '' ? (rest.trim() ? rest.trimEnd() : '') : (at === 0 ? first : rest) + entry));
  };

  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      line += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (skipped(el)) return;
    const tag = el.localName;

    if (tag === 'br') return endLine();
    if (tag === 'hr') return put(['---']);
    if (/^h[1-6]$/.test(tag)) {
      const title = inline(el, doc);
      return put(title ? [`${'#'.repeat(Number(tag[1]))} ${title}`] : []);
    }
    if (tag === 'pre') return put(codeBlock(el));
    if (tag === 'table') return put(table(el, doc));
    if (tag === 'blockquote') return put(under(render(el, doc), '> ', '> '));
    if (tag === 'ul' || tag === 'ol') {
      const entries: string[] = [];
      let number = Number(el.getAttribute('start')) || 1;
      for (const item of Array.from(el.children)) {
        if (skipped(item)) continue;
        // Something in a list that is no entry of it is written as it is.
        if (item.localName !== 'li') {
          entries.push(...render(item, doc));
          continue;
        }
        const mark = tag === 'ol' ? `${number++}. ` : '- ';
        entries.push(...under(render(item, doc, true), mark, ' '.repeat(mark.length)));
      }
      if (!entry) return put(entries);
      endLine();
      out.push(...entries);
      return;
    }
    if (tag === 'a' || tag === 'code' || tag === 'kbd' || tag === 'samp') {
      // A link around whole blocks (a card) is read as the blocks it holds.
      if (tag === 'a' && el.querySelector('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, pre')) {
        const href = linkTarget(el, doc);
        for (const child of Array.from(el.childNodes)) walk(child);
        if (href) line += ` (${href})`;
        return;
      }
      line += inlineOf(el, doc);
      return;
    }

    const block = BLOCKS.has(tag);
    const paragraph = tag === 'p' || tag === 'figure' || tag === 'details' || tag === 'section' || tag === 'article';
    if (paragraph) gap();
    else if (block) endLine();
    for (const child of Array.from(el.childNodes)) walk(child);
    // Text inside a component that keeps its inside to itself.
    if (el.shadowRoot) for (const child of Array.from(el.shadowRoot.childNodes)) walk(child);
    if (paragraph) gap();
    else if (block) endLine();
  };

  for (const child of Array.from(root.childNodes)) walk(child);
  endLine();
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}

/** One inline element (a link, a piece of code) as it is written in a line. */
function inlineOf(el: Element, doc: Document): string {
  const tag = el.localName;
  if (tag !== 'a') {
    const code = squash(el.textContent);
    return code ? inCode(code) : '';
  }
  const text = inline(el, doc, false);
  return asLink(text, text ? linkTarget(el, doc) : '');
}

export interface PageMarkdown {
  title: string;
  text: string;
}

/**
 * The page as Markdown: its main part when it marks one that holds most of
 * its text, the whole body otherwise. Nothing on the page is changed.
 */
export function pageMarkdown(doc: Document): PageMarkdown {
  const title = squash(doc.title) || squash(doc.querySelector('h1')?.textContent);
  const body = doc.body ?? doc.documentElement;
  if (!body) return { title, text: '' };
  const whole = render(body, doc).join('\n');

  const marked = Array.from(doc.querySelectorAll('main, [role="main"], article'))
    .filter((el) => !skipped(el))
    .map((el) => ({ el, size: squash(el.textContent).length }))
    .sort((a, b) => b.size - a.size)[0];
  if (marked && marked.size >= 400) {
    const main = render(marked.el, doc).join('\n');
    if (main.length >= 400 && main.length >= whole.length * 0.5) return { title, text: main };
  }
  return { title, text: whole };
}

// ── Reading it a piece at a time ───────────────────────────────────────────

/** About 3,000 tokens: what one read gives back at most, unless asked otherwise. */
export const READ_CHARS = 12_000;
export const READ_CHARS_MIN = 1000;
export const READ_CHARS_MAX = 40_000;

export interface Slice {
  text: string;
  /** Where this piece starts in the page's text, and how long that text is, in characters. */
  offset: number;
  total: number;
  /** Text was left out. */
  cut: boolean;
  /** Where to read on from. Null: there is nothing more, or the piece is a choice of passages (`picked`). */
  nextOffset: number | null;
  /** The piece is not the page in order but the passages that matter for the question. */
  picked?: boolean;
}

const FENCE = /^[\s>]*(`{3,})/;

/** The line that opened the code block `text` ends inside, when it ends inside one. */
function openFence(text: string): string | null {
  let open: string | null = null;
  for (const entry of text.split('\n')) {
    if (FENCE.test(entry)) open = open === null ? entry : null;
  }
  return open;
}

/**
 * A piece of a page's text that fits `budget` characters, from `offset` on.
 * It ends at the end of a line, and a code block that is cut in two is
 * closed here and opened again in the next piece. With `query`, a page that
 * does not fit is cut down to the passages that matter for it instead.
 */
export function slicePage(text: string, offset: number, budget: number, query = ''): Slice {
  const total = text.length;
  const start = Math.max(0, Math.min(total, Math.round(offset) || 0));
  const reopened = start > 0 ? openFence(text.slice(0, start)) : null;
  const lead = reopened ? `${reopened}\n` : '';
  const rest = text.slice(start);
  if (rest.length <= budget) return { text: lead + rest, offset: start, total, cut: false, nextOffset: null };

  const words = query ? keyWords(query) : [];
  if (words.length) return { text: lead + pickPassages(rest, words, budget), offset: start, total, cut: true, nextOffset: null, picked: true };

  // To the end of the last line that fits; a single line longer than the room is cut where the room ends.
  const lineEnd = rest.lastIndexOf('\n', budget);
  const length = lineEnd > budget / 2 ? lineEnd : budget;
  const piece = rest.slice(0, length);
  const closing = openFence(lead + piece) ? '\n```' : '';
  return { text: lead + piece + closing, offset: start, total, cut: true, nextOffset: start + length + (lineEnd === length ? 1 : 0) };
}

// ── A check for robots in the way ──────────────────────────────────────────

const CHALLENGE =
  'iframe[src*="recaptcha"], iframe[src*="hcaptcha.com"], iframe[src*="challenges.cloudflare.com"], iframe[src*="captcha"], .g-recaptcha, .h-captcha, .cf-turnstile, #challenge-form, #challenge-running, #cf-challenge-running, #challenge-stage, [class*="captcha"], [id*="captcha"], [class*="anomaly"]';

/**
 * Whether the page is a check for robots (a CAPTCHA) and little else: what
 * was asked for is behind it, and only the user can get past. A page with
 * plenty to read that also holds such a check (beside a sign-up form, say) is
 * not one.
 */
export function challenged(doc: Document, text: string): boolean {
  if (text.length >= 1500) return false;
  if (/^(just a moment|attention required|are you a robot|verify you are human)/i.test(squash(doc.title))) return true;
  return Array.from(doc.querySelectorAll(CHALLENGE)).some((el) => !el.closest('.grecaptcha-badge') && !hidden(el));
}
