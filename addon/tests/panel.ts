import type { PanelView } from '../src/lib/diagnose';
import { elementToRow } from '../src/lib/extract';
import { applyFilter, DEFAULT_FILTER } from '../src/lib/filter';
import { findText, htmlOf, outline, probe, selectionReport } from '../src/lib/inspect';
import { applyEdit, listScripts, scriptCode, stripHandlers } from '../src/lib/page-edit';
import { runInPage } from '../src/lib/page-script';
import { type Aim, aim, type AimReport, type Box, clickables, type Eyes, isKey, press, pressKey, type Target, typeInto, type Viewport } from '../src/lib/pointer';
import type { PageNow, Place, PlaceProblem, Pointed } from '../src/lib/pointer-tools';
import type { Panel } from '../src/lib/tools';
import type { Field, FilterOptions, Row, Source } from '../src/lib/types';
import { searchResults } from '../src/lib/web';

/**
 * What the user answers when the assistant asks: to run code on the page
 * (`asked`), to use its mouse or keyboard (`acts`), to open a tab (`opens`).
 * `sees`: whether the model can look at pictures. Tests set these.
 */
export const consent = {
  allow: true,
  asked: [] as { code: string; why: string }[],
  acts: [] as string[],
  opens: [] as string[],
  sees: true as boolean | null,
  /** Whether the page in a tab that is opened can be reached. */
  access: true,
};

export const resetConsent = () => Object.assign(consent, { allow: true, asked: [], acts: [], opens: [], sees: true, access: true });

/** The window the tests look through. */
export const WINDOW = { width: 1000, height: 600 };
/** A screenshot in tests is half the window's size: places in it are not the window's. */
export const SHOT_SCALE = 0.5;

/**
 * A layout for tests, which have no browser to lay a page out. An element is
 * where its data-box="left,top,width,height" says. On a page that gives no
 * places at all, every element gets a line of its own, in the order of the
 * page. Hidden elements are nowhere.
 */
export function testEyes(doc: Document, view: Viewport = { ...WINDOW, scrollX: 0, scrollY: 0, pageWidth: 1000, pageHeight: 2400 }): Eyes {
  // With what is inside components that keep their inside to themselves (shadow DOM): it is on the screen like the rest.
  const deep = (root: ParentNode): Element[] => Array.from(root.querySelectorAll('*')).flatMap((el) => [el, ...(el.shadowRoot ? deep(el.shadowRoot) : [])]);
  const all = () => deep(doc.body).filter((el) => !el.closest('[hidden], script, style'));
  const box = (el: Element): Box | null => {
    if (el.closest('[hidden], script, style')) return null;
    const given = el.getAttribute('data-box');
    if (given) {
      const [left = 0, top = 0, width = 0, height = 0] = given.split(',').map(Number);
      return { left, top, width, height };
    }
    if (doc.querySelector('[data-box]')) return null;
    const line = all().indexOf(el);
    return line < 0 ? null : { left: 10, top: 10 + 20 * line, width: 200, height: 18 };
  };
  return {
    box,
    at(x, y) {
      const hit = all().filter((el) => {
        const b = box(el);
        return b !== null && x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + b.height;
      });
      return hit.at(-1) ?? null;
    },
    view: () => view,
  };
}

/**
 * A stand-in for the side panel and the page script, for tests: the same
 * `Panel` the assistant's tools use, working on the test's own document.
 */
export function testPanel(doc: Document = document) {
  let source: Source | null = null;
  let fields: Field[] = [];
  let filter: FilterOptions = DEFAULT_FILTER;
  let items: Element[] = [];
  let rows: Row[] = [];
  let badSelector = false;
  let badField = false;
  const erased: { el: Element; parent: Node; next: Node | null }[][] = [];
  const edits: (() => void)[] = [];
  let scriptsOff = false;

  // The assistant's mouse: as in the side panel (sidepanel/chat.ts), on the test's own layout.
  const view: Viewport = { ...WINDOW, scrollX: 0, scrollY: 0, pageWidth: 1000, pageHeight: 2400 };
  const eyes = testEyes(doc, view);
  let shot: { view: Viewport | null } | null = null;
  let cursor: { x: number; y: number } | null = null;
  let aimed: Aim | null = null;
  let address = 'https://shop.example/tents';
  const inPicture = (x: number, y: number) => (shot ? { x: Math.round(x * SHOT_SCALE), y: Math.round(y * SHOT_SCALE) } : null);
  const pointed = ({ x, y, ...rest }: AimReport): Pointed => ({ ...rest, at: inPicture(x, y) });
  const aimAt = (place: Place): AimReport | PlaceProblem => {
    let at: Target;
    if ('selector' in place) at = place;
    else if (!shot) return { error: 'no-shot' };
    else if (!shot.view) return { error: 'moved' };
    else at = { x: place.x / SHOT_SCALE, y: place.y / SHOT_SCALE, seen: shot.view };
    const found = aim(doc, eyes, at);
    if ('error' in found) return found;
    aimed = found;
    cursor = { x: found.report.x, y: found.report.y };
    return found.report;
  };
  /** Do something to the page and say whether it changed. */
  const acting = <T,>(act: () => T): { done: T; now: PageNow } => {
    const before = doc.body.innerHTML;
    const done = act();
    scan();
    return { done, now: { moved: false, changed: doc.body.innerHTML !== before, reachable: true, url: address, title: 'Tents' } };
  };
  const allowed = (what: string) => {
    consent.acts.push(what);
    return consent.allow;
  };

  const scan = () => {
    rows = [];
    items = [];
    badSelector = false;
    badField = false;
    if (!source) return;
    try {
      items = Array.from(doc.querySelectorAll(source.selector));
    } catch {
      badSelector = true;
      return;
    }
    try {
      rows = items.map((el, id) => elementToRow(el, id, fields));
    } catch {
      badField = true;
    }
  };

  const panel: Panel = {
    view(): PanelView {
      const filtered = applyFilter(rows, filter);
      return {
        ready: true,
        page: { url: address, host: new URL(address).hostname, title: 'Tents', erased: erased.flat().length },
        source,
        ladder: null,
        fields,
        filter,
        rows,
        total: items.length,
        kept: filtered.rows,
        removedByHand: 0,
        badSelector,
        badField,
        ...(filtered.keepError ? { keepError: filtered.keepError } : {}),
        ...(filtered.dropError ? { dropError: filtered.dropError } : {}),
        erased: erased.flat().length,
      };
    },
    inspect: async (budget) => selectionReport(items.filter((el) => el.isConnected), budget),
    outline: async () => outline(doc),
    probe: async (selector, limit) => probe(doc, selector, limit),
    html: async (selector, index, budget) => htmlOf(doc, selector, index, budget),
    findText: async (text, limit) => findText(doc, text, items, limit),
    select: async (selector, keepFields) => {
      source = { kind: 'css', label: selector, selector };
      if (!keepFields) fields = [];
      scan();
    },
    setFields: async (next) => {
      fields = next;
      scan();
    },
    setFilter: (next) => {
      filter = next;
    },
    erase: async (selector) => {
      const batch = Array.from(doc.querySelectorAll(selector)).map((el) => ({ el, parent: el.parentNode!, next: el.nextSibling }));
      batch.forEach(({ el }) => el.remove());
      erased.push(batch);
      scan();
      return { erased: batch.length };
    },
    undo: async (all) => {
      do {
        const batch = erased.pop();
        if (!batch) break;
        for (const { el, parent, next } of batch.reverse()) parent.insertBefore(el, next);
      } while (all);
      scan();
    },
    show: () => {},
    scripts: async (limit) => listScripts(doc, limit, scriptsOff),
    scriptCode: async (number, from, budget) => scriptCode(doc, number, from, budget),
    editPage: async (edit) => {
      const done = applyEdit(doc, edit);
      if ('error' in done) return done;
      edits.push(done.undo);
      scan();
      return { changed: done.changed, stripped: done.stripped, what: done.what };
    },
    edits: () => edits.length,
    undoEdit: async (all) => {
      do edits.pop()?.();
      while (all && edits.length);
      scan();
    },
    // What is running cannot be stopped in a test (it would stop the test's own timers): only the HTML part.
    stopScripts: async () => {
      const already = scriptsOff;
      scriptsOff = true;
      return { already, ...stripHandlers(doc) };
    },
    runScript: async (code, why, limit) => {
      consent.asked.push({ code, why });
      if (!consent.allow) return 'denied';
      const done = await runInPage(code, limit, 500);
      scan();
      return done;
    },

    screenshot: async () => {
      if (consent.sees === false) return { error: 'blind' };
      shot = { view: { ...view } };
      const found = clickables(doc, eyes, 60);
      return {
        file: { kind: 'image', name: 'screenshot.jpg', mime: 'image/jpeg', data: 'SCREENSHOT', tokens: 400 },
        width: WINDOW.width * SHOT_SCALE,
        height: WINDOW.height * SHOT_SCALE,
        view: { ...view },
        cursor: cursor ? inPicture(cursor.x, cursor.y) : null,
        clickables: found.list.map((one) => ({ ...one, ...inPicture(one.x, one.y)! })),
        more: found.more,
      };
    },
    pointAt: async (place) => {
      const found = aimAt(place);
      return 'error' in found ? found : { ...pointed(found), changed: false };
    },
    click: async (place, double) => {
      const found = aimAt(place);
      if ('error' in found) return found;
      if (!allowed(`${double ? 'double-click' : 'click'} ${found.what}`)) return 'denied';
      const { done, now } = acting(() => press(aimed!, double));
      return { aim: pointed(found), pressed: done, now };
    },
    typeText: async (place, text, append, enter) => {
      let into = 'the field that has the text cursor';
      if (place) {
        const found = aimAt(place);
        if ('error' in found) return found;
        if (found.field === 'password') return { error: 'password' };
        into = found.what;
      }
      if (!allowed(`type ${JSON.stringify(text)} into ${into}${enter ? ', and press Enter' : ''}`)) return 'denied';
      const { done, now } = acting(() => {
        const typed = typeInto(doc, place ? aimed!.target : null, text, append);
        const key = enter && !('error' in typed) ? pressKey(doc, eyes, 'Enter') : null;
        return { typed, key };
      });
      if ('error' in done.typed) return done.typed;
      return { typed: done.typed, ...(done.key && !('error' in done.key) ? { entered: done.key } : {}), now };
    },
    pressKey: async (key) => {
      if (!isKey(key)) return { error: 'unknown-key' };
      if (!allowed(`press the ${key} key`)) return 'denied';
      const { done, now } = acting(() => pressKey(doc, eyes, key));
      return 'error' in done ? done : { pressed: done, now };
    },
    // A page that scrolls like a real one: the test's window moves over it.
    scroll: async (direction, pages, pixels) => {
      const before = view.scrollY;
      const most = view.pageHeight - view.height;
      const step = pixels ?? view.height * 0.85 * pages;
      view.scrollY = direction === 'top' ? 0 : direction === 'bottom' ? most : Math.max(0, Math.min(most, before + (direction === 'down' ? step : direction === 'up' ? -step : 0)));
      return { moved: Math.abs(view.scrollY - before), view: { ...view } };
    },
    goBack: async () => ({ moved: false, changed: false, reachable: true, url: address, title: 'Tents' }),

    openTab: async (url) => {
      consent.opens.push(url);
      if (!consent.allow) return 'denied';
      if (shot) shot.view = null;
      if (consent.access) address = url;
      return { url, title: consent.access ? 'A new tab' : '', reachable: consent.access };
    },
    results: async (limit) => searchResults(doc, limit),
  };
  return panel;
}

export const SHOP = `
  <header><nav><a href="/">Home</a><a href="/about">About</a></nav></header>
  <h1>Tents and camping gear</h1>
  <ul class="shop">
    <li class="product">
      <a class="name" href="/p/tent">Trail Tent</a>
      <span class="price" itemprop="price">EUR 129,90</span>
      <time datetime="2026-12-01">1 Dec</time>
      <img src="/tent.jpg" alt="Tent">
    </li>
    <li class="product">
      <a class="name" href="/p/stove">Camp Stove</a>
      <span class="price" itemprop="price">EUR 45,00</span>
      <time datetime="2026-12-03">3 Dec</time>
    </li>
    <li class="product is-active">
      <a class="name" href="/p/mug">Enamel Mug</a>
      <span class="price" itemprop="price">EUR 9,50</span>
    </li>
    <li class="product">
      <a class="name" href="/p/lamp">Lantern</a>
    </li>
  </ul>
  <div class="cookie-banner">We use cookies. <button>OK</button></div>
  <script>var tracking = "EUR 129,90";</script>
`;
