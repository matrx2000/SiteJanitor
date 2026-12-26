import { type Attachment, describeFiles } from './attachments';
import { callAsText, type Part, type ToolCall, type ToolSpec, type WireMessage } from './llm';

/**
 * The conversation with the assistant, the way SiteJanitor keeps it, and how
 * it is written out for the model.
 */
export type Turn =
  /** What is left of an earlier, summarised part of the conversation. Always first. */
  | { role: 'checkpoint'; summary: string; recent: string }
  /** `state`: the panel as it was when the message was sent. `files`: pictures and recordings that came with it. */
  | { role: 'user'; text: string; state?: string; files?: Attachment[] }
  | { role: 'assistant'; text: string; calls: ToolCall[] }
  /** `missed`: the tool ran but did not get there (a selector that matches nothing, a change that leaves a problem). */
  | { role: 'tool'; id: string; name: string; text: string; failed?: boolean; missed?: boolean };

export function checkpointText(turn: Extract<Turn, { role: 'checkpoint' }>): string {
  return [
    '<conversation-checkpoint>',
    'The earlier part of this conversation was summarised to save room. This is where things stand.',
    '<summary>',
    turn.summary,
    '</summary>',
    ...(turn.recent ? ['<recent-context>', turn.recent, '</recent-context>'] : []),
    '</conversation-checkpoint>',
  ].join('\n');
}

/** An attachment the way the model's server takes it. */
export function partOf(file: Attachment): Part {
  if (file.kind === 'image') return { type: 'image_url', image_url: { url: `data:${file.mime};base64,${file.data}` } };
  return { type: 'input_audio', input_audio: { data: file.data, format: file.mime === 'audio/mpeg' ? 'mp3' : 'wav' } };
}

/** The line that tells the model (and a summary) what came with a message. */
export const attachedNote = (files: readonly Attachment[]) => `[Attached to this message: ${describeFiles(files)}]`;

/**
 * Take every picture and recording out of the conversation, leaving a line
 * that says so: for a model that turned out not to take them. Returns how
 * many were taken out.
 */
export function dropFiles(history: Turn[], why = 'the model could not take it'): number {
  let dropped = 0;
  for (const turn of history) {
    if (turn.role !== 'user' || !turn.files?.length) continue;
    dropped += turn.files.length;
    turn.text = `${turn.text}\n[The user attached ${describeFiles(turn.files)}, but ${why}.]`.trim();
    delete turn.files;
  }
  return dropped;
}

/** How tools are explained to a model that cannot be given them the regular way. */
export function toolsAsText(tools: ToolSpec[]): string {
  return [
    '# Tools',
    'You have the tools listed below. To use one, write exactly this and nothing after it:',
    '<tool_call>{"name": "tool_name", "arguments": {"argument": "value"}}</tool_call>',
    'Its result then comes back in a <tool_result> block, and you can use another tool or answer the user. Use one tool at a time. Never write a <tool_result> yourself.',
    '',
    ...tools.map((tool) => `- ${tool.name}: ${tool.description}\n  arguments: ${JSON.stringify(tool.parameters)}`),
  ].join('\n');
}

export interface WireOptions {
  system: string;
  /** Write tool calls and results as text, for a model without regular tool support. */
  textTools: boolean;
}

/**
 * The conversation as the messages a model server takes.
 *
 * Only the newest user message carries the panel's state: older ones describe
 * a panel that no longer exists, and would only use up room.
 */
export function toWire(history: readonly Turn[], { system, textTools }: WireOptions): WireMessage[] {
  const out: WireMessage[] = [{ role: 'system', content: system }];
  const lastUser = history.findLastIndex((turn) => turn.role === 'user');

  /** Models expect the speakers to take turns: two user messages in a row become one. */
  const user = (text: string, files: readonly Attachment[] = []) => {
    const content = files.length ? `${text}\n\n${attachedNote(files)}`.trim() : text;
    const media = files.map(partOf);
    const last = out[out.length - 1];
    if (last?.role !== 'user') {
      out.push({ role: 'user', content: media.length ? [{ type: 'text', text: content }, ...media] : content });
    } else if (typeof last.content === 'string' && !media.length) {
      last.content += `\n\n${content}`;
    } else {
      const before: Part[] = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : last.content;
      last.content = [...before, { type: 'text', text: content }, ...media];
    }
  };

  history.forEach((turn, at) => {
    if (turn.role === 'checkpoint') {
      user(checkpointText(turn));
    } else if (turn.role === 'user') {
      const state = at === lastUser && turn.state ? `<panel-state>\n${turn.state}\n</panel-state>\n\n` : '';
      user(state + turn.text, turn.files);
    } else if (turn.role === 'assistant') {
      if (textTools) {
        const calls = turn.calls.map((call) => callAsText(call.name, call.arguments));
        out.push({ role: 'assistant', content: [turn.text, ...calls].filter(Boolean).join('\n') });
      } else {
        out.push({
          role: 'assistant',
          content: turn.text,
          ...(turn.calls.length
            ? { tool_calls: turn.calls.map((call) => ({ id: call.id, type: 'function' as const, function: { name: call.name, arguments: call.arguments } })) }
            : {}),
        });
      }
    } else if (textTools) {
      user(`<tool_result name="${turn.name}">\n${turn.text}\n</tool_result>`);
    } else {
      out.push({ role: 'tool', tool_call_id: turn.id, content: turn.text });
    }
  });
  return out;
}
