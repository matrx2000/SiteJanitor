import { OWN_UI } from './clean';
import { describe } from './selector';

/**
 * Changing the page itself, live: its HTML, and the JavaScript that is
 * written into its HTML.
 *
 * Everything here works on the page as it is loaded in the browser, for this
 * visit only: reloading the page brings the original back. HTML edits can be
 * taken back one by one. (JavaScript that is already running is reached from
 * lib/page-script.ts instead.)
 */

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const ours = (el: Element) => el.closest(`[${OWN_UI}]`) !== null;

// ── The page's scripts ─────────────────────────────────────────────────────

export interface ScriptInfo {
  /** Counted from 1, in the order they are in the page. */
  number: number;
  /** file: loaded from an address. inline: written into the page. data: not code, but data kept in a script element (JSON, a template). */
  kind: 'file' | 'inline' | 'data';
  /** Where a file comes from. */
  src: string;
  type: string;
  /** Characters of code, for an inline one. */
  size: number;
  /** How its code starts. */
  start: string;
}

export interface Scripts {
  total: number;
  scripts: ScriptInfo[];
  /** Elements with code in an attribute: onclick="…" and the like. */
  handlers: number;
  /** Links that run code instead of leading somewhere: href="javascript:…". */
  codeLinks: number;
  /** True once the page's JavaScript has been stopped. */
  stopped: boolean;
}

const CODE_TYPE = /^(|module|(text|application)\/(java|ecma)script)$/i;

const scriptsOf = (doc: Document) => Array.from(doc.querySelectorAll('script')).filter((el) => !ours(el));

const hasHandler = (el: Element) => Array.from(el.attributes).some((attr) => attr.name.toLowerCase().startsWith('on'));

/** The scripts of the page: where each comes from, how large it is and how it starts. */
export function listScripts(doc: Document, limit = 40, stopped = false): Scripts {
  const all = scriptsOf(doc);
  let handlers = 0;
  let seen = 0;
  for (const el of doc.querySelectorAll('*')) {
    if (++seen > 20000) break;
    if (!ours(el) && hasHandler(el)) handlers++;
  }
  return {
    total: all.length,
    scripts: all.slice(0, limit).map((el, at) => {
      const src = el.getAttribute('src') ?? '';
      const type = (el.getAttribute('type') ?? '').trim();
      const code = el.textContent ?? '';
      return {
        number: at + 1,
        kind: src ? 'file' : CODE_TYPE.test(type) ? 'inline' : 'data',
        src: clip(src, 200),
        type,
        size: src ? 0 : code.length,
        start: src ? '' : clip(squash(code), 100),
      };
    }),
    handlers,
    codeLinks: doc.querySelectorAll('a[href^="javascript:" i], area[href^="javascript:" i]').length,
    stopped,
  };
}

export type ScriptCode =
  | { error: 'none' }
  /** It is loaded from an address: its code is not in the page. */
  | { file: string }
  | { code: string; size: number; from: number; more: boolean };

/** The code of one inline script (`number` counts from 1), `budget` characters of it from `from`. */
export function scriptCode(doc: Document, number: number, from = 0, budget = 2500): ScriptCode {
  const el = scriptsOf(doc)[number - 1];
  if (!el) return { error: 'none' };
  const src = el.getAttribute('src');
  if (src) return { file: src };
  const code = el.textContent ?? '';
  const start = Math.max(0, Math.min(from, code.length));
  return { code: code.slice(start, start + budget), size: code.length, from: start, more: start + budget < code.length };
}

// ── Code that is written into HTML ─────────────────────────────────────────

/** Attributes that hold an address, where "javascript:" would be code. */
const ADDRESS_ATTRS = ['href', 'src', 'action', 'formaction', 'xlink:href', 'data', 'poster'];
const isCode = (value: string | null) => /^\s*javascript:/i.test(value ?? '');

/** Take out of one element whatever would run as code. Returns how many things went. */
function disarm(el: Element): number {
  let gone = 0;
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith('on') || name === 'srcdoc' || (ADDRESS_ATTRS.includes(name) && isCode(attr.value))) {
      el.removeAttribute(attr.name);
      gone++;
    }
  }
  return gone;
}

/** Why an attribute may not be set by an HTML edit: null when it may. */
export function unsafeAttribute(name: string, value: string): string | null {
  const lower = name.toLowerCase();
  if (lower.startsWith('on')) return `"${name}" holds code that runs on the page.`;
  if (lower === 'srcdoc') return '"srcdoc" holds a page of its own, which could carry code.';
  if (ADDRESS_ATTRS.includes(lower) && isCode(value)) return 'An address that starts with "javascript:" is code.';
  return null;
}

/**
 * HTML made into elements that are safe to put into the page: without script
 * elements, without code in attributes, without "javascript:" addresses.
 * Code has its own way into the page, which the user is asked about first.
 */
export function safeFragment(doc: Document, html: string): { fragment: DocumentFragment; stripped: number } {
  const template = doc.createElement('template');
  template.innerHTML = html;
  const fragment = template.content;
  let stripped = 0;
  for (const el of Array.from(fragment.querySelectorAll('script, meta[http-equiv="refresh" i], base'))) {
    el.remove();
    stripped++;
  }
  for (const el of Array.from(fragment.querySelectorAll('*'))) stripped += disarm(el);
  return { fragment, stripped };
}

/**
 * Take the code out of the page's HTML: what is written into attributes
 * (onclick="…") and links that run code. Part of stopping the page's
 * JavaScript; it cannot be taken back.
 */
export function stripHandlers(doc: Document): { handlers: number; codeLinks: number } {
  let handlers = 0;
  let codeLinks = 0;
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    if (ours(el)) continue;
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        handlers++;
      } else if (ADDRESS_ATTRS.includes(name) && isCode(attr.value)) {
        el.removeAttribute(attr.name);
        codeLinks++;
      }
    }
  }
  return { handlers, codeLinks };
}

/**
 * What the page's code would react to. Once its JavaScript is stopped, these
 * events no longer reach it; what the browser itself does with them (follow a
 * link, type into a box, scroll, select, copy) goes on as before.
 */
export const PAGE_EVENTS = [
  'click', 'dblclick', 'auxclick', 'contextmenu', 'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave',
  'pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave', 'pointercancel',
  'touchstart', 'touchend', 'touchmove', 'touchcancel', 'wheel', 'scroll', 'scrollend',
  'keydown', 'keyup', 'keypress', 'input', 'beforeinput', 'change', 'submit', 'reset', 'invalid',
  'focus', 'blur', 'focusin', 'focusout',
  'copy', 'cut', 'paste', 'select', 'selectstart', 'selectionchange',
  'dragstart', 'drag', 'dragend', 'dragenter', 'dragleave', 'dragover', 'drop',
  'animationstart', 'animationend', 'animationiteration', 'transitionstart', 'transitionrun', 'transitionend', 'transitioncancel',
  'load', 'error', 'toggle', 'visibilitychange', 'fullscreenchange', 'readystatechange',
];

// ── Editing the HTML ───────────────────────────────────────────────────────

export const EDIT_ACTIONS = ['set_html', 'set_text', 'replace', 'insert_before', 'insert_after', 'set_attribute', 'remove_attribute'] as const;
export type EditAction = (typeof EDIT_ACTIONS)[number];

export interface PageEdit {
  /** The elements to change: every one the selector matches. */
  selector: string;
  action: EditAction;
  /** The HTML, the text, or the attribute's value. */
  value: string;
  /** The attribute, for set_attribute and remove_attribute. */
  attribute: string;
}

export type EditProblem = 'bad-selector' | 'none' | 'too-many' | 'root' | 'bad-attribute' | 'refused';

export type EditDone =
  | {
      /** How many elements were changed. */
      changed: number;
      /** How many pieces of code were left out of the HTML that was given. */
      stripped: number;
      /** What the first changed element is: "div.banner". */
      what: string;
      /** Takes the edit back. */
      undo(): void;
    }
  | { error: EditProblem; detail?: string };

/** Elements one edit may change at most. */
export const MAX_EDIT_TARGETS = 200;

const ROOTS = new Set(['html', 'head', 'body']);

function setChildren(el: Element, nodes: Node[]) {
  while (el.firstChild) el.removeChild(el.firstChild);
  for (const node of nodes) el.appendChild(node);
}

/**
 * Carry out one edit on every element its selector matches. Nothing is
 * changed unless all of it can be: a problem is reported instead.
 */
export function applyEdit(doc: Document, edit: PageEdit): EditDone {
  let targets: Element[];
  try {
    targets = Array.from(doc.querySelectorAll(edit.selector)).filter((el) => !ours(el));
  } catch {
    return { error: 'bad-selector' };
  }
  if (!targets.length) return { error: 'none' };
  if (targets.length > MAX_EDIT_TARGETS) return { error: 'too-many', detail: String(targets.length) };

  const { action } = edit;
  const moves = action === 'replace' || action === 'insert_before' || action === 'insert_after';
  if (moves && targets.some((el) => ROOTS.has(el.localName) || !el.parentNode)) return { error: 'root' };

  const undos: (() => void)[] = [];
  let stripped = 0;
  const what = describe(targets[0]!, true);

  if (action === 'set_attribute' || action === 'remove_attribute') {
    const name = edit.attribute.trim();
    if (!name) return { error: 'bad-attribute', detail: 'No attribute was named.' };
    if (action === 'set_attribute') {
      const unsafe = unsafeAttribute(name, edit.value);
      if (unsafe) return { error: 'refused', detail: unsafe };
    }
    for (const el of targets) {
      const before = el.getAttribute(name);
      try {
        if (action === 'set_attribute') el.setAttribute(name, edit.value);
        else el.removeAttribute(name);
      } catch {
        undos.reverse().forEach((undo) => undo());
        return { error: 'bad-attribute', detail: `"${name}" cannot be the name of an attribute.` };
      }
      undos.push(() => (before === null ? el.removeAttribute(name) : el.setAttribute(name, before)));
    }
  } else {
    let parts: { fragment: DocumentFragment; stripped: number } | null = null;
    if (action !== 'set_text') {
      try {
        parts = safeFragment(doc, edit.value);
      } catch {
        return { error: 'refused', detail: 'This page does not let HTML be added to it.' };
      }
      stripped = parts.stripped;
    }
    for (const el of targets) {
      const fresh = parts ? Array.from(parts.fragment.cloneNode(true).childNodes) : [doc.createTextNode(edit.value)];
      if (action === 'set_html' || action === 'set_text') {
        const before = Array.from(el.childNodes);
        setChildren(el, fresh);
        undos.push(() => setChildren(el, before));
      } else {
        const parent = el.parentNode!;
        const anchor = action === 'insert_after' ? el.nextSibling : el;
        for (const node of fresh) parent.insertBefore(node, anchor);
        const next = el.nextSibling;
        if (action === 'replace') parent.removeChild(el);
        undos.push(() => {
          if (action === 'replace') parent.insertBefore(el, next && next.parentNode === parent ? next : null);
          for (const node of fresh) node.parentNode?.removeChild(node);
        });
      }
    }
  }

  return {
    changed: targets.length,
    stripped,
    what,
    undo: () => undos.reverse().forEach((undo) => undo()),
  };
}
