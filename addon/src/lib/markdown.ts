/**
 * Reads the Markdown a model writes, into blocks and pieces for the panel to
 * draw: paragraphs, headings, lists (nested, numbered, with tick boxes),
 * tables, quotes, code, rules, and inside a line bold, italic, struck-through
 * text, `code` and links.
 *
 * It gives back data, never HTML: the panel draws each piece as text, so
 * nothing a model (or a page it read) writes can run in the panel. HTML in
 * the text stays text. Pictures are not loaded: they become a link.
 *
 * Text that is not finished yet (a reply still arriving) is read as far as it
 * makes sense: an open `**` stays as typed until its end arrives, a table
 * starts once its line of dashes is there.
 */

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong' | 'em' | 'del'; parts: Inline[] }
  | { kind: 'link'; href: string; parts: Inline[] }
  | { kind: 'br' };

export type Align = 'left' | 'center' | 'right' | '';

export interface Item {
  parts: Inline[];
  /** A tick box in front: ticked or not. */
  done?: boolean;
  sub?: List;
}

export interface List {
  kind: 'list';
  ordered: boolean;
  /** The number the first item has. */
  start: number;
  items: Item[];
}

export type Block =
  | { kind: 'p'; parts: Inline[] }
  | { kind: 'h'; level: number; parts: Inline[] }
  | List
  | { kind: 'pre'; text: string; lang: string }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'hr' }
  | { kind: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] };

// ── Inside a line ──────────────────────────────────────────────────────────

const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
const ESCAPABLE = /[!-/:-@[-`{-~]/;

/** An address a link may lead to: the web or an e-mail address. Anything else (javascript:, data:, file:) is no link. */
export function linkTarget(raw: string): string | null {
  const url = raw.trim();
  if (!/^(https?:\/\/|mailto:)\S+$/i.test(url)) return null;
  try {
    return new URL(url).href;
  } catch {
    return null;
  }
}

/** Where the bracket that closes the one at `open` is, counting brackets inside. -1: nowhere. */
function closing(text: string, open: number, left: string, right: string): number {
  let depth = 0;
  for (let at = open; at < text.length; at++) {
    const ch = text[at];
    if (ch === '\\') at++;
    else if (ch === left) depth++;
    else if (ch === right && --depth === 0) return at;
  }
  return -1;
}

/** `[words](address)` starting at `at`: its words, its address and where it ends. */
function linkAt(text: string, at: number): { label: string; url: string; end: number } | null {
  const close = closing(text, at, '[', ']');
  if (close < 0 || text[close + 1] !== '(') return null;
  const end = closing(text, close + 1, '(', ')');
  if (end < 0) return null;
  // The address, and after it perhaps a title in quotes, which is left out.
  const inside = text.slice(close + 2, end).trim();
  const url = (/^<([^>]*)>/.exec(inside)?.[1] ?? inside.split(/\s+/)[0] ?? '').trim();
  return { label: text.slice(at + 1, close), url, end: end + 1 };
}

/** A web address written out in the text, without the full stop or bracket of the sentence around it. */
function bareLink(found: string): string {
  let url = found;
  for (;;) {
    const last = url[url.length - 1] ?? '';
    const unmatched = last === ')' && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0);
    if (/[.,;:!?'"*_~\]]/.test(last) || unmatched) url = url.slice(0, -1);
    else return url;
  }
}

/** The run of the same character that starts at `at`. */
function runAt(text: string, at: number): number {
  let end = at;
  while (text[end] === text[at]) end++;
  return end - at;
}

/**
 * Where the `count` marks that close an emphasis opened before `from` begin.
 * A closing mark follows a letter, not a space; a `_` is not inside a word.
 */
function closesAt(text: string, from: number, mark: string, count: number): number {
  for (let at = text.indexOf(mark, from); at >= 0; at = text.indexOf(mark, at)) {
    const run = runAt(text, at);
    const before = text[at - 1] ?? ' ';
    const after = text[at + run] ?? ' ';
    // One mark is closed by a run of one or three, two by two or more, three by three or more.
    const fits = count === 1 ? run === 1 || run === 3 : run >= count;
    if (fits && !SPACE.test(before) && before !== '\\' && (mark !== '_' || !WORD.test(after))) return at + run - count;
    at += run;
  }
  return -1;
}

export function parseInline(text: string, depth = 0): Inline[] {
  if (depth > 6) return text ? [{ kind: 'text', text }] : [];
  const out: Inline[] = [];
  let plain = '';
  const push = (...nodes: Inline[]) => {
    if (plain) out.push({ kind: 'text', text: plain });
    plain = '';
    out.push(...nodes);
  };
  const sticky = (pattern: RegExp, at: number) => {
    pattern.lastIndex = at;
    return pattern.exec(text);
  };

  let at = 0;
  while (at < text.length) {
    const ch = text[at]!;
    const next = text[at + 1] ?? '';

    if (ch === '\\' && ESCAPABLE.test(next)) {
      plain += next;
      at += 2;
    } else if (ch === '\n') {
      // Two spaces or a backslash at the end of a line: the line ends there. Otherwise a new line is a space.
      const hard = /( {2,}|\\)$/.exec(plain);
      if (hard) {
        plain = plain.slice(0, -hard[0].length);
        push({ kind: 'br' });
      } else plain = `${plain.trimEnd()} `;
      at++;
    } else if (ch === '`') {
      const run = runAt(text, at);
      let close = text.indexOf('`'.repeat(run), at + run);
      while (close >= 0 && runAt(text, close) !== run) close = text.indexOf('`'.repeat(run), close + runAt(text, close));
      if (close < 0) {
        plain += text.slice(at, at + run);
        at += run;
      } else {
        const code = text.slice(at + run, close).replace(/\n/g, ' ');
        push({ kind: 'code', text: /^ .* $/.test(code) && code.trim() ? code.slice(1, -1) : code });
        at = close + run;
      }
    } else if (ch === '<') {
      const br = sticky(/<br\s*\/?>/iy, at);
      const link = br ? null : sticky(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/iy, at);
      const href = link ? linkTarget(link[1]!) : null;
      if (br) {
        push({ kind: 'br' });
        at += br[0].length;
      } else if (link && href) {
        push({ kind: 'link', href, parts: [{ kind: 'text', text: link[1]!.replace(/^mailto:/i, '') }] });
        at += link[0].length;
      } else {
        plain += ch;
        at++;
      }
    } else if (ch === '[' || (ch === '!' && next === '[')) {
      // A picture is not loaded: its description becomes a link to it.
      const picture = ch === '!';
      const link = linkAt(text, picture ? at + 1 : at);
      if (!link) {
        plain += ch;
        at++;
      } else {
        const href = linkTarget(link.url);
        const parts = parseInline(link.label || (picture ? 'picture' : link.url), depth + 1);
        // Words that lead nowhere allowed stay words.
        if (href) push({ kind: 'link', href, parts });
        else push(...parts);
        at = link.end;
      }
    } else if ((ch === 'h' || ch === 'H') && !WORD.test(text[at - 1] ?? ' ') && sticky(/https?:\/\/[^\s<>]+/iy, at)) {
      const url = bareLink(sticky(/https?:\/\/[^\s<>]+/iy, at)![0]);
      const href = linkTarget(url);
      if (href) push({ kind: 'link', href, parts: [{ kind: 'text', text: url }] });
      else plain += url;
      at += url.length;
    } else if (ch === '*' || ch === '_' || ch === '~') {
      const run = runAt(text, at);
      const opens = !SPACE.test(text[at + run] ?? ' ') && (ch !== '_' || !WORD.test(text[at - 1] ?? ' '));
      // The longest emphasis first: *** is bold and italic, ** bold, * italic; ~~ struck through.
      // Marks that do not find their end stay as typed: a reply still arriving ends in such.
      const tries = !opens ? [] : ch === '~' ? (run >= 2 ? [2] : []) : run >= 3 ? [3, 2, 1] : [run];
      let done = false;
      for (const count of tries) {
        const close = closesAt(text, at + count + 1, ch, count);
        if (close < 0) continue;
        const parts = parseInline(text.slice(at + count, close), depth + 1);
        if (ch === '~') push({ kind: 'del', parts });
        else if (count === 3) push({ kind: 'strong', parts: [{ kind: 'em', parts }] });
        else push({ kind: count === 2 ? 'strong' : 'em', parts });
        at = close + count;
        done = true;
        break;
      }
      if (!done) {
        plain += text.slice(at, at + run);
        at += run;
      }
    } else {
      plain += ch;
      at++;
    }
  }
  push();
  return out;
}

// ── Blocks ─────────────────────────────────────────────────────────────────

const FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const ITEM = /^(\s*)(?:([-*+•])|(\d{1,9})[.)])\s+(.*)$/;
const DASHES = /^\s*:?-+:?\s*$/;

/** The cells of one line of a table. A `|` inside `code`, or after a backslash, belongs to its cell. */
export function tableCells(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let code = false;
  const row = line.trim().replace(/^\|/, '');
  for (let at = 0; at < row.length; at++) {
    const ch = row[at]!;
    if (ch === '\\' && row[at + 1] === '|') {
      cell += '|';
      at++;
    } else if (ch === '|' && !code) {
      cells.push(cell.trim());
      cell = '';
    } else {
      if (ch === '`') code = !code;
      cell += ch;
    }
  }
  if (cell.trim()) cells.push(cell.trim());
  return cells;
}

/** The line under a table's head (`|---|:--:|`) as the way each column is aligned. Null when the line is none. */
function alignment(line: string | undefined): Align[] | null {
  if (!line?.includes('-') || !line.includes('|')) return null;
  const cells = tableCells(line);
  if (!cells.length || !cells.every((cell) => DASHES.test(cell))) return null;
  return cells.map((cell) => (cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : cell.startsWith(':') ? 'left' : ''));
}

const indentOf = (space: string) => space.replace(/\t/g, '    ').length;

interface Entry {
  indent: number;
  ordered: boolean;
  start: number;
  text: string;
}

/** The lines of a list as a list with its lists inside: an item further in belongs to the item before it. */
function nest(entries: Entry[]): List {
  const first = entries[0]!;
  const root: List = { kind: 'list', ordered: first.ordered, start: first.start, items: [] };
  const open: { list: List; indent: number }[] = [{ list: root, indent: first.indent }];
  for (const entry of entries) {
    while (open.length > 1 && entry.indent < open[open.length - 1]!.indent) open.pop();
    const top = open[open.length - 1]!;
    const parent = top.list.items[top.list.items.length - 1];
    let list = top.list;
    if (entry.indent >= top.indent + 2 && parent) {
      parent.sub ??= { kind: 'list', ordered: entry.ordered, start: entry.start, items: [] };
      list = parent.sub;
      open.push({ list, indent: entry.indent });
    }
    const box = /^\[([ xX])\]\s+(.*)$/s.exec(entry.text);
    list.items.push(box ? { parts: parseInline(box[2]!), done: box[1] !== ' ' } : { parts: parseInline(entry.text) });
  }
  return root;
}

export function parseMarkdown(text: string, depth = 0): Block[] {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) out.push({ kind: 'p', parts: parseInline(paragraph.join('\n')) });
    paragraph = [];
  };

  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!;
    const fence = FENCE.exec(line);
    const heading = HEADING.exec(line);
    const quote = depth < 4 ? QUOTE.exec(line) : null;
    const item = ITEM.exec(line);
    const align = line.includes('|') ? alignment(lines[at + 1]) : null;

    if (fence) {
      flush();
      const mark = fence[1]!;
      const code: string[] = [];
      for (at++; at < lines.length; at++) {
        const end = FENCE.exec(lines[at]!);
        if (end && end[1]![0] === mark[0] && end[1]!.length >= mark.length && !end[2]) break;
        code.push(lines[at]!);
      }
      out.push({ kind: 'pre', text: code.join('\n'), lang: fence[2] ?? '' });
    } else if (!line.trim()) {
      flush();
    } else if (heading) {
      flush();
      out.push({ kind: 'h', level: heading[1]!.length, parts: parseInline(heading[2] ?? '') });
    } else if (RULE.test(line)) {
      flush();
      out.push({ kind: 'hr' });
    } else if (quote) {
      flush();
      const quoted = [quote[1] ?? ''];
      for (; at + 1 < lines.length && QUOTE.test(lines[at + 1]!); at++) quoted.push(QUOTE.exec(lines[at + 1]!)![1] ?? '');
      out.push({ kind: 'quote', blocks: parseMarkdown(quoted.join('\n'), depth + 1) });
    } else if (align) {
      flush();
      const head = tableCells(line);
      const width = Math.max(head.length, 1);
      const fit = (cells: string[]) => Array.from({ length: width }, (_, column) => parseInline(cells[column] ?? ''));
      const rows: Inline[][][] = [];
      for (at += 2; at < lines.length && lines[at]!.trim() && lines[at]!.includes('|'); at++) rows.push(fit(tableCells(lines[at]!)));
      at--;
      out.push({ kind: 'table', align: Array.from({ length: width }, (_, column) => align[column] ?? ''), head: fit(head), rows });
    } else if (item) {
      flush();
      const entries: Entry[] = [];
      const ordered = item[3] !== undefined;
      const base = indentOf(item[1] ?? '');
      for (; at < lines.length; at++) {
        const now = lines[at]!;
        const found = ITEM.exec(now);
        const last = entries[entries.length - 1];
        // A code block ends the list, also when it is written further in: it is drawn as a block after it.
        if (FENCE.test(now)) break;
        if (found && !RULE.test(now)) {
          const indent = Math.max(base, indentOf(found[1] ?? ''));
          // Another kind of list at the left edge is another list.
          if (entries.length && indent === base && (found[3] !== undefined) !== ordered) break;
          entries.push({ indent, ordered: found[3] !== undefined, start: Number(found[3] ?? 1), text: found[4] ?? '' });
        } else if (!now.trim()) {
          // An empty line between items keeps the list going; before anything else it ends the list.
          const after = lines[at + 1] ?? '';
          const goesOn = ITEM.test(after) && !RULE.test(after) && (indentOf(ITEM.exec(after)![1] ?? '') > base || (ITEM.exec(after)![3] !== undefined) === ordered);
          if (!goesOn && !/^\s+\S/.test(after)) break;
        } else if (last && (/^\s+\S/.test(now) || (lines[at - 1]?.trim() && !RULE.test(now) && !HEADING.test(now) && !QUOTE.test(now) && !now.includes('|')))) {
          // More of the item above: further in, or simply carried on in the next line.
          last.text += `\n${now.trim()}`;
        } else break;
      }
      at--;
      out.push(nest(entries));
    } else {
      paragraph.push(line.trimStart());
    }
  }
  flush();
  return out;
}
