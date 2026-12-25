import type { CleanOptions } from './types';

export const DEFAULT_CLEAN: CleanOptions = {
  scripts: true,
  comments: true,
  embeds: true,
  styles: false,
  media: false,
  hidden: false,
  absolute: true,
};

/** Attributes SiteJanitor itself puts on the page; never part of an export. */
export const OWN_ATTRIBUTES = ['data-sj-hit', 'data-sj-hover', 'data-sj-picking'];
export const OWN_UI = 'data-sj-ui';

const HIDDEN_FLAG = 'data-sj-hidden';
/** Elements that are invisible by nature; "remove hidden" leaves them to the other options. */
const NEVER_VISIBLE = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta', 'title', 'base', 'source', 'track']);

const remove = (root: Element, selector: string) => root.querySelectorAll(selector).forEach((el) => el.remove());

/**
 * A cleaned-up copy of the page's HTML, as a string.
 * The live page is left exactly as it was.
 */
export function cleanHtml(doc: Document, options: CleanOptions): string {
  // Visibility can only be measured on the live page, so flag there, copy, unflag.
  const flagged: Element[] = [];
  if (options.hidden && doc.body && doc.defaultView) {
    for (const el of doc.body.querySelectorAll('*')) {
      if (NEVER_VISIBLE.has(el.localName)) continue;
      if (el.hasAttribute('hidden') || doc.defaultView.getComputedStyle(el).display === 'none') {
        el.setAttribute(HIDDEN_FLAG, '');
        flagged.push(el);
      }
    }
  }

  let root: Element;
  try {
    root = doc.documentElement.cloneNode(true) as Element;
  } finally {
    flagged.forEach((el) => el.removeAttribute(HIDDEN_FLAG));
  }

  remove(root, `[${OWN_UI}], [${HIDDEN_FLAG}]`);
  if (options.scripts) remove(root, 'script, noscript, link[rel="modulepreload"], link[rel="preload"][as="script"]');
  if (options.styles) remove(root, 'style, link[rel~="stylesheet"]');
  if (options.media) remove(root, 'img, picture, svg, video, audio, canvas');
  if (options.embeds) remove(root, 'iframe, frame, object, embed');

  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const name of OWN_ATTRIBUTES) el.removeAttribute(name);
    if (options.styles) el.removeAttribute('style');
    if (options.scripts) {
      for (const attr of Array.from(el.attributes)) {
        if (attr.name.startsWith('on')) el.removeAttribute(attr.name);
      }
      if (/^\s*javascript:/i.test(el.getAttribute('href') ?? '')) el.removeAttribute('href');
    }
    if (options.absolute) {
      for (const name of ['href', 'src']) {
        const raw = el.getAttribute(name);
        if (!raw || raw.startsWith('#')) continue;
        try {
          el.setAttribute(name, new URL(raw, doc.baseURI).href);
        } catch {
          // Leave addresses we cannot parse untouched.
        }
      }
    }
  }

  if (options.comments) {
    const walker = doc.createTreeWalker(root, 128 /* NodeFilter.SHOW_COMMENT */);
    const comments: Node[] = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    comments.forEach((c) => c.parentNode?.removeChild(c));
  }

  return `<!DOCTYPE html>\n${root.outerHTML}\n`;
}

export const byteLength = (text: string) => new TextEncoder().encode(text).length;
