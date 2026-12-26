import { tokensOf } from './attachments';
import { attachedNote, checkpointText, type Turn } from './conversation';
import { LlmError, type ToolSpec, type WireMessage } from './llm';

/**
 * Keeping the conversation inside the model's context window.
 *
 * A model can only read so much at once. A local model server does not
 * complain when a conversation outgrows that: it quietly cuts off the start,
 * which is where the model's instructions are, and the model goes off the
 * rails. So before that happens the conversation is "compacted": the model
 * writes a structured summary of it, and the conversation carries on from
 * that summary plus the newest messages, kept word for word.
 *
 * The method is OpenCode's (packages/core/src/session/compaction.ts), with
 * its numbers scaled down from 200k-token cloud models to local ones:
 *
 *   first:  [E1 … E8][E9 E10]                →  [S1 + "E9 E10"]
 *   again:  [S1 + "E9 E10"][E11 … E18][E19]  →  [S2 + "E19"]
 *
 * E = one exchange: a user message and the replies to it. S = a summary.
 * [S + "…"] = one checkpoint: a summary plus the newest messages as text.
 */

/** As OpenCode counts when a server does not: four characters to a token. */
export const estimateTokens = (text: string) => Math.max(0, Math.round(text.length / 4));

/** Share of the window kept free for the model's reply. OpenCode's value. */
export const RESERVE_SHARE = 0.15;
/** The least kept free, when the window can spare it. OpenCode keeps 16k of a 200k window. */
export const RESERVE_MIN = 2048;
/** The newest messages kept word for word beside a summary: this share of the room, and never more than OpenCode's 15k tokens. */
export const KEEP_SHARE = 0.2;
export const KEEP_MAX = 15_000;
/**
 * The most a summary may take of the room: with the newest messages beside it,
 * a checkpoint then fills at most half, and the other half is free for the
 * work that follows. A summary that left no room would be followed by the
 * next one at once.
 */
export const SUMMARY_SHARE = 0.3;
/** A summary is never cut shorter than this many tokens. */
export const SUMMARY_MIN = 200;
/** After each "too long" answer, the next try aims at this share of the rejected request's size. OpenCode's steps. */
export const SHRINK_STEPS = [0.85, 0.7, 0.5, 0.35];
/** Below this the instructions and tools alone nearly fill the window. */
export const SMALLEST_USEFUL_WINDOW = 6000;

/** The largest request to send while leaving room for the reply. */
export function ceilingOf(window: number): number {
  if (window <= 0) return Number.POSITIVE_INFINITY;
  return window - Math.max(Math.floor(window * RESERVE_SHARE), window >= 2 * RESERVE_MIN ? RESERVE_MIN : 0);
}

/**
 * Tokens of the newest messages kept word for word beside a summary. `room`:
 * the tokens there are for the conversation, once the instructions and the
 * tools are counted; without it, all that may be sent.
 */
export const keepOf = (window: number, room = ceilingOf(window)) => Math.min(KEEP_MAX, Math.floor(Math.min(room, ceilingOf(window)) * KEEP_SHARE));

/** The size of a request, estimated from its text. Pictures and recordings are counted apart, by filesIn. */
export function estimateRequest(messages: readonly WireMessage[], tools: readonly ToolSpec[] | null = null): number {
  let total = tools?.length ? estimateTokens(JSON.stringify(tools)) : 0;
  for (const message of messages) {
    const text =
      typeof message.content === 'string' ? message.content : message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n\n');
    total += estimateTokens(text) + 4;
    if (message.role === 'assistant') {
      for (const call of message.tool_calls ?? []) total += estimateTokens(call.function.name + call.function.arguments) + 4;
    }
  }
  return total;
}

/** Tokens the pictures and recordings in a conversation take. */
export const filesIn = (history: readonly Turn[]) =>
  history.reduce((sum, turn) => sum + (turn.role === 'user' || turn.role === 'tool' ? tokensOf(turn.files) : 0), 0);

// ── The conversation as text ───────────────────────────────────────────────

/**
 * How far one exchange is shortened, in the order the levels apply: whole;
 * tool results cut; tool results left out and tool arguments cut; only the
 * user's text, cut; left out.
 */
const OUTPUTS_CLIPPED = 1;
const OUTPUTS_REMOVED = 2;
const USER_ONLY = 3;
const OMITTED = 4;
const LEVELS = [0, OUTPUTS_CLIPPED, OUTPUTS_REMOVED, USER_ONLY, OMITTED];

/** `value` cut to `max` characters, half from its start and half from its end. */
export function clipMiddle(value: string, max: number): string {
  if (value.length <= max) return value;
  const half = Math.floor(max / 2);
  return `${value.slice(0, half)}\n[… ${value.length - 2 * half} characters omitted …]\n${value.slice(-half)}`;
}

/** One turn as transcript lines at a shortening level. Empty for what that level leaves out. */
function flatten(turn: Turn, level: number, clipAt: number): string {
  if (turn.role === 'checkpoint' || level === OMITTED) return '';
  if (turn.role === 'user') {
    // A summary is written from text: of a picture or a recording it keeps that there was one.
    const attached = turn.files?.length ? `\n${attachedNote(turn.files)}` : '';
    return `[User]: ${level >= USER_ONLY ? clipMiddle(turn.text, clipAt) : turn.text}${attached}`;
  }
  if (level >= USER_ONLY) return '';
  if (turn.role === 'assistant') {
    return [
      ...(turn.text ? [`[Assistant]: ${turn.text}`] : []),
      ...turn.calls.map((call) => `[Assistant tool call]: ${call.name}(${level >= OUTPUTS_REMOVED ? clipMiddle(call.arguments, clipAt) : call.arguments})`),
    ].join('\n');
  }
  const label = turn.failed ? 'Tool error' : 'Tool result';
  if (level >= OUTPUTS_REMOVED) return `[${label} omitted]`;
  return `[${label}]: ${level >= OUTPUTS_CLIPPED ? clipMiddle(turn.text, clipAt) : turn.text}`;
}

/** The turns as plain text, nothing shortened. */
export const asText = (turns: readonly Turn[]) =>
  turns
    .map((turn) => flatten(turn, 0, Number.POSITIVE_INFINITY))
    .filter(Boolean)
    .join('\n');

const sizeOf = (text: string) => (text ? estimateTokens(text) + 1 : 0);

/**
 * The turns as one text that fits in `room` tokens.
 *
 * When the whole does not fit, exchanges are shortened oldest first, one
 * level at a time, until it does: every exchange reaches a level before any
 * reaches the next, so detail is lost from the oldest history first and whole
 * exchanges are left out only as a last resort. The newest exchange is never
 * left out. Null when it cannot fit even so.
 *
 * `lead` is text that comes before the turns (the newest messages an earlier
 * checkpoint kept): it stays whole until it is left out.
 */
export function fitTranscript(turns: readonly Turn[], room: number, clipAt = 2000, lead = ''): { text: string; omitted: number } | null {
  const groups: Turn[][] = [];
  for (const turn of turns) {
    if (turn.role === 'checkpoint') continue;
    if (turn.role === 'user' || !groups.length) groups.push([turn]);
    else groups[groups.length - 1]!.push(turn);
  }
  const exchanges = [
    ...(lead ? [LEVELS.map((level) => (level === OMITTED ? '' : lead))] : []),
    ...groups
      .map((group) =>
        LEVELS.map((level) =>
          group
            .map((turn) => flatten(turn, level, clipAt))
            .filter(Boolean)
            .join('\n'),
        ),
      )
      .filter((renders) => renders[0]),
  ];
  if (!exchanges.length) return null;

  const note = (omitted: number) => (omitted ? `[${omitted} older ${omitted === 1 ? 'exchange' : 'exchanges'} omitted]\n\n` : '');
  // Room for the longest possible note is set aside before choosing what to keep.
  const left = room - estimateTokens(note(exchanges.length));
  const levels = exchanges.map(() => 0);
  let total = exchanges.reduce((sum, renders) => sum + sizeOf(renders[0]!), 0);
  const newest = exchanges.length - 1;
  for (const level of LEVELS.slice(1)) {
    for (let at = 0; at < exchanges.length && total > left; at++) {
      // The newest exchange is what a summary most needs: it is shortened but never left out.
      if (at === newest && !exchanges[at]![level]) continue;
      total += sizeOf(exchanges[at]![level]!) - sizeOf(exchanges[at]![levels[at]!]!);
      levels[at] = level;
    }
  }
  if (total > left) return null;

  const omitted = levels.filter((level, at) => !exchanges[at]![level]).length;
  const text = exchanges
    .map((renders, at) => renders[levels[at]!]!)
    .filter(Boolean)
    .join('\n\n');
  return { text: note(omitted) + text, omitted };
}

/** The index from which the items fit in `budget`, counting back from the newest. */
function oldestToDrop<T>(items: readonly T[], size: (item: T) => number, budget: number): number {
  let total = 0;
  let start = items.length;
  while (start > 0) {
    const next = total + size(items[start - 1]!);
    if (next > budget) break;
    total = next;
    start--;
  }
  return start;
}

/**
 * Where the part kept word for word starts: the newest turns within `keep`
 * tokens. `turns` is the conversation without its checkpoint.
 */
export function recentStart(turns: readonly Turn[], keep: number, previousKept: boolean): number {
  const size = (turn: Turn) => sizeOf(flatten(turn, 0, Number.POSITIVE_INFINITY));
  const start = oldestToDrop(turns, size, keep);
  if (start > 0) {
    // A result says little without the call it answers: that comes along when it is short.
    const before = turns[start - 1]!;
    return turns[start]?.role === 'tool' && before.role === 'assistant' && size(before) <= keep / 4 ? start - 1 : start;
  }
  // Everything fits. Keep only the latest exchange, not the whole conversation a second time.
  const latest = turns.findLastIndex((turn) => turn.role === 'user');
  if (latest > 0) return latest;
  // One exchange, nothing older. In the middle of the work (it does not end with an answer) its
  // steps are what the model needs to carry on: they are kept. So is everything when an earlier
  // checkpoint already kept recent text. A finished exchange is summarised whole.
  const last = turns[turns.length - 1];
  const unfinished = last !== undefined && (last.role !== 'assistant' || last.calls.length > 0);
  return previousKept || unfinished ? 0 : turns.length;
}

/**
 * The newest messages to keep beside a summary, as text within `keep` tokens.
 * A newest step that is larger than that by itself is kept cut, not left out:
 * a model that cannot see what it did last does it again.
 */
function recentText(turns: readonly Turn[], keep: number, previousKept: boolean): string {
  const newest = turns[turns.length - 1];
  if (newest && sizeOf(flatten(newest, 0, Number.POSITIVE_INFINITY)) > keep) {
    const step = Math.max(
      0,
      turns.findLastIndex((turn) => turn.role !== 'tool'),
    );
    return fitTranscript(turns.slice(step), keep, Math.max(300, keep * 3))?.text ?? '';
  }
  return asText(turns.slice(recentStart(turns, keep, previousKept)));
}

/** A summary of at most `max` tokens: what is over is cut off at the end of a line, and a line says so. */
export function capSummary(summary: string, max: number): string {
  if (estimateTokens(summary) <= max) return summary;
  const cut = summary.slice(0, max * 4);
  const end = cut.lastIndexOf('\n');
  return `${(end > 0 ? cut.slice(0, end) : cut).trimEnd()}\n[… the rest was left out: the summary was too long for the room there is]`;
}

// ── The summary ────────────────────────────────────────────────────────────

const SUMMARY_SYSTEM =
  'You write checkpoints of a conversation between a user and the assistant inside SiteJanitor, a browser add-on that pulls data out of web pages. Another assistant will carry on the work from your checkpoint alone.';

const SUMMARY_TEMPLATE = `You MUST use this format for your response (you may omit sections that aren't applicable). Do not include the <template> tags in your response.
<template>
## Objective
- [one or two brief sentences describing what the user wants out of the page]

## Requirements
- [what the user asked for or ruled out: which items, which columns, formats, things to leave out; or "(none)"]

## Decisions
- [decisions already made and why, such as one selector chosen over another; or "(none)"]

## Work State
Break the objective into smaller goals and report which are completed, which are being worked on, and which are blocked.
### Completed
- [goals that have been completed; otherwise "(none)"]

### Active
- [goals currently being worked on; otherwise "(none)"]

### Blocked
- [anything blocking progress, and why; otherwise "(none)"]

## Next Move
1. [ordered list of next actions, or "(none)"]

## Page Facts
What was found out about the page and would otherwise have to be looked up again. Include at most 15, most important first. If none, write "(none)".
- \`[selector or text]\`: [what it matches, how many, what it holds]

## Important Context
- [facts the next assistant cannot continue without and cannot easily find on its own; or "(none)"]
</template>`;

const SUMMARY_RULES = `Rules:
- Keep each section concise. Use terse, single-line bullets, not prose paragraphs or nested lists.
- Prefer short references over detailed restatement. Leave out the panel's own state (the current selection, fields, rows): the next assistant is shown the current state separately.
- Preserve exact selectors, field names, patterns, addresses and error texts.
- Pictures and recordings the user attached are not carried over: write down what they showed or said, as far as the conversation tells, if the work depends on it.
- Carry forward only user questions or requests that remain unanswered or require further action. Do not repeat ones that newer history has answered or resolved. Preserve exact wording when carrying one forward.
- Do not mention the summary process or that the conversation was compacted.`;

/**
 * What the model is asked for. `update`: the conversation already starts with
 * a checkpoint. `words`: the most the summary may hold, said when room is short.
 */
export function summaryPrompt(update: boolean, words = 0): string {
  const shared = [
    'Summarize only what the user and the assistant said and did. Leave out the instructions the assistant was given: the next assistant receives them separately.',
    SUMMARY_TEMPLATE,
    words ? `${SUMMARY_RULES}\n- Keep the whole summary under ${words} words: what is over is cut off.` : SUMMARY_RULES,
    'Do not continue the task or call tools.',
    'Return only the structured summary in the requested format. Do not include a preamble, explanation, or other commentary.',
  ];
  if (!update) {
    return ['You MUST summarize the conversation above into a structured summary that will be given to another assistant to resume the work.', ...shared].join('\n\n');
  }
  return [
    'Update the existing checkpoint in the conversation above into one consolidated summary.',
    'Newer history always takes precedence over the existing checkpoint. Preserve previous information unless newer history clearly contradicts, supersedes, resolves, or makes it stale. If something is no longer relevant to continuing the work, you may remove it.',
    'Incorporate newer requirements, decisions, progress, and context. Reconcile Work State and Next Move: move completed work out of Active, remove resolved blockers and answered questions, and preserve unresolved or pending work.',
    'Return only the updated Markdown sections. Do not reproduce the `<conversation-checkpoint>`, `<summary>` or `<recent-context>` wrapper tags from the previous checkpoint.',
    ...shared,
  ].join('\n\n');
}

const NUDGE =
  'The previous response did not fill in the required summary template. Do not call tools. Return the summary as text using the exact section headings from the template.';

const HEADINGS = SUMMARY_TEMPLATE.split('\n').filter((line) => line.startsWith('##'));
/** True when the reply uses at least one of the template's headings. */
export const filled = (text: string) => text.split('\n').some((line) => HEADINGS.includes(line.trim()));

export interface CompactOptions {
  /** The model's context window, in tokens. */
  window: number;
  /**
   * Tokens there are for the conversation itself, once the instructions and
   * the tools are counted: the checkpoint is made to fill at most half of it.
   * Left out: all that may be sent.
   */
  room?: number;
  /** After a "too long" answer: how large the rejected request was, to aim below it. */
  rejected?: number;
  /** Send messages to the model and give back its text. */
  ask(messages: WireMessage[], signal?: AbortSignal): Promise<string>;
  signal?: AbortSignal;
}

export interface Compacted {
  /** The conversation from now on: one checkpoint. */
  history: Turn[];
  /** False when no summary could be written and old exchanges were left out instead. */
  summarised: boolean;
}

/**
 * Replace the conversation by a checkpoint: a summary the model writes, plus
 * the newest messages word for word. Null when there is nothing to compact.
 */
export async function compact(history: readonly Turn[], { window, room, rejected, ask, signal }: CompactOptions): Promise<Compacted | null> {
  const first = history[0];
  const previous = first?.role === 'checkpoint' ? first : undefined;
  const turns = previous ? history.slice(1) : history;
  if (turns.length < 2 && !previous?.recent) return null;

  const keep = keepOf(window, room);
  const recent = recentText(turns, keep, Boolean(previous?.recent));
  /** The most the summary may take, in tokens. */
  const most = Math.max(SUMMARY_MIN, Math.floor(Math.min(room ?? Number.POSITIVE_INFINITY, ceilingOf(window)) * SUMMARY_SHARE));
  // Said only when it is less than a summary in this form takes anyway. A token is about three quarters of a word.
  const words = Math.round(most * 0.6);

  const prompt = summaryPrompt(previous !== undefined, words < 800 ? words : 0);
  const before = previous ? `${checkpointText({ ...previous, recent: '' })}\n\n` : '';
  const overhead = estimateTokens(SUMMARY_SYSTEM) + estimateTokens(before) + estimateTokens(prompt) + estimateTokens(NUDGE) + 40;
  const messagesFor = (target: number): WireMessage[] | null => {
    const room = target - overhead;
    const clipAt = Math.max(300, Math.min(2000, Math.round(room * 4 * 0.05)));
    const transcript = fitTranscript(turns, room, clipAt, previous?.recent ?? '');
    if (!transcript) return null;
    return [
      { role: 'system', content: SUMMARY_SYSTEM },
      { role: 'user', content: `${before}${transcript.text}\n\n${prompt}` },
    ];
  };

  const ceiling = ceilingOf(window);
  let target = rejected ? Math.min(ceiling, Math.floor(rejected * SHRINK_STEPS[0]!)) : ceiling;
  let summary = '';
  for (let rejections = rejected ? 1 : 0; ; ) {
    const messages = messagesFor(target);
    if (!messages) break;
    try {
      let reply = await ask(messages, signal);
      if (!filled(reply)) {
        const again = await ask([...messages, { role: 'assistant', content: reply || '(empty)' }, { role: 'user', content: NUDGE }], signal);
        if (filled(again) || again.trim().length > reply.trim().length) reply = again;
      }
      // A small model may not manage the headings; a summary in its own words still beats none.
      if (filled(reply) || reply.trim().length > 80) summary = reply.trim();
      break;
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      if (error.kind === 'stopped') throw error;
      if (error.kind !== 'too-long') break;
      const step = SHRINK_STEPS[rejections++];
      if (step === undefined) break;
      target = Math.floor(estimateRequest(messages) * step);
    }
  }

  if (summary) return { history: [{ role: 'checkpoint', summary: capSummary(summary, most), recent }], summarised: true };

  // No summary: carry on from the old one, with as much of the newest conversation as there is room for.
  const tail = fitTranscript(turns, keep, 600, previous?.recent ?? '');
  return {
    history: [
      {
        role: 'checkpoint',
        summary: previous?.summary ?? '(No summary of the earlier conversation could be written. Older messages were left out.)',
        recent: tail?.text ?? '',
      },
    ],
    summarised: false,
  };
}
