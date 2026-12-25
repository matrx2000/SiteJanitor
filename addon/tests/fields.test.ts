import { beforeEach, describe, expect, it } from 'vitest';
import { columnsOf, serialize } from '../src/lib/export';
import { elementToRow, fieldValue, flatten } from '../src/lib/extract';
import { applyFilter } from '../src/lib/filter';
import { addressParts, templateAddress } from '../src/lib/publish';
import { fieldName, relativeSelector, suggestFieldName } from '../src/lib/selector';
import type { Field, Row } from '../src/lib/types';

const PAGE = `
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
    <li class="product">
      <a class="name" href="/p/mug">Mug</a>
      <div><span>plain</span><span>second</span></div>
    </li>
  </ul>
`;

const field = (patch: Partial<Field>): Field => ({ name: 'x', selector: '', take: 'text', attr: '', pattern: '', ...patch });

beforeEach(() => {
  document.body.innerHTML = PAGE;
});

const items = () => Array.from(document.querySelectorAll('.product'));

describe('fieldValue', () => {
  it('takes text, links, images and attributes from inside an item', () => {
    const [tent] = items();
    expect(fieldValue(tent!, field({ selector: '.price' }))).toBe('EUR 129,90');
    expect(fieldValue(tent!, field({ selector: '.name', take: 'link' }))).toMatch(/\/p\/tent$/);
    expect(fieldValue(tent!, field({ take: 'image' }))).toMatch(/\/tent\.jpg$/);
    expect(fieldValue(tent!, field({ selector: 'time', take: 'attr', attr: 'datetime' }))).toBe('2026-12-01');
    expect(fieldValue(tent!, field({ selector: '.name', take: 'html' }))).toBe('Trail Tent');
  });

  it('keeps only the part a pattern asks for', () => {
    const [tent] = items();
    expect(fieldValue(tent!, field({ selector: '.price', pattern: '(\\d+,\\d+)' }))).toBe('129,90');
    expect(fieldValue(tent!, field({ selector: '.price', pattern: 'eur' }))).toBe('EUR');
    expect(fieldValue(tent!, field({ selector: '.price', pattern: 'USD (\\d+)' }))).toBe('');
  });

  it('is empty when an item does not have the value', () => {
    const mug = items()[2]!;
    expect(fieldValue(mug, field({ selector: '.price' }))).toBe('');
    expect(fieldValue(mug, field({ selector: 'time', take: 'attr', attr: 'datetime' }))).toBe('');
  });

  it('reports a broken selector or pattern', () => {
    const [tent] = items();
    expect(() => fieldValue(tent!, field({ selector: 'a[' }))).toThrow();
    expect(() => fieldValue(tent!, field({ selector: '.price', pattern: '(' }))).toThrow(SyntaxError);
    // Also when the item has no value to try the pattern on.
    expect(() => fieldValue(items()[2]!, field({ selector: '.price', pattern: '(' }))).toThrow(SyntaxError);
  });
});

describe('rows with fields', () => {
  const fields = [field({ name: 'price', selector: '.price', pattern: '(\\d+,\\d+)' }), field({ name: 'day', selector: 'time', take: 'attr', attr: 'datetime' })];

  it('adds the named values to each row', () => {
    const rows = items().map((el, id) => elementToRow(el, id, fields));
    expect(rows[0]!.fields).toEqual({ price: '129,90', day: '2026-12-01' });
    expect(rows[2]!.fields).toEqual({ price: '', day: '' });
    expect(flatten(rows[1]!)).toMatchObject({ text: expect.stringContaining('Camp Stove'), price: '45,00', day: '2026-12-03' });
  });

  it('leaves rows without fields as they were', () => {
    const row = elementToRow(items()[0]!, 0);
    expect(row.fields).toBeUndefined();
    expect(Object.keys(flatten(row))).toEqual(['text', 'url', 'image']);
  });

  it('filters on field values too', () => {
    const rows: Row[] = [
      { id: 0, text: 'Tent', url: '', image: '', key: 'a', fields: { price: '129,90' } },
      { id: 1, text: 'Stove', url: '', image: '', key: 'b', fields: { price: '45,00' } },
    ];
    const kept = applyFilter(rows, { keep: '45,', drop: '', regex: false, dedupe: false });
    expect(kept.rows.map((r) => r.text)).toEqual(['Stove']);
    const dropped = applyFilter(rows, { keep: '', drop: '^129', regex: true, dedupe: false });
    expect(dropped.rows.map((r) => r.text)).toEqual(['Stove']);
  });

  it('exports one column per field', () => {
    const rows = items().map((el, id) => elementToRow(el, id, fields));
    expect(columnsOf(rows)).toEqual(expect.arrayContaining(['text', 'price', 'day']));
    const meta = { url: 'https://shop.test/', title: 'Shop', selector: '.product', extractedAt: new Date(0) };
    const csv = serialize(rows, 'csv', meta);
    expect(csv.split(/\r?\n/)[0]).toMatch(/price,day$/);
    expect(csv).toContain('"129,90",2026-12-01');
    const json = JSON.parse(serialize(rows, 'json', meta)) as { rows: Record<string, string>[] };
    expect(json.rows[1]).toMatchObject({ price: '45,00', day: '2026-12-03' });
    expect(json.rows[1]).not.toHaveProperty('fields');
    expect(json.rows[1]).not.toHaveProperty('key');
  });
});

describe('relativeSelector', () => {
  it('describes a clicked value so it is found in every item', () => {
    const [tent, stove] = items();
    const selector = relativeSelector(tent!, tent!.querySelector('.price')!);
    expect(tent!.querySelector(selector)).toBe(tent!.querySelector('.price'));
    expect(stove!.querySelector(selector)?.textContent).toBe('EUR 45,00');
  });

  it('is empty for the item itself and for elements outside it', () => {
    const [tent, stove] = items();
    expect(relativeSelector(tent!, tent!)).toBe('');
    expect(relativeSelector(tent!, stove!.querySelector('.price')!)).toBe('');
  });

  it('falls back to the position for elements with nothing to go by', () => {
    const mug = items()[2]!;
    const second = mug.querySelectorAll('span')[1]!;
    const selector = relativeSelector(mug, second);
    expect(selector).not.toBe('');
    expect(mug.querySelector(selector)).toBe(second);
  });
});

describe('field names', () => {
  it('makes names the server accepts', () => {
    const valid = /^[a-z][a-z0-9_]{0,29}$/;
    for (const text of ['Product Price', 'product-price', '2nd-hand price', 'x'.repeat(80), 'Größe']) {
      expect(fieldName(text)).toMatch(valid);
    }
    expect(fieldName('product-price')).toBe('product_price');
    expect(fieldName('url')).toBe('url_value');
    expect(fieldName('***')).toBe('');
  });

  it('guesses a name from what the element is', () => {
    const [tent] = items();
    expect(suggestFieldName(tent!.querySelector('.price')!)).toBe('price');
    expect(suggestFieldName(tent!.querySelector('time')!)).toBe('date');
    expect(suggestFieldName(tent!.querySelector('img')!)).toBe('picture');
  });
});

describe('changing parts of an address', () => {
  const url = 'https://shop.test/search?q=camping+tents&page=2&key=abc&q=again#top';

  it('lists the query parameters with a safe placeholder each', () => {
    const parts = addressParts(url);
    expect(parts.map((p) => p.name)).toEqual(['q', 'page', 'key', 'q']);
    expect(parts[0]).toMatchObject({ value: 'camping tents', placeholder: 'q' });
    // "key" is what the server's own API key is called; a second "q" needs its own name.
    expect(parts[2]!.placeholder).toBe('key_value');
    expect(parts[3]!.placeholder).toBe('q_2');
    expect(addressParts('https://shop.test/plain')).toEqual([]);
  });

  it('turns the chosen ones into placeholders and keeps the rest', () => {
    const made = templateAddress(url, new Set([0, 2]));
    expect(made.url).toBe('https://shop.test/search?q={q}&page=2&key={key_value}&q=again#top');
    expect(made.params).toEqual({ q: 'camping tents', key_value: 'abc' });
  });

  it('leaves the address alone when nothing is chosen', () => {
    expect(templateAddress(url, new Set())).toEqual({ url, params: {} });
  });
});
