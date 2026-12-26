import type { ReactNode } from 'react';
import { type Block, type Inline, type List, parseMarkdown } from '@/lib/markdown';

/**
 * Draws the Markdown a model writes: paragraphs, headings, lists, tables,
 * quotes, code, and bold, italic, struck-through text and links inside them
 * (lib/markdown.ts reads it). Everything is drawn as text, never as HTML, so
 * nothing a model (or a page it read) writes can run in the panel. Links lead
 * to web and e-mail addresses only and open in a new tab; pictures are not
 * loaded.
 */

function inline(parts: Inline[]): ReactNode[] {
  return parts.map((part, at) => {
    switch (part.kind) {
      case 'text':
        return part.text;
      case 'code':
        return <code key={at}>{part.text}</code>;
      case 'strong':
        return <strong key={at}>{inline(part.parts)}</strong>;
      case 'em':
        return <em key={at}>{inline(part.parts)}</em>;
      case 'del':
        return <del key={at}>{inline(part.parts)}</del>;
      case 'br':
        return <br key={at} />;
      case 'link':
        // The address shows on hover: the words of a link can say anything.
        return (
          <a key={at} href={part.href} title={part.href} target="_blank" rel="noreferrer noopener">
            {inline(part.parts)}
          </a>
        );
    }
  });
}

function ListOf({ list }: { list: List }) {
  const items = list.items.map((item, at) => (
    <li key={at} className={item.done === undefined ? undefined : 'md-task'}>
      {item.done !== undefined && <input type="checkbox" checked={item.done} readOnly tabIndex={-1} aria-label={item.done ? 'Done' : 'Not done'} />}
      {inline(item.parts)}
      {item.sub && <ListOf list={item.sub} />}
    </li>
  ));
  return list.ordered ? <ol start={list.start}>{items}</ol> : <ul>{items}</ul>;
}

function blocks(given: Block[]): ReactNode[] {
  return given.map((block, at) => {
    switch (block.kind) {
      case 'p':
        return <p key={at}>{inline(block.parts)}</p>;
      case 'h':
        return (
          <p key={at} className={`md-h md-h${Math.min(block.level, 3)}`} role="heading" aria-level={block.level}>
            {inline(block.parts)}
          </p>
        );
      case 'list':
        return <ListOf key={at} list={block} />;
      case 'pre':
        return <pre key={at}>{block.text}</pre>;
      case 'quote':
        return <blockquote key={at}>{blocks(block.blocks)}</blockquote>;
      case 'hr':
        return <hr key={at} />;
      case 'table':
        // In a frame of its own: a wide table is scrolled sideways there, and the panel stays as wide as it is.
        return (
          <div key={at} className="md-table">
            <table>
              <thead>
                <tr>
                  {block.head.map((cell, column) => (
                    <th key={column} style={block.align[column] ? { textAlign: block.align[column] as 'left' | 'center' | 'right' } : undefined}>
                      {inline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, n) => (
                  <tr key={n}>
                    {row.map((cell, column) => (
                      <td key={column} style={block.align[column] ? { textAlign: block.align[column] as 'left' | 'center' | 'right' } : undefined}>
                        {inline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

export function Markdown({ text }: { text: string }) {
  return <>{blocks(parseMarkdown(text))}</>;
}
