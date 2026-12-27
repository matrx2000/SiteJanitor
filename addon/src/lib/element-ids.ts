import { clickableElements, describeElement, type Eyes, type FieldKind, fieldKind, nearest, type Viewport } from './pointer';

/**
 * Short names for what can be clicked on a page ("e7"), for a model that
 * works without pictures: it is given the list, and says which one it means.
 *
 * A name stands for one element of the page, not for a place or a selector.
 * It holds for as long as that element is on the page and still says the
 * same; an element that was listed twice keeps its name. Once the page has
 * changed under a name, the name is stale: it is turned down, and never
 * tried on whatever sits there now.
 */

/** One thing that can be clicked, as a model is told it. */
export interface Listed {
  id: string;
  /** What it is: `<a.more> "Read on"`. */
  what: string;
  /** Its middle, in the window's own (CSS) pixels. */
  x: number;
  y: number;
  /** Where it leads, when it is a link. */
  link?: string;
  field?: FieldKind;
  /** What a field holds, or the option a list shows. Never a password. */
  value?: string;
  /** A tick box or a choice of one: whether it is ticked. */
  ticked?: boolean;
}

export interface ElementList {
  view: Viewport;
  elements: Listed[];
  /** How many more can be clicked in the window than are listed. */
  more: number;
}

/** Why a name no longer holds. */
export type Stale =
  /** No such name was given out on this page (it is from a page that was open before, or made up). */
  | 'unknown'
  /** The element has left the page. */
  | 'gone'
  /** The element is still there, but says something else now. */
  | 'changed';

export interface ElementBook {
  /** What can be clicked in the window right now, each with its name. */
  list(limit: number): ElementList;
  find(id: unknown): Element | { stale: Stale };
  /** The name of one element, given out now if it had none: for something found another way than by listing. */
  name(el: Element): string;
}

/** More names than this are not remembered: the oldest are forgotten first. */
const MAX_NAMES = 3000;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A name as a model may write it: "e7", "E7", "7", 7. */
export function readId(given: unknown): string | null {
  const found = /^\s*e?(\d{1,9})\s*$/i.exec(typeof given === 'number' ? String(given) : typeof given === 'string' ? given : '');
  return found ? `e${Number(found[1])}` : null;
}

function describe(el: Element, id: string, x: number, y: number): Listed {
  const kind = fieldKind(el);
  const link = nearest(el, 'a[href]') as HTMLAnchorElement | null;
  const input = el as HTMLInputElement;
  const value =
    kind === 'text' ? input.value : kind === 'choice' ? ((el as HTMLSelectElement).selectedOptions?.[0]?.textContent ?? '').replace(/\s+/g, ' ').trim() : kind === 'rich' ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
  return {
    id,
    what: describeElement(el),
    x,
    y,
    ...(link && !/^\s*javascript:/i.test(link.getAttribute('href') ?? '') ? { link: clip(link.href, 300) } : {}),
    ...(kind ? { field: kind } : {}),
    ...(value ? { value: clip(value, 80) } : {}),
    ...(kind === 'tick' ? { ticked: input.checked === true } : {}),
  };
}

export function elementBook(doc: Document, eyes: Eyes): ElementBook {
  const names = new WeakMap<Element, string>();
  const known = new Map<string, { el: WeakRef<Element>; what: string }>();
  let last = 0;

  const nameOf = (el: Element): string => {
    let id = names.get(el);
    if (!id) {
      id = `e${++last}`;
      names.set(el, id);
    }
    // What it says now is what it is known by: asked for again, a changed element is known anew.
    known.delete(id);
    known.set(id, { el: new WeakRef(el), what: describeElement(el) });
    return id;
  };

  return {
    list(limit) {
      const found = clickableElements(doc, eyes);
      const elements = found.slice(0, limit).map(({ el, x, y }) => describe(el, nameOf(el), x, y));
      for (const id of known.keys()) {
        if (known.size <= MAX_NAMES) break;
        known.delete(id);
      }
      return { view: eyes.view(), elements, more: Math.max(0, found.length - limit) };
    },
    find(given) {
      const id = readId(given);
      const entry = id ? known.get(id) : undefined;
      if (!entry) return { stale: 'unknown' };
      const el = entry.el.deref();
      if (!el?.isConnected) return { stale: 'gone' };
      if (describeElement(el) !== entry.what) return { stale: 'changed' };
      return el;
    },
    name: nameOf,
  };
}
