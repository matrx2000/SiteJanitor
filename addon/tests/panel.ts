import type { PanelView } from '../src/lib/diagnose';
import { elementToRow } from '../src/lib/extract';
import { applyFilter, DEFAULT_FILTER } from '../src/lib/filter';
import { findText, htmlOf, outline, probe, selectionReport } from '../src/lib/inspect';
import { applyEdit, listScripts, scriptCode, stripHandlers } from '../src/lib/page-edit';
import { runInPage } from '../src/lib/page-script';
import type { Panel } from '../src/lib/tools';
import type { Field, FilterOptions, Row, Source } from '../src/lib/types';

/** What the user answers when the assistant asks to run code on the page. Tests set it. */
export const consent = { allow: true, asked: [] as { code: string; why: string }[] };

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
        page: { url: 'https://shop.example/tents', host: 'shop.example', title: 'Tents', erased: erased.flat().length },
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
