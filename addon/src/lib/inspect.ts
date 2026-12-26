import { OWN_ATTRIBUTES, OWN_UI } from './clean';
import { elementToRow } from './extract';
import { describe, relativeSelector, similarSelectors, uniqueSelector } from './selector';
import type { Candidate } from './types';

/**
 * Looking at a page on behalf of the assistant.
 *
 * A language model cannot be handed a whole page: it is far too big. These
 * functions give it small, exact answers instead: what repeats on the page,
 * what a selector matches, what one element looks like inside, where a piece
 * of text sits. They run inside the page and never change it.
 */

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Elements that hold nothing a reader sees. */
const UNSEEN = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta', 'head', 'title', 'base']);
const VOID = new Set(['img', 'br', 'hr', 'input', 'source', 'track', 'wbr', 'area', 'col', 'embed']);
/** Parents whose children repeat by nature, without being a list of content. */
const NOT_A_LIST = new Set(['select', 'datalist', 'optgroup', 'svg', 'colgroup', 'picture', 'video', 'audio']);

const ours = (el: Element) => el.closest(`[${OWN_UI}]`) !== null;

// ── One element, as compact HTML ───────────────────────────────────────────

const SHOWN_ATTRS = new Set([
  'id', 'class', 'href', 'src', 'alt', 'title', 'itemprop', 'datetime', 'role', 'aria-label', 'name', 'type', 'value', 'rel', 'for',
]);
const MAX_DEPTH = 8;
const MAX_CHILDREN = 10;

function attributes(el: Element): string {
  const out: string[] = [];
  for (const attr of Array.from(el.attributes)) {
    if (out.length >= 8) break;
    const { name } = attr;
    if (OWN_ATTRIBUTES.includes(name) || name === OWN_UI) continue;
    if (!SHOWN_ATTRS.has(name) && !name.startsWith('data-')) continue;
    const value = squash(attr.value).replace(/"/g, "'");
    out.push(value ? `${name}="${clip(value, name === 'class' ? 80 : 60)}"` : name);
  }
  return out.length ? ` ${out.join(' ')}` : '';
}

/**
 * The element's HTML, cut down to what tells you its structure: tags, the
 * attributes a selector can use, and the start of each text. Stops at `budget`
 * characters.
 */
export function skeleton(root: Element, budget = 1500): string {
  const lines: string[] = [];
  let left = budget;
  let cut = false;

  const add = (depth: number, text: string): boolean => {
    if (left <= 0) {
      cut = true;
      return false;
    }
    const line = ' '.repeat(Math.min(depth, MAX_DEPTH)) + text;
    lines.push(line);
    left -= line.length + 1;
    return true;
  };

  const visit = (el: Element, depth: number) => {
    if (cut) return;
    const tag = el.localName;
    if (UNSEEN.has(tag) || el.hasAttribute(OWN_UI)) return;
    if (tag === 'svg') {
      add(depth, '<svg/>');
      return;
    }
    const open = `<${tag}${attributes(el)}>`;
    if (VOID.has(tag)) {
      add(depth, open);
      return;
    }
    const kids = Array.from(el.childNodes).filter(
      (node) => node.nodeType === 1 || (node.nodeType === 3 && squash(node.textContent) !== ''),
    );
    if (kids.every((node) => node.nodeType === 3)) {
      add(depth, `${open}${clip(squash(el.textContent), 100)}</${tag}>`);
      return;
    }
    if (depth >= MAX_DEPTH) {
      add(depth, `${open}${clip(squash(el.textContent), 100)} …</${tag}>`);
      return;
    }
    if (!add(depth, open)) return;
    let shown = 0;
    let elementsLeft = kids.filter((node) => node.nodeType === 1).length;
    for (const node of kids) {
      if (cut) return;
      if (node.nodeType === 3) {
        add(depth + 1, clip(squash(node.textContent), 100));
        continue;
      }
      if (shown >= MAX_CHILDREN) {
        add(depth + 1, `<!-- and ${elementsLeft} more elements -->`);
        break;
      }
      visit(node as Element, depth + 1);
      shown++;
      elementsLeft--;
    }
    add(depth, `</${tag}>`);
  };

  visit(root, 0);
  return lines.join('\n') + (cut ? '\n… (cut here)' : '');
}

// ── What a selector matches ────────────────────────────────────────────────

export interface Sample {
  /** The element's tag and classes, e.g. "li.product". */
  what: string;
  text: string;
  url: string;
  image: string;
}

export type Probe = { count: number; nested: number; samples: Sample[] } | { error: 'bad-selector' };

/** How many of these elements sit inside another one of them. */
export function nestedCount(elements: Element[]): number {
  const set = new Set(elements);
  let nested = 0;
  for (const el of elements) {
    for (let up = el.parentElement; up; up = up.parentElement) {
      if (set.has(up)) {
        nested++;
        break;
      }
    }
  }
  return nested;
}

function sample(el: Element): Sample {
  const row = elementToRow(el, 0);
  return { what: describe(el, true), text: clip(row.text, 120), url: clip(row.url, 160), image: clip(row.image, 160) };
}

function matches(doc: Document, selector: string): Element[] | null {
  try {
    return Array.from(doc.querySelectorAll(selector)).filter((el) => !ours(el));
  } catch {
    return null;
  }
}

/** Try a selector out: how many elements it finds, and what the first ones are. */
export function probe(doc: Document, selector: string, limit = 5): Probe {
  const found = matches(doc, selector);
  if (!found) return { error: 'bad-selector' };
  return { count: found.length, nested: nestedCount(found.slice(0, 5000)), samples: found.slice(0, limit).map(sample) };
}

export type HtmlOf = { count: number; html: string } | { error: 'bad-selector' | 'none' };

/** The compact HTML of one of the elements a selector finds (`index` counts from 0). */
export function htmlOf(doc: Document, selector: string, index = 0, budget = 2500): HtmlOf {
  const found = matches(doc, selector);
  if (!found) return { error: 'bad-selector' };
  const el = found[Math.max(0, Math.min(index, found.length - 1))];
  if (!el) return { error: 'none' };
  return { count: found.length, html: skeleton(el, budget) };
}

// ── The selection ──────────────────────────────────────────────────────────

export interface SelectionReport {
  count: number;
  /** Items that sit inside another item: a sign the selector is too loose. */
  nested: number;
  /** What kinds of element the items are, most common first: "24 × li.product". */
  kinds: string;
  /** Compact HTML of the first item. */
  html: string;
}

/** What the grabbed items are, seen from the page. */
export function selectionReport(items: Element[], budget = 1500): SelectionReport {
  const kinds = new Map<string, number>();
  for (const item of items) {
    const kind = describe(item, true);
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  const first = items.find((item) => item.isConnected) ?? items[0];
  return {
    count: items.length,
    nested: nestedCount(items),
    kinds: [...kinds]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([kind, n]) => `${n} × ${kind}`)
      .join(', '),
    html: first ? skeleton(first, budget) : '',
  };
}

// ── The page as a whole ────────────────────────────────────────────────────

export interface Group {
  selector: string;
  count: number;
  /** The start of the first one's text. */
  sample: string;
  links: boolean;
  images: boolean;
}

/** One block of the page: the navigation, a banner, the main list, a sidebar, the footer… */
export interface Part {
  /** A selector for exactly this block. */
  selector: string;
  /** Its tag and classes. */
  what: string;
  /** The start of its text. */
  sample: string;
  /** True when it stays in place while the page scrolls: cookie bars, sticky headers, pop-ups. */
  pinned: boolean;
}

export interface Outline {
  title: string;
  url: string;
  headings: string[];
  counts: { links: number; images: number; tables: number; forms: number };
  /** The blocks the page is made of, top to bottom, then the pinned ones. */
  parts: Part[];
  /** Things that repeat on the page, the most list-like first. */
  groups: Group[];
}

const shownChildren = (el: Element) =>
  Array.from(el.children).filter((child) => !UNSEEN.has(child.localName) && !child.hasAttribute(OWN_UI));

function isPinned(el: Element): boolean {
  try {
    const position = el.ownerDocument.defaultView?.getComputedStyle(el).position;
    return position === 'fixed' || position === 'sticky';
  } catch {
    return false;
  }
}

/**
 * The blocks a page is made of. A page is often one wrapper around
 * everything, so a block that holds nearly all the text is opened up and its
 * children listed instead, a few levels down at most.
 */
function partsOf(doc: Document): Part[] {
  if (!doc.body) return [];
  let blocks = shownChildren(doc.body);
  for (let round = 0; round < 6 && blocks.length < 6; round++) {
    const sizes = blocks.map((el) => squash(el.textContent).length);
    const total = sizes.reduce((sum, size) => sum + size, 0);
    const widest = sizes.indexOf(Math.max(...sizes));
    const wrapper = blocks[widest];
    if (!wrapper || sizes[widest]! < total * 0.6) break;
    const inner = shownChildren(wrapper);
    if (!inner.length) break;
    // A list is one block, however much of the page it holds: its items are not blocks.
    const kinds = new Set(inner.map((el) => describe(el, true)));
    if (inner.length >= 3 && kinds.size <= Math.ceil(inner.length / 3)) break;
    blocks = [...blocks.slice(0, widest), ...inner, ...blocks.slice(widest + 1)];
  }

  // Pinned blocks are what people most want gone, and they can sit anywhere in the page.
  const pinned: Element[] = [];
  let seen = 0;
  for (const el of doc.body.querySelectorAll('div, section, aside, header, footer, nav, dialog, form, iframe')) {
    if (++seen > 4000 || pinned.length >= 6) break;
    if (!ours(el) && isPinned(el) && !pinned.some((other) => other.contains(el))) pinned.push(el);
  }

  const listed = [...blocks.slice(0, 14), ...pinned.filter((el) => !blocks.includes(el))];
  return listed.map((el) => ({
    selector: uniqueSelector(el),
    what: describe(el, true),
    sample: clip(squash(el.textContent), 70),
    pinned: pinned.includes(el) || isPinned(el),
  }));
}

const MAX_ELEMENTS = 20000;

/**
 * An overview of the page: its headings, and above all what repeats on it.
 * A group of siblings that look alike (the same tag and classes) is very
 * likely a list of the things the user is after.
 */
export function outline(doc: Document): Outline {
  const tally = new Map<string, { count: number; chars: number; first: Element }>();
  const body = doc.body;

  if (body) {
    let seen = 0;
    for (const parent of [body, ...body.querySelectorAll('*')]) {
      if (++seen > MAX_ELEMENTS) break;
      if (parent.children.length < 3 || UNSEEN.has(parent.localName) || NOT_A_LIST.has(parent.localName)) continue;
      if (ours(parent) || parent.closest('svg')) continue;

      const twins = new Map<string, Element[]>();
      for (const child of parent.children) {
        if (UNSEEN.has(child.localName) || child.hasAttribute(OWN_UI)) continue;
        const kind = describe(child, true);
        const list = twins.get(kind);
        if (list) list.push(child);
        else twins.set(kind, [child]);
      }
      for (const [kind, list] of twins) {
        if (list.length < 3) continue;
        // A bare tag says too little on its own: say where it sits as well.
        const selector = kind.includes('.') ? kind : `${describe(parent, true)} > ${kind}`;
        const entry = tally.get(selector) ?? { count: 0, chars: 0, first: list[0]! };
        entry.count += list.length;
        entry.chars += list.reduce((sum, el) => sum + squash(el.textContent).length, 0);
        tally.set(selector, entry);
      }
    }
  }

  // Many items with something to say in each: that is what a list of content looks like.
  const groups: Group[] = [...tally]
    .map(([selector, { count, chars, first }]) => ({ selector, first, score: count * Math.min(chars / count, 300), chars }))
    .filter((group) => group.chars > 0 || group.first.querySelector('img') !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ selector, first }) => ({
      selector,
      count: matches(doc, selector)?.length ?? 0,
      sample: clip(squash(first.textContent), 100),
      links: first.localName === 'a' || first.querySelector('a[href]') !== null,
      images: first.localName === 'img' || first.querySelector('img') !== null,
    }))
    .filter((group) => group.count >= 3);

  const count = (selector: string) => matches(doc, selector)?.length ?? 0;
  return {
    title: clip(squash(doc.title), 120),
    url: doc.location?.href ?? '',
    headings: (matches(doc, 'h1, h2, h3') ?? [])
      .map((el) => ({ tag: el.localName, text: squash(el.textContent) }))
      .filter((heading) => heading.text)
      .slice(0, 12)
      .map((heading) => `${heading.tag}: ${clip(heading.text, 80)}`),
    counts: { links: count('a[href]'), images: count('img'), tables: count('table'), forms: count('form') },
    parts: partsOf(doc),
    groups,
  };
}

// ── Where a piece of text is ───────────────────────────────────────────────

export interface TextHit {
  /** The element's tag and classes. */
  what: string;
  text: string;
  /** A selector for exactly this element. */
  only: string;
  /** Where it sits: its ancestors, outermost first. */
  path: string;
  /** Selectors for "things like this one", narrowest first, as picking by click offers them. */
  alike: Candidate[];
  /** Which of `alike` SiteJanitor would start with. */
  best: number;
  /** Set when it sits inside a grabbed item: the selector that finds it from there ("" = the item itself). */
  field?: string;
}

export interface TextHits {
  total: number;
  hits: TextHit[];
  /**
   * When the text is nowhere on the page: elements whose class or id holds
   * one of its words. "cookie bar" is not written on a cookie bar, but its
   * element is very likely called something like it.
   */
  named: { what: string; only: string; text: string }[];
}

/** Elements called like one of the words, outermost only. */
function namedLike(doc: Document, words: string[]): Element[] {
  const found: Element[] = [];
  for (const word of words) {
    if (!/^[a-z0-9_-]{4,}$/.test(word)) continue;
    let matched: Element[];
    try {
      matched = Array.from(doc.body.querySelectorAll(`[class*="${word}" i], [id*="${word}" i]`));
    } catch {
      continue;
    }
    for (const el of matched) {
      if (found.length >= 5) return found;
      if (!ours(el) && !UNSEEN.has(el.localName) && !found.some((other) => other.contains(el))) found.push(el);
    }
  }
  return found;
}

/**
 * Find the smallest elements that contain `needle`, ignoring case and spacing.
 * `items` are the currently grabbed items, so a hit inside one can say how a
 * field would reach it.
 */
export function findText(doc: Document, needle: string, items: Element[] = [], limit = 6): TextHits {
  const wanted = squash(needle).toLowerCase();
  const found: Element[] = [];
  if (!wanted || !doc.body) return { total: 0, hits: [], named: [] };

  const visit = (el: Element): boolean => {
    if (UNSEEN.has(el.localName) || el.localName === 'svg' || el.hasAttribute(OWN_UI)) return false;
    if (!squash(el.textContent).toLowerCase().includes(wanted)) return false;
    let deeper = false;
    for (const child of el.children) {
      if (found.length >= 500) break;
      if (visit(child)) deeper = true;
    }
    if (!deeper) found.push(el);
    return true;
  };
  visit(doc.body);

  const hits = found.slice(0, limit).map((el): TextHit => {
    const path: string[] = [];
    for (let up: Element | null = el; up && up !== doc.body && path.length < 5; up = up.parentElement) {
      path.unshift(describe(up, true));
    }
    const ladder = similarSelectors(el);
    const item = items.find((candidate) => candidate.isConnected && candidate.contains(el));
    return {
      what: describe(el, true),
      text: clip(squash(el.textContent), 120),
      only: uniqueSelector(el),
      path: path.join(' > '),
      alike: ladder.candidates.slice(0, 6),
      best: Math.min(ladder.index, 5),
      ...(item ? { field: relativeSelector(item, el) } : {}),
    };
  });
  const named = found.length
    ? []
    : namedLike(doc, wanted.split(/[^a-z0-9_-]+/)).map((el) => ({
        what: describe(el, true),
        only: uniqueSelector(el),
        text: clip(squash(el.textContent), 80),
      }));
  return { total: found.length, hits, named };
}
