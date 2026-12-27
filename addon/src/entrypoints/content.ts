import { browser, defineContentScript } from '#imports';
import { byteLength, cleanHtml, OWN_UI } from '@/lib/clean';
import { elementBook } from '@/lib/element-ids';
import { elementToRow, extractRows, fieldValue } from '@/lib/extract';
import { findText, htmlOf, outline, probe, selectionReport } from '@/lib/inspect';
import { type ChangeWatch, namesChanges, watchChanges } from '@/lib/page-changes';
import { applyEdit, listScripts, PAGE_EVENTS, scriptCode, stripHandlers } from '@/lib/page-edit';
import { findByText, present } from '@/lib/page-find';
import { challenged, pageMarkdown, slicePage } from '@/lib/page-markdown';
import {
  type Aim,
  aim,
  aimElement,
  clickables,
  cursorStyle,
  everywhere,
  eyesOf,
  glideTime,
  hover,
  makeCursor,
  type Point,
  press,
  pressKey,
  reveal,
  ringStyle,
  scrollPage,
  scrollToPlace,
  typeInto,
} from '@/lib/pointer';
import { chosen, relativeSelector, similarSelectors, suggestFieldName, uniqueSelector } from '@/lib/selector';
import { clockOf, type Note, scrollTrack } from '@/lib/smooth-scroll';
import { searchResults, turnedAway } from '@/lib/web';
import type {
  AfterAction,
  Extracted,
  Field,
  FieldPick,
  FromPage,
  Ladder,
  LoginStep,
  Look,
  PageElements,
  PageInfo,
  PageRead,
  PickMode,
  RevealAnswer,
  ScanResult,
  SizeReport,
  ToPage,
} from '@/lib/types';

/**
 * The part of SiteJanitor that lives inside the web page.
 *
 * It is not installed on any site ahead of time: the side panel injects it
 * into the current tab on demand. It only ever answers the side panel; it
 * never contacts the network. (The assistant's questions about the page are
 * answered here too, but it is the side panel that talks to the model.)
 */
export default defineContentScript({
  registration: 'runtime',
  main() {
    const flag = globalThis as { __siteJanitor?: boolean };
    if (flag.__siteJanitor) return;
    flag.__siteJanitor = true;
    start();
  },
});

const HIT = 'data-sj-hit';
const HOVER = 'data-sj-hover';
const PICKING = 'data-sj-picking';

/** Enough for any real list, small enough to keep the page responsive. */
const MAX_ROWS = 5000;
const MAX_PREVIEW = 400;

interface Removal {
  el: Element;
  parent: Node;
  next: Node | null;
}

function start() {
  /** Elements from the last scan; a row's id is its index here. */
  let elements: Element[] = [];
  let marked: Element[] = [];
  let hovered: Element | null = null;

  let mode: PickMode | null = null;
  let target: Element | null = null;
  let preview: Ladder | null = null;
  let box: HTMLElement | null = null;
  let label: HTMLElement | null = null;

  /** Each entry is one undo step: a single click, or a whole batch. */
  const undoStack: Removal[][] = [];

  const notify = (message: FromPage) => {
    void browser.runtime.sendMessage(message).catch(() => {});
  };
  const isOurs = (el: Element) => el.closest(`[${OWN_UI}]`) !== null;
  const erasedCount = () => undoStack.reduce((n, batch) => n + batch.length, 0);

  /** Elements of the last scan by row id, skipping any that have left the page. */
  const connected = (ids: number[]) =>
    ids.map((id) => elements[id]).filter((el): el is Element => el?.isConnected === true);

  // ── Highlights ────────────────────────────────────────────────────────

  function setMarks(next: Element[]) {
    marked.forEach((el) => el.removeAttribute(HIT));
    next.forEach((el) => el.setAttribute(HIT, ''));
    marked = next;
  }

  function setHover(el: Element | null, scroll = false) {
    hovered?.removeAttribute(HOVER);
    hovered = el;
    if (!el) return;
    el.setAttribute(HOVER, '');
    if (scroll) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // ── Scanning ──────────────────────────────────────────────────────────

  function query(selector: string): Element[] | null {
    try {
      return Array.from(document.querySelectorAll(selector)).filter((el) => !isOurs(el));
    } catch {
      return null;
    }
  }

  function scan(selector: string, fields: Field[]): ScanResult {
    setHover(null);
    const found = query(selector);
    if (!found) return { error: 'bad-selector' };
    elements = found.slice(0, MAX_ROWS);
    try {
      return { rows: elements.map((el, id) => elementToRow(el, id, fields)), total: found.length };
    } catch {
      return { error: 'bad-field' }; // a field's selector or pattern is not valid
    }
  }

  /** The scanned item that `el` sits in, if any. */
  const itemOf = (el: Element) => elements.find((item) => item.isConnected && item.contains(el)) ?? null;

  /** What the panel needs to offer for a clicked element: where it is and what it holds. */
  function describeField(item: Element, el: Element): FieldPick {
    const selector = relativeSelector(item, el);
    const value = (take: Field['take']) => {
      try {
        return fieldValue(item, { name: 'x', selector, take, attr: '', pattern: '' });
      } catch {
        return '';
      }
    };
    const attrs = Array.from(el.attributes)
      .filter((a) => a.value.trim() && !/^(class|style|id)$|^data-sj-/.test(a.name))
      .slice(0, 12)
      .map((a) => ({ name: a.name, value: a.value.trim().slice(0, 200) }));
    return {
      selector,
      suggestedName: suggestFieldName(el),
      text: value('text').slice(0, 200),
      link: value('link'),
      image: value('image'),
      attrs,
    };
  }

  // ── Picking and erasing with the mouse ────────────────────────────────

  function drawOverlay() {
    if (!box || !label) return;
    if (!target || !mode) {
      box.style.cssText = 'display: none';
      label.style.cssText = 'display: none';
      return;
    }
    const r = target.getBoundingClientRect();
    const rgb = mode === 'erase' ? '220, 38, 38' : '13, 148, 136';
    box.style.cssText = `all: initial; position: fixed; z-index: 2147483647; pointer-events: none;
      box-sizing: border-box; left: ${r.left}px; top: ${r.top}px; width: ${r.width}px; height: ${r.height}px;
      background: rgba(${rgb}, 0.18); border: 2px solid rgb(${rgb}); border-radius: 3px;`;

    if (mode === 'erase') {
      label.textContent = 'Click to erase';
    } else if (mode === 'field') {
      label.textContent = 'Click to add this as a field';
    } else if (mode === 'next') {
      label.textContent = 'Click the link that leads to the next page';
    } else {
      const count = preview ? chosen(preview).count : 1;
      label.textContent = count > 1 ? `${count} like this · click to grab them` : 'Only this one · click to grab it';
    }
    const top = r.top >= 30 ? r.top - 28 : Math.min(r.bottom + 6, window.innerHeight - 30);
    const left = Math.max(4, Math.min(r.left, window.innerWidth - 260));
    label.style.cssText = `all: initial; position: fixed; z-index: 2147483647; pointer-events: none;
      left: ${left}px; top: ${top}px; padding: 3px 8px; border-radius: 4px; white-space: nowrap;
      font: 600 12px/16px system-ui, sans-serif; color: #fff; background: rgb(${rgb});
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);`;
  }

  function onMove(event: MouseEvent) {
    let el = event.target instanceof Element ? event.target : null;
    // For the "next" link, aim at the link or button itself, not the icon inside it.
    if (el && mode === 'next') el = el.closest('a, button, [role="button"]') ?? el;
    if (!el || el === target || isOurs(el)) return;
    if (el === document.documentElement || el === document.body) return;
    // A field has to sit inside one of the grabbed items.
    if (mode === 'field' && !itemOf(el)) {
      target = null;
      drawOverlay();
      return;
    }
    target = el;
    if (mode === 'similar') {
      // Light up everything that would be grabbed, before the click.
      preview = similarSelectors(el);
      setMarks((query(chosen(preview).selector) ?? []).slice(0, MAX_PREVIEW));
    }
    drawOverlay();
  }

  function swallow(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  function onClick(event: MouseEvent) {
    swallow(event);
    if (!target) return;
    if (mode === 'similar') {
      const ladder = preview ?? similarSelectors(target);
      stopPick();
      notify({ type: 'picked', ...ladder });
    } else if (mode === 'next') {
      const picked = target;
      stopPick();
      notify({
        type: 'pickedNext',
        selector: uniqueSelector(picked),
        text: (picked.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40),
      });
    } else if (mode === 'field') {
      const item = itemOf(target);
      if (!item) return;
      const pick = describeField(item, target);
      stopPick();
      notify({ type: 'pickedField', pick });
    } else if (mode === 'erase') {
      erase([target]);
      target = null;
      drawOverlay();
    }
  }

  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    swallow(event);
    stopPick();
    notify({ type: 'pickCancelled' });
  }

  /** Stop the page reacting to the mouse while we are picking. */
  const SWALLOWED = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'auxclick', 'contextmenu'];

  function startPick(next: PickMode) {
    stopPick();
    mode = next;
    // While choosing a field the grabbed items stay outlined, to show where to click.
    if (next !== 'field') setMarks([]);
    setHover(null);
    if (!box || !label) {
      box = document.createElement('div');
      label = document.createElement('div');
      box.setAttribute(OWN_UI, '');
      label.setAttribute(OWN_UI, '');
    }
    document.documentElement.append(box, label);
    document.documentElement.setAttribute(PICKING, next);
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', drawOverlay, true);
    SWALLOWED.forEach((name) => window.addEventListener(name, swallow, true));
  }

  function stopPick() {
    if (!mode) return;
    mode = null;
    target = null;
    preview = null;
    setMarks([]);
    box?.remove();
    label?.remove();
    document.documentElement.removeAttribute(PICKING);
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', drawOverlay, true);
    SWALLOWED.forEach((name) => window.removeEventListener(name, swallow, true));
  }

  // ── Recording a sign-in ───────────────────────────────────────────────
  // Watches what you type and click while you sign in, and reports each step
  // to the side panel. It does not interfere with the page.

  let recording = false;
  let badge: HTMLElement | null = null;
  /** What has been reported for each field, to avoid repeating it. */
  const reported = new Map<string, string>();

  const FILLABLE = 'input:not([type]), input[type="text"], input[type="email"], input[type="password"], input[type="tel"], input[type="number"], input[type="search"], input[type="url"], textarea, select';
  const CLICKABLE = 'button, a[href], input[type="submit"], input[type="button"], input[type="image"], input[type="checkbox"], input[type="radio"], [role="button"]';
  const squashed = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

  function labelOf(el: Element): string {
    const input = el as HTMLInputElement;
    const isButtonInput = el.matches('input[type="submit"], input[type="button"]');
    return squashed(
      input.labels?.[0]?.textContent ||
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        (isButtonInput ? input.value : '') ||
        (el.matches(FILLABLE) ? el.getAttribute('name') : el.textContent) ||
        el.getAttribute('title') ||
        el.getAttribute('name'),
    );
  }

  function reportFill(el: Element) {
    const input = el as HTMLInputElement;
    const value = input.value ?? '';
    const selector = uniqueSelector(el);
    if (!value || reported.get(selector) === value) return;
    reported.set(selector, value);
    const step: LoginStep = { action: 'fill', selector, value, label: labelOf(el) };
    if (input.type === 'password') step.secret = true;
    notify({ type: 'recorded', step });
  }

  /** Before the form is sent: report filled-in fields we have not heard about (autofill, for one). */
  function reportForm(from: Element) {
    const scope = from.closest('form') ?? document;
    scope.querySelectorAll(FILLABLE).forEach((el) => {
      if (!isOurs(el) && el.getClientRects().length > 0) reportFill(el);
    });
  }

  function onRecordChange(event: Event) {
    const el = event.target instanceof Element ? event.target : null;
    if (el && !isOurs(el) && el.matches(FILLABLE)) reportFill(el);
  }

  function onRecordKey(event: KeyboardEvent) {
    const el = event.target instanceof Element ? event.target : null;
    if (event.key !== 'Enter' || !el || isOurs(el) || !el.matches('input')) return;
    reportForm(el);
    notify({ type: 'recorded', step: { action: 'press', selector: uniqueSelector(el), key: 'Enter', label: labelOf(el) } });
  }

  function onRecordClick(event: MouseEvent) {
    const el = event.target instanceof Element ? event.target.closest(CLICKABLE) : null;
    if (!el || isOurs(el)) return;
    reportForm(el);
    notify({ type: 'recorded', step: { action: 'click', selector: uniqueSelector(el), label: labelOf(el) } });
  }

  function startRecord() {
    if (recording) return;
    stopPick();
    recording = true;
    reported.clear();
    badge = document.createElement('div');
    badge.setAttribute(OWN_UI, '');
    badge.textContent = '● SiteJanitor is recording this sign-in';
    badge.style.cssText = `all: initial; position: fixed; z-index: 2147483647; top: 8px; right: 8px;
      padding: 5px 10px; border-radius: 999px; pointer-events: none; color: #fff; background: rgb(220, 38, 38);
      font: 600 12px/16px system-ui, sans-serif; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);`;
    document.documentElement.append(badge);
    window.addEventListener('change', onRecordChange, true);
    window.addEventListener('keydown', onRecordKey, true);
    window.addEventListener('click', onRecordClick, true);
  }

  function stopRecord() {
    if (!recording) return;
    recording = false;
    badge?.remove();
    badge = null;
    window.removeEventListener('change', onRecordChange, true);
    window.removeEventListener('keydown', onRecordKey, true);
    window.removeEventListener('click', onRecordClick, true);
  }

  // ── Erasing, with undo ────────────────────────────────────────────────

  function erase(targets: Element[]) {
    const batch: Removal[] = [];
    for (const el of targets) {
      if (!el.parentNode || el === document.documentElement || el === document.body) continue;
      batch.push({ el, parent: el.parentNode, next: el.nextSibling });
      el.remove();
    }
    if (batch.length) undoStack.push(batch);
    notify({ type: 'erased', count: erasedCount() });
  }

  function undo(all: boolean) {
    do {
      const batch = undoStack.pop();
      if (!batch) break;
      for (const { el, parent, next } of batch.reverse()) {
        parent.insertBefore(el, next && next.parentNode === parent ? next : null);
      }
    } while (all);
    notify({ type: 'erased', count: erasedCount() });
  }

  // ── Editing the page's HTML, with undo ────────────────────────────────
  // Kept apart from what was erased: "Undo" under "Clean page" brings back
  // erased elements, and an edit is taken back on its own.

  const editStack: (() => void)[] = [];

  // ── Stopping the page's JavaScript ────────────────────────────────────
  // The side panel stops what is running (lib/page-script.ts, inside the
  // page's own world). Here, the code written into the HTML is taken out, and
  // events are kept from reaching the page's code from now on.

  let scriptsOff = false;

  /**
   * Stops an event on its way down, before it reaches the page: so the
   * page's listeners never hear of it, while the browser still does its own
   * part (follow the link, type the letter, scroll). SiteJanitor's own
   * listeners sit on the window as well, and still get it.
   */
  function hush(event: Event) {
    if (event.target !== window) event.stopPropagation();
  }

  function stopScripts() {
    const gone = stripHandlers(document);
    if (!scriptsOff) {
      scriptsOff = true;
      PAGE_EVENTS.forEach((name) => window.addEventListener(name, hush, true));
    }
    return gone;
  }

  // ── The assistant's mouse and keyboard ────────────────────────────────
  // See lib/pointer.ts. The cursor is a picture drawn over the page: it
  // glides to where the assistant points, so that you can follow it, and
  // what it does there is sent to the page as the events of a real mouse.
  // The page does not jump either when the assistant scrolls it: it is moved
  // gently (lib/smooth-scroll.ts).

  const eyes = eyesOf(document);
  const clock = clockOf(document);
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  let cursor: HTMLElement | null = null;
  let cursorAt: Point | null = null;
  /** What the cursor was last moved to, and what it was over before. */
  let aimed: Aim | null = null;
  let under: Element | null = null;
  let ring: HTMLElement | null = null;
  let ringTimer: ReturnType<typeof setTimeout> | undefined;
  /** What the page did since the assistant last did something to it (lib/page-changes.ts). */
  let watch: ChangeWatch | null = null;

  /** Watch the page from now on. `target`: what is about to be clicked or typed into, when something is. */
  function startWatch(target: Element | null = null) {
    watch?.stop();
    watch = watchChanges(document, eyes, target);
  }

  /**
   * Scroll as `act` does, and let the user see it happen: what `act` moved at
   * once is gone through again, gently. Gives back what `act` gave, at once
   * when nothing moved, and otherwise when the page has arrived.
   */
  function gently<T>(act: (note: Note) => T): T | Promise<T> {
    const track = scrollTrack(clock);
    const done = act(track.note);
    const going = track.glide();
    return going ? going.then(() => done) : done;
  }

  function hideRing() {
    clearTimeout(ringTimer);
    ring?.remove();
    ring = null;
  }

  /** Draw a ring around what the assistant means: it beats three times, stays a moment, and goes. */
  function showRing(el: Element) {
    hideRing();
    const first = eyes.box(el);
    if (!first) return;
    const mine = document.createElement('div');
    mine.setAttribute(OWN_UI, '');
    mine.style.cssText = ringStyle(first, false);
    document.documentElement.append(mine);
    ring = mine;
    void mine.offsetWidth; // from here on, changes are animated
    let beats = 0;
    const beat = () => {
      if (ring !== mine) return;
      const box = el.isConnected ? eyes.box(el) : null;
      if (!box || beats >= 7) return hideRing();
      mine.style.cssText = ringStyle(box, beats % 2 === 0);
      beats++;
      ringTimer = setTimeout(beat, beats >= 6 ? 2600 : 470);
    };
    beat();
    // It is drawn on the window, not on the page: when the page moves, it would point at something else.
    window.addEventListener('scroll', hideRing, { capture: true, once: true });
  }

  /** Let the cursor travel to a point of the window. Resolves when it has arrived. */
  async function moveCursor(to: Point) {
    if (!cursor) {
      cursor = makeCursor(document);
      // It comes in at the middle of the window and travels from there: it never just appears on its target.
      cursorAt = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      cursor.style.cssText = cursorStyle(cursorAt, 0);
    }
    if (!cursor.isConnected) {
      document.documentElement.append(cursor);
      void cursor.offsetWidth;
    }
    const time = glideTime(cursorAt ?? to, to);
    cursor.style.cssText = cursorStyle(to, time);
    cursorAt = to;
    // A short rest on arrival, so that it is seen where it stopped before anything happens there.
    // Not in a tab nobody is looking at: there the browser lets a wait take a second or more.
    if (time && !document.hidden) await sleep(time + 160);
  }

  function hidePointer() {
    cursor?.remove();
    cursor = null;
    cursorAt = null;
    aimed = null;
    under = null;
    hideRing();
    watch?.stop();
    watch = null;
  }

  /** A ring that spreads from where the assistant clicked. */
  function ripple(point: Point) {
    const dot = document.createElement('div');
    dot.setAttribute(OWN_UI, '');
    const base = `all: initial; position: fixed; z-index: 2147483646; pointer-events: none; box-sizing: border-box;
      left: ${Math.round(point.x - 15)}px; top: ${Math.round(point.y - 15)}px; width: 30px; height: 30px;
      border-radius: 50%; border: 3px solid #0d9488; background: rgba(13, 148, 136, 0.25);
      transition: transform 520ms ease-out, opacity 520ms ease-out;`;
    dot.style.cssText = `${base} transform: scale(0.3); opacity: 1;`;
    document.documentElement.append(dot);
    void dot.offsetWidth;
    dot.style.cssText = `${base} transform: scale(2.2); opacity: 0;`;
    setTimeout(() => dot.remove(), 600);
  }

  /** The short names of what can be clicked, for OpenCode mode (lib/element-ids.ts). They hold for this page only. */
  const book = elementBook(document, eyes);

  /**
   * Move the cursor to what `find` finds (a place, or one element), and tell
   * the page that the mouse is over it. When the page has to be scrolled to
   * bring it into the window, that is shown first.
   */
  async function aimAt(find: (note: Note) => ReturnType<typeof aim>, withRing: boolean) {
    if (mode) {
      // The assistant's mouse and yours picking on the page do not go together.
      stopPick();
      notify({ type: 'pickCancelled' });
    }
    const track = scrollTrack(clock);
    let found = find(track.note);
    if ('error' in found) {
      aimed = null;
      return found;
    }
    const going = track.glide();
    if (going) {
      hideRing();
      await going;
      // The page may have rearranged itself on the way (a header that folds, pictures that load): where it is now counts.
      const again = aimElement(eyes, found.meant, found.report.count ?? 1);
      if (!('error' in again)) found = { ...again, report: { ...again.report, scrolled: true } };
    }
    startWatch();
    await moveCursor(found.point);
    hover(found.target, under, found.point);
    under = found.target;
    aimed = found;
    if (withRing) showRing(found.meant);
    return found.report;
  }

  // ── Talking to the side panel ─────────────────────────────────────────

  function handle(message: ToPage): unknown {
    switch (message.type) {
      case 'ping':
        return {
          url: location.href,
          host: location.hostname,
          title: document.title,
          erased: erasedCount(),
          edits: editStack.length,
          scriptsOff,
        } satisfies PageInfo;
      case 'scan':
        return scan(message.selector, message.fields ?? []);
      case 'startRecord':
        startRecord();
        return true;
      case 'stopRecord':
        stopRecord();
        return true;
      case 'mark':
        if (!mode) setMarks(connected(message.ids));
        return true;
      case 'hover':
        setHover(message.id === null ? null : (elements[message.id] ?? null), message.scroll);
        return true;
      case 'startPick':
        startPick(message.mode);
        return true;
      case 'stopPick':
        stopPick();
        return true;
      case 'eraseRows':
        setMarks([]);
        setHover(null);
        erase(connected(message.ids));
        return true;
      case 'undo':
        undo(message.all === true);
        return true;
      case 'measure': {
        const report: SizeReport = {
          before: byteLength(document.documentElement.outerHTML),
          after: byteLength(cleanHtml(document, message.options)),
        };
        return report;
      }
      case 'getHtml':
        return { html: cleanHtml(document, message.options) };
      case 'inspect':
        return selectionReport(elements.filter((el) => el.isConnected), message.budget);
      case 'outline':
        return outline(document);
      case 'probe':
        return probe(document, message.selector, message.limit);
      case 'html':
        return htmlOf(document, message.selector, message.index, message.budget);
      case 'findText':
        return findText(document, message.text, elements, message.limit);
      case 'eraseSelector': {
        const found = query(message.selector);
        if (!found) return { error: 'bad-selector' };
        const before = erasedCount();
        setMarks([]);
        setHover(null);
        erase(found);
        return { erased: erasedCount() - before };
      }
      case 'scripts':
        return listScripts(document, message.limit, scriptsOff);
      case 'scriptCode':
        return scriptCode(document, message.number, message.from, message.budget);
      case 'editPage': {
        setMarks([]);
        setHover(null);
        const done = applyEdit(document, message.edit);
        if ('error' in done) return done;
        editStack.push(done.undo);
        notify({ type: 'edited', edits: editStack.length });
        return { changed: done.changed, stripped: done.stripped, what: done.what };
      }
      case 'undoEdit': {
        do {
          const undo = editStack.pop();
          if (!undo) break;
          undo();
        } while (message.all === true);
        notify({ type: 'edited', edits: editStack.length });
        return { edits: editStack.length };
      }
      case 'stopScripts':
        return stopScripts();
      case 'look': {
        const found = clickables(document, eyes, message.limit);
        return { view: eyes.view(), cursor: cursor?.isConnected ? cursorAt : null, clickables: found.list, more: found.more } satisfies Look;
      }
      case 'aim':
        return aimAt((note) => aim(document, eyes, message.at, note), message.ring === true);
      case 'press': {
        if (!aimed?.target.isConnected) return { error: 'gone' };
        hideRing();
        startWatch(aimed.meant);
        ripple(aimed.point);
        return press(aimed, message.double === true);
      }
      case 'typeText': {
        const start = message.aimed ? (aimed?.target.isConnected ? aimed.target : null) : null;
        if (message.aimed && !start) return { error: 'no-field' };
        startWatch(start);
        return typeInto(document, start, message.text, message.append);
      }
      case 'pressKey':
        startWatch();
        return gently((note) => pressKey(document, eyes, message.key, note));
      case 'scrollPage': {
        hideRing();
        const over = cursor?.isConnected && cursorAt ? eyes.at(cursorAt.x, cursorAt.y) : null;
        return gently((note) => scrollPage(document, eyes, message.direction, message.pages, over && !isOurs(over) ? over : null, { pixels: message.pixels, note }));
      }
      case 'reveal': {
        hideRing();
        let el: Element | null;
        if (message.id) {
          const named = book.find(message.id);
          if ('stale' in named) return { error: 'stale', detail: named.stale } satisfies RevealAnswer;
          el = named;
        } else if (message.selector) {
          let all: Element[];
          try {
            all = everywhere(document, message.selector).filter((one) => !isOurs(one));
          } catch {
            return { error: 'bad-selector' } satisfies RevealAnswer;
          }
          if (!all.length) return { error: 'none' } satisfies RevealAnswer;
          el = all.find((one) => eyes.box(one)) ?? null;
          if (!el) return { error: 'hidden', detail: String(all.length) } satisfies RevealAnswer;
        } else if (message.text) {
          el = findByText(document, eyes, message.text);
          if (!el) return { error: 'none' } satisfies RevealAnswer;
        } else if (typeof message.y === 'number') {
          const y = message.y;
          return gently((note): RevealAnswer => scrollToPlace(document, eyes, y, note));
        } else {
          return { error: 'nothing-given' } satisfies RevealAnswer;
        }
        const shown = el;
        return Promise.resolve(gently((note): RevealAnswer => reveal(eyes, shown, note))).then((done) => {
          if ('error' in done) return done;
          // A ring around it: this is what was found.
          showRing(shown);
          return { ...done, id: book.name(shown) };
        });
      }
      case 'present':
        return present(document, eyes, message.text, message.selector);
      case 'goBack':
        startWatch();
        history.back();
        return true;
      case 'after': {
        const did = watch?.report();
        const seen: AfterAction = {
          watched: watch !== null,
          changed: watch?.changed() ?? false,
          url: location.href,
          title: document.title,
          ...(namesChanges(did) ? { did } : {}),
        };
        watch?.stop();
        watch = null;
        return seen;
      }
      case 'hidePointer':
        hidePointer();
        return true;
      case 'searchResults':
        return searchResults(document, message.limit);
      case 'turnedAway':
        return turnedAway(document);
      case 'readPage': {
        const page = pageMarkdown(document);
        return {
          url: location.href,
          title: page.title,
          challenge: challenged(document, page.text),
          ...slicePage(page.text, message.offset, message.budget, message.query),
        } satisfies PageRead;
      }
      case 'listElements':
        return { url: location.href, title: document.title, ...book.list(message.limit) } satisfies PageElements;
      case 'aimElement': {
        const el = book.find(message.id);
        // A name that no longer holds is turned down: never tried on what sits there now.
        if ('stale' in el) return { error: 'stale', detail: el.stale };
        return aimAt((note) => aimElement(eyes, el, 1, note), message.ring === true);
      }
      case 'extract': {
        const found = message.selector ? query(message.selector) : [document.documentElement];
        if (!found) return { error: 'bad-selector' } satisfies Extracted;
        try {
          return { total: found.length, rows: extractRows(found, message.fields, message.from, message.limit) } satisfies Extracted;
        } catch {
          return { error: 'bad-field' } satisfies Extracted; // a field's selector or pattern is not valid
        }
      }
    }
  }

  browser.runtime.onMessage.addListener((message: ToPage, _sender, sendResponse) => {
    const answer = handle(message);
    if (!(answer instanceof Promise)) {
      sendResponse(answer ?? true);
      return;
    }
    // The cursor takes a moment to travel: the answer follows when it has arrived.
    void answer.then(
      (value) => sendResponse(value ?? true),
      () => sendResponse(null),
    );
    return true;
  });

  // The side panel holds a connection open while it is looking at this tab.
  // When it goes away (closed, or switched to another tab), tidy up.
  let lines = 0;
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== 'sitejanitor') return;
    lines++;
    port.onDisconnect.addListener(() => {
      lines--;
      stopPick();
      stopRecord();
      setMarks([]);
      setHover(null);
      // The panel also lets go for a moment when it looks at the page afresh: the cursor stays for that.
      setTimeout(() => {
        if (lines === 0) hidePointer();
      }, 1500);
    });
  });
}
