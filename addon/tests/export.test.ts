import { describe, expect, it } from 'vitest';
import { columnsOf, exportFileName, formatBytes, toCsv, toJson, toList } from '../src/lib/export';
import type { Row } from '../src/lib/types';

const rows: Row[] = [
  { id: 0, text: 'Plain', url: 'https://x.test/a', image: '', key: 'a' },
  { id: 1, text: 'Has, comma and "quotes"', url: 'https://x.test/b', image: '', key: 'b' },
  { id: 2, text: 'No link', url: '', image: '', key: 'c' },
];
const meta = { url: 'https://x.test/', title: 'X', selector: 'a[href]', extractedAt: new Date('2026-12-25T10:00:00Z') };

describe('export', () => {
  it('only includes columns that hold something', () => {
    expect(columnsOf(rows)).toEqual(['text', 'url']);
    expect(columnsOf([])).toEqual(['text']);
  });

  it('writes CSV with proper quoting', () => {
    expect(toCsv(rows)).toBe(
      'text,url\r\nPlain,https://x.test/a\r\n"Has, comma and ""quotes""",https://x.test/b\r\nNo link,\r\n',
    );
  });

  it('writes JSON with page details and the rows, without internal fields', () => {
    const parsed = JSON.parse(toJson(rows, meta));
    expect(parsed).toMatchObject({ page: 'https://x.test/', selector: 'a[href]', count: 3 });
    expect(parsed.extractedAt).toBe('2026-12-25T10:00:00.000Z');
    expect(parsed.rows[0]).toEqual({ text: 'Plain', url: 'https://x.test/a' });
  });

  it('writes a plain list: link if there is one, otherwise text', () => {
    expect(toList(rows)).toBe('https://x.test/a\nhttps://x.test/b\nNo link\n');
  });

  it('builds safe, sortable file names', () => {
    const when = new Date(2026, 11, 25, 14, 30, 7);
    expect(exportFileName('www.example.com', 'json', when)).toBe('www.example.com-20261225-143007.json');
    expect(exportFileName('../evil\\host:8080', 'csv', when)).toBe('evil_host_8080-20261225-143007.csv');
    expect(exportFileName('', 'txt', when)).toBe('page-20261225-143007.txt');
  });

  it('formats sizes for people', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });
});
