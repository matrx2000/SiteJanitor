import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { elementBook, readId } from '../src/lib/element-ids';
import { extractRows } from '../src/lib/extract';
import { ActionError } from '../src/lib/opencode';
import { createActions, type Hands, MAX_TABS, type Picture, type TabFacts } from '../src/lib/opencode-actions';
import { type ChangeWatch, namesChanges, watchChanges } from '../src/lib/page-changes';
import { findByText, present } from '../src/lib/page-find';
import { challenged, pageMarkdown, slicePage } from '../src/lib/page-markdown';
import type { RunResult } from '../src/lib/page-script';
import { type Aim, aimElement, press, pressKey, reveal, typeInto } from '../src/lib/pointer';
import type { ToPage } from '../src/lib/types';
import { ENGINES, searchResults, turnedAway } from '../src/lib/web';
import { testEyes } from './panel';

const page = (html: string, title = 'Test page') => {
  document.title = title;
  document.body.innerHTML = html;
};

// ── Reading a page ─────────────────────────────────────────────────────────

describe('a page as Markdown', () => {
  it('keeps headings, links, lists, code and tables', () => {
    page(`
      <main>
        <h1>Release notes</h1>
        <p>See the <a href="https://docs.example/guide">guide</a> and <code>pip install x</code>.</p>
        <h2>Changes</h2>
        <ul><li>Faster <b>start</b></li><li>Fixes<ul><li>A crash</li></ul></li></ul>
        <ol><li>First</li><li>Second</li></ol>
        <pre><code class="language-python">import x
print(x.version)</code></pre>
        <table><tr><th>Version</th><th>Date</th></tr><tr><td>6.8</td><td>2 Oct</td></tr></table>
      </main>`);
    expect(pageMarkdown(document).text).toBe(
      [
        '# Release notes',
        '',
        'See the [guide](https://docs.example/guide) and `pip install x`.',
        '',
        '## Changes',
        '',
        '- Faster start',
        '- Fixes',
        '  - A crash',
        '',
        '1. First',
        '2. Second',
        '',
        '```python',
        'import x',
        'print(x.version)',
        '```',
        '',
        '| Version | Date |',
        '| --- | --- |',
        '| 6.8 | 2 Oct |',
      ].join('\n'),
    );
    expect(pageMarkdown(document).title).toBe('Test page');
  });

  it('leaves out what is not content, and what is hidden', () => {
    page(`
      <header>Site name</header>
      <nav><a href="/a">Menu</a></nav>
      <p>The text.</p>
      <p style="display: none">Not shown.</p>
      <p hidden>Hidden.</p>
      <aside>Related</aside>
      <button>Buy</button><input value="typed">
      <script>var secret = 1;</script><style>p { color: red }</style>
      <div data-sj-ui>SiteJanitor's own</div>
      <footer>Imprint</footer>`);
    expect(pageMarkdown(document).text).toBe('The text.');
  });

  it('does not change the page', () => {
    page('<nav>Menu</nav><p>Text <a href="/x">link</a></p><script>1</script>');
    const before = document.body.innerHTML;
    pageMarkdown(document);
    expect(document.body.innerHTML).toBe(before);
  });

  it('reads the main part when the page marks one that holds most of its text', () => {
    page(`<div>Cookie words</div><article><h1>Story</h1><p>${'Long text. '.repeat(60)}</p></article><div>More links</div>`);
    const { text } = pageMarkdown(document);
    expect(text.startsWith('# Story')).toBe(true);
    expect(text).not.toContain('Cookie words');
  });

  it('writes links to other pages only, with their whole address', () => {
    page('<p><a href="/next?page=2">Next</a> <a href="#top">Top</a> <a href="javascript:void(0)">Run</a> <a href="https://x.example/a(b)">x</a> <a href="https://bare.example/">https://bare.example/</a></p>');
    expect(pageMarkdown(document).text).toBe('[Next](http://localhost:3000/next?page=2) Top Run [x](https://x.example/a%28b%29) https://bare.example/');
  });

  it('keeps what a form holds: some sites put the whole page in one', () => {
    page('<form><h1>Catalogue</h1><p>Tents and bags.</p><input name="q"><button>Search</button></form>');
    expect(pageMarkdown(document).text).toBe('# Catalogue\n\nTents and bags.');
  });

  it('writes a quotation and a code block inside a list entry', () => {
    page('<blockquote><p>Said so.</p></blockquote><ul><li><p>Run:</p><pre>npm test</pre></li></ul>');
    expect(pageMarkdown(document).text).toBe(['> Said so.', '', '- Run:', '', '  ```', '  npm test', '  ```'].join('\n'));
  });
});

describe('reading a page a piece at a time', () => {
  const text = Array.from({ length: 40 }, (_, at) => `Line ${at} ${'x'.repeat(40)}`).join('\n');

  it('gives a page that fits whole', () => {
    expect(slicePage('Short.', 0, 1000)).toEqual({ text: 'Short.', offset: 0, total: 6, cut: false, nextOffset: null });
  });

  it('cuts at the end of a line, says so, and reads on from there without a gap', () => {
    const first = slicePage(text, 0, 500);
    expect(first.cut).toBe(true);
    expect(first.text.length).toBeLessThanOrEqual(500);
    expect(first.text.endsWith('x')).toBe(true);
    let all = first.text;
    for (let next = first.nextOffset; next !== null; ) {
      const piece = slicePage(text, next, 500);
      all += `\n${piece.text}`;
      next = piece.nextOffset;
    }
    expect(all).toBe(text);
  });

  it('closes a code block that is cut in two, and opens it again in the next piece', () => {
    const code = ['Intro', '```js', ...Array.from({ length: 30 }, (_, at) => `line${at}();`), '```', 'Outro'].join('\n');
    const first = slicePage(code, 0, 150);
    expect(first.text.endsWith('\n```')).toBe(true);
    const second = slicePage(code, first.nextOffset!, 5000);
    expect(second.text.startsWith('```js\n')).toBe(true);
    expect(second.text.endsWith('```\nOutro')).toBe(true);
  });

  it('cuts a long page down to the passages that matter for a query', () => {
    const long = ['# Start', 'An opening line.', ...Array.from({ length: 200 }, (_, at) => `Filler paragraph number ${at}.`), '# Install', 'Use the wheel for PySide6 here.', ...Array.from({ length: 200 }, (_, at) => `More filler ${at}.`)].join('\n');
    const picked = slicePage(long, 0, 1200, 'PySide6 wheel');
    expect(picked).toMatchObject({ cut: true, picked: true, nextOffset: null });
    expect(picked.text).toContain('Use the wheel for PySide6 here.');
    expect(picked.text).toContain('# Install');
    expect(picked.text.length).toBeLessThanOrEqual(1200);
  });

  it('takes an offset beyond the end as the end', () => {
    expect(slicePage('abc', 99, 100)).toMatchObject({ text: '', offset: 3, nextOffset: null, cut: false });
  });
});

describe('a check for robots in the way', () => {
  it('is seen when the page is that check and little else', () => {
    page('<h1>One more step</h1><div class="h-captcha"></div>');
    expect(challenged(document, pageMarkdown(document).text)).toBe(true);
    page('<p>Checking your browser</p>', 'Just a moment...');
    expect(challenged(document, pageMarkdown(document).text)).toBe(true);
  });

  it('is not seen on a page with plenty to read, or with only the badge of an unseen check', () => {
    page(`<article><p>${'A real article. '.repeat(120)}</p></article><form><div class="g-recaptcha"></div></form>`);
    expect(challenged(document, pageMarkdown(document).text)).toBe(false);
    page('<p>Short page.</p><div class="grecaptcha-badge"><iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe></div>');
    expect(challenged(document, pageMarkdown(document).text)).toBe(false);
    page('<p>Short page.</p>');
    expect(challenged(document, pageMarkdown(document).text)).toBe(false);
  });
});

// ── Naming what can be clicked ─────────────────────────────────────────────

describe('short names for what can be clicked', () => {
  const FORM = `
    <a href="https://shop.example/tents">Tents</a>
    <input type="text" name="q" value="bags" aria-label="Search">
    <input type="password" name="pw" value="hunter2" aria-label="Password">
    <input type="checkbox" name="news" checked aria-label="Newsletter">
    <select aria-label="Size"><option>Small</option><option selected>Large</option></select>
    <button>Send</button>`;

  it('lists links, fields and buttons, each with a name', () => {
    page(FORM);
    const { elements, more } = elementBook(document, testEyes(document)).list(60);
    expect(more).toBe(0);
    expect(elements.map((one) => one.id)).toEqual(['e1', 'e2', 'e3', 'e4', 'e5', 'e6']);
    expect(elements[0]).toMatchObject({ what: '<a> "Tents"', link: 'https://shop.example/tents' });
    expect(elements[1]).toMatchObject({ field: 'text', value: 'bags' });
    expect(elements[3]).toMatchObject({ field: 'tick', ticked: true });
    expect(elements[4]).toMatchObject({ field: 'choice', value: 'Large' });
  });

  it('never gives what a password field holds', () => {
    page(FORM);
    const { elements } = elementBook(document, testEyes(document)).list(60);
    expect(elements[2]).toMatchObject({ field: 'password' });
    expect(elements[2]).not.toHaveProperty('value');
    expect(JSON.stringify(elements)).not.toContain('hunter2');
  });

  it('lists as many as asked for, and says how many more there are', () => {
    page(FORM);
    expect(elementBook(document, testEyes(document)).list(2)).toMatchObject({ elements: [{ id: 'e1' }, { id: 'e2' }], more: 4 });
  });

  it('keeps the name of an element that is listed again, and names new ones anew', () => {
    page('<button>One</button><button>Two</button>');
    const book = elementBook(document, testEyes(document));
    book.list(60);
    document.body.insertAdjacentHTML('afterbegin', '<button>Zero</button>');
    expect(book.list(60).elements.map((one) => [one.id, one.what])).toEqual([
      ['e3', '<button> "Zero"'],
      ['e1', '<button> "One"'],
      ['e2', '<button> "Two"'],
    ]);
  });

  it('finds the element a name stands for, however the name is written', () => {
    page('<button>One</button><button>Two</button>');
    const book = elementBook(document, testEyes(document));
    book.list(60);
    const two = document.querySelectorAll('button')[1];
    for (const id of ['e2', 'E2', ' e2 ', '2', 2]) expect(book.find(id)).toBe(two);
    expect(readId('e07')).toBe('e7');
    for (const id of ['button', '', null, undefined, 'e', 'e2x', {}]) expect(readId(id)).toBeNull();
  });

  it('turns down a name that no longer holds, and says why', () => {
    page('<button>One</button><button>Two</button><button>Three</button>');
    const book = elementBook(document, testEyes(document));
    book.list(60);
    const [one, two] = Array.from(document.querySelectorAll('button'));
    one!.remove();
    two!.textContent = 'Delete everything';
    expect(book.find('e1')).toEqual({ stale: 'gone' });
    expect(book.find('e2')).toEqual({ stale: 'changed' });
    expect(book.find('e3')).toBeInstanceOf(Element);
    expect(book.find('e99')).toEqual({ stale: 'unknown' });
    expect(book.find('the first button')).toEqual({ stale: 'unknown' });
  });

  it('knows nothing of the names of another page', () => {
    page('<button>One</button>');
    elementBook(document, testEyes(document)).list(60);
    // A page that is opened gets a page script of its own, and with it a book of its own.
    expect(elementBook(document, testEyes(document)).find('e1')).toEqual({ stale: 'unknown' });
  });
});

describe('rows for a request', () => {
  it('gives the text of each match, with its link and picture when it has them', () => {
    page('<ul><li><a href="https://a.example/1">One</a></li><li>Two</li><li>Three</li></ul>');
    const items = Array.from(document.querySelectorAll('li'));
    expect(extractRows(items, [], 0, 2)).toEqual([{ text: 'One', url: 'https://a.example/1' }, { text: 'Two' }]);
    expect(extractRows(items, [], 2, 5)).toEqual([{ text: 'Three' }]);
  });

  it('gives only the fields when fields are named', () => {
    page('<div class="p"><b>Tent</b><i>€ 99</i></div><div class="p"><b>Bag</b><i>€ 12</i></div>');
    const fields = [
      { name: 'name', selector: 'b', take: 'text' as const, attr: '', pattern: '' },
      { name: 'price', selector: 'i', take: 'text' as const, attr: '', pattern: '(\\d+)' },
    ];
    expect(extractRows(Array.from(document.querySelectorAll('.p')), fields, 0, 10)).toEqual([
      { name: 'Tent', price: '99' },
      { name: 'Bag', price: '12' },
    ]);
  });
});

// ── The actions ────────────────────────────────────────────────────────────

/** The browser, for tests: tabs that are a list, and one page (this test's document) in every one of them. */
function testHands() {
  const eyes = testEyes(document);
  let book = elementBook(document, eyes);
  let aimed: Aim | null = null;
  let before = '';
  let watch: ChangeWatch | null = null;
  const state = {
    tabs: [] as TabFacts[],
    nextId: 1,
    /** SiteJanitor may see every site. */
    access: true,
    /** The pages can be reached. */
    reachable: true,
    closed: [] as number[],
    shown: [] as [number, boolean][],
    opened: [] as string[],
    loads: [] as [number, string][],
    asked: [] as ToPage[],
    ran: [] as string[],
    script: { ok: true, value: '42', logs: [] } as RunResult | null,
    picture: { mime: 'image/jpeg', data: 'AAAA', width: 500, height: 300 } as Picture | null,
    /** What a click does to the address of the page. */
    onPress: null as null | ((tab: TabFacts) => void),
    /** The page answers when it is asked what it shows. */
    shows: true,
  };
  const tabOf = (id: number) => state.tabs.find((tab) => tab.id === id)!;

  const hands: Hands = {
    about: () => ({ browser: 'firefox', addon: '0.1.0' }),
    allSites: async () => state.access,
    maySee: async () => state.access,
    tabs: async () => state.tabs.map((tab) => ({ ...tab })),
    async open(url) {
      const id = state.nextId++;
      state.tabs.forEach((tab) => (tab.active = false));
      state.tabs.push({ id, url, title: `Tab ${id}`, active: true, loading: false });
      state.opened.push(url);
      return id;
    },
    async load(tabId, url) {
      tabOf(tabId).url = url;
      state.loads.push([tabId, url]);
      return true;
    },
    async close(tabId) {
      state.tabs = state.tabs.filter((tab) => tab.id !== tabId);
      state.closed.push(tabId);
    },
    async show(tabId, attention) {
      state.shown.push([tabId, attention === true]);
    },
    async attach(tabId) {
      const tab = tabOf(tabId);
      return state.access && state.reachable && tab ? { url: tab.url, host: new URL(tab.url).hostname, title: document.title, erased: 0 } : null;
    },
    async ask<R>(tabId: number, message: ToPage): Promise<R | null> {
      state.asked.push(message);
      const tab = tabOf(tabId);
      const answer = (): unknown => {
        switch (message.type) {
          case 'listElements':
            return { url: tab.url, title: document.title, ...book.list(message.limit) };
          case 'aimElement': {
            const el = book.find(message.id);
            if (!(el instanceof Element)) return { error: 'stale', detail: el.stale };
            const found = aimElement(eyes, el);
            if ('error' in found) return found;
            aimed = found;
            before = document.body.innerHTML + tab.url;
            return found.report;
          }
          case 'press': {
            if (!aimed?.target.isConnected) return { error: 'gone' };
            watch?.stop();
            watch = watchChanges(document, eyes, aimed.meant);
            const pressed = press(aimed, message.double === true);
            state.onPress?.(tab);
            return pressed;
          }
          case 'typeText':
            before = document.body.innerHTML + tab.url;
            return typeInto(document, message.aimed ? (aimed?.target ?? null) : null, message.text, message.append);
          case 'pressKey':
            return pressKey(document, eyes, message.key);
          case 'after': {
            const did = watch?.report();
            watch?.stop();
            watch = null;
            return { watched: true, changed: document.body.innerHTML + tab.url !== before, url: tab.url, title: document.title, ...(namesChanges(did) ? { did } : {}) };
          }
          case 'present':
            return state.shows ? present(document, eyes, message.text, message.selector) : null;
          case 'reveal': {
            if (typeof message.y === 'number' && !message.id && !message.selector && !message.text) return { moved: message.y, view: { ...eyes.view(), scrollY: message.y } };
            let el: Element | null = null;
            if (message.id) {
              const named = book.find(message.id);
              if ('stale' in named) return { error: 'stale', detail: named.stale };
              el = named;
            } else if (message.selector) {
              try {
                el = document.querySelector(message.selector);
              } catch {
                return { error: 'bad-selector' };
              }
            } else if (message.text) el = findByText(document, eyes, message.text);
            if (!el) return { error: 'none' };
            const shown = reveal(eyes, el);
            return 'error' in shown ? shown : { ...shown, id: book.name(el) };
          }
          case 'readPage': {
            const read = pageMarkdown(document);
            return { url: tab.url, title: read.title, challenge: challenged(document, read.text), ...slicePage(read.text, message.offset, message.budget, message.query) };
          }
          case 'extract': {
            let found: Element[];
            try {
              found = message.selector ? Array.from(document.querySelectorAll(message.selector)) : [document.documentElement];
            } catch {
              return { error: 'bad-selector' };
            }
            return { total: found.length, rows: extractRows(found, message.fields, message.from, message.limit) };
          }
          case 'searchResults':
            return searchResults(document, message.limit);
          case 'turnedAway':
            return turnedAway(document);
          case 'look':
            return { view: eyes.view(), cursor: null, clickables: [], more: 0 };
          case 'scrollPage':
            return { moved: message.pixels ?? 510, view: { ...eyes.view(), scrollY: message.pixels ?? 510 } };
          case 'goBack':
            tab.url = 'https://shop.example/before';
            return true;
          default:
            return null;
        }
      };
      return (state.reachable ? answer() : null) as R | null;
    },
    async runScript(_tabId, code) {
      state.ran.push(code);
      return state.script;
    },
    picture: async () => state.picture,
    engine: async () => ENGINES.duckduckgo,
  };

  const actions = createActions(hands);
  /** Carry out one action, letting its waits pass at once. */
  async function run(action: string, args: Record<string, unknown> = {}, signal = new AbortController().signal): Promise<Record<string, unknown>> {
    const asked = actions(action, args, signal) as Promise<Record<string, unknown>>;
    let over = false;
    asked.then(
      () => (over = true),
      () => (over = true),
    );
    while (!over) await vi.advanceTimersByTimeAsync(100);
    return asked;
  }
  /** The error an action ends in. */
  async function fails(action: string, args: Record<string, unknown> = {}): Promise<ActionError> {
    try {
      await run(action, args);
    } catch (error) {
      return error as ActionError;
    }
    throw new Error(`${action} did not fail`);
  }
  /** A page that was opened gets a page script of its own. */
  const newPage = () => {
    book = elementBook(document, eyes);
    aimed = null;
  };
  return { state, run, fails, newPage };
}

const RESULTS = `
  <div class="result web-result">
    <h2 class="result__title"><a class="result__a" href="https://doc.qt.io/qtforpython-6/release_notes/">Release notes — Qt for Python</a></h2>
    <a class="result__snippet">The release notes of PySide6.</a>
  </div>
  <div class="result web-result">
    <h2 class="result__title"><a class="result__a" href="https://pypi.org/project/PySide6/">PySide6 · PyPI</a></h2>
    <a class="result__snippet">Python bindings for Qt.</a>
  </div>`;

describe('what the add-on carries out for OpenCode', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('says how things stand', async () => {
    const { run, state } = testHands();
    state.access = false;
    expect(await run('status')).toEqual({ protocol: 1, browser: 'firefox', addon: '0.1.0', allSites: false, tabs: [] });
  });

  it('turns down an action it does not know', async () => {
    const { fails } = testHands();
    const error = await fails('fly');
    expect(error.code).toBe('BAD_REQUEST');
    expect(error.message).toContain('search, open, read');
  });

  it('opens a web address in a tab of its own and says what is there', async () => {
    page('<p>Hello</p>', 'A title');
    const { run, state } = testHands();
    expect(await run('open', { url: 'docs.example/page' })).toEqual({ tabId: 1, url: 'https://docs.example/page', title: 'A title' });
    expect(state.opened).toEqual(['https://docs.example/page']);
  });

  it('opens only http and https addresses', async () => {
    const { fails, state } = testHands();
    for (const url of ['javascript:alert(1)', 'file:///C:/secrets.txt', 'about:config', 'chrome://settings', 'data:text/html,x', '', 'https://user:pw@site.example/']) {
      expect((await fails('open', { url })).code).toBe('BAD_URL');
    }
    expect(state.opened).toEqual([]);
  });

  it('loads another address in a tab it opened, when asked to', async () => {
    const { run, state } = testHands();
    await run('open', { url: 'https://a.example/' });
    expect(await run('open', { url: 'https://b.example/', tabId: 1 })).toMatchObject({ tabId: 1, url: 'https://b.example/' });
    expect(state.tabs).toHaveLength(1);
  });

  it("does not touch a tab that is not one of OpenCode's", async () => {
    page('<p>Private</p><button>Pay</button>');
    const { fails, run, state } = testHands();
    await run('open', { url: 'https://a.example/' });
    for (const [action, args] of [
      ['read', { tabId: 999 }],
      ['elements', { tabId: 999 }],
      ['act', { tabId: 999, action: 'click', elementId: 'e1' }],
      ['extract', { tabId: 999, selector: 'p' }],
      ['run_js', { tabId: 999, code: '1' }],
      ['snapshot', { tabId: 999 }],
      ['close', { tabId: 999 }],
      ['open', { tabId: 999, url: 'https://b.example/' }],
    ] as const) {
      expect((await fails(action, args)).code).toBe('NO_TAB');
    }
    expect((await fails('read', {})).code).toBe('BAD_REQUEST');
    expect(state.asked).toEqual([]);
    expect(state.closed).toEqual([]);
    expect(state.ran).toEqual([]);
  });

  it('says so when SiteJanitor may not see the site', async () => {
    const { fails, state } = testHands();
    state.access = false;
    const error = await fails('open', { url: 'https://a.example/' });
    expect(error.code).toBe('NO_ACCESS');
    expect(error.message).toContain('On every site, automatically');
    expect((await fails('read', { tabId: 1 })).code).toBe('NO_ACCESS');
  });

  it('says so when a page cannot be reached, and still reports the tab as open', async () => {
    const { run, fails, state } = testHands();
    state.reachable = false;
    expect(await run('open', { url: 'https://a.example/file.pdf' })).toMatchObject({ tabId: 1, readable: false });
    expect((await fails('read', { tabId: 1 })).code).toBe('UNREACHABLE');
  });

  it('keeps no more than a dozen tabs open, closing the oldest', async () => {
    const { run, state } = testHands();
    for (let at = 1; at <= MAX_TABS; at++) await run('open', { url: `https://a.example/${at}` });
    expect(await run('open', { url: 'https://a.example/last' })).toMatchObject({ tabId: MAX_TABS + 1, closed: [1] });
    expect(state.tabs).toHaveLength(MAX_TABS);
  });

  it('searches with the search engine the user chose and gives the results', async () => {
    page(RESULTS);
    const { run, state } = testHands();
    const found = await run('search', { query: '  PySide6   release notes ' });
    expect(state.opened).toEqual(['https://html.duckduckgo.com/html/?q=PySide6%20release%20notes']);
    expect(found).toMatchObject({
      tabId: 1,
      engine: 'DuckDuckGo',
      query: 'PySide6 release notes',
      results: [
        { title: 'Release notes — Qt for Python', url: 'https://doc.qt.io/qtforpython-6/release_notes/', snippet: 'The release notes of PySide6.' },
        { title: 'PySide6 · PyPI', url: 'https://pypi.org/project/PySide6/', snippet: 'Python bindings for Qt.' },
      ],
    });
  });

  it('searches in the same tab again, and with another engine when one is named', async () => {
    page(RESULTS);
    const { run, fails, state } = testHands();
    await run('search', { query: 'one' });
    await run('search', { query: 'two', engine: 'bing', limit: 1 });
    expect(state.tabs).toHaveLength(1);
    expect(state.loads).toEqual([[1, 'https://www.bing.com/search?q=two']]);
    expect((await fails('search', { query: 'x', engine: 'google' })).code).toBe('BAD_REQUEST');
    expect((await fails('search', { query: ' ' })).code).toBe('BAD_REQUEST');
  });

  it('hands a check for robots to the user instead of getting around it', async () => {
    page('<div class="anomaly-modal__title">Unfortunately, bots use DuckDuckGo too.</div>');
    const { fails, state } = testHands();
    const error = await fails('search', { query: 'tents' });
    expect(error.code).toBe('NEEDS_USER');
    // The tab is brought to the front of OpenCode's window, and the window asks for the user's eye.
    expect(state.shown).toEqual([[1, true]]);

    page('<h1>One more step</h1><div class="h-captcha"></div>');
    expect((await fails('read', { tabId: 1 })).code).toBe('NEEDS_USER');
  });

  it('reads a page, about 3,000 tokens at a time, and says where to read on', async () => {
    page(`<h1>Long</h1>${Array.from({ length: 400 }, (_, at) => `<p>Paragraph ${at} ${'word '.repeat(12)}</p>`).join('')}`, 'Long page');
    const { run } = testHands();
    await run('open', { url: 'https://docs.example/long' });
    const first = await run('read', { tabId: 1 });
    expect(first).toMatchObject({ tabId: 1, url: 'https://docs.example/long', title: 'Long page', offset: 0, cut: true });
    expect((first.text as string).length).toBeLessThanOrEqual(12_000);
    expect(first.note).toContain(`Read on with offset ${first.nextOffset}`);
    const second = await run('read', { tabId: 1, offset: first.nextOffset });
    expect(second.offset).toBe(first.nextOffset);
    expect((second.text as string).startsWith('Paragraph')).toBe(true);
    const last = await run('read', { tabId: 1, offset: (first.total as number) - 50 });
    expect(last).toMatchObject({ cut: false, nextOffset: null });
    expect(last).not.toHaveProperty('note');
  });

  it('lists what can be clicked, and clicks the one that is named', async () => {
    page('<a href="https://shop.example/tents">Tents</a><button onclick="this.textContent = \'Sent\'; document.body.append(\'ok\')">Send</button>');
    let clicked = 0;
    document.querySelector('button')!.addEventListener('click', () => {
      clicked++;
      document.body.append('done');
    });
    const { run } = testHands();
    await run('open', { url: 'https://shop.example/' });
    const listed = await run('elements', { tabId: 1 });
    expect((listed.elements as { id: string; what: string }[]).map((one) => `${one.id} ${one.what}`)).toEqual(['e1 <a> "Tents"', 'e2 <button> "Send"']);
    const done = await run('act', { tabId: 1, action: 'click', elementId: 'e2' });
    expect(clicked).toBe(1);
    expect(done).toMatchObject({ tabId: 1, done: 'Clicked <button> "Send".', changed: true, moved: false, url: 'https://shop.example/' });
  });

  it('does not click a guess when the page has changed under a name', async () => {
    page('<button id="a">Keep</button><button id="b">Archive</button>');
    let clicks = 0;
    document.body.addEventListener('click', () => clicks++);
    const { run, fails, newPage } = testHands();
    await run('open', { url: 'https://app.example/' });
    await run('elements', { tabId: 1 });

    document.getElementById('b')!.textContent = 'Delete account';
    const changed = await fails('act', { tabId: 1, action: 'click', elementId: 'e2' });
    expect(changed.code).toBe('STALE_ELEMENT');
    expect(changed.message).toContain('List the elements again');

    document.getElementById('a')!.remove();
    expect((await fails('act', { tabId: 1, action: 'click', elementId: 'e1' })).code).toBe('STALE_ELEMENT');
    expect((await fails('act', { tabId: 1, action: 'type', elementId: 'e1', text: 'x' })).code).toBe('STALE_ELEMENT');
    expect((await fails('act', { tabId: 1, action: 'move', elementId: 'e77' })).code).toBe('STALE_ELEMENT');

    // Another page in the tab: the names of the page before mean nothing on it.
    newPage();
    expect((await fails('act', { tabId: 1, action: 'click', elementId: 'e2' })).code).toBe('STALE_ELEMENT');
    expect(clicks).toBe(0);
  });

  it('says where a click led when it opened another page', async () => {
    page('<a href="https://shop.example/tents">Tents</a>');
    document.querySelector('a')!.addEventListener('click', (event) => event.preventDefault());
    const { run, state } = testHands();
    state.onPress = (tab) => (tab.url = 'https://shop.example/tents');
    await run('open', { url: 'https://shop.example/' });
    await run('elements', { tabId: 1 });
    expect(await run('act', { tabId: 1, action: 'click', elementId: 'e1' })).toMatchObject({
      done: 'Clicked <a> "Tents".',
      link: 'https://shop.example/tents',
      changed: true,
      moved: true,
      url: 'https://shop.example/tents',
    });
  });

  it('types into a field, chooses from a list, and presses a key', async () => {
    page('<form><input type="text" name="q" aria-label="Search"><select aria-label="Size"><option>Small</option><option>Large</option></select></form>');
    let sent = 0;
    document.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault();
      sent++;
    });
    const { run, fails } = testHands();
    await run('open', { url: 'https://shop.example/' });
    await run('elements', { tabId: 1 });
    expect(await run('act', { tabId: 1, action: 'type', elementId: 'e1', text: 'tents' })).toMatchObject({ done: 'Typed into <input type="text" name="q"> "Search". It now holds "tents".' });
    expect((document.querySelector('input') as HTMLInputElement).value).toBe('tents');
    expect(await run('act', { tabId: 1, action: 'type', elementId: 'e2', text: 'large' })).toMatchObject({ done: 'Chose the option "Large" in <select> "Size".' });
    expect((await fails('act', { tabId: 1, action: 'type', elementId: 'e2', text: 'Huge' })).message).toContain('"Small", "Large"');
    expect((await run('act', { tabId: 1, action: 'key', key: 'Tab' })).done).toContain('Pressed Tab');
    expect((await fails('act', { tabId: 1, action: 'key', key: 'F13' })).code).toBe('BAD_REQUEST');
    expect((await fails('act', { tabId: 1, action: 'type', elementId: 'e1' })).code).toBe('BAD_REQUEST');
    expect((await fails('act', { tabId: 1, action: 'dance' })).code).toBe('BAD_REQUEST');
    expect((await fails('act', { tabId: 1, action: 'click' })).code).toBe('BAD_REQUEST');
    expect(sent).toBe(0);
  });

  it('never types a password', async () => {
    page('<input type="password" name="pw" aria-label="Password">');
    const { run, fails } = testHands();
    await run('open', { url: 'https://shop.example/login' });
    await run('elements', { tabId: 1 });
    expect((await fails('act', { tabId: 1, action: 'type', elementId: 'e1', text: 'hunter2' })).code).toBe('FORBIDDEN');
    expect((document.querySelector('input') as HTMLInputElement).value).toBe('');
  });

  it('scrolls, points and goes back', async () => {
    page('<button>One</button>');
    const { run } = testHands();
    await run('open', { url: 'https://shop.example/' });
    await run('elements', { tabId: 1 });
    expect(await run('act', { tabId: 1, action: 'scroll', direction: 'down' })).toMatchObject({ done: 'Scrolled down by 510 pixels.', changed: true });
    expect((await run('act', { tabId: 1, action: 'move', elementId: 'e1' })).done).toContain('The cursor is over <button> "One"');
    expect(await run('act', { tabId: 1, action: 'back' })).toMatchObject({ done: 'Went back a page.', moved: true, url: 'https://shop.example/before' });
  });

  it('scrolls by a step of its own size', async () => {
    page('<button>One</button>');
    const { run, state } = testHands();
    await run('open', { url: 'https://shop.example/' });
    expect(await run('act', { tabId: 1, action: 'scroll', direction: 'down', pixels: 200 })).toMatchObject({ done: 'Scrolled down by 200 pixels.' });
    expect(state.asked.at(-1)).toMatchObject({ type: 'scrollPage', pixels: 200, pages: 1 });
  });

  it('brings an element, a text or a place of the page into the window', async () => {
    page('<h2>Reviews</h2><p class="terms">The small print</p><button>Buy</button>');
    document.querySelectorAll('h2, p, button').forEach((el) => ((el as HTMLElement).scrollIntoView = () => {}));
    const { run, fails } = testHands();
    await run('open', { url: 'https://shop.example/' });
    await run('elements', { tabId: 1 });
    expect(await run('act', { tabId: 1, action: 'show', elementId: 'e1' })).toMatchObject({ done: '<button> "Buy" is in the window already, with a ring around it for the user to see.', x: 110 });
    // What is shown gets a name of its own, to be used at once; what had one keeps it.
    expect(await run('act', { tabId: 1, action: 'show', selector: 'p.terms' })).toMatchObject({ done: expect.stringContaining('<p.terms> "The small print"'), elementId: 'e2' });
    expect((await run('act', { tabId: 1, action: 'click', elementId: 'e2' })).done).toContain('Clicked <p.terms> "The small print"');
    expect(await run('act', { tabId: 1, action: 'show', selector: 'button' })).toMatchObject({ elementId: 'e1' });
    expect((await run('act', { tabId: 1, action: 'scroll_to', text: 'small PRINT' })).done).toContain('<p.terms> "The small print"');
    expect(await run('act', { tabId: 1, action: 'show', y: 5000 })).toMatchObject({ done: 'Scrolled to 5000 pixels from the top of the page.', changed: true, view: { scrollY: 5000 } });
    expect((await fails('act', { tabId: 1, action: 'show' })).code).toBe('BAD_REQUEST');
    expect((await fails('act', { tabId: 1, action: 'show', selector: 'p[' })).code).toBe('BAD_SELECTOR');
    expect((await fails('act', { tabId: 1, action: 'show', text: 'no such words' })).message).toContain('The page shows no text "no such words"');
    expect((await fails('act', { tabId: 1, action: 'show', elementId: 'e77' })).code).toBe('STALE_ELEMENT');
  });

  it('waits until the page shows something, or no longer does', async () => {
    page('<p class="spinner">Loading…</p>');
    const { run, fails } = testHands();
    await run('open', { url: 'https://shop.example/' });
    setTimeout(() => (document.body.innerHTML = '<p class="done">42 results</p>'), 2000);
    const came = await run('act', { tabId: 1, action: 'wait', text: '42 results' });
    expect(came).toMatchObject({ tabId: 1, met: true, url: 'https://shop.example/' });
    expect(came.done).toContain('The page shows the text "42 results", after 2');
    expect(came.waited).toBeGreaterThanOrEqual(2000);
    expect(came.waited).toBeLessThan(3000);

    // Already so: no waiting.
    expect(await run('wait', { tabId: 1, selector: '.spinner', gone: true })).toMatchObject({ met: true, waited: 0, shown: 0 });
    expect(await run('wait', { tabId: 1, selector: '.done', text: 'results' })).toMatchObject({ met: true, shown: 1 });

    // Running out of time is an answer, not an error.
    const never = await run('act', { tabId: 1, action: 'wait_for', text: 'Sold out', timeout: 3 });
    expect(never).toMatchObject({ met: false, done: 'Waited 3 seconds: the page does not show the text "Sold out".' });
    expect(await run('wait', { tabId: 1, selector: '.done', until: 'gone', timeout: 1 })).toMatchObject({ met: false, shown: 1 });

    expect((await fails('wait', { tabId: 1 })).code).toBe('BAD_REQUEST');
    expect((await fails('wait', { tabId: 1, selector: 'p[' })).code).toBe('BAD_SELECTOR');
    expect((await fails('wait', { tabId: 9, text: 'x' })).code).toBe('NO_TAB');
  });

  it('says so when the page could not be reached while waiting', async () => {
    page('<p>Here</p>');
    const { run, state } = testHands();
    await run('open', { url: 'https://shop.example/' });
    state.shows = false;
    expect(await run('wait', { tabId: 1, text: 'Here', timeout: 1 })).toMatchObject({ met: false, readable: false });
  });

  it('presses keys held together, and says what did not happen', async () => {
    page('<input type="text" name="q" aria-label="Search" value="tents">');
    const { run, fails } = testHands();
    await run('open', { url: 'https://shop.example/' });
    await run('elements', { tabId: 1 });
    await run('act', { tabId: 1, action: 'click', elementId: 'e1' });
    expect((await run('act', { tabId: 1, action: 'key', key: 'Ctrl+A' })).done).toBe('Pressed Ctrl+A on <input type="text" name="q"> "Search". That selected everything in it.');
    const find = await run('act', { tabId: 1, action: 'key', key: 'ctrl+f' });
    expect(find.done).toContain('Pressed Ctrl+F');
    expect(find.note).toContain('cannot be set off from inside a page');
    expect((await fails('act', { tabId: 1, action: 'key', key: 'q' })).message).toContain('Ctrl+A');
  });

  it('names what a click did to the page', async () => {
    page('<main><a href="#">More</a></main><div class="banner"><p>We use cookies</p> <button>Accept</button></div>');
    document.querySelector('button')!.addEventListener('click', () => document.querySelector('.banner')!.remove());
    const { run } = testHands();
    await run('open', { url: 'https://shop.example/' });
    const listed = (await run('elements', { tabId: 1 })).elements as { id: string; what: string }[];
    const accept = listed.find((one) => one.what.includes('Accept'))!;
    const done = await run('act', { tabId: 1, action: 'click', elementId: accept.id });
    expect(done).toMatchObject({ done: 'Clicked <button> "Accept".', changed: true, moved: false, changes: { target: 'gone', part: '<div.banner> "We use cookies Accept"' } });
    expect(done.note).toBe('What was clicked is no longer on the page, and neither is what it was part of: <div.banner> "We use cookies Accept".');
  });

  it('stops before it acts when the request was cancelled', async () => {
    page('<button>Pay</button>');
    let clicks = 0;
    document.querySelector('button')!.addEventListener('click', () => clicks++);
    const { run } = testHands();
    await run('open', { url: 'https://shop.example/' });
    await run('elements', { tabId: 1 });
    const controller = new AbortController();
    controller.abort(new ActionError('CANCELLED', 'Cancelled by OpenCode.'));
    await expect(run('act', { tabId: 1, action: 'click', elementId: 'e1' }, controller.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(clicks).toBe(0);
  });

  it('pulls out a table as rows, by selector or by named fields', async () => {
    page(`<table>${Array.from({ length: 3 }, (_, at) => `<tr><td class="n">Tent ${at}</td><td class="p">€ ${at}9</td></tr>`).join('')}</table>`);
    const { run, fails } = testHands();
    await run('open', { url: 'https://shop.example/' });
    expect(await run('extract', { tabId: 1, selector: 'tr' })).toEqual({
      tabId: 1,
      url: 'https://shop.example/',
      total: 3,
      from: 0,
      rows: [{ text: 'Tent 0 | € 09' }, { text: 'Tent 1 | € 19' }, { text: 'Tent 2 | € 29' }],
      cut: false,
      nextFrom: null,
    });
    expect(await run('extract', { tabId: 1, selector: 'tr', fields: { name: '.n', price: { selector: '.p', pattern: '(\\d+)' } }, limit: 2 })).toMatchObject({
      total: 3,
      rows: [
        { name: 'Tent 0', price: '09' },
        { name: 'Tent 1', price: '19' },
      ],
      cut: true,
      nextFrom: 2,
    });
    expect(await run('extract', { tabId: 1, fields: [{ name: 'first', selector: 'td' }] })).toMatchObject({ total: 1, rows: [{ first: 'Tent 0' }] });
    expect(await run('extract', { tabId: 1, selector: '.nothing' })).toMatchObject({ total: 0, rows: [] });
    expect((await fails('extract', { tabId: 1, selector: 'tr[' })).code).toBe('BAD_SELECTOR');
    expect((await fails('extract', { tabId: 1 })).code).toBe('BAD_REQUEST');
    expect((await fails('extract', { tabId: 1, selector: 'tr', fields: [{ name: 'Bad Name', selector: 'td' }] })).code).toBe('BAD_REQUEST');
  });

  it('runs JavaScript on the page and gives back what it returns, or why it did not', async () => {
    const { run, fails, state } = testHands();
    await run('open', { url: 'https://shop.example/' });
    expect(await run('run_js', { tabId: 1, code: '6 * 7' })).toEqual({ tabId: 1, url: 'https://shop.example/', value: '42', logs: [] });
    expect(state.ran).toEqual(['6 * 7']);
    state.script = { ok: false, value: '', logs: ['about to fail'], error: 'TypeError: x is not a function' };
    const thrown = await fails('run_js', { tabId: 1, code: 'x()' });
    expect(thrown.code).toBe('JS_ERROR');
    expect(thrown.message).toContain('TypeError: x is not a function');
    expect(thrown.message).toContain('about to fail');
    state.script = { ok: false, value: '', logs: [], blocked: true };
    expect((await fails('run_js', { tabId: 1, code: '1' })).code).toBe('BLOCKED');
    state.script = { ok: true, value: '', logs: [], pending: true };
    expect(await run('run_js', { tabId: 1, code: 'await forever' })).toMatchObject({ pending: true });
    expect((await fails('run_js', { tabId: 1, code: '  ' })).code).toBe('BAD_REQUEST');
  });

  it('takes a picture of a tab, bringing it to the front of its own window first', async () => {
    const { run, fails, state } = testHands();
    await run('open', { url: 'https://shop.example/' });
    expect(await run('snapshot', { tabId: 1 })).toMatchObject({ tabId: 1, mime: 'image/jpeg', data: 'AAAA', width: 500, height: 300, scale: 0.5 });
    expect(state.shown).toEqual([[1, false]]);
    state.picture = null;
    expect((await fails('snapshot', { tabId: 1 })).code).toBe('NO_PICTURE');
  });

  it("lists and closes OpenCode's tabs", async () => {
    const { run, state } = testHands();
    await run('open', { url: 'https://a.example/' });
    await run('open', { url: 'https://b.example/' });
    expect(await run('tabs')).toEqual({
      tabs: [
        { tabId: 1, url: 'https://a.example/', title: 'Tab 1' },
        { tabId: 2, url: 'https://b.example/', title: 'Tab 2', active: true },
      ],
    });
    expect(await run('close', { tabId: 1 })).toEqual({ closed: [1] });
    expect(await run('close', { all: true })).toEqual({ closed: [2] });
    expect(state.tabs).toEqual([]);
  });
});
