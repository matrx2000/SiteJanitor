import { flatten } from './extract';
import type { Row } from './types';

export type Format = 'json' | 'csv' | 'list';
/** "text", "url", "image", or the name of a field. */
export type Column = string;

export interface ExportMeta {
  url: string;
  title: string;
  selector: string;
  extractedAt: Date;
}

const BUILT_IN = ['text', 'url', 'image'] as const;

/** The built-in columns that actually hold something, then every named field. */
export function columnsOf(rows: Row[]): Column[] {
  const used: Column[] = BUILT_IN.filter((c) => rows.some((r) => r[c]));
  const named = Object.keys(rows.find((r) => r.fields)?.fields ?? {});
  return [...(used.length ? used : ['text']), ...named];
}

export function toJson(rows: Row[], meta: ExportMeta): string {
  const columns = columnsOf(rows);
  return JSON.stringify(
    {
      page: meta.url,
      title: meta.title,
      extractedAt: meta.extractedAt.toISOString(),
      selector: meta.selector,
      count: rows.length,
      rows: rows.map((r) => {
        const flat = flatten(r);
        return Object.fromEntries(columns.map((c) => [c, flat[c] ?? '']));
      }),
    },
    null,
    2,
  );
}

const csvCell = (value: string) => (/[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

export function toCsv(rows: Row[]): string {
  const columns = columnsOf(rows);
  const lines = [
    columns.join(','),
    ...rows.map((r) => {
      const flat = flatten(r);
      return columns.map((c) => csvCell(flat[c] ?? '')).join(',');
    }),
  ];
  return lines.join('\r\n') + '\r\n';
}

/** One value per line: the link if there is one, else the image, else the text. */
export function toList(rows: Row[]): string {
  return rows.map((r) => r.url || r.image || r.text).join('\n') + '\n';
}

export function serialize(rows: Row[], format: Format, meta: ExportMeta): string {
  if (format === 'json') return toJson(rows, meta);
  if (format === 'csv') return toCsv(rows);
  return toList(rows);
}

export const FORMATS: Record<Format, { label: string; ext: string; mime: string }> = {
  json: { label: 'JSON', ext: 'json', mime: 'application/json' },
  csv: { label: 'CSV', ext: 'csv', mime: 'text/csv' },
  list: { label: 'List', ext: 'txt', mime: 'text/plain' },
};

const pad = (n: number) => String(n).padStart(2, '0');

/** e.g. "example.com-20261225-143007.json" (safe on every file system). */
export function exportFileName(host: string, ext: string, when: Date): string {
  const safeHost = host.replace(/[^a-z0-9.-]+/gi, '_').replace(/^[._]+|[._]+$/g, '') || 'page';
  const stamp =
    `${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}` +
    `-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}`;
  return `${safeHost}-${stamp}.${ext}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
