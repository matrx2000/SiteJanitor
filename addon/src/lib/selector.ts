import type { Candidate, Ladder } from './types';

/** Classes that describe a momentary state, not what kind of thing it is. */
const STATE_CLASS =
  /^(is|has|js)-|(^|[-_])(active|selected|current|hover|focus|open|opened|closed|visible|hidden|first|last|odd|even|disabled|expanded|collapsed)($|[-_])/i;

const MAX_CHAIN = 5;

/** The rung of the ladder currently in use. */
export function chosen(ladder: Ladder): Candidate {
  return ladder.candidates[ladder.index] ?? { selector: ':not(*)', count: 0 };
}

export function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
  return value.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
}

/** The element's tag, and with `withClasses` its lasting classes too: "li.product". */
export function describe(el: Element, withClasses: boolean): string {
  const tag = cssEscape(el.localName);
  if (!withClasses) return tag;
  const classes = stableClasses(el).slice(0, 3);
  return tag + classes.map((c) => `.${cssEscape(c)}`).join('');
}

const stableClasses = (el: Element) => Array.from(el.classList).filter((c) => !STATE_CLASS.test(c));

/**
 * A selector that finds exactly this element, written to keep working on
 * the next page too: it prefers what the element *is* (rel="next", an id, a
 * label, a class) over where it happens to sit.
 */
export function uniqueSelector(el: Element): string {
  const doc = el.ownerDocument;
  const only = (selector: string) => {
    try {
      const found = doc.querySelectorAll(selector);
      return found.length === 1 && found[0] === el;
    } catch {
      return false;
    }
  };
  const tag = cssEscape(el.localName);
  const quote = (value: string) => `"${value.replace(/["\\]/g, (c) => `\\${c}`)}"`;

  const tries: string[] = [];
  if (/\bnext\b/i.test(el.getAttribute('rel') ?? '')) tries.push(`${tag}[rel~="next"]`);
  if (el.id) tries.push(`#${cssEscape(el.id)}`);
  for (const name of ['aria-label', 'title', 'data-testid', 'name']) {
    const value = el.getAttribute(name);
    if (value) tries.push(`${tag}[${name}=${quote(value)}]`);
  }
  const classes = stableClasses(el).map((c) => `.${cssEscape(c)}`);
  classes.forEach((c) => tries.push(tag + c));
  if (classes.length > 1) tries.push(tag + classes.join(''));
  const found = tries.find(only);
  if (found) return found;

  // Last resort: its position, anchored on the nearest ancestor with an id.
  const path: string[] = [];
  for (let node: Element | null = el; node && node !== doc.documentElement; node = node.parentElement) {
    if (node !== el && node.id && doc.querySelectorAll(`#${cssEscape(node.id)}`).length === 1) {
      path.unshift(`#${cssEscape(node.id)}`);
      break;
    }
    const name = cssEscape(node.localName);
    const twins = Array.from(node.parentElement?.children ?? []).filter((c) => c.localName === node!.localName);
    path.unshift(twins.length > 1 ? `${name}:nth-of-type(${twins.indexOf(node) + 1})` : name);
  }
  return path.join(' > ');
}

/**
 * "Find things like this one."
 *
 * Builds selectors from the clicked element and up to four ancestors
 * (`a.title`, `h3 > a.title`, `li.result > h3 > a.title`, …), with and without
 * class names, and counts what each one matches. The result is a ladder from
 * the narrowest group to the widest, so the UI can offer "Fewer" / "More".
 *
 * The starting rung is the group size that the most selectors agree on: in a
 * list of 20 results, nearly every way of describing one result finds 20.
 */
export function similarSelectors(target: Element): Ladder {
  const doc = target.ownerDocument;
  const chain: Element[] = [];
  for (
    let el: Element | null = target;
    el && el !== doc.documentElement && el !== doc.body && chain.length < MAX_CHAIN;
    el = el.parentElement
  ) {
    chain.push(el);
  }
  if (!chain.length) return { candidates: [{ selector: cssEscape(target.localName), count: 1 }], index: 0 };

  // [classes on the target?, classes on its ancestors?]
  const variants: [boolean, boolean][] = [
    [true, true],
    [false, true],
    [false, false],
  ];

  const selectors = new Set<string>();
  for (const [onTarget, onAncestors] of variants) {
    for (let depth = 0; depth < chain.length; depth++) {
      selectors.add(
        chain
          .slice(0, depth + 1)
          .reverse()
          .map((el) => describe(el, el === target ? onTarget : onAncestors))
          .join(' > '),
      );
    }
  }

  const votes = new Map<number, number>();
  const shortest = new Map<number, string>();
  for (const selector of selectors) {
    let count: number;
    try {
      count = doc.querySelectorAll(selector).length;
    } catch {
      continue;
    }
    if (count < 1) continue;
    votes.set(count, (votes.get(count) ?? 0) + 1);
    const best = shortest.get(count);
    if (best === undefined || selector.length < best.length) shortest.set(count, selector);
  }

  const candidates: Candidate[] = [...shortest]
    .map(([count, selector]) => ({ selector, count }))
    .sort((a, b) => a.count - b.count);
  if (!candidates.length) return { candidates: [{ selector: describe(target, false), count: 1 }], index: 0 };

  // Most-agreed-on group of more than one; ties go to the smaller group.
  let index = 0;
  let bestVotes = 0;
  candidates.forEach((c, i) => {
    const v = votes.get(c.count) ?? 0;
    if (c.count > 1 && v > bestVotes) {
      bestVotes = v;
      index = i;
    }
  });
  return { candidates, index };
}

const quoted = (value: string) => `"${value.replace(/["\\]/g, (c) => `\\${c}`)}"`;

/**
 * A selector that finds `target` from inside `item`, for a named field:
 * `item.querySelector(result) === target`. It describes what the element is
 * (a class, a marker attribute, its tag) so that it finds the same kind of
 * value in the other items too. Empty when the target is the item itself.
 */
export function relativeSelector(item: Element, target: Element): string {
  if (item === target || !item.contains(target)) return '';
  const first = (selector: string) => {
    try {
      return item.querySelector(selector) === target;
    } catch {
      return false;
    }
  };

  const tag = cssEscape(target.localName);
  const tries: string[] = [];
  for (const name of ['itemprop', 'data-testid', 'data-field', 'name']) {
    const value = target.getAttribute(name);
    if (value) tries.push(`[${name}=${quoted(value)}]`);
  }
  const classes = stableClasses(target).map((c) => `.${cssEscape(c)}`);
  tries.push(...classes);
  if (classes.length > 1) tries.push(tag + classes.join(''));
  tries.push(tag);

  const direct = tries.find(first);
  if (direct) return direct;

  const parent = target.parentElement;
  if (parent && parent !== item) {
    const under = tries.map((t) => `${describe(parent, true)} > ${t}`).find(first);
    if (under) return under;
  }

  // Last resort: its position inside the item.
  const path: string[] = [];
  for (let node: Element | null = target; node && node !== item; node = node.parentElement) {
    const name = cssEscape(node.localName);
    const twins = Array.from(node.parentElement?.children ?? []).filter((c) => c.localName === node!.localName);
    path.unshift(twins.length > 1 ? `${name}:nth-of-type(${twins.indexOf(node) + 1})` : name);
  }
  return `:scope > ${path.join(' > ')}`;
}

/** What a field may be called: the server accepts nothing else. */
export const FIELD_NAME = /^[a-z][a-z0-9_]{0,29}$/;
/** Every row already has these, so a field cannot be called the same. */
export const RESERVED_FIELD_NAMES = ['text', 'url', 'image', 'file', 'key', 'id'];
export const MAX_FIELDS = 20;

/** "product-price" -> "product_price": a name the server accepts for a field. */
export function fieldName(text: string): string {
  const name = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+|_+$/g, '')
    .slice(0, 30)
    .replace(/_+$/, '');
  return RESERVED_FIELD_NAMES.includes(name) ? `${name}_value` : name;
}

/** A first guess at a name for the field behind `target`. */
export function suggestFieldName(target: Element): string {
  const hints = [
    target.getAttribute('itemprop'),
    target.getAttribute('data-testid'),
    stableClasses(target)[0],
    target.getAttribute('name'),
    target.localName === 'time' ? 'date' : null,
    target.localName === 'img' ? 'picture' : null,
  ];
  for (const hint of hints) {
    const name = hint ? fieldName(hint) : '';
    if (name) return name;
  }
  return '';
}
