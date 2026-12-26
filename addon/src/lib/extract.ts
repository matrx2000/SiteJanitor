import type { Field, Row } from './types';

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function resolve(el: Element, raw: string | null): string {
  if (!raw) return '';
  try {
    const url = new URL(raw, el.ownerDocument.baseURI).href;
    return url.startsWith('javascript:') ? '' : url;
  } catch {
    return '';
  }
}

function imageAddress(img: Element): string {
  const el = img as HTMLImageElement;
  const shown = el.currentSrc || resolve(img, img.getAttribute('src'));
  // Lazy-loading pages park the real address in a data attribute.
  const lazy =
    img.getAttribute('data-src') ?? img.getAttribute('data-lazy-src') ?? img.getAttribute('data-original');
  return (!shown || shown.startsWith('data:')) && lazy ? resolve(img, lazy) : shown;
}

function textOf(el: Element): string {
  if (el.localName === 'tr') {
    return Array.from(el.children, (cell) => textOf(cell)).join(' | ');
  }
  // innerText is what the user sees; textContent is the fallback for
  // elements (or test environments) that do not support it.
  return squash((el as HTMLElement).innerText ?? el.textContent);
}

/** Attributes that hold an address, which is made absolute. */
const ADDRESS_ATTRS = new Set(['href', 'src', 'action', 'poster', 'data-src', 'data-href']);

/**
 * The value of one named field for one item.
 * Throws a SyntaxError when the field's selector or pattern is not valid.
 */
export function fieldValue(item: Element, field: Field): string {
  // Compiled first, so a broken pattern is reported even when an item has no value for it.
  const pattern = field.pattern ? new RegExp(field.pattern, 'i') : null;
  const el = field.selector ? item.querySelector(field.selector) : item;
  if (!el) return '';
  let value: string;
  if (field.take === 'link') {
    const link = el.closest('a[href]') ?? el.querySelector('a[href]');
    value = link ? resolve(link, link.getAttribute('href')) : '';
  } else if (field.take === 'image') {
    const img = el.localName === 'img' ? el : el.querySelector('img');
    value = img ? imageAddress(img) : '';
  } else if (field.take === 'html') {
    value = el.innerHTML.trim();
  } else if (field.take === 'attr') {
    const raw = el.getAttribute(field.attr);
    value = ADDRESS_ATTRS.has(field.attr.toLowerCase()) ? resolve(el, raw) : squash(raw);
  } else {
    value = textOf(el);
  }
  if (pattern) {
    const match = pattern.exec(value);
    value = match ? (match[1] ?? match[0]) : '';
  }
  return value;
}

/** Turn a page element into a row: what it says, where it links, what it shows. */
export function elementToRow(el: Element, id: number, fields: Field[] = []): Row {
  const ownLink = el.closest('a[href]');
  const link = ownLink ?? el.querySelector('a[href]');
  const img = el.localName === 'img' ? el : el.querySelector('img');

  const url = link ? resolve(link, link.getAttribute('href')) : '';
  const image = img ? imageAddress(img) : '';
  const text =
    textOf(el) ||
    squash(img?.getAttribute('alt')) ||
    squash(el.getAttribute('aria-label')) ||
    squash(el.getAttribute('title'));

  // Two rows are "the same" when they are links to the same address, or the
  // same picture. Anything else must match in full.
  let key: string;
  if (ownLink && url) key = `url:${url}`;
  else if (el.localName === 'img' && image) key = `img:${image}`;
  else key = `row:${text}\n${url}\n${image}`;

  if (!fields.length) return { id, text, url, image, key };
  const values = Object.fromEntries(fields.map((field) => [field.name, fieldValue(el, field)]));
  return { id, text, url, image, key, fields: values };
}

/**
 * Rows for whoever asks for them by selector (OpenCode mode), `limit` of them
 * from number `from` on. With fields, a row is its fields; without, it is
 * the item's text, with its link and its picture when it has them.
 * Throws a SyntaxError when a field's selector or pattern is not valid.
 */
export function extractRows(items: Element[], fields: Field[], from: number, limit: number): Record<string, string>[] {
  return items.slice(from, from + limit).map((item, at) => {
    if (fields.length) return Object.fromEntries(fields.map((field) => [field.name, fieldValue(item, field)]));
    const row = elementToRow(item, from + at);
    return { text: row.text, ...(row.url ? { url: row.url } : {}), ...(row.image ? { image: row.image } : {}) };
  });
}

/** A row as it is exported and served: the built-in columns, then the named fields. */
export function flatten(row: Row): Record<string, string> {
  return { text: row.text, url: row.url, image: row.image, ...row.fields };
}
