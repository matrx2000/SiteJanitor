import type { FilterOptions, Row } from './types';

export const DEFAULT_FILTER: FilterOptions = { keep: '', drop: '', regex: false, dedupe: true };

export interface FilterResult {
  rows: Row[];
  /** Set when the "keep" / "drop" box holds an invalid regular expression. */
  keepError?: string;
  dropError?: string;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Turn what the user typed into a tester.
 * Plain mode: case-insensitive "contains", where * matches anything.
 * Regex mode: a case-insensitive regular expression.
 * Returns null for an empty box. Throws on an invalid regex.
 */
export function compilePattern(pattern: string, regex: boolean): RegExp | null {
  const trimmed = pattern.trim();
  if (!trimmed) return null;
  const source = regex ? trimmed : trimmed.split('*').map(escapeRegExp).join('.*');
  return new RegExp(source, 'i');
}

function tryCompile(pattern: string, regex: boolean): { re: RegExp | null; error?: string } {
  try {
    return { re: compilePattern(pattern, regex) };
  } catch (e) {
    return { re: null, error: e instanceof Error ? e.message : 'Invalid pattern' };
  }
}

/** A row matches if its text, its link, its image address or one of its fields matches. */
const matches = (re: RegExp, row: Row) =>
  re.test(row.text) ||
  re.test(row.url) ||
  re.test(row.image) ||
  (row.fields !== undefined && Object.values(row.fields).some((value) => re.test(value)));

export function applyFilter(rows: Row[], options: FilterOptions): FilterResult {
  const keep = tryCompile(options.keep, options.regex);
  const drop = tryCompile(options.drop, options.regex);

  let out = rows.filter(
    (row) => (!keep.re || matches(keep.re, row)) && !(drop.re && matches(drop.re, row)),
  );
  if (options.dedupe) out = dedupe(out);

  return { rows: out, keepError: keep.error, dropError: drop.error };
}

/**
 * Keep the first row for each key. If a later duplicate knows something the
 * first one doesn't (e.g. a thumbnail link followed by a titled link to the
 * same address), fold that into the row we keep.
 */
export function dedupe(rows: Row[]): Row[] {
  const seen = new Map<string, number>();
  const out: Row[] = [];
  for (const row of rows) {
    const at = seen.get(row.key);
    if (at === undefined) {
      seen.set(row.key, out.length);
      out.push(row);
      continue;
    }
    const kept = out[at];
    if (!kept) continue;
    if ((!kept.text && row.text) || (!kept.image && row.image)) {
      out[at] = { ...kept, text: kept.text || row.text, image: kept.image || row.image };
    }
  }
  return out;
}
