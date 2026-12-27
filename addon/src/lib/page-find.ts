import { OWN_UI } from './clean';
import { type Eyes, everywhere, rootsOf } from './pointer';

/**
 * Finding things on the page as it is shown, for a model that works without
 * pictures: whether a text or an element is there (to wait for it to come or
 * go), and the element a text is in (to bring it into the window).
 *
 * The whole page is looked at, not only the window: also the insides of
 * components that keep them to themselves, and frames of the same site.
 */

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const ours = (el: Element) => el.closest(`[${OWN_UI}]`) !== null;
/** What holds no text a reader sees. */
const UNREAD = /^(script|style|noscript|template|head|meta|link|title)$/;

/** The text of one part of the page as a reader sees it, where the browser can tell; else all of its text. */
function textOf(root: Document | ShadowRoot): string {
  const parts = root.nodeType === 9 ? [(root as Document).body] : Array.from((root as ShadowRoot).children);
  return parts
    .filter((el): el is HTMLElement => el !== null && !UNREAD.test(el.localName) && !ours(el))
    .map((el) => el.innerText ?? el.textContent ?? '')
    .join(' ');
}

/** What is there of a text and a selector. `text`: whether the page shows it. `shown`: how many elements the selector matches that are shown. */
export type Present = { text?: boolean; shown?: number } | { error: 'bad-selector' };

/**
 * Whether the page shows a text (capitals and spacing do not matter), and
 * how many elements a selector matches that are shown. Either may be empty:
 * it is then left out of the answer.
 */
export function present(doc: Document, eyes: Eyes, text: string, selector: string): Present {
  const found: { text?: boolean; shown?: number } = {};
  if (selector) {
    try {
      found.shown = everywhere(doc, selector).filter((el) => !ours(el) && eyes.box(el) !== null).length;
    } catch {
      return { error: 'bad-selector' };
    }
  }
  const wanted = squash(text).toLowerCase();
  if (wanted) found.text = rootsOf(doc).some((root) => squash(textOf(root)).toLowerCase().includes(wanted));
  return found;
}

/**
 * The innermost element that holds a text and is shown: the place to bring
 * into the window for it. Null when the page does not hold the text.
 */
export function findByText(doc: Document, eyes: Eyes, text: string): Element | null {
  const wanted = squash(text).toLowerCase();
  if (!wanted) return null;
  const holds = (el: Element) => !UNREAD.test(el.localName) && !ours(el) && squash(el.textContent).toLowerCase().includes(wanted);
  /** The smallest element in `el` that still holds all of the text and is shown. A wrapper that takes no room of its own is looked through. */
  const innermost = (el: Element, depth: number): Element | null => {
    if (depth < 400) {
      for (const child of Array.from(el.children)) {
        const found = holds(child) ? innermost(child, depth + 1) : null;
        if (found) return found;
      }
    }
    return eyes.box(el) ? el : null;
  };
  for (const root of rootsOf(doc)) {
    for (const top of Array.from(root.children)) {
      const found = holds(top) ? innermost(top, 0) : null;
      if (found) return found;
    }
  }
  return null;
}
