import type { SelectionReport } from './inspect';
import type { Field, FilterOptions, Ladder, PageInfo, Row, Source } from './types';

/**
 * Everything the panel holds at one moment: what is grabbed, how it is
 * tidied, and what came out. This is what the assistant is shown.
 */
export interface PanelView {
  /** False when SiteJanitor has not been let into the page. */
  ready: boolean;
  page: PageInfo | null;
  source: Source | null;
  ladder: Ladder | null;
  fields: Field[];
  filter: FilterOptions;
  /** Every item read from the page, before tidying. */
  rows: Row[];
  /** How many items the selector matches; more than `rows` on a very long page. */
  total: number;
  /** The rows left after Keep, Drop, "No duplicates" and removing by hand. */
  kept: Row[];
  removedByHand: number;
  badSelector: boolean;
  badField: boolean;
  keepError?: string;
  dropError?: string;
  /** Elements erased from the page so far. */
  erased: number;
}

export interface Issue {
  /** problem: the result is wrong or empty. note: worth a look, may be fine. */
  level: 'problem' | 'note';
  text: string;
}

/** How many rows have nothing for a field, and whether all rows share one value. */
export function fieldStats(rows: Row[], name: string): { empty: number; same: boolean; longest: number } {
  let empty = 0;
  let longest = 0;
  const values = new Set<string>();
  for (const row of rows) {
    const value = row.fields?.[name] ?? '';
    if (!value) empty++;
    else values.add(value);
    longest = Math.max(longest, value.length);
  }
  return { empty, same: values.size === 1 && empty === 0 && rows.length >= 3, longest };
}

const of = (n: number, total: number) => `${n} of ${total}`;

/**
 * What looks wrong with the current selection, in plain words, each with the
 * usual way out. The same list is shown to the user and to the assistant.
 */
export function diagnose(view: PanelView, report: SelectionReport | null = null): Issue[] {
  const issues: Issue[] = [];
  const problem = (text: string) => issues.push({ level: 'problem', text });
  const note = (text: string) => issues.push({ level: 'note', text });
  const { source, rows, kept, fields, filter } = view;
  if (!source) return issues;
  const n = rows.length;

  if (view.badSelector) {
    problem(`The selector \`${source.selector}\` is not valid CSS, so nothing is selected.`);
    return issues;
  }
  if (n === 0) {
    problem(
      `The selector \`${source.selector}\` matches nothing on this page. It may belong to another page, or the content has not loaded yet (scrolling or waiting can help). Look at the page again and choose a selector that exists here.`,
    );
    return issues;
  }
  if (view.badField) {
    problem('One of the fields has a selector or an "only part" pattern that is not valid, so no row could be read. Fix or remove that field.');
  }

  if (n === 1) {
    note('Only one item is selected. That is right for a single thing; for a list, the selector is too narrow (an id or a position): pick a wider group.');
  }
  if (view.total > n) {
    note(`The selector matches ${view.total} elements; only the first ${n} are used. A selector this wide usually takes in more than the list that was meant.`);
  }
  if (report && report.nested > 0) {
    problem(
      `${of(report.nested, report.count)} items sit inside another selected item, so the same content shows up in several rows. The selector is too loose: name the item's own tag and class (${report.kinds}).`,
    );
  }

  const blank = rows.filter((row) => !row.text && !row.url && !row.image).length;
  if (blank === n) problem('Every row is empty: the selected elements hold no text, link or image. The selector points at empty elements.');
  else if (blank > n / 4) note(`${of(blank, n)} rows are empty (no text, link or image). The selector also matches placeholder or spacer elements.`);

  const lengths = rows.map((row) => row.text.length).sort((a, b) => a - b);
  const typical = lengths[Math.floor(lengths.length / 2)] ?? 0;
  if (typical > 600 && fields.length === 0) {
    note(
      `Each row holds a lot of text (about ${typical} characters). If one row should be one entry, the selector may take in a whole section: select the single entries instead. If the rows are right, add fields to split the text into columns.`,
    );
  }

  for (const field of fields) {
    const stats = fieldStats(rows, field.name);
    const where = field.selector ? `\`${field.selector}\`` : 'the item itself';
    if (stats.empty === n) {
      problem(
        `The field "${field.name}" is empty in every row. Its selector (${where}) finds nothing inside the items${field.pattern ? `, or its pattern /${field.pattern}/ never matches` : ''}. Field selectors are looked up inside each item, not on the whole page.`,
      );
    } else if (stats.empty > 0) {
      note(`The field "${field.name}" is empty in ${of(stats.empty, n)} rows: those items do not have it, or have it somewhere else.`);
    } else if (stats.same) {
      note(`The field "${field.name}" has the same value in every row. It may be reading something the items share instead of each item's own value.`);
    }
    if (stats.longest > 400 && field.take !== 'html') {
      note(`The field "${field.name}" holds up to ${stats.longest} characters. Its selector takes in too much, or it needs an "only part" pattern.`);
    }
  }

  if (view.keepError) problem(`Keep holds a regular expression that is not valid: ${view.keepError}`);
  if (view.dropError) problem(`Drop holds a regular expression that is not valid: ${view.dropError}`);

  if (kept.length === 0 && !view.badField) {
    problem(`All ${n} rows are removed by tidying (keep "${filter.keep}", drop "${filter.drop}"). Loosen Keep or Drop.`);
  } else {
    const distinct = new Set(rows.map((row) => row.key)).size;
    if (!filter.dedupe && distinct < n) {
      note(`${n - distinct} rows are duplicates of another row. Turning on "No duplicates" removes them.`);
    } else if (filter.dedupe && distinct <= n / 2 && n >= 4) {
      note(`${n - distinct} of the ${n} items are duplicates and were folded together. Often the selector matches both a picture link and a text link of the same entry.`);
    }
  }

  return issues;
}
