import { describe, expect, it } from 'vitest';
import { type Block, type Inline, linkTarget, parseInline, parseMarkdown, tableCells } from '../src/lib/markdown';

/** Pieces written short, to compare: text as it is, the rest as [kind, …inside]. */
const short = (parts: Inline[]): unknown[] =>
  parts.map((part) =>
    part.kind === 'text' ? part.text : part.kind === 'code' ? ['code', part.text] : part.kind === 'br' ? ['br'] : part.kind === 'link' ? ['link', part.href, ...short(part.parts)] : [part.kind, ...short(part.parts)],
  );
const line = (text: string) => short(parseInline(text));
const plain = (parts: Inline[]): string => parts.map((part) => (part.kind === 'text' || part.kind === 'code' ? part.text : part.kind === 'br' ? '\n' : plain(part.parts))).join('');
const kinds = (blocks: Block[]) => blocks.map((block) => block.kind);

describe('inside a line', () => {
  it('reads bold, italic, both, struck through and code', () => {
    expect(line('a **b** c')).toEqual(['a ', ['strong', 'b'], ' c']);
    expect(line('a *b* and _c_')).toEqual(['a ', ['em', 'b'], ' and ', ['em', 'c']]);
    expect(line('__b__')).toEqual([['strong', 'b']]);
    expect(line('***b***')).toEqual([['strong', ['em', 'b']]]);
    expect(line('~~old~~ new')).toEqual([['del', 'old'], ' new']);
    expect(line('run `npm test` now')).toEqual(['run ', ['code', 'npm test'], ' now']);
    expect(line('``a ` b``')).toEqual([['code', 'a ` b']]);
  });

  it('reads one inside another', () => {
    expect(line('**bold with `code` and *italic***')).toEqual([['strong', 'bold with ', ['code', 'code'], ' and ', ['em', 'italic']]]);
    expect(line('*a **b** c*')).toEqual([['em', 'a ', ['strong', 'b'], ' c']]);
  });

  it('leaves alone what is no emphasis', () => {
    expect(line('snake_case_name and 2 * 3 * 4')).toEqual(['snake_case_name and 2 * 3 * 4']);
    expect(line('a ~ b, **, * and _')).toEqual(['a ~ b, **, * and _']);
    expect(line('\\*not italic\\*')).toEqual(['*not italic*']);
    expect(line('`*not* **this**`')).toEqual([['code', '*not* **this**']]);
  });

  it('keeps marks that have no end yet as typed: a reply still arriving', () => {
    expect(line('**bold that is not fin')).toEqual(['**bold that is not fin']);
    expect(line('**bold that is not fin*')).toEqual(['**bold that is not fin*']);
    expect(line('a `code that is not fin')).toEqual(['a `code that is not fin']);
    // The address is one already, as any address written out in the text is.
    expect(line('[a link](https://exa')).toEqual(['[a link](', ['link', 'https://exa/', 'https://exa']]);
    expect(line('[a link](')).toEqual(['[a link](']);
  });

  it('reads links to the web and to e-mail, written three ways', () => {
    expect(line('see [the **docs**](https://example.com/a_b(c) "Title") now')).toEqual(['see ', ['link', 'https://example.com/a_b(c)', 'the ', ['strong', 'docs']], ' now']);
    expect(line('at https://example.com/x?a=1&b=2. Then')).toEqual(['at ', ['link', 'https://example.com/x?a=1&b=2', 'https://example.com/x?a=1&b=2'], '. Then']);
    expect(line('(https://example.com/a)')).toEqual(['(', ['link', 'https://example.com/a', 'https://example.com/a'], ')']);
    expect(line('<https://example.com/> or <mailto:me@example.com>')).toEqual([['link', 'https://example.com/', 'https://example.com/'], ' or ', ['link', 'mailto:me@example.com', 'me@example.com']]);
  });

  it('makes no link of an address that is not the web or e-mail', () => {
    expect(line('[click](javascript:alert(1))')).toEqual(['click']);
    expect(line('[file](file:///C:/secret.txt) [data](data:text/html,x)')).toEqual(['file', ' ', 'data']);
    expect(linkTarget('javascript:alert(1)')).toBeNull();
    expect(linkTarget(' https://example.com ')).toBe('https://example.com/');
    expect(linkTarget('https://exa mple.com')).toBeNull();
  });

  it('loads no picture: its description becomes a link', () => {
    expect(line('![a chart](https://example.com/c.png)')).toEqual([['link', 'https://example.com/c.png', 'a chart']]);
  });

  it('keeps HTML as text, except a line break', () => {
    expect(line('<b>x</b> <script>alert(1)</script>')).toEqual(['<b>x</b> <script>alert(1)</script>']);
    expect(line('one<br>two<br/>three')).toEqual(['one', ['br'], 'two', ['br'], 'three']);
  });

  it('breaks a line after two spaces or a backslash, and nowhere else', () => {
    expect(line('one\ntwo')).toEqual(['one two']);
    expect(line('one  \ntwo\\\nthree')).toEqual(['one', ['br'], 'two', ['br'], 'three']);
  });
});

describe('blocks', () => {
  it('reads headings, paragraphs, rules and quotes', () => {
    const blocks = parseMarkdown('# Title\n\nOne line\nand its second.\n\n---\n\n> quoted **text**\n> - with a list\n\n### Small ###');
    expect(kinds(blocks)).toEqual(['h', 'p', 'hr', 'quote', 'h']);
    expect(blocks[0]).toMatchObject({ level: 1 });
    expect(blocks[4]).toMatchObject({ level: 3, parts: [{ kind: 'text', text: 'Small' }] });
    expect(blocks[1]).toMatchObject({ parts: [{ text: 'One line and its second.' }] });
    const quote = blocks[3] as Extract<Block, { kind: 'quote' }>;
    expect(kinds(quote.blocks)).toEqual(['p', 'list']);
  });

  it('reads code blocks as they are typed', () => {
    const blocks = parseMarkdown('Before\n```js\nconst a = "**x**";\n\n  | not | a table |\n```\nAfter\n~~~\n# no heading\n~~~');
    expect(kinds(blocks)).toEqual(['p', 'pre', 'p', 'pre']);
    expect(blocks[1]).toEqual({ kind: 'pre', lang: 'js', text: 'const a = "**x**";\n\n  | not | a table |' });
    expect(blocks[3]).toMatchObject({ text: '# no heading' });
  });

  it('shows a code block that has no end yet', () => {
    expect(parseMarkdown('```\nhalf')).toEqual([{ kind: 'pre', lang: '', text: 'half' }]);
  });

  it('reads the table of the picture', () => {
    const blocks = parseMarkdown(
      [
        '**Most popular news portals**',
        '| # | Portal | Evidence |',
        '|---|--------|----------|',
        '| 1 | **Index.hr** | #1 in the report; "far ahead" per the study (Feb 2025) |',
        '| 4 | **Net.hr** | claims 4th, but that is from an old **2018** report — treat with caution |',
        '',
        '**Context:**',
      ].join('\n'),
    );
    expect(kinds(blocks)).toEqual(['p', 'table', 'p']);
    const table = blocks[1] as Extract<Block, { kind: 'table' }>;
    expect(table.head.map(plain)).toEqual(['#', 'Portal', 'Evidence']);
    expect(table.rows.map((row) => row.map(plain))).toEqual([
      ['1', 'Index.hr', '#1 in the report; "far ahead" per the study (Feb 2025)'],
      ['4', 'Net.hr', 'claims 4th, but that is from an old 2018 report — treat with caution'],
    ]);
    expect(short(table.rows[0]![1]!)).toEqual([['strong', 'Index.hr']]);
    expect(short(table.rows[1]![2]!)).toEqual(['claims 4th, but that is from an old ', ['strong', '2018'], ' report — treat with caution']);
  });

  it('reads how columns are aligned, rows that are short or long, and tables without outer bars', () => {
    const table = parseMarkdown('Name | Price | Note\n:-- | --: | :-:\nStove | 129,90\nBag | 89,00 | warm | extra')[0] as Extract<Block, { kind: 'table' }>;
    expect(table.align).toEqual(['left', 'right', 'center']);
    expect(table.rows.map((row) => row.map(plain))).toEqual([
      ['Stove', '129,90', ''],
      ['Bag', '89,00', 'warm'],
    ]);
  });

  it('keeps a bar inside code or after a backslash in its cell', () => {
    expect(tableCells('| `a | b` | c \\| d | e |')).toEqual(['`a | b`', 'c | d', 'e']);
  });

  it('makes no table of bars without the line of dashes', () => {
    expect(kinds(parseMarkdown('| a | b |\n| c | d |'))).toEqual(['p']);
    expect(kinds(parseMarkdown('| a | b |'))).toEqual(['p']);
    // The head has arrived, the dashes are next: a table from then on, also before its first row.
    expect(kinds(parseMarkdown('| a | b |\n|---|---|'))).toEqual(['table']);
  });

  it('reads lists: bullets, numbers that start where they say, and tick boxes', () => {
    const blocks = parseMarkdown('- one\n- two\n  goes on\n\n3. three\n4) four\n\n- [x] done\n- [ ] open');
    expect(kinds(blocks)).toEqual(['list', 'list', 'list']);
    expect(blocks[0]).toMatchObject({ ordered: false, items: [{ parts: [{ text: 'one' }] }, { parts: [{ text: 'two goes on' }] }] });
    expect(blocks[1]).toMatchObject({ ordered: true, start: 3 });
    expect(blocks[2]).toMatchObject({ items: [{ done: true }, { done: false }] });
  });

  it('puts a list further in inside the item above it', () => {
    const list = parseMarkdown('1. first\n   - a\n   - b\n     - deep\n2. second\n   1. x')[0] as Extract<Block, { kind: 'list' }>;
    expect(list.items).toHaveLength(2);
    expect(list.items[0]!.sub).toMatchObject({ ordered: false, items: [{ parts: [{ text: 'a' }] }, { parts: [{ text: 'b' }], sub: { items: [{ parts: [{ text: 'deep' }] }] } }] });
    expect(list.items[1]!.sub).toMatchObject({ ordered: true, items: [{ parts: [{ text: 'x' }] }] });
  });

  it('keeps a list going over empty lines, and ends it before a paragraph', () => {
    const blocks = parseMarkdown('1. one\n\n2. two\n\n   more of two\n\nA paragraph.\n\n3. three');
    expect(kinds(blocks)).toEqual(['list', 'p', 'list']);
    expect(blocks[0]).toMatchObject({ items: [{}, { parts: [{ text: 'two more of two' }] }] });
    expect(blocks[2]).toMatchObject({ start: 3 });
  });

  it('draws a code block inside a list after it, and counts on', () => {
    const blocks = parseMarkdown('1. run this:\n   ```\n   npm test\n   ```\n2. then that');
    expect(kinds(blocks)).toEqual(['list', 'pre', 'list']);
    expect(blocks[2]).toMatchObject({ start: 2 });
  });

  it('tells a rule from a list, and bold from a bullet', () => {
    expect(kinds(parseMarkdown('* * *\n- - -\n___'))).toEqual(['hr', 'hr', 'hr']);
    expect(kinds(parseMarkdown('**Context:**\n* one'))).toEqual(['p', 'list']);
  });

  it('reads Windows line ends and nothing at all', () => {
    expect(kinds(parseMarkdown('# a\r\n\r\ntext\r\n'))).toEqual(['h', 'p']);
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown('\n\n')).toEqual([]);
  });
});
