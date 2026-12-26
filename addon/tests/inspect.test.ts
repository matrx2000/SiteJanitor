import { beforeEach, describe, expect, it } from 'vitest';
import { diagnose } from '../src/lib/diagnose';
import { findText, htmlOf, outline, probe, selectionReport, skeleton } from '../src/lib/inspect';
import { describeState, runTool } from '../src/lib/tools';
import { SHOP, testPanel } from './panel';

beforeEach(() => {
  document.body.innerHTML = SHOP;
});

describe('looking at a page', () => {
  it('shows an element as compact HTML', () => {
    const html = skeleton(document.querySelector('.product')!);
    expect(html).toContain('<li class="product">');
    expect(html).toContain('<a class="name" href="/p/tent">Trail Tent</a>');
    expect(html).toContain('<span class="price" itemprop="price">EUR 129,90</span>');
    expect(html).toContain('<time datetime="2026-12-01">1 Dec</time>');
    expect(html).toContain('<img src="/tent.jpg" alt="Tent">');
  });

  it('cuts HTML off at its budget and leaves scripts out', () => {
    const html = skeleton(document.body, 200);
    expect(html.length).toBeLessThan(330);
    expect(html).toContain('(cut here)');
    expect(skeleton(document.body, 5000)).not.toContain('tracking');
  });

  it('finds what repeats on the page', () => {
    const page = outline(document);
    expect(page.headings).toEqual(['h1: Tents and camping gear']);
    expect(page.counts.links).toBe(6);
    expect(page.groups[0]).toMatchObject({ selector: 'li.product', count: 4, links: true, images: true });
    expect(page.groups[0]!.sample).toContain('Trail Tent');
  });

  it('lists the blocks of the page, and opens up a wrapper around everything', () => {
    expect(outline(document).parts.map((part) => part.selector)).toEqual(['body > header', 'body > h1', 'ul.shop', 'div.cookie-banner']);
    document.body.innerHTML = `<div id="app"><div class="page">${SHOP}</div></div><div class="overlay" style="position: fixed">Subscribe now!</div>`;
    const parts = outline(document).parts;
    expect(parts.map((part) => part.selector)).toEqual(['#app > div > header', '#app > div > h1', 'ul.shop', 'div.cookie-banner', 'div.overlay']);
    expect(parts.at(-1)).toMatchObject({ pinned: true, sample: 'Subscribe now!' });
    expect(parts[0]).toMatchObject({ pinned: false, sample: 'HomeAbout' });
  });

  it('finds an element by its name when the words are not written on the page', () => {
    const found = findText(document, 'the cookie banner');
    expect(found.total).toBe(0);
    expect(found.named).toEqual([{ what: 'div.cookie-banner', only: 'div.cookie-banner', text: 'We use cookies. OK' }]);
    expect(findText(document, 'We use cookies').named).toEqual([]);
    expect(findText(document, 'zebra crossing').named).toEqual([]);
  });

  it('tries a selector out', () => {
    expect(probe(document, 'li.product')).toMatchObject({ count: 4, nested: 0 });
    expect(probe(document, 'li.product, li.product a')).toMatchObject({ count: 8, nested: 4 });
    expect(probe(document, 'li..product')).toEqual({ error: 'bad-selector' });
    const found = probe(document, '.price', 2);
    expect('samples' in found && found.samples).toEqual([
      { what: 'span.price', text: 'EUR 129,90', url: '', image: '' },
      { what: 'span.price', text: 'EUR 45,00', url: '', image: '' },
    ]);
  });

  it('gives the HTML of the match asked for', () => {
    expect(htmlOf(document, '.product', 1)).toMatchObject({ count: 4 });
    expect((htmlOf(document, '.product', 1) as { html: string }).html).toContain('Camp Stove');
    expect(htmlOf(document, '.nothing')).toEqual({ error: 'none' });
    expect(htmlOf(document, '..')).toEqual({ error: 'bad-selector' });
  });

  it('finds text, and says how to reach it', () => {
    const items = Array.from(document.querySelectorAll('.product'));
    const found = findText(document, 'eur  129,90', items);
    // Once: the copy inside the <script> does not count.
    expect(found.total).toBe(1);
    expect(found.hits[0]).toMatchObject({ what: 'span.price', text: 'EUR 129,90', path: 'ul.shop > li.product > span.price', field: '[itemprop="price"]' });
    // "Things like it": the three prices.
    expect(found.hits[0]!.alike[found.hits[0]!.best]).toMatchObject({ count: 3 });
    expect(findText(document, 'Trail Tent').hits[0]!.field).toBeUndefined();
    expect(findText(document, 'no such thing').total).toBe(0);
  });

  it('reports on a selection', () => {
    const report = selectionReport(Array.from(document.querySelectorAll('li.product, li.product a')));
    expect(report).toMatchObject({ count: 8, nested: 4, kinds: '4 × li.product, 4 × a.name' });
    expect(report.html).toContain('Trail Tent');
  });
});

describe('what is wrong with a selection', () => {
  const texts = async (setup: (panel: ReturnType<typeof testPanel>) => Promise<void>) => {
    const panel = testPanel();
    await setup(panel);
    return diagnose(panel.view(), await panel.inspect(800)).map((issue) => `${issue.level}: ${issue.text}`);
  };

  it('finds nothing wrong with a good one', async () => {
    expect(await texts((panel) => panel.select('li.product', false))).toEqual([]);
  });

  it('notices a selector that matches nothing, or one item, or items inside items', async () => {
    expect((await texts((panel) => panel.select('li.gone', false)))[0]).toMatch(/^problem: The selector `li.gone` matches nothing/);
    expect((await texts((panel) => panel.select('h1', false)))[0]).toMatch(/^note: Only one item is selected/);
    expect((await texts((panel) => panel.select('li.product, li.product a', false))).join('\n')).toMatch(/problem: 4 of 8 items sit inside another selected item/);
  });

  it('notices fields that are empty, or the same everywhere', async () => {
    const issues = await texts(async (panel) => {
      await panel.select('li.product', false);
      await panel.setFields([
        { name: 'price', selector: '.price', take: 'text', attr: '', pattern: '' },
        { name: 'rating', selector: '.stars', take: 'text', attr: '', pattern: '' },
        { name: 'shop', selector: '', take: 'attr', attr: 'class', pattern: '(product)' },
      ]);
    });
    expect(issues).toHaveLength(3);
    expect(issues[0]).toMatch(/^note: The field "price" is empty in 1 of 4 rows/);
    expect(issues[1]).toMatch(/^problem: The field "rating" is empty in every row/);
    expect(issues[2]).toMatch(/^note: The field "shop" has the same value in every row/);
  });

  it('notices tidying that removes everything', async () => {
    const issues = await texts(async (panel) => {
      await panel.select('li.product', false);
      panel.setFilter({ keep: 'kayak', drop: '', regex: false, dedupe: true });
    });
    expect(issues).toEqual(['problem: All 4 rows are removed by tidying (keep "kayak", drop ""). Loosen Keep or Drop.']);
  });
});

describe('the assistant’s tools', () => {
  it('describes the panel in words', async () => {
    const panel = testPanel();
    expect(describeState(panel.view(), null)).toContain('Selection: nothing is selected yet.');
    await panel.select('li.product', false);
    await panel.setFields([{ name: 'price', selector: '.price', take: 'text', attr: '', pattern: '(\\d+,\\d+)' }]);
    const state = describeState(panel.view(), await panel.inspect(800));
    expect(state).toContain('Page: "Tents" https://shop.example/tents');
    expect(state).toContain('Selection: `li.product`, given as a CSS selector. It matches 4 items: 4 × li.product.');
    expect(state).toContain('- price: the text of `.price`, only the part /(\\d+,\\d+)/ (empty in 1 of 4 rows)');
    expect(state).toContain('Tidy: duplicates removed. 4 rows left of 4.');
    expect(state).toContain('"price":"129,90"');
    expect(state).toContain('HTML of the first selected item:');
    expect(state).toContain('Note: The field "price" is empty in 1 of 4 rows');
  });

  it('looks without changing anything', async () => {
    const panel = testPanel();
    const overview = await runTool(panel, 'page_overview', {});
    expect(overview.text).toContain('1. `li.product` × 4, with links and images');
    expect((await runTool(panel, 'test_selector', { selector: '.price' })).text).toContain('`.price` matches 3 elements.');
    expect((await runTool(panel, 'get_html', { selector: '.product', number: 2 })).text).toContain('Camp Stove');
    expect(overview.text).toContain('- `div.cookie-banner`: "We use cookies. OK"');
    expect((await runTool(panel, 'find_on_page', { text: 'camp stove' })).text).toContain('things like it: 4 with `a.name`');
    expect((await runTool(panel, 'find_on_page', { text: 'cookie bar' })).text).toContain('1. `div.cookie-banner` <div.cookie-banner>');
    expect((await runTool(panel, 'find_on_page', { text: 'kayak' })).text).toContain('see the blocks in page_overview');
    expect(panel.view().source).toBeNull();
  });

  it('selects, adds fields and tidies', async () => {
    const panel = testPanel();
    const selected = await runTool(panel, 'select_items', { selector: 'li.product' });
    expect(selected).toMatchObject({ failed: false, short: 'Selected 4 items with `li.product`' });
    expect(selected.text).toContain('It matches 4 items');

    const fields = await runTool(panel, 'set_fields', {
      fields: [
        { name: 'name', selector: 'a.name' },
        { name: 'price', selector: '.price', pattern: '(\\d+,\\d+)' },
        { name: 'date', selector: 'time', take: 'attr', attr: 'datetime' },
      ],
    });
    expect(fields.short).toBe('Set 3 fields: name, price, date');
    expect(panel.view().kept[0]?.fields).toEqual({ name: 'Trail Tent', price: '129,90', date: '2026-12-01' });

    const tidied = await runTool(panel, 'set_filter', { drop: 'lantern' });
    expect(tidied.short).toBe('Tidied: 3 rows left of 4');
    expect(tidied.text).toContain('Removed by tidying (1), for example:\n- "Lantern');
    expect(panel.view().filter).toEqual({ keep: '', drop: 'lantern', regex: false, dedupe: true });
    expect((await runTool(panel, 'get_rows', { from: 2, count: 1 })).text).toContain('2. {"text":"Camp Stove');
  });

  it('refuses what would break the panel, and says why', async () => {
    const panel = testPanel();
    await runTool(panel, 'select_items', { selector: 'li.product' });
    expect(await runTool(panel, 'select_items', { selector: 'li.nope' })).toMatchObject({ failed: true });
    expect(await runTool(panel, 'select_items', { selector: 'li..x' })).toMatchObject({ failed: true });
    expect(panel.view().source?.selector).toBe('li.product');

    const bad = async (field: object) => (await runTool(panel, 'set_fields', { fields: [field] })).text;
    expect(await bad({ name: 'url', selector: 'a' })).toContain('Every row already has "url"');
    expect(await bad({ name: 'Price!', selector: 'a' })).toContain('cannot be a field name');
    expect(await bad({ name: 'price', selector: 'a[' })).toContain('not a valid CSS selector');
    expect(await bad({ name: 'price', selector: 'a', pattern: '(' })).toContain('not a valid regular expression');
    expect(await bad({ name: 'when', selector: 'time', take: 'attr' })).toContain('no attribute is named');
    expect(panel.view().fields).toEqual([]);

    expect(await runTool(panel, 'set_filter', { keep: '(', regex: true })).toMatchObject({ failed: true });
    expect(await runTool(panel, 'no_such_tool', {})).toMatchObject({ failed: true });
  });

  it('erases from the page and brings it back', async () => {
    const panel = testPanel();
    expect(await runTool(panel, 'erase_from_page', { selector: '.cookie-banner' })).toMatchObject({ failed: false, short: 'Erased 1 element from the page' });
    expect(document.querySelector('.cookie-banner')).toBeNull();
    expect(await runTool(panel, 'undo_erase', {})).toMatchObject({ failed: false });
    expect(document.querySelector('.cookie-banner')).not.toBeNull();
    expect(await runTool(panel, 'undo_erase', {})).toMatchObject({ failed: true });
  });

  it('keeps answers within the room it is given', async () => {
    const panel = testPanel();
    document.body.innerHTML = `<ul>${'<li class="row"><a href="/x">A fairly long line of text for this row</a></li>'.repeat(300)}</ul>`;
    await runTool(panel, 'select_items', { selector: 'li.row' });
    expect((await runTool(panel, 'get_rows', { count: 30 }, 1200)).text.length).toBeLessThan(1500);
    expect((await runTool(panel, 'look_at_selection', {}, 1200)).text.length).toBeLessThan(2200);
  });
});
