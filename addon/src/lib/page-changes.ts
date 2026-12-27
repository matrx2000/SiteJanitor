import { OWN_UI } from './clean';
import { describeElement, type Eyes } from './pointer';

/**
 * What the page did after the assistant acted on it, in more than a yes or
 * no: what left the page, what is new on it, what changed, and what became
 * of the thing that was clicked. So that a model can tell "the banner is
 * gone" from "something moved" without looking again.
 *
 * Everything said here was seen happen. Nothing is guessed: a part of the
 * page that was hidden by its styles is only reported when it is what was
 * clicked, or something that held it, because only of those is it known that
 * they were shown before.
 */

export interface PageChanges {
  /** What became of the element that was acted on: it left the page, or is no longer shown. Left out when it is still there. */
  target?: 'gone' | 'hidden';
  /** The largest part of the page around that element that went with it: the banner, the dialog, the menu. */
  part?: string;
  /** What left the page. */
  removed: string[];
  /** What is new on the page, and shown. */
  added: string[];
  /** What is still there and changed, with what changed about it: `<button.menu> "Menu" (aria-expanded)`, `<span.count> "3 items" (text)` for words that are different now. */
  changed: string[];
  /** How many more left, came or changed than are listed. */
  more: number;
}

export interface ChangeWatch {
  /** Something on the page changed that was the page's own doing. */
  changed(): boolean;
  /** What changed, in detail. */
  report(): PageChanges;
  stop(): void;
}

/** No more of each kind than this are named: the rest are counted. */
const MAX_NAMED = 4;
/** No more than this are kept while watching. */
const MAX_KEPT = 300;
/** What is no part of the page a reader sees. */
const UNSEEN = /^(script|style|link|meta|noscript|template|title|base|head)$/;
/** The attributes that say how an element stands: whether it is open, chosen, switched off, where it leads. */
const TELLING = /^(class|style|hidden|open|disabled|checked|selected|value|href|src|aria-.+)$/;

const isOwn = (node: Node) => node.nodeType === 1 && (node as Element).closest(`[${OWN_UI}]`) !== null;
const isElement = (node: Node): node is Element => node.nodeType === 1;

/** What holds a node on the page as it is shown: across the edge of a component, and of a frame. */
function holderOf(node: Node): Node | null {
  const parent = node.parentNode;
  if (parent) return parent.nodeType === 11 ? ((parent as ShadowRoot).host ?? parent) : parent;
  if (node.nodeType !== 9) return null;
  try {
    return (node as Document).defaultView?.frameElement ?? null;
  } catch {
    return null;
  }
}

/**
 * Watch the page from now on. `target`: the element that is about to be
 * acted on, when there is one. Changes SiteJanitor makes itself (its cursor,
 * its outlines) do not count.
 */
export function watchChanges(doc: Document, eyes: Eyes, target: Element | null = null): ChangeWatch {
  let any = false;
  const removed = new Set<Element>();
  const added = new Set<Element>();
  const attrs = new Map<Element, Set<string>>();

  /** What held the target when the watch began, from the outside in. It was all shown then: the target was. */
  const around: Element[] = [];
  if (target) {
    for (let node = holderOf(target), depth = 0; node && depth < 200; node = holderOf(node), depth++) {
      if (isElement(node) && node.localName !== 'body' && node.localName !== 'html') around.unshift(node);
    }
  }

  /** The words of this element are different now. Inside a component, the component is what a reader knows. */
  const says = (holder: Node | null) => {
    const el = holder?.nodeType === 11 ? (holder as ShadowRoot).host : holder;
    if (!el || !isElement(el) || UNSEEN.test(el.localName)) return;
    if (attrs.has(el) || attrs.size < MAX_KEPT) attrs.set(el, (attrs.get(el) ?? new Set()).add('text'));
  };

  const take = (records: MutationRecord[]) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        const name = record.attributeName ?? '';
        if (name.startsWith('data-sj-') || isOwn(record.target)) continue;
        any = true;
        if (TELLING.test(name) && isElement(record.target) && (attrs.has(record.target) || attrs.size < MAX_KEPT)) {
          attrs.set(record.target, (attrs.get(record.target) ?? new Set()).add(name));
        }
      } else if (record.type === 'childList') {
        if (isOwn(record.target)) continue;
        const came = Array.from(record.addedNodes).filter((node) => !isOwn(node));
        const left = Array.from(record.removedNodes).filter((node) => !isOwn(node));
        if (!came.length && !left.length) continue;
        any = true;
        // Only words came or went: what holds them says something else now.
        if (![...came, ...left].some(isElement)) says(record.target);
        for (const node of came) if (isElement(node) && !UNSEEN.test(node.localName) && added.size < MAX_KEPT) added.add(node);
        for (const node of left) if (isElement(node) && !UNSEEN.test(node.localName) && removed.size < MAX_KEPT) removed.add(node);
      } else if (!(record.target.parentElement && isOwn(record.target.parentElement))) {
        any = true;
        says(record.target.parentNode);
      }
    }
  };

  const Observer = doc.defaultView?.MutationObserver ?? MutationObserver;
  const observer = new Observer(take);
  const options = { subtree: true, childList: true, attributes: true, characterData: true };
  observer.observe(doc.documentElement, options);
  // What the target sits in, when that is not the page itself: the inside of a component, a page in a frame.
  for (let node: Node | null = target, depth = 0; node && depth < 50; depth++) {
    const root = node.getRootNode();
    if (root === doc || (root.nodeType !== 11 && root.nodeType !== 9)) break;
    try {
      observer.observe(root.nodeType === 9 ? (root as Document).documentElement : root, options);
    } catch {
      // Not to be watched: what happens in there goes unseen.
    }
    node = root.nodeType === 11 ? (root as ShadowRoot).host : holderOf(root);
  }

  const within = (set: Iterable<Element>, el: Element) => {
    for (const one of set) if (one !== el && one.contains(el)) return true;
    return false;
  };

  return {
    changed() {
      take(observer.takeRecords());
      return any;
    },
    report() {
      take(observer.takeRecords());
      const found: PageChanges = { removed: [], added: [], changed: [], more: 0 };
      const named = new Set<Element>();
      const name = (list: string[], el: Element, extra = '') => {
        if (list.length >= MAX_NAMED) return void found.more++;
        named.add(el);
        list.push(describeElement(el) + extra);
      };

      const gone = (el: Element) => !el.isConnected;
      const unseen = (el: Element) => gone(el) || eyes.box(el) === null;
      if (target && unseen(target)) {
        found.target = gone(target) ? 'gone' : 'hidden';
        const part = around.find(unseen);
        if (part) {
          named.add(part);
          found.part = describeElement(part);
        }
        named.add(target);
      }

      // What left and came back (moved, or drawn anew) has not left.
      const left = [...removed].filter((el) => gone(el) && !within(removed, el));
      for (const el of left) {
        // The target, and what went with it, are told of already.
        if (named.has(el) || [...named].some((one) => el.contains(one))) continue;
        name(found.removed, el);
      }
      const came = [...added].filter((el) => !gone(el) && !within(added, el) && eyes.box(el) !== null);
      for (const el of came) name(found.added, el);
      for (const [el, names] of attrs) {
        if (unseen(el) || added.has(el) || within(added, el)) continue;
        // What was acted on changes its looks by being acted on (pressed, in focus): only new words on it tell something.
        const told = el === target ? [...names].filter((one) => one === 'text') : [...names];
        if (told.length) name(found.changed, el, ` (${told.sort().join(', ')})`);
      }
      return found;
    },
    stop() {
      observer.disconnect();
    },
  };
}

const listed = (items: string[]) => items.join('; ');

/**
 * The changes in words, for a model. Empty when nothing can be named.
 * `what`: how the element that was acted on is called ("It" when left out).
 */
export function changesText(did: PageChanges | undefined, what = 'It'): string {
  if (!did) return '';
  const lines: string[] = [];
  if (did.target) {
    const how = did.target === 'gone' ? 'is no longer on the page' : 'is no longer shown';
    lines.push(did.part ? `${what} ${how}, and neither is what it was part of: ${did.part}.` : `${what} ${how}.`);
  }
  if (did.removed.length) lines.push(`Left the page: ${listed(did.removed)}.`);
  if (did.added.length) lines.push(`New on the page: ${listed(did.added)}.`);
  if (did.changed.length) lines.push(`Changed: ${listed(did.changed)}.`);
  if (did.more && lines.length) lines.push(`And ${did.more} more of the kind.`);
  return lines.join(' ');
}

/** Whether there is anything in it to tell. */
export const namesChanges = (did: PageChanges | undefined): did is PageChanges =>
  !!did && (did.target !== undefined || did.removed.length > 0 || did.added.length > 0 || did.changed.length > 0);
