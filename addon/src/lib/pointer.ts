import { OWN_UI } from './clean';
import { describe as tagOf } from './selector';
import type { Note } from './smooth-scroll';

/**
 * The assistant's mouse and keyboard, as far as a script in the page can be
 * one: finding what is at a point, moving over it, clicking, typing, pressing
 * a key, scrolling.
 *
 * What reaches the page are events made here, not the browser's own. Links,
 * buttons, tick boxes and forms react to them as to a real click. Not
 * everything does: a menu that opens only while the real mouse is over it
 * (CSS :hover), a drop-down list, a file chooser, and pages that insist on
 * events the browser made itself.
 *
 * Everything here runs inside the page (entrypoints/content.ts). Where an
 * element sits is asked through `Eyes`, so that the logic can be tested
 * without a browser that lays pages out.
 *
 * Scrolling is done at once here, and measured at once. Whoever wants the
 * user to see it happen hands in a `Note` (lib/smooth-scroll.ts): it is told
 * what is about to move, and goes through the move again, gently.
 */

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const ours = (el: Element) => el.closest(`[${OWN_UI}]`) !== null;

// ── Components and frames ──────────────────────────────────────────────────
// A page is more than its document: a component may keep its inside to itself
// (shadow DOM: many cookie banners do), and a frame shows another page. What
// is in there is on the screen like everything else, and is found here.

/** The inside of a component that keeps it to itself, as far as the browser lets an add-on in. */
export function shadowOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  try {
    // A closed one: an add-on's page script is let in, each browser in its own way.
    const firefox = (el as { openOrClosedShadowRoot?: ShadowRoot | null }).openOrClosedShadowRoot;
    if (firefox) return firefox;
    const chrome = (globalThis as { chrome?: { dom?: { openOrClosedShadowRoot?(el: Element): ShadowRoot | null } } }).chrome;
    return chrome?.dom?.openOrClosedShadowRoot?.(el) ?? null;
  } catch {
    return null;
  }
}

/** The page shown inside a frame, when it is of the same site: the browser keeps the pages of other sites to themselves. */
export function frameDocument(el: Element): Document | null {
  if (el.localName !== 'iframe' && el.localName !== 'frame') return null;
  try {
    const inner = (el as HTMLIFrameElement).contentDocument;
    return inner?.documentElement ? inner : null;
  } catch {
    return null;
  }
}

/** The frame a page is shown in; null for the page of the tab itself. */
function frameOf(doc: Document): Element | null {
  try {
    return doc.defaultView?.frameElement ?? null;
  } catch {
    return null;
  }
}

/** How far the page an element belongs to begins from the corner of the tab's window: nothing, unless it is in a frame. */
function frameOffset(el: Element): Point {
  let x = 0;
  let y = 0;
  for (let frame = frameOf(el.ownerDocument), depth = 0; frame && depth < 10; frame = frameOf(frame.ownerDocument), depth++) {
    const r = frame.getBoundingClientRect();
    x += r.left + frame.clientLeft;
    y += r.top + frame.clientTop;
  }
  return { x, y };
}

/** More parts than this are not looked into, and more elements than this are not gone through to find them. */
const MAX_ROOTS = 200;
const MAX_WALKED = 30_000;

/** Every part of the page that can be asked for elements: the page itself, the insides of its components, the pages in its frames. */
export function rootsOf(doc: Document): (Document | ShadowRoot)[] {
  const roots: (Document | ShadowRoot)[] = [doc];
  let walked = 0;
  for (let at = 0; at < roots.length; at++) {
    const all = roots[at]!.querySelectorAll('*');
    for (let i = 0; i < all.length; i++) {
      if (++walked > MAX_WALKED || roots.length >= MAX_ROOTS) return roots;
      const el = all[i]!;
      const inner = shadowOf(el) ?? frameDocument(el);
      if (inner) roots.push(inner);
    }
  }
  return roots;
}

/** What a selector matches anywhere on the page, inside components and frames too. Throws when it is no selector. */
export function everywhere(doc: Document, selector: string): Element[] {
  return rootsOf(doc).flatMap((root) => Array.from(root.querySelectorAll(selector)));
}

/** What holds a node on the page as it is shown: across the edge of a component, and of a frame. */
function holderOf(node: Node): Node | null {
  const parent = node.parentNode;
  if (parent) return parent.nodeType === 11 ? ((parent as ShadowRoot).host ?? parent) : parent;
  return node.nodeType === 9 ? frameOf(node as Document) : null;
}

/** Whether `outer` holds `inner` on the page as it is shown. */
function holds(outer: Node, inner: Node): boolean {
  for (let node: Node | null = inner, depth = 0; node && depth < 5000; node = holderOf(node), depth++) {
    if (node === outer) return true;
  }
  return false;
}

/** The nearest element that matches, itself or around it, looking out of a component as well. */
export function nearest(el: Element, selector: string): Element | null {
  for (let from: Element | null = el, depth = 0; from && depth < 20; depth++) {
    const found = from.closest(selector);
    if (found) return found;
    const root = from.getRootNode();
    from = root.nodeType === 11 ? ((root as ShadowRoot).host ?? null) : null;
  }
  return null;
}

/** What has the focus, looked for inside components and frames too. Null: nothing has. */
export function focusOf(doc: Document): Element | null {
  let el: Element | null = doc.activeElement;
  for (let depth = 0; el && depth < 20; depth++) {
    const inner: Element | null = shadowOf(el)?.activeElement ?? frameDocument(el)?.activeElement ?? null;
    if (!inner) break;
    el = inner;
  }
  return el && el.localName !== 'body' && el.localName !== 'html' ? el : null;
}

/** Everything that may move when an element is brought into the window: what holds it, and the windows it is in. */
function noteWay(el: Element, note: Note | undefined): void {
  if (!note) return;
  for (let node: Node | null = holderOf(el), depth = 0; node && depth < 5000; node = holderOf(node), depth++) {
    if (node.nodeType === 1) note(node as Element);
    else if (node.nodeType === 9 && (node as Document).defaultView) note((node as Document).defaultView!);
  }
}

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The window onto the page: its size, how far the page is scrolled, and how large the page is. In CSS pixels. */
export interface Viewport {
  width: number;
  height: number;
  scrollX: number;
  scrollY: number;
  pageWidth: number;
  pageHeight: number;
}

/** Where things are on the screen. */
export interface Eyes {
  /** Where an element is in the window; null when it is not shown at all. */
  box(el: Element): Box | null;
  /** The topmost element at a point of the window. */
  at(x: number, y: number): Element | null;
  view(): Viewport;
}

/** The real thing: the browser's own layout. */
export function eyesOf(doc: Document): Eyes {
  const win = doc.defaultView!;
  return {
    box(el) {
      if (el.getClientRects().length === 0) return null;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) return null;
      if ((el.ownerDocument.defaultView ?? win).getComputedStyle(el).visibility === 'hidden') return null;
      // An element of a page in a frame is where the frame is, plus where it is in there.
      const off = el.ownerDocument === doc ? { x: 0, y: 0 } : frameOffset(el);
      return { left: r.left + off.x, top: r.top + off.y, width: r.width, height: r.height };
    },
    at(x, y) {
      let el = doc.elementFromPoint(x, y);
      // Into components that keep their inside to themselves, and into frames of the same site, as far as they let us.
      for (let depth = 0, dx = 0, dy = 0; el && depth < 20; depth++) {
        const shadow = shadowOf(el);
        const page = shadow ? null : frameDocument(el);
        if (page) {
          const r = el.getBoundingClientRect();
          dx += r.left + el.clientLeft;
          dy += r.top + el.clientTop;
        }
        const inner: Element | null = (shadow ?? page)?.elementFromPoint(x - dx, y - dy) ?? null;
        // A component answers with itself, or with what is around it, where nothing of its own is.
        if (!inner || inner === el || (shadow && inner.getRootNode() !== shadow)) break;
        el = inner;
      }
      return el;
    },
    view() {
      const root = doc.scrollingElement ?? doc.documentElement;
      return {
        width: win.innerWidth,
        height: win.innerHeight,
        scrollX: Math.round(win.scrollX),
        scrollY: Math.round(win.scrollY),
        pageWidth: root.scrollWidth,
        pageHeight: root.scrollHeight,
      };
    },
  };
}

// ── Saying what an element is ──────────────────────────────────────────────

/** What a click is meant for: a link, a button, a field, or something made to act like one. */
const ACTOR =
  'a[href], button, input, select, textarea, summary, label, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="switch"], [onclick], [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
/** The same, as a list of what can be clicked: without labels, which stand for their field. */
const CLICKABLE = ACTOR.replace(' label,', '').replace('input,', 'input:not([type="hidden"]),');
const FOCUSABLE = 'input, textarea, select, button, a[href], summary, [tabindex], [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';

/** Kinds of <input> that are not typed into. */
const NOT_TYPED = new Set(['checkbox', 'radio', 'file', 'submit', 'button', 'image', 'reset', 'hidden']);

/** What a field takes. `tick`: a tick box or a choice of one; `choice`: a drop-down list; `rich`: text edited in the page itself. */
export type FieldKind = 'text' | 'password' | 'tick' | 'choice' | 'file' | 'rich';

export function fieldKind(el: Element): FieldKind | undefined {
  const tag = el.localName;
  if (tag === 'textarea') return 'text';
  if (tag === 'select') return 'choice';
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    if (type === 'password') return 'password';
    if (type === 'checkbox' || type === 'radio') return 'tick';
    if (type === 'file') return 'file';
    return NOT_TYPED.has(type) ? undefined : 'text';
  }
  return el.matches('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') ? 'rich' : undefined;
}

/** What a person would call it: its label, never what was typed into it. */
function labelOf(el: Element): string {
  const named = el.getAttribute('aria-label');
  const tag = el.localName;
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const input = el as HTMLInputElement;
    const isButton = tag === 'input' && /^(submit|button|reset)$/i.test(input.type);
    return squash(named || (isButton ? input.value : '') || input.labels?.[0]?.textContent || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name'));
  }
  if (tag === 'img') return squash(named || el.getAttribute('alt') || el.getAttribute('title'));
  return squash(named || el.textContent || el.getAttribute('title') || el.querySelector('img[alt]')?.getAttribute('alt'));
}

/** An element in a few words: `<a.name> "Trail Tent"`, `<input type="search" name="q"> "Search"`. */
export function describeElement(el: Element): string {
  let open = tagOf(el, true);
  if (el.localName === 'input') {
    const type = el.getAttribute('type');
    const name = el.getAttribute('name');
    open += `${type ? ` type="${type}"` : ''}${name ? ` name="${clip(name, 30)}"` : ''}`;
  }
  const role = el.getAttribute('role');
  if (role && el.localName !== 'input') open += ` role="${clip(role, 20)}"`;
  const label = clip(labelOf(el), 60);
  return `<${open}>${label ? ` ${JSON.stringify(label)}` : ''}`;
}

// ── Aiming ─────────────────────────────────────────────────────────────────

/**
 * Where to point: at what a selector matches (the first that is shown, or the
 * one numbered `number`, counted from 1), or at a point of the window.
 * `seen`: the window as it was when the point was chosen: when the page has
 * moved since, the point means something else, and is turned down.
 */
export type Target = { selector: string; number?: number } | { x: number; y: number; seen?: Viewport };

export type AimProblem =
  | 'bad-selector'
  /** The selector matches nothing (or fewer than `number`). */
  | 'none'
  /** It matches, but nothing that is shown. */
  | 'hidden'
  /** The point is not in the window. */
  | 'outside'
  /** The page has moved since the point was chosen. */
  | 'moved'
  /** There is nothing at the point. */
  | 'nothing';

/** What is being pointed at, for the side panel and the model. */
export interface AimReport {
  /** Where the cursor is, in the window. */
  x: number;
  y: number;
  /** The link, button or field there, or else the element itself. */
  what: string;
  /** Where it leads, when it is a link. */
  link?: string;
  field?: FieldKind;
  /** How many elements the selector matches. */
  count?: number;
  /** Something else lies over it there: what. */
  covered?: string;
  /** It is no link, button or field, as far as its HTML tells. */
  plain?: boolean;
  /** The page was scrolled to bring it into the window. */
  scrolled?: boolean;
  /** It is a page of another site shown inside this one (or a plug-in): what is in it cannot be reached. */
  frame?: boolean;
  /** It is switched off (disabled). */
  disabled?: boolean;
}

export interface Aim {
  /** The innermost element at the point: the events go to it, as with a real mouse. */
  target: Element;
  /** The link, button or field it belongs to, or itself. */
  actor: Element;
  /** The element that was meant: what the selector named, or else the same as `actor`. */
  meant: Element;
  point: Point;
  report: AimReport;
}

const within = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const far = (a: number, b: number) => Math.abs(a - b) > 2;

/** True when the page was scrolled, or the window resized, between two looks at it. */
export const viewMoved = (before: Viewport, now: Viewport) =>
  far(before.scrollX, now.scrollX) || far(before.scrollY, now.scrollY) || far(before.width, now.width) || far(before.height, now.height);

function reportOf(target: Element, point: Point): Pick<Aim, 'actor' | 'report'> {
  const actor = nearest(target, ACTOR) ?? target;
  // A label stands for its field.
  const control = actor.localName === 'label' ? (actor as HTMLLabelElement).control : null;
  const named = control ?? actor;
  const link = nearest(actor, 'a[href]') as HTMLAnchorElement | null;
  const kind = fieldKind(named);
  const tag = target.localName;
  return {
    actor,
    report: {
      x: Math.round(point.x),
      y: Math.round(point.y),
      what: describeElement(named),
      ...(link && !/^\s*javascript:/i.test(link.getAttribute('href') ?? '') ? { link: link.href } : {}),
      ...(kind ? { field: kind } : {}),
      ...(nearest(target, ACTOR) ? {} : { plain: true }),
      // A page of another site, or a plug-in: closed to us. A frame of the same site is not, what is in it is listed.
      ...(((tag === 'iframe' || tag === 'frame') && !frameDocument(target)) || tag === 'object' || tag === 'embed' ? { frame: true } : {}),
      ...((named as HTMLButtonElement).disabled === true || named.getAttribute('aria-disabled') === 'true' ? { disabled: true } : {}),
    },
  };
}

/**
 * Aim at one element of the page, bringing it into the window when it is not.
 * `count`: how many elements the selector that named it matches, when one did.
 * `note`: told what is about to be scrolled, by whoever shows the scrolling.
 */
export function aimElement(eyes: Eyes, el: Element, count = 1, note?: Note): Aim | { error: AimProblem; detail?: string } {
  let box = eyes.box(el);
  if (!box) return { error: 'hidden', detail: String(count) };

  let view = eyes.view();
  const centre = (b: Box): Point => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
  const shown = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < view.width && p.y < view.height;
  let scrolled = false;
  if (!shown(centre(box))) {
    noteWay(el, note);
    el.scrollIntoView?.({ block: 'center', inline: 'center', behavior: 'instant' });
    box = eyes.box(el) ?? box;
    view = eyes.view();
    scrolled = true;
  }
  const middle = centre(box);
  const point = { x: within(middle.x, 1, Math.max(1, view.width - 2)), y: within(middle.y, 1, Math.max(1, view.height - 2)) };
  const top = eyes.at(point.x, point.y);
  const inside = top !== null && holds(el, top);
  const target = inside ? top : el;
  const { actor, report } = reportOf(target, point);
  return {
    target,
    actor,
    meant: el,
    point,
    report: {
      ...report,
      ...(count > 1 ? { count } : {}),
      ...(top && !inside && !holds(top, el) && !ours(top) ? { covered: describeElement(top) } : {}),
      ...(scrolled ? { scrolled: true } : {}),
    },
  };
}

/** Find what a target means on the page as it is now, bringing it into the window when it is not. */
export function aim(doc: Document, eyes: Eyes, at: Target, note?: Note): Aim | { error: AimProblem; detail?: string } {
  if ('selector' in at) {
    let found: Element[];
    try {
      // Inside components and frames too: a selector is asked in each part of the page.
      found = everywhere(doc, at.selector).filter((el) => !ours(el));
    } catch {
      return { error: 'bad-selector' };
    }
    if (!found.length) return { error: 'none' };
    const el = at.number ? found[at.number - 1] : found.find((one) => eyes.box(one));
    if (!el) return at.number ? { error: 'none', detail: String(found.length) } : { error: 'hidden', detail: String(found.length) };
    return aimElement(eyes, el, found.length, note);
  }

  const view = eyes.view();
  if (at.seen && viewMoved(at.seen, view)) return { error: 'moved' };
  if (!(at.x >= 0 && at.y >= 0 && at.x < view.width && at.y < view.height)) return { error: 'outside', detail: `${view.width} × ${view.height}` };
  const top = eyes.at(at.x, at.y);
  if (!top || ours(top)) return { error: 'nothing' };
  const point = { x: at.x, y: at.y };
  const found = reportOf(top, point);
  return { target: top, meant: found.actor, point, ...found };
}

// ── What can be clicked ────────────────────────────────────────────────────

export interface Clickable {
  /** Its middle, in the window. */
  x: number;
  y: number;
  what: string;
}

/** Looking through more elements than this would hold the page up. */
const MAX_LOOKED_AT = 4000;

/**
 * The links, buttons and fields that are in the window right now and not
 * covered by something else, in reading order, each with its middle in the window.
 */
export function clickableElements(doc: Document, eyes: Eyes): { el: Element; x: number; y: number }[] {
  const view = eyes.view();
  const found: { el: Element; x: number; y: number }[] = [];
  // Also what is inside components that keep their inside to themselves, and inside frames of the same site.
  for (const el of everywhere(doc, CLICKABLE).slice(0, MAX_LOOKED_AT)) {
    if (ours(el) || (el as HTMLButtonElement).disabled === true) continue;
    const box = eyes.box(el);
    if (!box || (box.width < 3 && box.height < 3)) continue;
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    if (!(x >= 0 && y >= 0 && x < view.width && y < view.height)) continue;
    const top = eyes.at(x, y);
    if (top && !holds(el, top)) continue;
    found.push({ el, x: Math.round(x), y: Math.round(y) });
  }
  // Lines of the page from the top, each from the left.
  found.sort((a, b) => Math.round(a.y / 8) - Math.round(b.y / 8) || a.x - b.x);
  const kept: typeof found = [];
  for (const one of found) {
    // A button inside a link is one thing to click, not two.
    if (kept.some((before) => holds(before.el, one.el) || holds(one.el, before.el))) continue;
    kept.push(one);
  }
  return kept;
}

/**
 * The same as a list for a model: the exact places to click, which it cannot
 * always read off a picture.
 */
export function clickables(doc: Document, eyes: Eyes, limit: number): { list: Clickable[]; more: number } {
  const kept = clickableElements(doc, eyes);
  return {
    list: kept.slice(0, limit).map(({ el, x, y }) => ({ x, y, what: describeElement(el) })),
    more: Math.max(0, kept.length - limit),
  };
}

// ── The events of a mouse ──────────────────────────────────────────────────

function fire(target: Element, type: string, point: Point, extra: MouseEventInit = {}): boolean {
  const win = target.ownerDocument.defaultView;
  if (!win) return true;
  const isPointer = type.startsWith('pointer');
  const Kind = isPointer && typeof win.PointerEvent === 'function' ? win.PointerEvent : win.MouseEvent;
  // Coming over an element and leaving it are told to that element alone.
  const travels = !/(enter|leave)$/.test(type);
  // A page in a frame counts from its own corner.
  const off = frameOffset(target);
  const init = {
    bubbles: travels,
    cancelable: travels,
    composed: true,
    view: win,
    clientX: point.x - off.x,
    clientY: point.y - off.y,
    screenX: point.x + (win.screenX || 0),
    screenY: point.y + (win.screenY || 0),
    button: 0,
    buttons: 0,
    ...extra,
    ...(isPointer ? { pointerId: 1, pointerType: 'mouse', isPrimary: true } : {}),
  };
  return target.dispatchEvent(new Kind(type, init as MouseEventInit));
}

/** The cursor comes to rest over `target`, having been over `from`. */
export function hover(target: Element, from: Element | null, point: Point): void {
  if (from !== target) {
    if (from?.isConnected) {
      fire(from, 'pointerout', point);
      fire(from, 'mouseout', point);
      if (!from.contains(target)) {
        fire(from, 'pointerleave', point);
        fire(from, 'mouseleave', point);
      }
    }
    fire(target, 'pointerover', point);
    fire(target, 'pointerenter', point);
    fire(target, 'mouseover', point);
    fire(target, 'mouseenter', point);
  }
  fire(target, 'pointermove', point);
  fire(target, 'mousemove', point);
}

/** What a click did, as far as it shows at once. */
export interface Pressed {
  /** It is switched off: nothing was sent to it. */
  disabled?: boolean;
  /** A field to type into took the focus. */
  focused?: boolean;
  /** A tick box or a choice of one: whether it is ticked now. */
  ticked?: boolean;
  /** A drop-down list: it does not open for a click made by a script. */
  list?: boolean;
  /** A file chooser: it does not open for a click made by a script. */
  file?: boolean;
}

/** Press and let go of the mouse button on what was aimed at, twice for a double click. */
export function press(aimed: Aim, double = false): Pressed {
  const { target, point } = aimed;
  const doc = target.ownerDocument;
  const actor = aimed.actor.localName === 'label' ? ((aimed.actor as HTMLLabelElement).control ?? aimed.actor) : aimed.actor;
  if ((actor as HTMLButtonElement).disabled === true) return { disabled: true };

  const once = (detail: number) => {
    const down = fire(target, 'pointerdown', point, { buttons: 1, detail });
    const held = fire(target, 'mousedown', point, { buttons: 1, detail });
    // What a real press does unless the page says otherwise: the thing pressed takes the focus.
    if (down && held) {
      const focusable = nearest(target, FOCUSABLE) as HTMLElement | null;
      if (focusable) focusable.focus({ preventScroll: true });
      else (focusOf(doc) as HTMLElement | null)?.blur?.();
    }
    fire(target, 'pointerup', point, { detail });
    fire(target, 'mouseup', point, { detail });
    fire(target, 'click', point, { detail });
  };
  once(1);
  if (double) {
    once(2);
    fire(target, 'dblclick', point, { detail: 2 });
  }

  const kind = fieldKind(actor);
  return {
    ...((kind === 'text' || kind === 'rich') && focusOf(doc) === actor ? { focused: true } : {}),
    ...(kind === 'tick' ? { ticked: (actor as HTMLInputElement).checked } : {}),
    ...(kind === 'choice' ? { list: true } : {}),
    ...(kind === 'file' ? { file: true } : {}),
  };
}

// ── The keyboard ───────────────────────────────────────────────────────────

/** The field a click on `el` would put the text cursor in. */
function fieldOf(el: Element | null): Element | null {
  if (!el) return null;
  const direct = nearest(el, EDITABLE);
  if (direct) return direct;
  return (nearest(el, 'label') as HTMLLabelElement | null)?.control ?? null;
}

/** The keys held down with another one. */
interface Held {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

const NONE_HELD: Held = { ctrl: false, alt: false, shift: false, meta: false };

function key(target: Element, type: string, name: string, code: string, keyCode: number, held: Held = NONE_HELD): boolean {
  const win = target.ownerDocument.defaultView;
  if (!win) return true;
  const init = {
    key: name,
    code,
    keyCode,
    which: keyCode,
    ctrlKey: held.ctrl,
    altKey: held.alt,
    shiftKey: held.shift,
    metaKey: held.meta,
    bubbles: true,
    cancelable: true,
    composed: true,
    view: win,
  };
  return target.dispatchEvent(new win.KeyboardEvent(type, init as KeyboardEventInit));
}

function changed(target: Element, text: string | null): void {
  const win = target.ownerDocument.defaultView;
  if (!win) return;
  const Kind = typeof win.InputEvent === 'function' ? win.InputEvent : win.Event;
  target.dispatchEvent(new Kind('input', { bubbles: true, composed: true, inputType: 'insertText', data: text } as EventInit));
  target.dispatchEvent(new win.Event('change', { bubbles: true }));
}

export type TypeProblem =
  /** There is no field: nothing was aimed at, and nothing has the focus. */
  | 'no-field'
  /** Passwords are the user's to type. */
  | 'password'
  /** A tick box, a file chooser, a button: not typed into. */
  | 'not-typed'
  /** The field does not take input (read-only, or switched off). */
  | 'locked'
  /** A drop-down list has no such option. */
  | 'no-option';

export interface Typed {
  what: string;
  /** What the field holds now, shortened. */
  value: string;
  /** A drop-down list: the option that was chosen. */
  chose?: string;
}

/**
 * Put text into a field: the one `start` is or belongs to, or else the one
 * that has the focus. It replaces what the field holds, unless `append`.
 * For a drop-down list, `text` is the option to choose.
 */
export function typeInto(doc: Document, start: Element | null, text: string, append = false): Typed | { error: TypeProblem; detail?: string } {
  const field = fieldOf(start ?? focusOf(doc));
  if (!field || ours(field)) return { error: 'no-field', ...(start ? { detail: describeElement(start) } : {}) };
  const what = describeElement(field);
  const kind = fieldKind(field);
  if (kind === 'password') return { error: 'password', detail: what };
  if (!kind || kind === 'tick' || kind === 'file') return { error: 'not-typed', detail: what };
  const input = field as HTMLInputElement;
  if (input.disabled === true || input.readOnly === true) return { error: 'locked', detail: what };

  (field as HTMLElement).focus({ preventScroll: true });

  if (kind === 'choice') {
    const options = Array.from((field as HTMLSelectElement).options);
    const wanted = squash(text).toLowerCase();
    const same = (option: HTMLOptionElement) => squash(option.textContent).toLowerCase();
    const option =
      options.find((one) => same(one) === wanted || one.value.toLowerCase() === wanted) ??
      options.find((one) => wanted !== '' && same(one).startsWith(wanted)) ??
      options.find((one) => wanted !== '' && same(one).includes(wanted));
    if (!option) {
      return { error: 'no-option', detail: options.slice(0, 15).map((one) => JSON.stringify(clip(squash(one.textContent), 40))).join(', ') };
    }
    (field as HTMLSelectElement).value = option.value;
    option.selected = true;
    changed(field, null);
    return { what, value: clip(squash(option.textContent), 80), chose: squash(option.textContent) };
  }

  const last = text.slice(-1) || 'a';
  const code = /^[a-z]$/i.test(last) ? `Key${last.toUpperCase()}` : '';
  key(field, 'keydown', last, code, last.toUpperCase().charCodeAt(0));

  if (kind === 'rich') {
    // The page the field is on: its own, when it sits in a frame.
    const own = field.ownerDocument;
    const selection = own.getSelection?.();
    if (selection) {
      selection.selectAllChildren(field);
      if (append) selection.collapseToEnd();
    }
    let done = false;
    try {
      done = own.execCommand?.('insertText', false, text) === true;
    } catch {
      done = false;
    }
    if (!done) {
      field.textContent = (append ? (field.textContent ?? '') : '') + text;
      changed(field, text);
    }
    key(field, 'keyup', last, code, last.toUpperCase().charCodeAt(0));
    return { what, value: clip(squash(field.textContent), 80) };
  }

  // Set from here, the value is the browser's own: a page that keeps its own copy (React and the like) notices the difference.
  input.value = (append ? input.value : '') + text;
  changed(field, text);
  key(field, 'keyup', last, code, last.toUpperCase().charCodeAt(0));
  return { what, value: clip(input.value, 80) };
}

const KEYS: Record<string, { key: string; code: string; keyCode: number }> = {
  enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
  escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  space: { key: ' ', code: 'Space', keyCode: 32 },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  pageup: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  pagedown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  home: { key: 'Home', code: 'Home', keyCode: 36 },
  end: { key: 'End', code: 'End', keyCode: 35 },
};

const KEY_ALIASES: Record<string, string> = {
  return: 'enter',
  esc: 'escape',
  ' ': 'space',
  spacebar: 'space',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  pgup: 'pageup',
  pgdn: 'pagedown',
  pgdown: 'pagedown',
};

/** The entry for a key as the model named it: "enter", "Esc", "Page Down". */
const namedKey = (name: string) => {
  const wanted = name.trim().toLowerCase().replace(/[\s_-]+/g, '') || (name.includes(' ') ? 'space' : '');
  return KEYS[KEY_ALIASES[wanted] ?? wanted];
};

/** The keys that are held down with another, by the names they go by. */
const HOLDS: Record<string, keyof Held> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  strg: 'ctrl',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  shift: 'shift',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  win: 'meta',
  windows: 'meta',
  super: 'meta',
};

interface Combo {
  key: string;
  code: string;
  keyCode: number;
  held: Held;
  /** By its proper name: "Enter", "Ctrl+Shift+K". */
  name: string;
}

/**
 * A key as the model named it, alone or held with others: "Enter",
 * "Ctrl+A", "shift + tab", "Cmd+K". A letter or a digit is a key only with
 * Ctrl, Alt or Meta: alone it is text, which is typed, not pressed.
 */
function comboOf(name: string): Combo | undefined {
  const parts = name.split('+');
  const last = parts.pop() ?? '';
  const held = { ...NONE_HELD };
  for (const part of parts) {
    const which = HOLDS[part.trim().toLowerCase()];
    if (!which) return undefined;
    held[which] = true;
  }
  const names = [held.ctrl ? 'Ctrl' : '', held.alt ? 'Alt' : '', held.shift ? 'Shift' : '', held.meta ? 'Meta' : ''].filter(Boolean);
  const named = namedKey(last);
  if (named) return { ...named, held, name: [...names, named.code].join('+') };
  const sign = last.trim();
  if (!(held.ctrl || held.alt || held.meta) || !/^[a-z0-9]$/i.test(sign)) return undefined;
  const upper = sign.toUpperCase();
  const digit = /\d/.test(sign);
  return {
    key: digit ? sign : held.shift ? upper : sign.toLowerCase(),
    code: digit ? `Digit${sign}` : `Key${upper}`,
    keyCode: upper.charCodeAt(0),
    held,
    name: [...names, upper].join('+'),
  };
}

/** Whether this is a key, or keys held together, that can be pressed. */
export const isKey = (name: string) => comboOf(name) !== undefined;

/** The keys that can be pressed, as the model is told them. */
export const KEY_NAMES = ['Enter', 'Escape', 'Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];

/** How keys held together are written, as the model is told it. */
export const KEY_COMBOS = 'A key can be held with Ctrl, Alt, Shift or Meta, written with +: Shift+Tab, Ctrl+A, Ctrl+K, Ctrl+Shift+P. With Ctrl, Alt or Meta the key may also be a letter or a digit.';

/**
 * What a key press did besides telling the page: nothing more, sent a form,
 * pressed the button that had the focus, moved the focus, scrolled, chose
 * another option, or selected everything.
 */
export type KeyEffect = 'none' | 'submit' | 'click' | 'focus' | 'scroll' | 'option' | 'select';

export interface KeyPressed {
  /** The key, by its proper name. */
  key: string;
  /** What had the focus; empty when nothing had. */
  on: string;
  effect: KeyEffect;
  /** After Tab: what has the focus now. */
  now?: string;
  /**
   * Keys held with Ctrl, Alt or Meta that did nothing here: the page's code
   * was told of them, but what the browser itself does for them (its find
   * bar, pasting, a new window) cannot be set off from inside a page.
   */
  combo?: true;
}

/**
 * Press one key where the focus is, alone or held with others (Ctrl+A,
 * Shift+Tab). The page's code is told as for a real key; what the browser
 * itself would then do is done here, as far as it is simple: Enter sends the
 * form or presses the button, Tab moves on (with Shift: back), the arrows and
 * Page keys scroll, Ctrl+A selects everything. What only the browser can do
 * for a combination (its find bar, pasting, a new window) is not done.
 * `note`: told what is about to be scrolled, by whoever shows the scrolling.
 */
export function pressKey(doc: Document, eyes: Eyes, name: string, note?: Note): KeyPressed | { error: 'unknown-key' } {
  const found = comboOf(name);
  if (!found) return { error: 'unknown-key' };
  const { held } = found;
  const win = doc.defaultView;
  const active = focusOf(doc);
  const focused = active && !ours(active) ? (active as HTMLElement) : null;
  const target: Element = focused ?? doc.body ?? doc.documentElement;
  const on = focused ? describeElement(focused) : '';
  /** Held with Ctrl, Alt or Meta: a command, not a key of its own. */
  const command = held.ctrl || held.alt || held.meta;
  const done = (effect: KeyEffect, now?: string): KeyPressed => {
    key(target, 'keyup', found.key, found.code, found.keyCode, held);
    return { key: found.name, on, effect, ...(now ? { now } : {}), ...(command && effect === 'none' ? { combo: true as const } : {}) };
  };
  const scrollBy = (by: { top?: number; left?: number }) => {
    note?.(win!);
    win!.scrollBy({ ...by, behavior: 'instant' });
    return done('scroll');
  };
  const scrollTo = (top: number) => {
    note?.(win!);
    win!.scrollTo({ top, behavior: 'instant' });
    return done('scroll');
  };

  // The page took the key for itself.
  if (!key(target, 'keydown', found.key, found.code, found.keyCode, held)) return done('none');

  const kind = focused ? fieldKind(focused) : undefined;
  const typing = kind === 'text' || kind === 'password' || kind === 'rich';
  const pressable = focused?.matches('a[href], button, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], input[type="submit"], input[type="button"], input[type="reset"], input[type="image"]') === true;

  if (command) {
    const main = (held.ctrl || held.meta) && !held.alt;
    if (main && found.code === 'KeyA') {
      // Everything in the field that has the text cursor, or else everything on the page.
      const own = (focused ?? target).ownerDocument;
      if (focused && (kind === 'text' || kind === 'password')) (focused as HTMLInputElement).select?.();
      else own.getSelection?.()?.selectAllChildren(focused && kind === 'rich' ? focused : (own.body ?? own.documentElement));
      return done('select');
    }
    if (main && (found.code === 'Home' || found.code === 'End') && win && !typing) return scrollTo(found.code === 'End' ? eyes.view().pageHeight : 0);
    return done('none');
  }

  switch (found.code) {
    case 'Enter': {
      if (focused && pressable) {
        focused.click();
        return done('click');
      }
      const form = focused?.localName === 'input' ? (focused as HTMLInputElement).form : null;
      if (form) {
        // As the browser does: Enter in a field presses the form's own button, when it has one.
        const button = form.querySelector('button:not([type]), button[type="submit"], input[type="submit"], input[type="image"]') as HTMLButtonElement | null;
        if (button && !button.disabled) button.click();
        else if (!button) form.requestSubmit?.();
        return done('submit');
      }
      return done('none');
    }
    case 'Space':
      if (focused && (pressable || kind === 'tick')) {
        focused.click();
        return done('click');
      }
      if (typing || !win) return done('none');
      return scrollBy({ top: eyes.view().height * 0.85 * (held.shift ? -1 : 1) });
    case 'Tab': {
      const stops = (everywhere(doc, FOCUSABLE) as HTMLElement[]).filter(
        (el) => !ours(el) && el.tabIndex >= 0 && (el as HTMLButtonElement).disabled !== true && eyes.box(el) !== null,
      );
      const at = focused ? stops.indexOf(focused) : -1;
      const next = held.shift ? (stops[(at < 0 ? stops.length : at) - 1] ?? stops.at(-1)) : (stops[at + 1] ?? stops[0]);
      if (!next) return done('none');
      // The browser brings what takes the focus into the window.
      noteWay(next, note);
      next.focus();
      return done('focus', describeElement(next));
    }
    case 'ArrowUp':
    case 'ArrowDown': {
      const step = found.code === 'ArrowDown' ? 1 : -1;
      if (kind === 'choice') {
        const list = focused as HTMLSelectElement;
        const index = within(list.selectedIndex + step, 0, list.options.length - 1);
        if (index === list.selectedIndex) return done('none');
        list.selectedIndex = index;
        changed(list, null);
        return done('option', squash(list.options[index]?.textContent));
      }
      if (typing || !win) return done('none');
      return scrollBy({ top: 40 * step });
    }
    case 'ArrowLeft':
    case 'ArrowRight':
      if (typing || kind === 'choice' || !win) return done('none');
      return scrollBy({ left: found.code === 'ArrowRight' ? 40 : -40 });
    case 'PageUp':
    case 'PageDown':
      if (typing || !win) return done('none');
      return scrollBy({ top: eyes.view().height * 0.85 * (found.code === 'PageDown' ? 1 : -1) });
    case 'Home':
    case 'End':
      if (typing || !win) return done('none');
      return scrollTo(found.code === 'End' ? eyes.view().pageHeight : 0);
    default:
      return done('none');
  }
}

// ── Scrolling ──────────────────────────────────────────────────────────────

export const DIRECTIONS = ['down', 'up', 'left', 'right', 'top', 'bottom'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export interface Scrolled {
  /** How far it went, in pixels. 0: it was at its end already. */
  moved: number;
  view: Viewport;
  /** Not the page as a whole but a part of it with a scroll bar of its own: which, and where it stands. */
  inner?: { what: string; top: number; height: number; shows: number };
}

const SCROLLS = /^(auto|scroll|overlay)$/;

/** Whether an element has a scroll bar of its own with somewhere left to go. */
function canScroll(el: Element, direction: Direction): boolean {
  const win = el.ownerDocument.defaultView;
  if (!win) return false;
  const sideways = direction === 'left' || direction === 'right';
  const room = sideways ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
  if (room <= 1) return false;
  const style = win.getComputedStyle(el);
  if (!SCROLLS.test(sideways ? style.overflowX : style.overflowY)) return false;
  const at = sideways ? el.scrollLeft : el.scrollTop;
  return direction === 'down' || direction === 'right' || direction === 'bottom' ? at < room - 1 : at > 0;
}

/**
 * Scroll by `pages` windowfuls, or all the way for 'top' and 'bottom'. What
 * scrolls is what a mouse wheel would scroll: the part of the page under the
 * cursor (`under`) that has a scroll bar of its own, or else the page.
 * `how.pixels`: go this many pixels instead of windowfuls.
 * `how.note`: told what is about to be scrolled, by whoever shows the scrolling.
 */
export function scrollPage(
  doc: Document,
  eyes: Eyes,
  direction: Direction,
  pages = 1,
  under: Element | null = null,
  how: { pixels?: number | null; note?: Note } = {},
): Scrolled {
  const win = doc.defaultView!;
  const root = doc.scrollingElement ?? doc.documentElement;
  const sideways = direction === 'left' || direction === 'right';
  const back = direction === 'up' || direction === 'left' || direction === 'top';
  const all = direction === 'top' || direction === 'bottom';
  const share = within(pages, 0.1, 20) * 0.85;
  const pixels = typeof how.pixels === 'number' && Number.isFinite(how.pixels) && how.pixels > 0 ? within(how.pixels, 1, 1_000_000) : null;
  /** How far to go in a part of the page, or the page, that shows `size` pixels. */
  const stepOf = (size: number) => (pixels ?? size * share) * (back ? -1 : 1);

  let inner: Element | null = null;
  for (let el = under?.isConnected ? under : null; el && el !== doc.body && el !== root && el !== doc.documentElement; el = el.parentElement) {
    if (canScroll(el, direction)) {
      inner = el;
      break;
    }
  }

  const before = eyes.view();
  const pageCanMove = sideways
    ? back ? before.scrollX > 0 : before.scrollX + before.width < before.pageWidth - 1
    : back ? before.scrollY > 0 : before.scrollY + before.height < before.pageHeight - 1;
  // A page that does not scroll as a whole, with one large part that does (many web apps): that part.
  if (!inner && !pageCanMove) {
    let best = 0;
    for (const el of Array.from(doc.body?.querySelectorAll('*') ?? []).slice(0, MAX_LOOKED_AT)) {
      if (el.scrollHeight - el.clientHeight < 40 && el.scrollWidth - el.clientWidth < 40) continue;
      if (ours(el) || !canScroll(el, direction)) continue;
      const box = eyes.box(el);
      const area = box ? box.width * box.height : 0;
      if (area > best) {
        best = area;
        inner = el;
      }
    }
  }

  if (inner) {
    const from = sideways ? inner.scrollLeft : inner.scrollTop;
    const size = sideways ? inner.clientWidth : inner.clientHeight;
    const by = all ? (back ? -1e7 : 1e7) : stepOf(size);
    how.note?.(inner);
    inner.scrollBy({ ...(sideways ? { left: by } : { top: by }), behavior: 'instant' });
    const to = sideways ? inner.scrollLeft : inner.scrollTop;
    return {
      moved: Math.round(Math.abs(to - from)),
      view: eyes.view(),
      inner: { what: describeElement(inner), top: Math.round(inner.scrollTop), height: inner.scrollHeight, shows: inner.clientHeight },
    };
  }

  how.note?.(win);
  if (all) win.scrollTo({ top: back ? 0 : before.pageHeight, behavior: 'instant' });
  else {
    const by = stepOf(sideways ? before.width : before.height);
    win.scrollBy({ ...(sideways ? { left: by } : { top: by }), behavior: 'instant' });
  }
  const view = eyes.view();
  return { moved: Math.round(Math.abs(sideways ? view.scrollX - before.scrollX : view.scrollY - before.scrollY)), view };
}

/** Scroll the page so that the window begins `y` pixels from the page's top. */
export function scrollToPlace(doc: Document, eyes: Eyes, y: number, note?: Note): Scrolled {
  const win = doc.defaultView!;
  const before = eyes.view();
  note?.(win);
  win.scrollTo({ top: within(y, 0, 1e9), behavior: 'instant' });
  const view = eyes.view();
  return { moved: Math.round(Math.abs(view.scrollY - before.scrollY)), view };
}

/** An element that was brought into the window. */
export interface Revealed {
  what: string;
  /** Its name, to click it or type into it next without listing the elements again. */
  id?: string;
  /** Its middle, in the window. */
  x: number;
  y: number;
  /** The page, or a part of it, was scrolled for it. False: it was in the middle of the window already. */
  moved: boolean;
  view: Viewport;
}

/**
 * Bring an element into the middle of the window, scrolling the page and
 * whatever part of it the element sits in. Nothing else happens to it.
 */
export function reveal(eyes: Eyes, el: Element, note?: Note): Revealed | { error: 'hidden' } {
  const before = eyes.box(el);
  if (!before) return { error: 'hidden' };
  noteWay(el, note);
  el.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' });
  const box = eyes.box(el) ?? before;
  return {
    what: describeElement(el),
    x: Math.round(box.left + box.width / 2),
    y: Math.round(box.top + box.height / 2),
    moved: far(box.left, before.left) || far(box.top, before.top),
    view: eyes.view(),
  };
}

// ── The cursor the user sees ───────────────────────────────────────────────

/** Where the tip of the arrow is inside its picture. */
export const CURSOR_TIP: Point = { x: 5, y: 3 };
const CURSOR_SIZE = 30;
const SVG = 'http://www.w3.org/2000/svg';

/**
 * The assistant's cursor: an arrow in SiteJanitor's colour, drawn over the
 * page. It is only a picture: it takes no clicks, and is no part of any
 * export. Built piece by piece, since some pages do not allow HTML to be
 * written into them as text.
 */
export function makeCursor(doc: Document): HTMLElement {
  const holder = doc.createElement('div');
  holder.setAttribute(OWN_UI, '');
  holder.setAttribute('aria-hidden', 'true');
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 30 30');
  // "all: initial" also makes it take the mouse again, which its holder gave up: said anew, or the arrow would lie over
  // what it points at, for the user's own mouse and for the question of what is under a point.
  svg.setAttribute('style', `all: initial; display: block; width: ${CURSOR_SIZE}px; height: ${CURSOR_SIZE}px; overflow: visible; pointer-events: none;`);
  // A polygon and not a path: browsers treat a path's shape ("d") as a style
  // too, so "all: initial" below would wipe the shape and nothing would be drawn.
  const arrow = doc.createElementNS(SVG, 'polygon');
  arrow.setAttribute('points', '5,3 11.6,23.6 15,15.6 23.2,12.4');
  arrow.setAttribute('style', 'all: initial; fill: #0d9488; stroke: #ffffff; stroke-width: 2.2px; stroke-linejoin: round; pointer-events: none;');
  svg.append(arrow);
  holder.append(svg);
  return holder;
}

/** The cursor's styles with its tip at a point of the window. `glide`: how long it takes to get there, in milliseconds. */
export function cursorStyle(point: Point, glide: number): string {
  return `all: initial; position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none;
    width: ${CURSOR_SIZE}px; height: ${CURSOR_SIZE}px;
    transform: translate(${Math.round(point.x - CURSOR_TIP.x)}px, ${Math.round(point.y - CURSOR_TIP.y)}px);
    transition: transform ${Math.round(glide)}ms cubic-bezier(0.45, 0.05, 0.25, 1);
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5));`;
}

/**
 * How long the cursor takes for a move. It never jumps: it starts gently,
 * crosses the page and slows down where it is going, so that the eye can
 * follow it. Longer ways take longer, up to about a second.
 */
export function glideTime(from: Point, to: Point): number {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return distance < 2 ? 0 : Math.round(within(280 + distance * 0.8, 350, 1100));
}

/** The styles of the ring drawn around what the assistant points at. `strong`: at its brightest. */
export function ringStyle(box: Box, strong: boolean): string {
  const pad = 5;
  return `all: initial; position: fixed; z-index: 2147483646; pointer-events: none; box-sizing: border-box;
    left: ${Math.round(box.left - pad)}px; top: ${Math.round(box.top - pad)}px;
    width: ${Math.round(box.width + 2 * pad)}px; height: ${Math.round(box.height + 2 * pad)}px;
    border: 3px solid #0d9488; border-radius: 7px;
    box-shadow: 0 0 0 ${strong ? 6 : 0}px rgba(13, 148, 136, 0.3);
    opacity: ${strong ? 1 : 0.55};
    transition: box-shadow 450ms ease-in-out, opacity 450ms ease-in-out;`;
}
