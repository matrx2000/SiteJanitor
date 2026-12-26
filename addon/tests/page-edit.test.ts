import { beforeEach, describe, expect, it } from 'vitest';
import { cleanHtml, DEFAULT_CLEAN } from '../src/lib/clean';
import { applyEdit, listScripts, type PageEdit, safeFragment, scriptCode, stripHandlers, unsafeAttribute } from '../src/lib/page-edit';
import { PAGE_TOOLS } from '../src/lib/page-tools';
import { runInPage } from '../src/lib/page-script';
import { runTool, TOOLS } from '../src/lib/tools';
import { consent, SHOP, testPanel } from './panel';

const PAGE = `
  ${SHOP}
  <script src="/static/app.js"></script>
  <script type="application/ld+json">{"@type": "Product"}</script>
  <button class="buy" onclick="buy()" onmouseover="nag()">Buy</button>
  <a class="more" href="javascript:more()">More</a>
`;

const edit = (given: Partial<PageEdit> & Pick<PageEdit, 'selector' | 'action'>): PageEdit => ({ value: '', attribute: '', ...given });

beforeEach(() => {
  document.body.innerHTML = PAGE;
  consent.allow = true;
  consent.asked = [];
});

describe("the page's scripts", () => {
  it('lists them: files, code in the page, and data', () => {
    const found = listScripts(document);
    expect(found.total).toBe(3);
    expect(found.scripts.map((script) => script.kind)).toEqual(['inline', 'file', 'data']);
    expect(found.scripts[0]).toMatchObject({ number: 1, size: 28, start: 'var tracking = "EUR 129,90";' });
    expect(found.scripts[1]).toMatchObject({ src: '/static/app.js', size: 0 });
    expect(found).toMatchObject({ handlers: 1, codeLinks: 1, stopped: false });
  });

  it('reads the code of one, a piece at a time', () => {
    expect(scriptCode(document, 1, 0, 12)).toEqual({ code: 'var tracking', size: 28, from: 0, more: true });
    expect(scriptCode(document, 1, 12, 100)).toMatchObject({ code: ' = "EUR 129,90";', more: false });
    expect(scriptCode(document, 2)).toEqual({ file: '/static/app.js' });
    expect(scriptCode(document, 9)).toEqual({ error: 'none' });
  });

  it('takes the code out of the HTML', () => {
    expect(stripHandlers(document)).toEqual({ handlers: 2, codeLinks: 1 });
    const button = document.querySelector('.buy')!;
    expect(button.hasAttribute('onclick')).toBe(false);
    expect(button.hasAttribute('onmouseover')).toBe(false);
    expect(document.querySelector('.more')!.hasAttribute('href')).toBe(false);
    expect(document.querySelector('.name')!.getAttribute('href')).toBe('/p/tent');
    expect(listScripts(document)).toMatchObject({ handlers: 0, codeLinks: 0 });
  });
});

describe('editing the HTML of the page', () => {
  it('replaces what is inside an element, and takes it back', () => {
    const before = document.querySelector('h1')!.firstChild;
    const done = applyEdit(document, edit({ selector: 'h1', action: 'set_html', value: 'Gear <em>on sale</em>' }));
    expect(done).toMatchObject({ changed: 1, stripped: 0, what: 'h1' });
    expect(document.querySelector('h1')!.innerHTML).toBe('Gear <em>on sale</em>');
    if ('undo' in done) done.undo();
    expect(document.querySelector('h1')!.textContent).toBe('Tents and camping gear');
    // The very nodes that were there, not a copy of them.
    expect(document.querySelector('h1')!.firstChild).toBe(before);
  });

  it('sets plain text without reading it as HTML', () => {
    applyEdit(document, edit({ selector: '.price', action: 'set_text', value: '<b>free</b>' }));
    const prices = Array.from(document.querySelectorAll('.price'));
    expect(prices).toHaveLength(3);
    expect(prices.every((price) => price.textContent === '<b>free</b>' && price.children.length === 0)).toBe(true);
  });

  it('replaces an element, and puts HTML next to one', () => {
    const banner = document.querySelector('.cookie-banner')!;
    const replaced = applyEdit(document, edit({ selector: '.cookie-banner', action: 'replace', value: '<p class="thanks">Thanks</p><hr>' }));
    expect(document.querySelector('.cookie-banner')).toBeNull();
    expect(document.querySelector('.thanks')!.nextElementSibling!.localName).toBe('hr');

    const added = applyEdit(document, edit({ selector: 'h1', action: 'insert_after', value: '<p class="lead">New</p>' }));
    expect(document.querySelector('h1')!.nextElementSibling!.className).toBe('lead');
    applyEdit(document, edit({ selector: 'h1', action: 'insert_before', value: '<p class="top">Top</p>' }));
    expect(document.querySelector('h1')!.previousElementSibling!.className).toBe('top');

    if ('undo' in added) added.undo();
    expect(document.querySelector('.lead')).toBeNull();
    if ('undo' in replaced) replaced.undo();
    expect(document.querySelector('.thanks')).toBeNull();
    expect(document.querySelector('hr')).toBeNull();
    expect(document.querySelector('.cookie-banner')).toBe(banner);
    expect(banner.previousElementSibling!.className).toBe('shop');
  });

  it('sets and removes an attribute, and takes that back', () => {
    const set = applyEdit(document, edit({ selector: '.product', action: 'set_attribute', attribute: 'style', value: 'outline: 2px solid red' }));
    expect(set).toMatchObject({ changed: 4 });
    expect(document.querySelector('.product')!.getAttribute('style')).toBe('outline: 2px solid red');
    const removed = applyEdit(document, edit({ selector: 'time', action: 'remove_attribute', attribute: 'datetime' }));
    expect(document.querySelector('time')!.hasAttribute('datetime')).toBe(false);
    if ('undo' in removed) removed.undo();
    expect(document.querySelector('time')!.getAttribute('datetime')).toBe('2026-12-01');
    if ('undo' in set) set.undo();
    expect(document.querySelector('.product')!.hasAttribute('style')).toBe(false);
  });

  it('leaves code out of HTML that is put into the page', () => {
    const { fragment, stripped } = safeFragment(
      document,
      '<div onclick="steal()"><script>steal()</script><a href="javascript:steal()">x</a><a href="/ok">ok</a><iframe srcdoc="<script>1</script>"></iframe><style>p { color: red }</style></div>',
    );
    expect(stripped).toBe(4);
    const div = fragment.firstElementChild!;
    expect(div.hasAttribute('onclick')).toBe(false);
    expect(div.querySelector('script')).toBeNull();
    expect(div.querySelectorAll('a')[0]!.hasAttribute('href')).toBe(false);
    expect(div.querySelectorAll('a')[1]!.getAttribute('href')).toBe('/ok');
    expect(div.querySelector('iframe')!.hasAttribute('srcdoc')).toBe(false);
    expect(div.querySelector('style')!.textContent).toBe('p { color: red }');

    const done = applyEdit(document, edit({ selector: 'h1', action: 'set_html', value: '<img src="/x.png" onerror="steal()">' }));
    expect(done).toMatchObject({ stripped: 1 });
    expect(document.querySelector('h1 img')!.hasAttribute('onerror')).toBe(false);
  });

  it('does not set an attribute that would be code', () => {
    expect(unsafeAttribute('onclick', 'x()')).toContain('code');
    expect(unsafeAttribute('href', ' JavaScript:x()')).toContain('javascript:');
    expect(unsafeAttribute('href', '/p/tent')).toBeNull();
    expect(unsafeAttribute('data-on', 'x')).toBeNull();
    expect(applyEdit(document, edit({ selector: 'h1', action: 'set_attribute', attribute: 'onclick', value: 'x()' }))).toMatchObject({ error: 'refused' });
    expect(document.querySelector('h1')!.hasAttribute('onclick')).toBe(false);
  });

  it('says what is wrong instead of changing half of it', () => {
    expect(applyEdit(document, edit({ selector: 'li..x', action: 'set_text' }))).toEqual({ error: 'bad-selector' });
    expect(applyEdit(document, edit({ selector: '.nowhere', action: 'set_text' }))).toEqual({ error: 'none' });
    expect(applyEdit(document, edit({ selector: 'body', action: 'replace', value: '<p>x</p>' }))).toEqual({ error: 'root' });
    expect(applyEdit(document, edit({ selector: 'h1', action: 'set_attribute', attribute: ' ' }))).toMatchObject({ error: 'bad-attribute' });
    expect(document.querySelector('h1')!.textContent).toBe('Tents and camping gear');
  });

  it('is left out of nothing that a clean copy keeps', () => {
    applyEdit(document, edit({ selector: 'h1', action: 'set_text', value: 'Edited heading' }));
    expect(cleanHtml(document, DEFAULT_CLEAN)).toContain('<h1>Edited heading</h1>');
  });
});

describe('running code in the page', () => {
  it('gives back the value of an expression, and of a return', async () => {
    expect(await runInPage('document.querySelectorAll(".product").length', 500, 500)).toEqual({ ok: true, value: '4', logs: [] });
    expect(await runInPage('1 + 1;', 500, 500)).toMatchObject({ ok: true, value: '2' });
    expect(await runInPage('const names = [...document.querySelectorAll(".name")].map((a) => a.textContent);\nreturn names.slice(0, 2);', 500, 500)).toMatchObject({
      ok: true,
      value: '["Trail Tent","Camp Stove"]',
    });
    expect(await runInPage('document.title = "x"; // no value', 500, 500)).toMatchObject({ ok: true, value: 'undefined' });
  });

  it('waits for code that waits, up to a point', async () => {
    expect(await runInPage('await new Promise((done) => setTimeout(done, 20)); return "later"', 500, 500)).toMatchObject({ ok: true, value: 'later' });
    expect(await runInPage('await new Promise(() => {})', 500, 60)).toMatchObject({ ok: true, pending: true });
  });

  it('changes the page, and shows elements as HTML', async () => {
    const done = await runInPage('const h = document.querySelector("h1"); h.textContent = "Changed"; return h', 500, 500);
    expect(done).toMatchObject({ ok: true, value: '<h1>Changed</h1>' });
    expect(document.querySelector('h1')!.textContent).toBe('Changed');
    expect((await runInPage('({ el: document.querySelector("time"), n: 1n, f() {} })', 500, 500)).value).toBe(
      '{"el":"<time datetime=\\"2026-12-01\\">1 Dec</time>","n":"1","f":"[function]"}',
    );
  });

  it('reports what the code threw, what it logged, and code that is not JavaScript', async () => {
    expect(await runInPage('console.log("at", { step: 1 }); throw new TypeError("no such thing")', 500, 500)).toEqual({
      ok: false,
      value: '',
      logs: ['at {"step":1}'],
      error: 'TypeError: no such thing',
    });
    const broken = await runInPage('const = 3', 500, 500);
    expect(broken.ok).toBe(false);
    expect(broken.error).toMatch(/^SyntaxError: /);
    // The console is the page's own again afterwards.
    const before = console.log;
    await runInPage('1', 500, 500);
    expect(console.log).toBe(before);
  });

  it('cuts a long result off', async () => {
    expect((await runInPage('"x".repeat(5000)', 100, 500)).value).toHaveLength(100);
  });
});

describe("the assistant's tools for the page", () => {
  it('are among its tools', () => {
    const names = TOOLS.map((tool) => tool.name);
    for (const tool of PAGE_TOOLS) expect(names).toContain(tool.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('edit the HTML and take it back', async () => {
    const panel = testPanel();
    const done = await runTool(panel, 'edit_page', { selector: 'h1', action: 'set_html', value: 'Sale <b onclick="x()">now</b>' });
    expect(done).toMatchObject({ failed: false, short: 'Replaced the content of 1 element on the page' });
    expect(done.text).toContain('1 piece of code in the HTML was left out');
    expect(document.querySelector('h1')!.innerHTML).toBe('Sale <b>now</b>');

    expect(await runTool(panel, 'undo_edit', {})).toMatchObject({ failed: false, short: 'Took back the last edit' });
    expect(document.querySelector('h1')!.textContent).toBe('Tents and camping gear');
    expect(await runTool(panel, 'undo_edit', {})).toMatchObject({ failed: true, short: 'Nothing to take back' });
  });

  it('turn away an edit that cannot be made', async () => {
    const panel = testPanel();
    expect(await runTool(panel, 'edit_page', { selector: 'h1', action: 'paint', value: 'x' })).toMatchObject({ failed: true, short: 'Not a valid action' });
    expect(await runTool(panel, 'edit_page', { selector: 'h1', action: 'set_html' })).toMatchObject({ failed: true, short: 'No value given' });
    expect(await runTool(panel, 'edit_page', { selector: '.nowhere', action: 'set_text', value: 'x' })).toMatchObject({ failed: true, short: 'Nothing matches' });
    const refused = await runTool(panel, 'edit_page', { selector: 'a.name', action: 'set_attribute', attribute: 'href', value: 'javascript:alert(1)' });
    expect(refused).toMatchObject({ failed: true, short: 'Code is not put in with edit_page' });
    expect(refused.text).toContain('run_script');
    expect(document.querySelector('a.name')!.getAttribute('href')).toBe('/p/tent');
  });

  it("show the page's scripts and read one", async () => {
    const panel = testPanel();
    const list = await runTool(panel, 'page_scripts', {});
    expect(list).toMatchObject({ failed: false, short: "Looked at the page's scripts: 3" });
    expect(list.text).toContain("The page's JavaScript is running.");
    expect(list.text).toContain('2. file /static/app.js');
    expect(list.text).toContain('1 element with code in an attribute');
    expect((await runTool(panel, 'page_scripts', { number: 1 })).text).toContain('var tracking = "EUR 129,90";');
    expect((await runTool(panel, 'page_scripts', { number: 2 })).text).toContain('fetch("/static/app.js")');
    expect(await runTool(panel, 'page_scripts', { number: 7 })).toMatchObject({ failed: true, short: 'No such script' });
  });

  it('run code only when the user allows it', async () => {
    const panel = testPanel();
    const code = 'document.querySelector(".cookie-banner").remove(); return document.querySelectorAll(".cookie-banner").length';

    consent.allow = false;
    const denied = await runTool(panel, 'run_script', { code, why: 'Removes the cookie bar.' });
    expect(denied).toMatchObject({ failed: true, short: 'Not allowed by you' });
    expect(document.querySelector('.cookie-banner')).not.toBeNull();

    consent.allow = true;
    const done = await runTool(panel, 'run_script', { code, why: 'Removes the cookie bar.' });
    expect(done).toMatchObject({ failed: false, short: 'Ran code on the page' });
    expect(done.text).toContain('It returned: 0');
    expect(document.querySelector('.cookie-banner')).toBeNull();
    expect(consent.asked).toEqual([
      { code, why: 'Removes the cookie bar.' },
      { code, why: 'Removes the cookie bar.' },
    ]);

    expect(await runTool(panel, 'run_script', { code: 'nothing.here()', why: '' })).toMatchObject({ failed: true, short: 'The code failed' });
    expect(await runTool(panel, 'run_script', { code: '  ' })).toMatchObject({ failed: true });
  });

  it("stop the page's JavaScript", async () => {
    const panel = testPanel();
    const done = await runTool(panel, 'stop_scripts', {});
    expect(done).toMatchObject({ failed: false, short: "Stopped the page's JavaScript" });
    expect(done.text).toContain('2 pieces of code taken out of attributes, 1 link that ran code disarmed.');
    expect(document.querySelector('.buy')!.hasAttribute('onclick')).toBe(false);
    expect((await runTool(panel, 'page_scripts', {})).text).toContain("The page's JavaScript has been stopped.");
    expect(await runTool(panel, 'stop_scripts', {})).toMatchObject({ failed: false, short: "The page's JavaScript was stopped already" });
  });
});
