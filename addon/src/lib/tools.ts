import { diagnose, fieldStats, type PanelView } from './diagnose';
import { flatten } from './extract';
import { compilePattern } from './filter';
import { clip, type HtmlOf, type Outline, type Probe, type SelectionReport, type TextHits } from './inspect';
import type { ToolSpec } from './llm';
import type { Attachment } from './attachments';
import { PAGE_TOOLS, type PageHands, runPageTool } from './page-tools';
import { type MouseHands, POINTER_TOOLS, runPointerTool } from './pointer-tools';
import { runWebTool, WEB_TOOLS, type WebHands } from './web-tools';
import { FIELD_NAME, MAX_FIELDS, RESERVED_FIELD_NAMES } from './selector';
import type { Field, FilterOptions, Take } from './types';

/**
 * The assistant's hands and eyes.
 *
 * Each tool either looks at the page (without changing it) or changes the
 * panel's setup the way the user could with the mouse: what is grabbed, its
 * fields, how it is tidied, what is erased from the view. There is on purpose
 * no tool that exports, downloads, publishes or signs in: those stay buttons
 * that only the user presses.
 *
 * Three more sets of tools reach further, each with the user's say:
 * changing the page itself (page-tools.ts), a mouse and keyboard on the page
 * with a cursor the user sees (pointer-tools.ts), and searching the internet
 * and opening tabs (web-tools.ts).
 */

/** What the tools need from the panel. A page answer of null means the page cannot be reached. */
export interface Panel extends PageHands, MouseHands, WebHands {
  view(): PanelView;
  /** The current selection as the page sees it; null when nothing is selected or the page is out of reach. */
  inspect(budget: number): Promise<SelectionReport | null>;
  outline(): Promise<Outline | null>;
  probe(selector: string, limit: number): Promise<Probe | null>;
  html(selector: string, index: number, budget: number): Promise<HtmlOf | null>;
  findText(text: string, limit: number): Promise<TextHits | null>;
  /** Grab what the selector matches. Fields are dropped unless `keepFields`. */
  select(selector: string, keepFields: boolean): Promise<void>;
  setFields(fields: Field[]): Promise<void>;
  setFilter(filter: FilterOptions): void;
  erase(selector: string): Promise<{ erased: number } | { error: 'bad-selector' } | null>;
  undo(all: boolean): Promise<void>;
  /** Scroll the page to a row and outline it. */
  show(rowId: number): void;
}

export interface Outcome {
  /** What the model reads. */
  text: string;
  /** One line for the user: what was done. */
  short: string;
  failed: boolean;
  /**
   * The tool ran, but did not get there: a selector that matches nothing, a
   * change that leaves a problem behind. Counted with the failures when the
   * assistant looks back at what it took to get something right.
   */
  missed?: boolean;
  /** Pictures that come with the result: a screenshot of the page. */
  files?: Attachment[];
}

const TAKES: Take[] = ['text', 'link', 'image', 'attr', 'html'];

const selectorArg = { type: 'string', description: 'A CSS selector.' };

export const TOOLS: ToolSpec[] = [
  {
    name: 'look_at_selection',
    description:
      'The panel as it is now: the page, what is selected, the fields, the tidy settings, the first rows, the HTML of the first selected item, and the issues found. Use it when you need a fresh look, e.g. after the user changed something.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'page_overview',
    description:
      'An overview of the page: its headings, the blocks it is made of (navigation, banners, sidebars, cookie bars, footer), and the groups of elements that repeat on it (likely lists: products, articles, table rows), each with a selector and a sample. Start here when nothing is selected yet, or to find a part of the page to erase.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'find_on_page',
    description:
      'Find where a piece of text is on the page: words that are written on it, such as a product name or a price the user mentions (not a description of it). For each place: the element, its ancestors, selectors for "things like it" with their counts, and, when it sits inside a selected item, the field selector that reaches it.',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string', description: 'Text as it is shown on the page. Case and spacing do not matter.' } },
      required: ['text'],
    },
  },
  {
    name: 'test_selector',
    description: 'Try a CSS selector on the page without changing anything: how many elements it matches, and what the first ones hold.',
    parameters: { type: 'object', properties: { selector: selectorArg }, required: ['selector'] },
  },
  {
    name: 'get_html',
    description:
      'The compact HTML of one element a selector matches: tags, classes and attributes, and the start of each text. Use it to see what is inside an item before defining fields.',
    parameters: {
      type: 'object',
      properties: { selector: selectorArg, number: { type: 'integer', description: 'Which match, counted from 1. Default 1.' } },
      required: ['selector'],
    },
  },
  {
    name: 'select_items',
    description:
      'Grab every element the selector matches: each becomes one row. This replaces the current selection. For a list, select the whole entry (the card or the table row), not a part of it. Returns the new state.',
    parameters: {
      type: 'object',
      properties: {
        selector: selectorArg,
        keep_fields: { type: 'boolean', description: 'Keep the fields that are defined now. Default false: a new selection starts without fields.' },
      },
      required: ['selector'],
    },
  },
  {
    name: 'set_fields',
    description:
      'Define the named fields (extra columns) of the selection. Replaces all fields: include the ones to keep. Each field is looked up inside every item. Returns the new state with how often each field is empty.',
    parameters: {
      type: 'object',
      properties: {
        fields: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Column name: small letters, digits and _, starting with a letter. Not text, url, image, file, key or id.' },
              selector: { type: 'string', description: 'CSS selector inside the item. "" means the item itself.' },
              take: { type: 'string', enum: TAKES, description: 'What to take from the element: its text, its link, its image, one attribute, or its HTML. Default text.' },
              attr: { type: 'string', description: 'The attribute to read when take is "attr", e.g. datetime or data-price.' },
              pattern: { type: 'string', description: 'Optional regular expression: keeps its first group, or the whole match. E.g. (\\d+[.,]\\d+) for the number in a price.' },
            },
            required: ['name', 'selector'],
          },
        },
      },
      required: ['fields'],
    },
  },
  {
    name: 'set_filter',
    description:
      'Change how the rows are tidied. Only the settings you give change. keep: only rows containing this; drop: no rows containing this. Both look at text, links and fields, ignoring case; * stands for anything. With regex true they are regular expressions. They match text, they do not compare numbers. Returns which rows stay and which go: check both.',
    parameters: {
      type: 'object',
      properties: {
        keep: { type: 'string' },
        drop: { type: 'string' },
        regex: { type: 'boolean' },
        dedupe: { type: 'boolean', description: 'Remove duplicate rows.' },
      },
    },
  },
  {
    name: 'get_rows',
    description: 'Read rows as they will be exported, after tidying.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'integer', description: 'First row, counted from 1. Default 1.' },
        count: { type: 'integer', description: 'How many rows. Default 10, at most 30.' },
      },
    },
  },
  {
    name: 'show_on_page',
    description: 'Scroll the page to one row and outline it, so the user sees which one you mean.',
    parameters: { type: 'object', properties: { row: { type: 'integer', description: 'The row, counted from 1.' } }, required: ['row'] },
  },
  {
    name: 'erase_from_page',
    description:
      "Remove every element the selector matches from the user's view of the page (banners, sidebars, adverts). It can be undone, and reloading the page brings everything back. Test the selector first.",
    parameters: { type: 'object', properties: { selector: selectorArg }, required: ['selector'] },
  },
  {
    name: 'undo_erase',
    description: 'Bring back what was last erased from the page, or everything that was erased.',
    parameters: { type: 'object', properties: { all: { type: 'boolean', description: 'Bring back everything. Default false.' } } },
  },
  // Changing the page itself, its HTML and its JavaScript: see page-tools.ts.
  ...PAGE_TOOLS,
  // Eyes, mouse and keyboard on the page: see pointer-tools.ts.
  ...POINTER_TOOLS,
  // Searching the internet and opening tabs: see web-tools.ts.
  ...WEB_TOOLS,
];

// ── Describing the panel ───────────────────────────────────────────────────

const HOW: Record<string, string> = {
  preset: 'chosen with a "grab all" button',
  pick: 'picked by clicking on the page',
  css: 'given as a CSS selector',
  recipe: 'from a saved recipe',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function describeField(field: Field): string {
  const what = field.take === 'attr' ? `the attribute ${field.attr}` : field.take === 'text' ? 'the text' : `the ${field.take}`;
  const where = field.selector ? `\`${field.selector}\`` : 'the item itself';
  return `${field.name}: ${what} of ${where}${field.pattern ? `, only the part /${field.pattern}/` : ''}`;
}

const shortened = (values: Record<string, string>, max = 140) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, clip(value, max)]));

/** A row as it is exported, with long values shortened. */
function rowLine(view: PanelView, at: number): string {
  const row = view.kept[at];
  if (!row) return '';
  return `${at + 1}. ${JSON.stringify(shortened(flatten(row)))}`;
}

export interface DescribeOptions {
  /** How many rows to show. */
  rows: number;
  /** Include the HTML of the first item. */
  html: boolean;
}

/**
 * The panel's state in plain text: the page, the selection, its fields, how
 * it is tidied, the first rows and what looks wrong. This is the assistant's
 * picture of "what the user has selected right now".
 */
export function describeState(view: PanelView, report: SelectionReport | null, options: DescribeOptions = { rows: 5, html: true }): string {
  const lines: string[] = [];
  const { page, source, fields, filter, rows, kept } = view;

  if (!view.ready) {
    lines.push(
      'Page: SiteJanitor has no access to the page in this tab. The user has to click the SiteJanitor toolbar button on it; browser pages and the add-on store cannot be opened at all. Tools that look at the page will not work until then.',
    );
    return lines.join('\n');
  }
  lines.push(`Page: ${page?.title ? `"${clip(page.title, 100)}" ` : ''}${page?.url ?? ''}`);

  if (!source) {
    lines.push('Selection: nothing is selected yet.');
    if (view.erased) lines.push(`Erased from the page: ${plural(view.erased, 'element')}.`);
    return lines.join('\n');
  }

  const what = source.kind === 'preset' || source.kind === 'recipe' ? ` ("${source.label}")` : '';
  lines.push(
    `Selection: \`${source.selector}\`, ${HOW[source.kind] ?? ''}${what}. It matches ${plural(view.total, 'item')}${
      view.total > rows.length ? ` (the first ${rows.length} are used)` : ''
    }${report?.kinds ? `: ${report.kinds}` : ''}.`,
  );
  if (view.ladder && view.ladder.candidates.length > 1) {
    const rungs = view.ladder.candidates
      .map((rung, at) => `${rung.count} with \`${rung.selector}\`${at === view.ladder!.index ? ' (in use)' : ''}`)
      .join('; ');
    lines.push(`Other group sizes the same click offers, narrowest first: ${rungs}.`);
  }

  if (fields.length) {
    lines.push('Fields:');
    for (const field of fields) {
      const { empty } = fieldStats(rows, field.name);
      lines.push(`- ${describeField(field)}${rows.length ? ` (empty in ${empty} of ${rows.length} rows)` : ''}`);
    }
  } else {
    lines.push('Fields: none. Each row has only its text, url (the link) and image.');
  }

  const tidy = [
    filter.keep ? `keep "${filter.keep}"` : null,
    filter.drop ? `drop "${filter.drop}"` : null,
    filter.keep || filter.drop ? (filter.regex ? 'as regular expressions' : 'as plain text') : null,
    filter.dedupe ? 'duplicates removed' : 'duplicates kept',
    view.removedByHand ? `${plural(view.removedByHand, 'row')} removed by hand` : null,
  ].filter(Boolean);
  lines.push(`Tidy: ${tidy.join(', ')}. ${plural(kept.length, 'row')} left of ${rows.length}.`);

  const shown = Math.min(options.rows, kept.length);
  if (shown > 0) {
    lines.push(shown < kept.length ? `First ${shown} rows of ${kept.length}:` : 'Rows:');
    for (let at = 0; at < shown; at++) lines.push(rowLine(view, at));
  }
  if (options.html && report?.html) lines.push('HTML of the first selected item:', report.html);
  if (view.erased) lines.push(`Erased from the page: ${plural(view.erased, 'element')}.`);

  const issues = diagnose(view, report);
  if (issues.length) {
    lines.push('Issues found:');
    for (const issue of issues) lines.push(`- ${issue.level === 'problem' ? 'PROBLEM' : 'Note'}: ${issue.text}`);
  } else {
    lines.push('Issues found: none.');
  }
  return lines.join('\n');
}

// ── Running a tool ─────────────────────────────────────────────────────────

type Args = Record<string, unknown>;

const text = (args: Args, name: string) => (typeof args[name] === 'string' ? (args[name] as string).trim() : '');
const flag = (args: Args, name: string, fallback: boolean) => (typeof args[name] === 'boolean' ? (args[name] as boolean) : fallback);
function whole(args: Args, name: string, fallback: number, min: number, max: number): number {
  const value = typeof args[name] === 'string' ? Number(args[name]) : args[name];
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}

const ok = (short: string, body: string): Outcome => ({ text: body, short, failed: false });
const fail = (body: string, short = body): Outcome => ({ text: body, short, failed: true });

const NO_PAGE = fail(
  'The page cannot be reached. The user has to click the SiteJanitor toolbar button on this page first (browser pages cannot be opened at all).',
  'The page cannot be reached',
);
const badSelector = (selector: string) => fail(`\`${selector}\` is not a valid CSS selector. Nothing was changed.`, 'Not a valid selector');

function sampleLines(probe: Extract<Probe, { count: number }>): string[] {
  return probe.samples.map(
    (sample, at) => `${at + 1}. <${sample.what}> ${JSON.stringify(sample.text)}${sample.url ? ` link: ${sample.url}` : ''}${sample.image ? ' (has an image)' : ''}`,
  );
}

/** A field as the model gave it, checked. Returns the problem as text instead when there is one. */
export function readField(raw: unknown, at: number, taken: Set<string>): Field | string {
  if (!raw || typeof raw !== 'object') return `Field ${at + 1} is not an object.`;
  const given = raw as Args;
  const name = text(given, 'name').toLowerCase();
  if (!FIELD_NAME.test(name)) return `"${name}" cannot be a field name: use small letters, digits and _, starting with a letter.`;
  if (RESERVED_FIELD_NAMES.includes(name)) return `Every row already has "${name}". Give the field another name, e.g. "${name}_value".`;
  if (taken.has(name)) return `Two fields are called "${name}".`;
  const take = (text(given, 'take') || 'text') as Take;
  if (!TAKES.includes(take)) return `Field "${name}": take must be one of ${TAKES.join(', ')}.`;
  const attr = take === 'attr' ? text(given, 'attr') : '';
  if (take === 'attr' && !attr) return `Field "${name}": take is "attr" but no attribute is named.`;
  const pattern = text(given, 'pattern');
  if (pattern) {
    try {
      new RegExp(pattern, 'i');
    } catch (error) {
      return `Field "${name}": the pattern is not a valid regular expression (${error instanceof Error ? error.message : 'invalid'}).`;
    }
  }
  taken.add(name);
  return { name, selector: text(given, 'selector'), take, attr, pattern };
}

/** The panel's state as the model is shown it, sized to `budget` characters of page material. */
export async function panelState(panel: Panel, budget: number, html = true): Promise<string> {
  const htmlBudget = Math.max(400, Math.min(1500, Math.round(budget * 0.4)));
  const report = panel.view().source ? await panel.inspect(htmlBudget) : null;
  return describeState(panel.view(), report, { rows: budget < 2500 ? 3 : 5, html });
}

/**
 * Run one tool for the assistant. `budget` is the most characters of page
 * material (HTML, samples) to give back: small windows get small answers.
 */
export async function runTool(panel: Panel, name: string, args: Args, budget = 4000): Promise<Outcome> {
  /** The panel after a change, as the model should see it. */
  const state = (html: boolean) => panelState(panel, budget, html);
  /** The answer to a change of the setup: the panel as it is now. It missed when that leaves a problem. */
  const changed = async (short: string, html: boolean, more = ''): Promise<Outcome> => {
    const now = await state(html);
    return { ...ok(short, `Done. The panel now:\n${now}${more}`), ...(/^- PROBLEM: /m.test(now) ? { missed: true } : {}) };
  };

  switch (name) {
    case 'look_at_selection':
      return ok('Looked at the selection', await state(true));

    case 'page_overview': {
      const outline = await panel.outline();
      if (!outline) return NO_PAGE;
      const { counts } = outline;
      const lines = [
        `Page: "${outline.title}" ${outline.url}`,
        `It holds ${counts.links} links, ${counts.images} images, ${counts.tables} tables and ${counts.forms} forms.`,
      ];
      if (outline.headings.length) lines.push(`Headings: ${outline.headings.join(' | ')}`);
      if (outline.parts.length) {
        lines.push('The blocks of the page, top to bottom:');
        for (const part of outline.parts) {
          lines.push(`- \`${part.selector}\`${part.pinned ? ' (pinned: stays in place while scrolling)' : ''}: ${JSON.stringify(part.sample)}`);
        }
      }
      if (outline.groups.length) {
        lines.push('Groups that repeat (likely lists), the most list-like first:');
        outline.groups.forEach((group, at) => {
          const has = [group.links ? 'links' : '', group.images ? 'images' : ''].filter(Boolean).join(' and ');
          lines.push(`${at + 1}. \`${group.selector}\` × ${group.count}${has ? `, with ${has}` : ''}: ${JSON.stringify(group.sample)}`);
        });
      } else {
        lines.push('Nothing on the page repeats three times or more: it does not look like a list.');
      }
      return ok('Looked over the page', clip(lines.join('\n'), budget));
    }

    case 'find_on_page': {
      const wanted = text(args, 'text');
      if (!wanted) return fail('Give the text to look for.');
      const found = await panel.findText(wanted, 5);
      if (!found) return NO_PAGE;
      if (!found.total && found.named.length) {
        return ok(
          `Looked for “${clip(wanted, 30)}”: ${plural(found.named.length, 'element')} named like it`,
          [
            `"${wanted}" is not written on the page, but these elements are named like it:`,
            ...found.named.map((el, at) => `${at + 1}. \`${el.only}\` <${el.what}> ${JSON.stringify(el.text)}`),
          ].join('\n'),
        );
      }
      if (!found.total) {
        return {
          ...ok(
            `Looked for “${clip(wanted, 30)}”: not on the page`,
            `"${wanted}" is not in the page's text. find_on_page looks for words written on the page, not for a description: for a part of the page (a banner, a sidebar, a cookie bar) see the blocks in page_overview. Text may also be written differently (try a shorter piece), be inside a picture, or only appear after scrolling or clicking.`,
          ),
          missed: true,
        };
      }
      const lines = [`"${wanted}" is in ${plural(found.total, 'place')}${found.total > found.hits.length ? ` (the first ${found.hits.length} are shown)` : ''}:`];
      found.hits.forEach((hit, at) => {
        lines.push(`${at + 1}. <${hit.what}> ${JSON.stringify(hit.text)}`);
        lines.push(`   where: ${hit.path}`);
        lines.push(`   only this element: \`${hit.only}\``);
        lines.push(
          `   things like it: ${hit.alike.map((rung, n) => `${rung.count} with \`${rung.selector}\`${n === hit.best ? ' (the usual choice)' : ''}`).join('; ')}`,
        );
        if (hit.field !== undefined) {
          lines.push(`   it is inside a selected item: as a field, its selector is ${hit.field ? `\`${hit.field}\`` : '"" (the item itself)'}`);
        }
      });
      return ok(`Looked for “${clip(wanted, 30)}”: ${plural(found.total, 'place')}`, clip(lines.join('\n'), budget));
    }

    case 'test_selector': {
      const selector = text(args, 'selector');
      if (!selector) return fail('Give a selector.');
      const probe = await panel.probe(selector, 5);
      if (!probe) return NO_PAGE;
      if ('error' in probe) return badSelector(selector);
      const lines = [`\`${selector}\` matches ${plural(probe.count, 'element')}.`];
      if (probe.nested) lines.push(`${probe.nested} of them sit inside another match: as a selection, the same content would show up in several rows.`);
      if (probe.count) lines.push('The first ones:', ...sampleLines(probe));
      return {
        ...ok(`Tested \`${clip(selector, 40)}\`: ${plural(probe.count, 'match', 'matches')}`, clip(lines.join('\n'), budget)),
        ...(probe.count ? {} : { missed: true }),
      };
    }

    case 'get_html': {
      const selector = text(args, 'selector');
      if (!selector) return fail('Give a selector.');
      const number = whole(args, 'number', 1, 1, 100000);
      const found = await panel.html(selector, number - 1, Math.max(600, Math.min(3000, budget - 200)));
      if (!found) return NO_PAGE;
      if ('error' in found) {
        return found.error === 'bad-selector' ? badSelector(selector) : fail(`\`${selector}\` matches nothing on this page.`, 'Nothing matches');
      }
      const shown = Math.min(number, found.count);
      return ok(`Read the HTML of \`${clip(selector, 40)}\``, `\`${selector}\` matches ${plural(found.count, 'element')}. HTML of number ${shown}:\n${found.html}`);
    }

    case 'select_items': {
      const selector = text(args, 'selector');
      if (!selector) return fail('Give a selector.');
      const probe = await panel.probe(selector, 0);
      if (!probe) return NO_PAGE;
      if ('error' in probe) return badSelector(selector);
      if (!probe.count) return fail(`\`${selector}\` matches nothing on this page. The selection was not changed.`, 'Nothing matches');
      await panel.select(selector, flag(args, 'keep_fields', false));
      return changed(`Selected ${plural(probe.count, 'item')} with \`${clip(selector, 40)}\``, true);
    }

    case 'set_fields': {
      const view = panel.view();
      if (!view.source) return fail('Nothing is selected yet. Select the items first, then give them fields.', 'Nothing is selected');
      if (!Array.isArray(args.fields)) return fail('Give the fields as a list.');
      if (args.fields.length > MAX_FIELDS) return fail(`At most ${MAX_FIELDS} fields.`);
      const taken = new Set<string>();
      const fields: Field[] = [];
      for (const [at, raw] of args.fields.entries()) {
        const field = readField(raw, at, taken);
        if (typeof field === 'string') return fail(`${field} No field was changed.`, 'A field was not valid');
        if (field.selector) {
          const probe = await panel.probe(field.selector, 0);
          if (!probe) return NO_PAGE;
          if ('error' in probe) return fail(`Field "${field.name}": \`${field.selector}\` is not a valid CSS selector. No field was changed.`, 'A field was not valid');
        }
        fields.push(field);
      }
      await panel.setFields(fields);
      const names = fields.map((field) => field.name).join(', ');
      return changed(fields.length ? `Set ${plural(fields.length, 'field')}: ${names}` : 'Removed all fields', false);
    }

    case 'set_filter': {
      const before = panel.view().filter;
      const next: FilterOptions = {
        keep: typeof args.keep === 'string' ? args.keep : before.keep,
        drop: typeof args.drop === 'string' ? args.drop : before.drop,
        regex: flag(args, 'regex', before.regex),
        dedupe: flag(args, 'dedupe', before.dedupe),
      };
      for (const [label, pattern] of [['keep', next.keep], ['drop', next.drop]] as const) {
        try {
          compilePattern(pattern, next.regex);
        } catch (error) {
          return fail(`${label} is not a valid regular expression (${error instanceof Error ? error.message : 'invalid'}). The tidy settings were not changed.`, 'Not a valid pattern');
        }
      }
      panel.setFilter(next);
      const view = panel.view();
      const staying = new Set(view.kept.map((row) => row.key));
      const gone = view.rows.filter((row) => !staying.has(row.key));
      const removed = gone.length
        ? `\nRemoved by tidying (${gone.length}), for example:\n${gone
            .slice(0, 8)
            .map((row) => `- ${JSON.stringify(clip([row.text, ...Object.values(row.fields ?? {})].join(' | '), 140))}`)
            .join('\n')}\nCheck that every row removed should go, and every row left should stay.`
        : '';
      return changed(`Tidied: ${plural(view.kept.length, 'row')} left of ${view.rows.length}`, false, removed);
    }

    case 'get_rows': {
      const view = panel.view();
      if (!view.source) return fail('Nothing is selected yet.', 'Nothing is selected');
      if (!view.kept.length) return ok('Read the rows: none', 'There are no rows: nothing is left after tidying, or nothing matched.');
      const from = whole(args, 'from', 1, 1, view.kept.length);
      const count = whole(args, 'count', 10, 1, 30);
      const lines: string[] = [];
      let used = 0;
      for (let at = from - 1; at < Math.min(view.kept.length, from - 1 + count); at++) {
        const line = rowLine(view, at);
        if (used + line.length > budget && lines.length) break;
        lines.push(line);
        used += line.length + 1;
      }
      return ok(
        `Read rows ${from}–${from + lines.length - 1}`,
        `Rows ${from} to ${from + lines.length - 1} of ${view.kept.length}:\n${lines.join('\n')}`,
      );
    }

    case 'show_on_page': {
      const view = panel.view();
      const row = view.kept[whole(args, 'row', 1, 1, Math.max(1, view.kept.length)) - 1];
      if (!row) return fail('There is no such row.');
      panel.show(row.id);
      return ok('Showed a row on the page', `The page is scrolled to that row and it is outlined: ${JSON.stringify(clip(row.text, 100))}`);
    }

    case 'erase_from_page': {
      const selector = text(args, 'selector');
      if (!selector) return fail('Give a selector.');
      const probe = await panel.probe(selector, 0);
      if (!probe) return NO_PAGE;
      if ('error' in probe) return badSelector(selector);
      if (!probe.count) return fail(`\`${selector}\` matches nothing on this page. Nothing was erased.`, 'Nothing matches');
      if (probe.count > 200) {
        return fail(`\`${selector}\` matches ${probe.count} elements. That is too many to erase in one go: use a more exact selector.`, 'Too many matches');
      }
      const done = await panel.erase(selector);
      if (!done) return NO_PAGE;
      if ('error' in done) return badSelector(selector);
      return ok(
        `Erased ${plural(done.erased, 'element')} from the page`,
        `Erased ${plural(done.erased, 'element')} from the user's view of the page. undo_erase brings them back, and so does "Undo" under "Clean page".`,
      );
    }

    case 'undo_erase': {
      const all = flag(args, 'all', false);
      if (!panel.view().erased) return fail('Nothing has been erased from this page.', 'Nothing to bring back');
      await panel.undo(all);
      return ok(all ? 'Brought back everything erased' : 'Brought back the last erase', `Done. ${plural(panel.view().erased, 'element')} still erased.`);
    }

    default: {
      const done = (await runPageTool(panel, name, args, budget)) ?? (await runPointerTool(panel, name, args, budget)) ?? (await runWebTool(panel, name, args, budget));
      if (done) return done;
      return fail(`There is no tool called "${name}". The tools are: ${TOOLS.map((tool) => tool.name).join(', ')}.`, `Unknown tool ${name}`);
    }
  }
}
