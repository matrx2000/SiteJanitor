import type { ReactNode } from 'react';

/**
 * Draws the little Markdown a model writes: paragraphs, lists, `code`,
 * **bold**, headings and code blocks. Everything is drawn as text, never as
 * HTML, so nothing a model (or a page it read) writes can run in the panel.
 */

type Block =
  | { kind: 'p'; lines: string[] }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'pre'; text: string }
  | { kind: 'h'; text: string };

function blocks(text: string): Block[] {
  const out: Block[] = [];
  let code: string[] | null = null;
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (line.trimStart().startsWith('```')) {
      if (code) {
        out.push({ kind: 'pre', text: code.join('\n') });
        code = null;
      } else {
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const last = out[out.length - 1];
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (!line.trim()) {
      out.push({ kind: 'p', lines: [] });
    } else if (heading) {
      out.push({ kind: 'h', text: heading[1] ?? '' });
    } else if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol';
      const item = (bullet ?? numbered)![1] ?? '';
      if (last?.kind === kind) last.items.push(item);
      else out.push({ kind, items: [item] });
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      // A table: kept as typed, in a fixed-width font so its columns line up.
      if (last?.kind === 'pre') last.text += `\n${line}`;
      else out.push({ kind: 'pre', text: line });
    } else if ((last?.kind === 'ul' || last?.kind === 'ol') && /^\s+\S/.test(line)) {
      last.items[last.items.length - 1] += ` ${line.trim()}`;
    } else if (last?.kind === 'p') {
      last.lines.push(line);
    } else {
      out.push({ kind: 'p', lines: [line] });
    }
  }
  if (code) out.push({ kind: 'pre', text: code.join('\n') });
  return out.filter((block) => block.kind !== 'p' || block.lines.length > 0);
}

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, at) => {
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return <code key={at}>{part.slice(1, -1)}</code>;
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={at}>{part.slice(2, -2)}</strong>;
    return part;
  });
}

export function Markdown({ text }: { text: string }) {
  return (
    <>
      {blocks(text).map((block, at) => {
        if (block.kind === 'pre') return <pre key={at}>{block.text}</pre>;
        if (block.kind === 'h') return <p key={at} className="md-h">{inline(block.text)}</p>;
        if (block.kind === 'p') return <p key={at}>{inline(block.lines.join('\n'))}</p>;
        const List = block.kind;
        return (
          <List key={at}>
            {block.items.map((item, n) => (
              <li key={n}>{inline(item)}</li>
            ))}
          </List>
        );
      })}
    </>
  );
}
