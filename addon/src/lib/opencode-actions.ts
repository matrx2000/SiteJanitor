import { readId, type Stale } from './element-ids';
import { ActionError, type BrowserName, PROTOCOL } from './opencode';
import { changesText, type PageChanges } from './page-changes';
import type { Present } from './page-find';
import { READ_CHARS, READ_CHARS_MAX, READ_CHARS_MIN } from './page-markdown';
import type { RunResult } from './page-script';
import { type AimProblem, type AimReport, DIRECTIONS, type Direction, isKey, KEY_COMBOS, KEY_NAMES, type KeyPressed, type Pressed, type Scrolled, type Typed, type TypeProblem } from './pointer';
import { MAX_FIELDS } from './selector';
import { readField } from './tools';
import type { AfterAction, Extracted, Field, Look, PageElements, PageInfo, PageRead, RevealAnswer, ToPage } from './types';
import { ENGINES, type SearchEngine, type SearchResult, webAddress } from './web';

/**
 * What the add-on carries out for OpenCode (see opencode.ts): searching,
 * opening and reading pages, listing what can be clicked, clicking and
 * typing, bringing something into the window, waiting for the page, pulling
 * out data, running JavaScript, taking a picture.
 *
 * Each action is the add-on's own way of doing it: the same page script,
 * cursor, search engines and code runner the assistant in the panel uses.
 * No model is asked anything here, and the user is asked nothing: OpenCode's
 * model decides, and OpenCode asks the user before a click or code.
 *
 * It works only in tabs OpenCode opened, which live in a window of their
 * own. The user's other tabs are never read, changed or closed.
 *
 * Nothing of the browser is in here: that is handed in (Hands), so the
 * actions can be tested without one.
 */

/** A tab of OpenCode's window. */
export interface TabFacts {
  id: number;
  url: string;
  title: string;
  /** It is the tab in front of that window. */
  active: boolean;
  loading: boolean;
}

export interface Picture {
  mime: string;
  /** The picture, in base64. */
  data: string;
  width: number;
  height: number;
}

/** What the actions need from the browser. */
export interface Hands {
  about(): { browser: BrowserName; addon: string };
  /** Whether the add-on may see every site ("On every site, automatically"). */
  allSites(): Promise<boolean>;
  /** Whether it may see the site at this address. */
  maySee(url: string): Promise<boolean>;
  /** The tabs of OpenCode's window, in the order they stand. Empty when there is no such window. */
  tabs(): Promise<TabFacts[]>;
  /** Open an address in a new tab of OpenCode's window, which is opened when there is none. Null: the browser would not. */
  open(url: string): Promise<number | null>;
  /** Load another address in one of those tabs. False: the browser would not. */
  load(tabId: number, url: string): Promise<boolean>;
  close(tabId: number): Promise<void>;
  /** Bring a tab to the front of OpenCode's window. `attention`: and have the window ask for the user's eye. */
  show(tabId: number, attention?: boolean): Promise<void>;
  /** Make sure the page script runs in the tab. Null: the page cannot be reached. */
  attach(tabId: number): Promise<PageInfo | null>;
  /** Ask the page script something. Null: no answer. */
  ask<R>(tabId: number, message: ToPage): Promise<R | null>;
  runScript(tabId: number, code: string, limit: number): Promise<RunResult | null>;
  /** A picture of the tab, its longer side at most `maxSide` pixels. Null: the browser would not take one. */
  picture(tabId: number, maxSide: number): Promise<Picture | null>;
  /** The search engine the user chose on the Settings tab. */
  engine(): Promise<SearchEngine>;
}

/** No more tabs than this stay open in OpenCode's window: the oldest are closed. */
export const MAX_TABS = 12;
/** How long a page is given to load before it is worked on as far as it has come. */
const LOAD_PATIENCE = 15_000;
/** The most characters of rows one extract gives back, and of one value in them. */
const EXTRACT_CHARS = 12_000;
const VALUE_CHARS = 500;
/** The most characters of what code returns. */
const RESULT_CHARS = 8000;

export const ACTIONS = ['status', 'search', 'open', 'read', 'elements', 'act', 'wait', 'extract', 'run_js', 'snapshot', 'tabs', 'close'] as const;
export const ACT_KINDS = ['click', 'type', 'key', 'scroll', 'show', 'wait', 'move', 'back'] as const;
type ActKind = (typeof ACT_KINDS)[number];

const ACT_ALIASES: Record<string, ActKind> = {
  press: 'key',
  keypress: 'key',
  key_press: 'key',
  press_key: 'key',
  hover: 'move',
  point: 'move',
  go_back: 'back',
  fill: 'type',
  scroll_to: 'show',
  scrollto: 'show',
  scroll_into_view: 'show',
  reveal: 'show',
  find: 'show',
  wait_for: 'wait',
  waitfor: 'wait',
  wait_until: 'wait',
};

/** How long a wait lasts unless it says otherwise, and the least and most it may ask for, in seconds. */
const WAIT_SECONDS = 10;
const WAIT_SECONDS_MAX = 100;
/** How often the page is looked at while waiting, in milliseconds. */
const WAIT_STEP = 250;

type Args = Record<string, unknown>;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const str = (args: Args, name: string) => (typeof args[name] === 'string' ? (args[name] as string) : '');
function whole(args: Args, name: string, fallback: number, min: number, max: number): number {
  const value = typeof args[name] === 'string' && (args[name] as string).trim() !== '' ? Number(args[name]) : args[name];
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}

const bad = (message: string) => new ActionError('BAD_REQUEST', message);

/** What an `act` request is to do, however the model wrote it. */
function actKind(args: Args): ActKind | undefined {
  const named = str(args, 'action').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return (ACT_KINDS as readonly string[]).includes(named) ? (named as ActKind) : ACT_ALIASES[named];
}

/** How many seconds a wait is to last at most. */
const waitSeconds = (args: Args) => whole(args, args.timeout !== undefined ? 'timeout' : 'seconds', WAIT_SECONDS, 1, WAIT_SECONDS_MAX);

/**
 * How long a request is known to need, in milliseconds, when that can be more
 * than a request gets by itself: a wait lasts as long as it says, and the
 * answer needs a moment more. Undefined for everything else.
 */
export function timeNeeded(action: string, args: Record<string, unknown>): number | undefined {
  const waits = action === 'wait' || (action === 'act' && actKind(args) === 'wait');
  return waits ? waitSeconds(args) * 1000 + 10_000 : undefined;
}

/** Stop here when the request was cancelled, took too long, or the line dropped. */
function alive(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new ActionError('CANCELLED', 'Cancelled.');
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  alive(signal);
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason instanceof Error ? signal.reason : new ActionError('CANCELLED', 'Cancelled.'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });
}

const STALE: Record<Stale | 'hidden', (id: string) => string> = {
  unknown: (id) => `There is no element ${id} on this page: the name is from a page that was open before, or was never given out.`,
  gone: (id) => `Element ${id} is no longer on the page: the page has changed.`,
  changed: (id) => `Element ${id} says something else now than when it was listed: the page has changed.`,
  hidden: (id) => `Element ${id} is no longer shown on the page: it is hidden now.`,
};
const stale = (id: string, why: Stale | 'hidden') => new ActionError('STALE_ELEMENT', `${STALE[why](id)} Nothing was done. List the elements again (elements) and use a name from the new list.`);

const NO_ACCESS = () =>
  new ActionError(
    'NO_ACCESS',
    'SiteJanitor may not see this site, so it cannot read or use the page. The user has to open SiteJanitor in the browser and choose "On every site, automatically" on its Settings tab (or under the shield at the top). Tell the user: nothing else gets past this.',
  );
const UNREACHABLE = () =>
  new ActionError('UNREACHABLE', 'The page in this tab cannot be reached: it did not load (a wrong address, or a site that does not answer), or it is no web page (a PDF, a download, a page of the browser itself).');
const NEEDS_USER = (tabId: number) =>
  new ActionError(
    'NEEDS_USER',
    `A check for robots (a CAPTCHA) is in the way in tab ${tabId}. It is not to be got around: ask the user to deal with it in the browser window, in the tab that is now in front of OpenCode's window, and then try again.`,
  );

/** The actions, ready to be asked for: `run(action, args, signal)` gives the result or throws an ActionError. */
export function createActions(hands: Hands): (action: string, args: Args, signal: AbortSignal) => Promise<unknown> {
  /** The tab searches are made in: one tab, used again, instead of one for every search. */
  let searchTab: number | null = null;

  /** One thing at a time in a tab: a click that is on its way is not overtaken by the next. */
  const lines = new Map<string, Promise<void>>();
  function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
    const mine = (lines.get(key) ?? Promise.resolve()).then(work, work);
    const tail = mine.then(
      () => {},
      () => {},
    );
    lines.set(key, tail);
    void tail.then(() => {
      if (lines.get(key) === tail) lines.delete(key);
    });
    return mine;
  }

  const shown = (tab: TabFacts) => ({ tabId: tab.id, url: tab.url, title: tab.title, ...(tab.active ? { active: true } : {}) });

  /** The tab a request names, when it is one of OpenCode's. */
  async function ownTab(args: Args): Promise<TabFacts> {
    const given = typeof args.tabId === 'string' && args.tabId.trim() !== '' ? Number(args.tabId) : args.tabId;
    if (typeof given !== 'number' || !Number.isInteger(given)) throw bad('Give tabId: the number of a tab that open or search gave back.');
    const tab = (await hands.tabs()).find((one) => one.id === given);
    if (!tab) {
      throw new ActionError('NO_TAB', `There is no tab ${given} among the tabs OpenCode opened: it was closed, or it is one of the user's own, which are not touched. Open the address again (open), or see which tabs there are (tabs).`);
    }
    return tab;
  }

  /** Wait until a tab has loaded its page, or has had its time. Null: the tab is gone. */
  async function loaded(tabId: number, signal: AbortSignal): Promise<TabFacts | null> {
    for (let waited = 0; ; waited += 250) {
      const tab = (await hands.tabs()).find((one) => one.id === tabId);
      if (!tab || !tab.loading || waited >= LOAD_PATIENCE) return tab ?? null;
      await sleep(250, signal);
    }
  }

  /** The page in a tab, with the page script running in it. Throws when it cannot be reached. */
  async function reach(tab: TabFacts, signal: AbortSignal): Promise<PageInfo> {
    const now = tab.loading ? await loaded(tab.id, signal) : tab;
    if (!now) throw new ActionError('NO_TAB', `Tab ${tab.id} was closed.`);
    const info = await hands.attach(tab.id);
    if (info) return info;
    throw (await hands.maySee(now.url || 'https://example.invalid/')) ? UNREACHABLE() : NO_ACCESS();
  }

  /** Close the oldest tabs when there are more than MAX_TABS, sparing `keep`. Gives back which. */
  async function tidy(keep: number): Promise<number[]> {
    const tabs = await hands.tabs();
    const closed: number[] = [];
    for (const tab of tabs) {
      if (tabs.length - closed.length <= MAX_TABS) break;
      if (tab.id === keep || tab.id === searchTab) continue;
      await hands.close(tab.id);
      closed.push(tab.id);
    }
    return closed;
  }

  /**
   * After a click, a key or text: wait until the page has come to rest, on
   * whichever page that now is, and say where things stand.
   */
  async function settle(tabId: number, before: string, signal: AbortSignal) {
    // A page that is going to load another one has begun to by now.
    await sleep(400, signal);
    const tab = await loaded(tabId, signal);
    if (!tab) return { changed: true, moved: true, url: '', title: '', note: 'The tab was closed by what was done.' };
    const seen = await hands.ask<AfterAction | true>(tabId, { type: 'after' });
    if (seen && seen !== true && seen.watched && seen.url === before) {
      // What left the page, came or changed, by name: so that nobody has to look again to know what a click did.
      return { changed: seen.changed, moved: false, url: seen.url, title: seen.title, ...(seen.did ? { changes: seen.did } : {}) };
    }
    // Another page, or another address of this one.
    const info = await hands.attach(tabId);
    return {
      changed: true,
      moved: true,
      url: info?.url ?? tab.url,
      title: info?.title ?? tab.title,
      ...(info ? {} : { readable: false, note: 'Another page is open in the tab now, and it cannot be reached.' }),
    };
  }

  /** Move the cursor to the element with this name. Throws STALE_ELEMENT when the name no longer holds. */
  async function aimAt(tabId: number, args: Args, ring: boolean): Promise<AimReport> {
    const id = readId(args.elementId);
    if (!id) throw bad('Give elementId: a name from the list that elements gave back, such as "e7".');
    const aim = await hands.ask<AimReport | { error: AimProblem | 'stale'; detail?: string }>(tabId, { type: 'aimElement', id, ring });
    if (!aim) throw UNREACHABLE();
    if (!('error' in aim)) return aim;
    if (aim.error === 'stale') throw stale(id, (aim.detail as Stale) ?? 'unknown');
    if (aim.error === 'hidden') throw stale(id, 'hidden');
    throw new ActionError('FAILED', `Element ${id} could not be pointed at.`);
  }

  const aimNotes = (aim: AimReport) =>
    [aim.scrolled ? 'The page was scrolled to bring it into the window.' : '', aim.covered ? `Something lies over it (${aim.covered}).` : '', aim.frame ? 'It is a page of another site shown inside this one: what is in it cannot be reached.' : ''].filter(Boolean);

  /**
   * Wait until the page shows a text or an element, or until it no longer
   * does (`gone`). The page is looked at a few times a second, on whichever
   * page the tab then holds: a click may have loaded another one meanwhile.
   * Running out of time is an answer, not an error.
   */
  async function waitFor(args: Args, signal: AbortSignal) {
    const text = str(args, 'text').replace(/\s+/g, ' ').trim();
    const selector = str(args, 'selector').trim();
    if (!text && !selector) throw bad('Give what to wait for: text (words the page shows), selector (a CSS selector), or both.');
    const gone = args.gone === true || /^(gone|disappears?|absent|hidden|removed)$/.test(str(args, 'until').trim().toLowerCase());
    const seconds = waitSeconds(args);
    const tab = await ownTab(args);
    const thing = [text ? `the text ${JSON.stringify(clip(text, 80))}` : '', selector ? `an element for \`${clip(selector, 80)}\`` : ''].filter(Boolean).join(' and ');

    return inTurn(`tab:${tab.id}`, async () => {
      const started = Date.now();
      let seen: Exclude<Present, { error: string }> | null = null;
      let now = tab;
      let met = false;
      for (;;) {
        const found = (await hands.tabs()).find((one) => one.id === tab.id);
        if (!found) throw new ActionError('NO_TAB', `Tab ${tab.id} was closed.`);
        now = found;
        let answer = now.loading ? null : await hands.ask<Present>(tab.id, { type: 'present', text, selector });
        // Another page may be open in the tab by now: the page script is started in it.
        if (!answer && !now.loading && (await hands.attach(tab.id))) answer = await hands.ask<Present>(tab.id, { type: 'present', text, selector });
        if (answer && 'error' in answer) throw new ActionError('BAD_SELECTOR', `\`${selector}\` is not a valid CSS selector.`);
        seen = answer;
        if (seen) {
          const shown = seen.shown ?? 0;
          met = gone ? (!text || seen.text !== true) && (!selector || shown === 0) : (!text || seen.text === true) && (!selector || shown > 0);
        }
        if (met || Date.now() - started >= seconds * 1000) break;
        await sleep(WAIT_STEP, signal);
      }
      const waited = Date.now() - started;
      const after = `after ${Math.round(waited / 100) / 10} seconds`;
      const info = seen ? await hands.attach(tab.id) : null;
      return {
        tabId: tab.id,
        met,
        waited,
        done: met
          ? gone
            ? `The page no longer shows ${thing}, ${after}.`
            : `The page shows ${thing}, ${after}.`
          : gone
            ? `Waited ${seconds} seconds: the page still shows ${thing}.`
            : `Waited ${seconds} seconds: the page does not show ${thing}.`,
        url: info?.url ?? now.url,
        title: info?.title ?? now.title,
        ...(selector && seen ? { shown: seen.shown ?? 0 } : {}),
        ...(seen ? {} : { readable: false, note: 'The page in the tab could not be reached while waiting: it did not load, or SiteJanitor may not see it.' }),
      };
    });
  }

  async function act(args: Args, signal: AbortSignal) {
    const kind = actKind(args);
    if (!kind) throw bad(`action must be one of ${ACT_KINDS.join(', ')}.`);
    // Waiting needs no page that can be reached yet: it may still be on its way.
    if (kind === 'wait') return waitFor(args, signal);
    const tab = await ownTab(args);

    return inTurn(`tab:${tab.id}`, async () => {
      const page = await reach(tab, signal);
      const tabsBefore = new Set((await hands.tabs()).map((one) => one.id));
      const ask = <R,>(message: ToPage) => hands.ask<R>(tab.id, message);
      const notes: string[] = [];
      let done: string;
      const more: Record<string, unknown> = {};

      /** Where things stand afterwards, with any tab the action opened. `what`: how the thing that was acted on is called. */
      const finish = async (now: Record<string, unknown>, what = 'It') => {
        const opened = (await hands.tabs()).filter((one) => !tabsBefore.has(one.id)).map(shown);
        const told = changesText(now.changes as PageChanges | undefined, what);
        const note = [...notes, told, typeof now.note === 'string' ? now.note : ''].filter(Boolean).join(' ');
        return { tabId: tab.id, done, ...more, ...now, ...(opened.length ? { opened } : {}), ...(note ? { note } : {}) };
      };

      switch (kind) {
        case 'click': {
          const aim = await aimAt(tab.id, args, false);
          if (aim.disabled) throw new ActionError('FAILED', `${aim.what} is switched off (disabled): it cannot be clicked now.`);
          alive(signal);
          const double = args.double === true;
          // No answer: the click took the page away before it could give one.
          const pressed = (await ask<Pressed | { error: 'gone' }>({ type: 'press', double })) ?? {};
          if ('error' in pressed) throw stale(readId(args.elementId)!, 'gone');
          if (pressed.disabled) throw new ActionError('FAILED', `${aim.what} is switched off (disabled): it cannot be clicked now.`);
          done = `${double ? 'Double-clicked' : 'Clicked'} ${aim.what}.`;
          notes.push(...aimNotes(aim));
          if (aim.link) more.link = aim.link;
          if (pressed.ticked !== undefined) more.ticked = pressed.ticked;
          if (pressed.focused) notes.push('It has the text cursor now.');
          if (pressed.list) notes.push('It is a drop-down list, which does not open for a click: choose its option with action "type", giving the text of the option.');
          if (pressed.file) notes.push('It is a file chooser, which only the user can open.');
          const now = await settle(tab.id, page.url, signal);
          if (!now.changed && !now.moved && !notes.length) {
            notes.push(aim.plain ? 'Nothing on the page changed. This is no link or button as far as its HTML tells: click the link or button itself.' : 'Nothing on the page changed, as far as can be told.');
          }
          return finish(now, 'What was clicked');
        }

        case 'type': {
          if (typeof args.text !== 'string') throw bad('Give text: what to type.');
          const text = args.text;
          const onElement = args.elementId !== undefined && args.elementId !== null && args.elementId !== '';
          if (onElement) {
            const aim = await aimAt(tab.id, args, false);
            if (aim.field === 'password') throw new ActionError('FORBIDDEN', 'That is a password field. Passwords are not typed for anybody: the user types them in the browser.');
            notes.push(...aimNotes(aim));
          }
          alive(signal);
          const typed = await ask<Typed | { error: TypeProblem; detail?: string }>({ type: 'typeText', text, append: args.append === true, aimed: onElement });
          if (!typed) throw UNREACHABLE();
          if ('error' in typed) {
            const what = typed.detail ?? 'That';
            switch (typed.error) {
              case 'password':
                throw new ActionError('FORBIDDEN', 'That is a password field. Passwords are not typed for anybody: the user types them in the browser.');
              case 'no-field':
                throw bad(onElement ? `${what} is not a field to type into. Give the field itself: an input, a text area, a drop-down list.` : 'No field has the text cursor. Give elementId: the field to type into.');
              case 'not-typed':
                throw bad(`${what} is not typed into. Use action "click" on it.`);
              case 'locked':
                throw new ActionError('FAILED', `${what} does not take input now: it is read-only or switched off.`);
              case 'no-option':
                throw bad(`The list has no option like ${JSON.stringify(clip(text, 40))}. Its options: ${typed.detail || 'none'}.`);
            }
          }
          done = typed.chose !== undefined ? `Chose the option ${JSON.stringify(typed.chose)} in ${typed.what}.` : `Typed into ${typed.what}. It now holds ${JSON.stringify(typed.value)}.`;
          if (args.enter === true) {
            alive(signal);
            const key = await ask<KeyPressed | { error: 'unknown-key' }>({ type: 'pressKey', key: 'Enter' });
            done += key && !('error' in key) && key.effect === 'submit' ? ' Pressed Enter, which sent the form.' : ' Pressed Enter.';
          }
          return finish(await settle(tab.id, page.url, signal), 'The field');
        }

        case 'key': {
          const key = (str(args, 'key') || str(args, 'text')).trim();
          if (!isKey(key)) throw bad(`Give key: one of ${KEY_NAMES.join(', ')}. ${KEY_COMBOS} For text, use action "type".`);
          alive(signal);
          // No answer from the page: the key took it away at once.
          const pressed = await ask<KeyPressed | { error: 'unknown-key' }>({ type: 'pressKey', key });
          if (pressed && 'error' in pressed) throw bad(`There is no key "${clip(key, 20)}" here.`);
          const effect: Record<KeyPressed['effect'], string> = {
            none: '',
            submit: ' That sent the form it is in.',
            click: ' That pressed it.',
            focus: ` The focus moved to ${pressed?.now ?? 'the next field'}.`,
            scroll: ' The page scrolled.',
            option: ` The list now shows ${JSON.stringify(pressed?.now ?? '')}.`,
            select: pressed?.on ? ' That selected everything in it.' : ' That selected everything on the page.',
          };
          done = pressed ? `Pressed ${pressed.key}${pressed.on ? ` on ${pressed.on}` : ' (nothing had the text cursor)'}.${effect[pressed.effect]}` : `Pressed ${key}.`;
          if (pressed?.combo) {
            notes.push("The page's code was told of the keys. What the browser itself does for such a combination (its find bar, pasting, a new tab or window) cannot be set off from inside a page.");
          }
          return finish(await settle(tab.id, page.url, signal));
        }

        case 'scroll': {
          const direction = (str(args, 'direction').trim().toLowerCase() || 'down') as Direction;
          if (!DIRECTIONS.includes(direction)) throw bad(`direction must be one of ${DIRECTIONS.join(', ')}.`);
          const pages = typeof args.pages === 'number' && Number.isFinite(args.pages) ? args.pages : 1;
          // A step of its own size, in pixels, instead of windowfuls.
          const pixels = typeof args.pixels === 'number' && Number.isFinite(args.pixels) && args.pixels > 0 ? args.pixels : null;
          // With an element: the cursor goes over it, and what scrolls is the part of the page it is in.
          if (args.elementId !== undefined && args.elementId !== null && args.elementId !== '') await aimAt(tab.id, args, false);
          alive(signal);
          const scrolled = await ask<Scrolled>({ type: 'scrollPage', direction, pages, pixels });
          if (!scrolled) throw UNREACHABLE();
          // Pages that load more as they are scrolled have begun to by the next step.
          if (scrolled.moved) await sleep(350, signal);
          done = scrolled.moved ? `Scrolled ${direction === 'top' || direction === 'bottom' ? `to the ${direction}` : direction} by ${scrolled.moved} pixels.` : 'Nothing moved: it is at its end already.';
          if (scrolled.inner) notes.push(`What scrolled is a part of the page with a scroll bar of its own, ${scrolled.inner.what}.`);
          if (scrolled.moved) notes.push('Other elements are in the window now: list them again.');
          return finish({ changed: scrolled.moved > 0, moved: false, url: page.url, title: page.title, view: scrolled.view });
        }

        case 'show': {
          const given = args.elementId !== undefined && args.elementId !== null && args.elementId !== '';
          const id = given ? readId(args.elementId) : null;
          if (given && !id) throw bad('elementId must be a name from the list that elements gave back, such as "e7".');
          const selector = str(args, 'selector').trim();
          const text = str(args, 'text').replace(/\s+/g, ' ').trim();
          const y = typeof args.y === 'number' && Number.isFinite(args.y) ? args.y : null;
          if (!id && !selector && !text && y === null) {
            throw bad('Give what to bring into the window: elementId, selector (a CSS selector), text (words it holds), or y (pixels from the top of the page).');
          }
          alive(signal);
          const found = await ask<RevealAnswer>({ type: 'reveal', ...(id ? { id } : selector ? { selector } : text ? { text } : { y: y! }) });
          if (!found) throw UNREACHABLE();
          if ('error' in found) {
            switch (found.error) {
              case 'stale':
                throw stale(id ?? '', (found.detail as Stale) ?? 'unknown');
              case 'bad-selector':
                throw new ActionError('BAD_SELECTOR', `\`${selector}\` is not a valid CSS selector.`);
              case 'hidden':
                throw new ActionError('FAILED', id ? STALE.hidden(id) : `\`${selector}\` matches ${found.detail ?? 'something'}, but nothing that is shown on the page: it is hidden, or not opened yet (a menu, a tab).`);
              case 'none':
                throw new ActionError('FAILED', selector ? `\`${selector}\` matches nothing on this page.` : `The page shows no text ${JSON.stringify(clip(text, 80))}. It may come only after something is clicked or loaded: see wait.`);
              default:
                throw bad('Give what to bring into the window: elementId, selector, text or y.');
            }
          }
          const went = 'what' in found ? found.moved : found.moved > 0;
          // Pages that load more as they are scrolled have begun to by the next step.
          if (went) await sleep(350, signal);
          if ('what' in found) {
            done = went ? `Scrolled to ${found.what}: it is in the window now, with a ring around it for the user to see.` : `${found.what} is in the window already, with a ring around it for the user to see.`;
            if (found.id) more.elementId = found.id;
            more.x = found.x;
            more.y = found.y;
          } else {
            done = went ? `Scrolled to ${found.view.scrollY} pixels from the top of the page.` : 'Nothing moved: the page stands there already, or is no longer than that.';
          }
          if (went) notes.push('Other elements are in the window now: list them again.');
          return finish({ changed: went, moved: false, url: page.url, title: page.title, view: found.view });
        }

        case 'move': {
          const aim = await aimAt(tab.id, args, true);
          // What coming over it sets off (a menu that opens) has shown by now.
          await sleep(250, signal);
          const seen = await ask<AfterAction | true>({ type: 'after' });
          done = `The cursor is over ${aim.what}, with a ring around it for the user to see.`;
          notes.push(...aimNotes(aim));
          if (aim.link) more.link = aim.link;
          return finish({ changed: seen !== null && seen !== true && seen.changed, moved: false, url: page.url, title: page.title });
        }

        case 'back': {
          alive(signal);
          if (!(await ask({ type: 'goBack' }))) throw UNREACHABLE();
          const now = await settle(tab.id, page.url, signal);
          done = now.moved || now.changed ? 'Went back a page.' : 'Nothing happened: there is no earlier page in this tab.';
          return finish(now);
        }
      }
    });
  }

  /** The fields a request gives: a list of { name, selector, take, attr, pattern }, or just { name: selector }. */
  function fieldsOf(given: unknown): Field[] {
    if (given === undefined || given === null) return [];
    const list = Array.isArray(given)
      ? given
      : typeof given === 'object'
        ? Object.entries(given as Args).map(([name, selector]) => (typeof selector === 'string' ? { name, selector } : { ...(selector as object), name }))
        : null;
    if (!list) throw bad('fields must be a list of { name, selector }, or an object of name: selector.');
    if (list.length > MAX_FIELDS) throw bad(`At most ${MAX_FIELDS} fields.`);
    const taken = new Set<string>();
    return list.map((raw, at) => {
      const field = readField(raw, at, taken);
      if (typeof field === 'string') throw bad(field);
      return field;
    });
  }

  return async (action, args, signal) => {
    alive(signal);
    switch (action) {
      case 'status':
        return { protocol: PROTOCOL, ...hands.about(), allSites: await hands.allSites(), tabs: (await hands.tabs()).map(shown) };

      case 'tabs':
        return { tabs: (await hands.tabs()).map(shown) };

      case 'close': {
        const tabs = args.all === true ? await hands.tabs() : [await ownTab(args)];
        for (const tab of tabs) await hands.close(tab.id);
        return { closed: tabs.map((tab) => tab.id) };
      }

      case 'open': {
        const given = str(args, 'url');
        const url = webAddress(given);
        if (!url) throw new ActionError('BAD_URL', given.trim() ? `"${clip(given.trim(), 80)}" is not an address that can be opened: only http:// and https:// are.` : 'Give url: the address to open.');
        let tabId: number | null;
        if (args.tabId !== undefined && args.tabId !== null) {
          tabId = (await ownTab(args)).id;
          if (!(await hands.load(tabId, url))) throw new ActionError('FAILED', 'The browser did not load the address.');
        } else {
          tabId = await hands.open(url);
          if (tabId === null) throw new ActionError('FAILED', 'The browser did not open the tab.');
        }
        const id = tabId;
        return inTurn(`tab:${id}`, async () => {
          await sleep(300, signal);
          const tab = await loaded(id, signal);
          if (!tab) throw new ActionError('NO_TAB', `Tab ${id} was closed before its page had loaded.`);
          const closed = await tidy(id);
          const info = await hands.attach(id);
          if (!info && !(await hands.maySee(url))) throw NO_ACCESS();
          return {
            tabId: id,
            url: info?.url ?? (tab.url || url),
            title: info?.title ?? tab.title,
            ...(tab.loading ? { loading: true } : {}),
            ...(info ? {} : { readable: false, note: 'The tab is open, but there is nothing in it that can be read: the page did not load, or it is no web page (a PDF, a download).' }),
            ...(closed.length ? { closed, closedNote: `OpenCode's window holds ${MAX_TABS} tabs at most: the oldest were closed.` } : {}),
          };
        });
      }

      case 'search': {
        const query = str(args, 'query').replace(/\s+/g, ' ').trim();
        if (!query) throw bad('Give query: what to search for.');
        const wanted = str(args, 'engine').trim().toLowerCase();
        const chosen = await hands.engine();
        let engine: SearchEngine;
        if (!wanted || wanted === chosen.id) engine = chosen;
        else if (Object.hasOwn(ENGINES, wanted)) engine = ENGINES[wanted as keyof typeof ENGINES];
        else throw bad(`engine must be one of ${Object.keys(ENGINES).join(', ')}${chosen.id === 'custom' ? ', custom' : ''}; or leave it out for the one the user chose (${chosen.name}).`);
        const limit = whole(args, 'limit', 8, 1, 20);

        return inTurn('search', async () => {
          const address = engine.address(query);
          let tabId = searchTab !== null && (await hands.tabs()).some((one) => one.id === searchTab) ? searchTab : null;
          if (tabId !== null && !(await hands.load(tabId, address))) tabId = null;
          if (tabId === null) {
            tabId = await hands.open(address);
            if (tabId === null) throw new ActionError('FAILED', 'The browser did not open the tab.');
            searchTab = tabId;
            await tidy(tabId);
          }
          const id = tabId;
          await sleep(300, signal);
          const tab = await loaded(id, signal);
          if (!tab) throw new ActionError('NO_TAB', 'The tab of the search was closed before its results had loaded.');
          const page = await reach(tab, signal);
          const read = async () => (await hands.ask<SearchResult[]>(id, { type: 'searchResults', limit })) ?? [];
          let results = await read();
          if (!results.length) {
            // Results that a script writes into the page come a moment later.
            await sleep(1200, signal);
            results = await read();
          }
          if (!results.length && (await hands.ask<boolean>(id, { type: 'turnedAway' })) === true) {
            await hands.show(id, true);
            throw NEEDS_USER(id);
          }
          return {
            tabId: id,
            engine: engine.name,
            query,
            url: page.url,
            results: results.map((result) => ({ title: result.title, url: result.url, snippet: result.text })),
            ...(results.length ? {} : { note: 'No results could be read from the page. The search may have found nothing: try other words, or read the page (read).' }),
          };
        });
      }

      case 'read': {
        const tab = await ownTab(args);
        return inTurn(`tab:${tab.id}`, async () => {
          await reach(tab, signal);
          const read = await hands.ask<PageRead>(tab.id, {
            type: 'readPage',
            offset: whole(args, 'offset', 0, 0, 1_000_000_000),
            budget: whole(args, 'maxChars', READ_CHARS, READ_CHARS_MIN, READ_CHARS_MAX),
            query: str(args, 'query').trim(),
          });
          if (!read) throw UNREACHABLE();
          if (read.challenge) {
            await hands.show(tab.id, true);
            throw NEEDS_USER(tab.id);
          }
          const note = read.picked
            ? 'The page is longer than one read gives back. These are the passages that matter for the query, with […] where text is left out. For the page in order, read it without a query.'
            : read.cut
              ? `The text was cut: this is ${read.offset} to ${read.nextOffset} of ${read.total} characters. Read on with offset ${read.nextOffset}.`
              : !read.text.trim()
                ? 'There is no text to read on this page. It may show its content as pictures, or only after something is clicked: see elements.'
                : '';
          return {
            tabId: tab.id,
            url: read.url,
            title: read.title,
            text: read.text,
            offset: read.offset,
            total: read.total,
            cut: read.cut,
            nextOffset: read.nextOffset,
            ...(note ? { note } : {}),
          };
        });
      }

      case 'elements': {
        const tab = await ownTab(args);
        return inTurn(`tab:${tab.id}`, async () => {
          await reach(tab, signal);
          const found = await hands.ask<PageElements>(tab.id, { type: 'listElements', limit: whole(args, 'limit', 60, 1, 200) });
          if (!found) throw UNREACHABLE();
          return {
            tabId: tab.id,
            url: found.url,
            title: found.title,
            view: found.view,
            elements: found.elements,
            more: found.more,
            ...(found.view.pageHeight > found.view.height + 1 ? { note: 'Only what is in the window now is listed. Scroll (act, action "scroll") and list again for the rest of the page.' } : {}),
          };
        });
      }

      case 'act':
        return act(args, signal);

      case 'wait':
        return waitFor(args, signal);

      case 'extract': {
        const selector = str(args, 'selector').trim();
        const fields = fieldsOf(args.fields);
        if (!selector && !fields.length) throw bad('Give selector (what to take, one row for each match), fields (the values to take), or both.');
        const from = whole(args, 'from', 0, 0, 10_000_000);
        const tab = await ownTab(args);
        return inTurn(`tab:${tab.id}`, async () => {
          const page = await reach(tab, signal);
          const found = await hands.ask<Extracted>(tab.id, { type: 'extract', selector, fields, from, limit: whole(args, 'limit', 50, 1, 200) });
          if (!found) throw UNREACHABLE();
          if ('error' in found) {
            throw new ActionError('BAD_SELECTOR', found.error === 'bad-selector' ? `\`${selector}\` is not a valid CSS selector.` : "One of the fields has a selector that is not valid CSS, or a pattern that is no regular expression.");
          }
          // As many rows as fit, and at least one.
          const rows: Record<string, string>[] = [];
          let used = 0;
          for (const row of found.rows) {
            const short = Object.fromEntries(Object.entries(row).map(([name, value]) => [name, clip(value, VALUE_CHARS)]));
            const size = JSON.stringify(short).length;
            if (rows.length && used + size > EXTRACT_CHARS) break;
            rows.push(short);
            used += size;
          }
          const next = from + rows.length;
          const cut = next < found.total;
          return { tabId: tab.id, url: page.url, total: found.total, from, rows, cut, nextFrom: cut ? next : null };
        });
      }

      case 'run_js': {
        const code = str(args, 'code');
        if (!code.trim()) throw bad('Give code: the JavaScript to run.');
        const tab = await ownTab(args);
        return inTurn(`tab:${tab.id}`, async () => {
          const page = await reach(tab, signal);
          alive(signal);
          const done = await hands.runScript(tab.id, code, RESULT_CHARS);
          if (!done) throw UNREACHABLE();
          if (done.blocked) throw new ActionError('BLOCKED', 'This page does not let added code run: its security policy (Content-Security-Policy) forbids it. Nothing was run.');
          const logs = done.logs.length ? ` It wrote to the console: ${done.logs.join(' | ')}` : '';
          if (!done.ok) throw new ActionError('JS_ERROR', `${done.error ?? 'The code failed.'}${logs} What it changed before that stays changed.`);
          return {
            tabId: tab.id,
            url: page.url,
            value: done.value,
            logs: done.logs,
            ...(done.pending ? { pending: true, note: 'The code started, and was still waiting for something after 8 seconds. What it returns later is lost.' } : {}),
          };
        });
      }

      case 'snapshot': {
        const tab = await ownTab(args);
        return inTurn(`tab:${tab.id}`, async () => {
          const page = await reach(tab, signal);
          const look = await hands.ask<Look>(tab.id, { type: 'look', limit: 0 });
          await hands.show(tab.id);
          alive(signal);
          const picture = await hands.picture(tab.id, whole(args, 'maxSide', 1024, 256, 1568));
          if (!picture) {
            throw new ActionError('NO_PICTURE', "The browser did not take a picture of this tab. Its window may be minimised, or SiteJanitor may lack the access for it (\"On every site, automatically\"). Work with read and elements instead.");
          }
          return {
            tabId: tab.id,
            url: page.url,
            title: page.title,
            ...picture,
            // How many of the picture's pixels make one of the window's, in which elements gives its places.
            ...(look ? { scale: Math.round((picture.width / Math.max(1, look.view.width)) * 1000) / 1000, view: look.view } : {}),
          };
        });
      }

      default:
        throw bad(`There is no action "${clip(action, 40)}". The actions are: ${ACTIONS.join(', ')}.`);
    }
  };
}
