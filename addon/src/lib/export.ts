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

/**
 * Rows as plain values under named columns: what an export is written from.
 * The assistant's edited copy of the rows is kept this way too.
 */
export interface Table {
  columns: Column[];
  rows: Record<string, string>[];
}

/** The rows as they are exported: every row with the same columns. */
export function tableOf(rows: Row[]): Table {
  const columns = columnsOf(rows);
  return {
    columns,
    rows: rows.map((r) => {
      const flat = flatten(r);
      return Object.fromEntries(columns.map((c) => [c, flat[c] ?? '']));
    }),
  };
}

/** `edits`: what the assistant was told to do to the rows, when this is its edited copy. */
export function tableToJson(table: Table, meta: ExportMeta & { edits?: string[] }): string {
  return JSON.stringify(
    {
      page: meta.url,
      title: meta.title,
      extractedAt: meta.extractedAt.toISOString(),
      selector: meta.selector,
      count: table.rows.length,
      ...(meta.edits?.length ? { edits: meta.edits } : {}),
      rows: table.rows.map((row) => Object.fromEntries(table.columns.map((c) => [c, row[c] ?? '']))),
    },
    null,
    2,
  );
}

const csvCell = (value: string) => (/[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

export function tableToCsv(table: Table): string {
  const lines = [table.columns.join(','), ...table.rows.map((row) => table.columns.map((c) => csvCell(row[c] ?? '')).join(','))];
  return lines.join('\r\n') + '\r\n';
}

/** One column, one row per line: a line break inside a value becomes a space. */
export function tableToList(table: Table, column: Column): string {
  return table.rows.map((row) => (row[column] ?? '').replace(/\s*[\r\n]+\s*/g, ' ')).join('\n') + '\n';
}

export const toJson = (rows: Row[], meta: ExportMeta): string => tableToJson(tableOf(rows), meta);

export const toCsv = (rows: Row[]): string => tableToCsv(tableOf(rows));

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
