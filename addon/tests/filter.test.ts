import { describe, expect, it } from 'vitest';
import { applyFilter, compilePattern, DEFAULT_FILTER } from '../src/lib/filter';
import type { Row } from '../src/lib/types';

const row = (id: number, text: string, url = '', image = ''): Row => ({
  id,
  text,
  url,
  image,
  key: url ? `url:${url}` : `row:${text}`,
});

const rows = [
  row(0, 'Annual report', 'https://x.test/files/report.pdf'),
  row(1, 'Contact us', 'https://x.test/contact'),
  row(2, 'Sponsored: buy now', 'https://ads.test/click?id=1'),
  row(3, 'Product 42', 'https://x.test/product/42'),
];

describe('applyFilter', () => {
  it('keeps everything when the boxes are empty', () => {
    expect(applyFilter(rows, DEFAULT_FILTER).rows).toHaveLength(4);
  });

  it('keeps rows whose text or link contains the words, ignoring case', () => {
    const kept = applyFilter(rows, { ...DEFAULT_FILTER, keep: 'REPORT' }).rows;
    expect(kept.map((r) => r.id)).toEqual([0]);
    expect(applyFilter(rows, { ...DEFAULT_FILTER, keep: '/product/' }).rows.map((r) => r.id)).toEqual([3]);
  });

  it('drops matching rows', () => {
    const kept = applyFilter(rows, { ...DEFAULT_FILTER, drop: 'ads.test' }).rows;
    expect(kept.map((r) => r.id)).toEqual([0, 1, 3]);
  });

  it('treats * as "anything" in plain mode, and other symbols literally', () => {
    expect(applyFilter(rows, { ...DEFAULT_FILTER, keep: 'x.test/*/42' }).rows.map((r) => r.id)).toEqual([3]);
    expect(applyFilter(rows, { ...DEFAULT_FILTER, keep: 'click?id' }).rows.map((r) => r.id)).toEqual([2]);
    expect(applyFilter(rows, { ...DEFAULT_FILTER, keep: 'x.test/(' }).rows).toHaveLength(0);
  });

  it('supports regular expressions, anchored per field', () => {
    const kept = applyFilter(rows, { ...DEFAULT_FILTER, regex: true, keep: '\\.pdf$' }).rows;
    expect(kept.map((r) => r.id)).toEqual([0]);
    expect(
      applyFilter(rows, { ...DEFAULT_FILTER, regex: true, keep: '/product/\\d+$' }).rows.map((r) => r.id),
    ).toEqual([3]);
  });

  it('reports an invalid regex instead of throwing, and ignores that box', () => {
    const result = applyFilter(rows, { ...DEFAULT_FILTER, regex: true, keep: '(' });
    expect(result.keepError).toBeTruthy();
    expect(result.rows).toHaveLength(4);
  });

  it('merges duplicates, keeping the first position and the best text', () => {
    const dupes = [
      row(0, '', 'https://x.test/a', 'https://x.test/a.jpg'),
      row(1, 'Other', 'https://x.test/b'),
      row(2, 'Title A', 'https://x.test/a'),
    ];
    const out = applyFilter(dupes, DEFAULT_FILTER).rows;
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 0, text: 'Title A', image: 'https://x.test/a.jpg' });
    expect(applyFilter(dupes, { ...DEFAULT_FILTER, dedupe: false }).rows).toHaveLength(3);
  });
});

describe('compilePattern', () => {
  it('returns null for blank input', () => {
    expect(compilePattern('   ', false)).toBeNull();
  });
});
