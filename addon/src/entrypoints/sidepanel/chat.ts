import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from '#imports';
import { type AgentDeps, type AgentEvent, compactMemory, contextUse, type Memory, newMemory, runTurn } from '@/lib/agent';
import { type Attachment, MAX_FILES, refusal, type Senses, UNKNOWN_SENSES } from '@/lib/attachments';
import { ceilingOf } from '@/lib/compaction';
import type { PanelView } from '@/lib/diagnose';
import { applyFilter } from '@/lib/filter';
import type { HtmlOf, Outline, Probe, SelectionReport, TextHits } from '@/lib/inspect';
import { chat, DEFAULT_WINDOW, detectSenses, detectWindow, LlmError, type LlmSettings } from '@/lib/llm';
import { type Panel, panelState, runTool, TOOLS } from '@/lib/tools';
import type { ToPage } from '@/lib/types';
import { AttachError, mediaKind, readAttachment } from './attach';
import { passAsLocal } from './bridge';
import type { Peek, Session } from './session';

/**
 * The assistant, as the panel keeps it: which model it talks to, the
 * conversation so far, and what is going on right now.
 *
 * The conversation lives only in this panel's memory. It is gone when the
 * panel closes, and is sent nowhere but to the model you connected.
 */

const KEY = 'llm';
/** Where Ollama listens, the most common local model server. */
export const DEFAULT_LLM_ADDRESS = 'http://localhost:11434';

export async function loadLlm(): Promise<LlmSettings | null> {
  const stored = (await browser.storage.local.get(KEY))[KEY] as Partial<LlmSettings> | undefined;
  if (!stored?.url || !stored.model) return null;
  return { url: stored.url, key: stored.key ?? '', model: stored.model, window: stored.window ?? 0, autoCompact: stored.autoCompact ?? true };
}

/** One line of the conversation as the panel draws it. */
export type Shown =
  | { id: number; kind: 'user'; text: string; files?: ShownFile[] }
  | { id: number; kind: 'assistant'; text: string; live: boolean }
  | { id: number; kind: 'tool'; name: string; args: string; short: string; result: string; state: 'running' | 'done' | 'failed' }
  | { id: number; kind: 'note'; text: string; detail?: string }
  | { id: number; kind: 'error'; text: string };

/** A picture or recording as the conversation shows it: without the file itself. */
export type ShownFile = Pick<Attachment, 'kind' | 'name' | 'seconds' | 'preview'>;

type Draft = Shown extends infer One ? (One extends Shown ? Omit<One, 'id'> : never) : never;

export type Busy = null | 'waiting' | 'thinking' | 'writing' | 'working' | 'compacting';

/** The panel's state as the assistant's tools see it. */
export function viewOf(now: Peek): PanelView {
  const filtered = applyFilter(now.rows, now.filter);
  return {
    ready: now.ready,
    page: now.page,
    source: now.source,
    ladder: now.source?.kind === 'pick' ? now.ladder : null,
    fields: now.fields,
    filter: now.filter,
    rows: now.rows,
    total: now.total,
    kept: filtered.rows.filter((row) => !now.removed.has(row.id)),
    removedByHand: now.removed.size,
    badSelector: now.badSelector,
    badField: now.badField,
    ...(filtered.keepError ? { keepError: filtered.keepError } : {}),
    ...(filtered.dropError ? { dropError: filtered.dropError } : {}),
    erased: now.erased,
  };
}

/** The tools' way into the panel: always the session as it is now, not as it was when a turn began. */
function panelFor(session: () => Session): Panel {
  const page = async <R,>(message: ToPage) => (await session().ask<R>(message)) ?? null;
  return {
    view: () => viewOf(session().peek()),
    inspect: (budget) => page<SelectionReport>({ type: 'inspect', budget }),
    outline: () => page<Outline>({ type: 'outline' }),
    probe: (selector, limit) => page<Probe>({ type: 'probe', selector, limit }),
    html: (selector, index, budget) => page<HtmlOf>({ type: 'html', selector, index, budget }),
    findText: (text, limit) => page<TextHits>({ type: 'findText', text, limit }),
    select: (selector, keepFields) => session().select(selector, keepFields),
    setFields: (fields) => session().setFields(fields),
    setFilter: (filter) => session().setFilter(filter),
    erase: async (selector) => (await session().eraseSelector(selector)) ?? null,
    undo: (all) => session().undo(all),
    show: (rowId) => session().hover(rowId, true),
  };
}

/** What went wrong, in words that say what to do about it. */
export function explain(error: unknown): string {
  if (!(error instanceof LlmError)) return `Something went wrong: ${error instanceof Error ? error.message : 'unknown error'}`;
  switch (error.kind) {
    case 'unreachable':
      return `${error.message} Ollama listens on http://localhost:11434, LM Studio on http://localhost:1234 (its server has to be started), llama.cpp on http://localhost:8080.`;
    case 'refused':
      return `${error.message} Ollama only answers programs on its list. Set the environment variable OLLAMA_ORIGINS to moz-extension://*,chrome-extension://* and restart Ollama.`;
    case 'no-media':
      return `The model, or the program it runs in, did not take what you attached (${error.message.replace(/[.\s]+$/, '')}). The attachments were taken out of the conversation and your message was not answered. Send it again without them, or connect a model that takes pictures or sound.`;
    case 'too-long':
      return 'The conversation no longer fits in the model’s context window, even after summarising it. Start a new chat, or give the model a larger window.';
    case 'rejected':
      return `The model server answered with an error: ${error.message}`;
    default:
      return error.message;
  }
}

export function useAssistant(s: Session) {
  /** undefined while loading, null when no model is connected. */
  const [settings, setSettings] = useState<LlmSettings | null | undefined>(undefined);
  const [shown, setShown] = useState<Shown[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  /** Tokens the next request takes, and the most it may take. */
  const [use, setUse] = useState<{ used: number; ceiling: number } | null>(null);
  /** The context window the server reports for this model, when it does. */
  const [detected, setDetected] = useState<number | null>(null);
  /** Whether the model takes pictures and sound, when the server says. */
  const [senses, setSenses] = useState<Senses>(UNKNOWN_SENSES);
  /** Pictures and recordings waiting to go with the next message. */
  const [pending, setPending] = useState<Attachment[]>([]);
  /** Why a file could not be attached. */
  const [attachProblem, setAttachProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const session = useRef(s);
  session.current = s;
  const panel = useRef<Panel>(panelFor(() => session.current)).current;
  const memory = useRef<Memory>(newMemory());
  const running = useRef<AbortController | null>(null);
  const current = useRef({ settings: null as LlmSettings | null, detected: null as number | null, senses: UNKNOWN_SENSES, pending: [] as Attachment[] });
  const ids = useRef({ next: 1, live: 0, call: 0 });

  const putPending = useCallback((next: Attachment[]) => {
    current.current.pending = next;
    setPending(next);
  }, []);

  /** Ask the server what this model can take besides text. Unlike the window, it knows before the model is loaded. */
  const measureSenses = useCallback(async () => {
    const now = current.current.settings;
    if (!now) return;
    const found = await detectSenses(now);
    if (current.current.settings !== now) return;
    current.current.senses = found;
    setSenses(found);
  }, []);

  useEffect(() => {
    void loadLlm().then(async (stored) => {
      current.current.settings = stored;
      setSettings(stored);
      if (!stored) return;
      await passAsLocal(stored.url);
      void measureSenses();
    });
  }, [measureSenses]);

  const windowOf = () => current.current.settings?.window || current.current.detected || DEFAULT_WINDOW;

  /** Ask the server how large the model's window really is. It only knows once the model is loaded. */
  const measureWindow = useCallback(async () => {
    const now = current.current.settings;
    if (!now || now.window) return;
    const found = await detectWindow(now);
    if (found && current.current.settings === now) {
      current.current.detected = found;
      setDetected(found);
    }
  }, []);

  const add = useCallback((line: Draft): number => {
    const id = ids.current.next++;
    setShown((before) => [...before, { ...line, id } as Shown]);
    return id;
  }, []);
  const change = useCallback((id: number, patch: Partial<Shown>) => {
    setShown((before) => before.map((line) => (line.id === id ? ({ ...line, ...patch } as Shown) : line)));
  }, []);

  const depsFor = useCallback(
    (model: LlmSettings): AgentDeps => ({
      tools: TOOLS,
      chat: (request, on, signal) => chat(model, request, on, signal),
      run: (name, args, budget) => runTool(panel, name, args, budget),
      state: (budget) => panelState(panel, budget),
    }),
    [panel],
  );

  const onEvent = useCallback(
    (event: AgentEvent) => {
      const at = ids.current;
      switch (event.type) {
        case 'waiting':
          setBusy('waiting');
          break;
        case 'thinking':
          setBusy('thinking');
          break;
        case 'text':
          if (!event.text) break;
          setBusy('writing');
          if (at.live) change(at.live, { text: event.text });
          else at.live = add({ kind: 'assistant', text: event.text, live: true });
          break;
        case 'said':
          if (at.live && event.text) change(at.live, { text: event.text, live: false });
          else if (at.live) setShown((before) => before.filter((line) => line.id !== at.live));
          else if (event.text) add({ kind: 'assistant', text: event.text, live: false });
          at.live = 0;
          break;
        case 'call':
          setBusy('working');
          at.call = add({ kind: 'tool', name: event.call.name, args: event.call.arguments, short: '', result: '', state: 'running' });
          break;
        case 'result':
          change(at.call, { short: event.outcome.short, result: event.outcome.text, state: event.outcome.failed ? 'failed' : 'done' });
          break;
        case 'compacting':
          setBusy('compacting');
          break;
        case 'compacted':
          add({
            kind: 'note',
            text: event.summarised
              ? 'The conversation was getting long for the model, so its earlier part was summarised.'
              : 'The conversation was getting long for the model and no summary could be written, so older messages were left out.',
            ...(event.summary ? { detail: event.summary } : {}),
          });
          break;
        case 'size':
          setUse({ used: event.used, ceiling: event.ceiling });
          break;
        case 'text-tools':
          add({
            kind: 'note',
            text: 'This model has no built-in support for tools, so they are explained to it in words instead. That works, but a model with tool support is more dependable.',
          });
          break;
        case 'limit':
          add({ kind: 'note', text: `Stopped after ${event.steps} steps. Say “carry on” to let it continue.` });
          break;
      }
    },
    [add, change],
  );

  /** Run something that talks to the model, one at a time, with its errors shown in the conversation. */
  const work = useCallback(
    async (job: (model: LlmSettings, signal: AbortSignal) => Promise<void>) => {
      const model = current.current.settings;
      if (!model || running.current) return;
      const controller = new AbortController();
      running.current = controller;
      try {
        await job(model, controller.signal);
      } catch (error) {
        const at = ids.current;
        // Whatever was being written stays, as far as it got.
        if (at.live) change(at.live, { live: false });
        at.live = 0;
        setShown((before) => before.map((line) => (line.kind === 'tool' && line.state === 'running' ? { ...line, state: 'failed', short: 'Not finished' } : line)));
        if (error instanceof LlmError && error.kind === 'stopped') add({ kind: 'note', text: 'Stopped.' });
        else add({ kind: 'error', text: explain(error) });
      } finally {
        running.current = null;
        setBusy(null);
        void measureWindow();
      }
    },
    [add, change, measureWindow],
  );

  /**
   * Add pictures and recordings to the next message. A file the model is
   * known not to take, or that would not fit, is turned away here, with the
   * reason, before anything is sent.
   */
  const attach = useCallback(
    async (chosen: File[]) => {
      const model = current.current.settings;
      if (!model || !chosen.length) return;
      setAttachProblem(null);
      setReading(true);
      const problems: string[] = [];
      try {
        for (const file of chosen) {
          const now = current.current.pending;
          if (now.length >= MAX_FILES) {
            problems.push(`No more than ${MAX_FILES} files on one message.`);
            break;
          }
          // Known before the file is even read: this model has no eyes, or no ears.
          const kind = mediaKind(file);
          const early = kind ? refusal([{ kind, name: file.name, mime: '', data: '', tokens: 0 }], current.current.senses, Infinity, model.model) : null;
          if (early) {
            problems.push(early);
            continue;
          }
          try {
            const read = await readAttachment(file);
            if (current.current.settings !== model) return;
            const refused = refusal([...current.current.pending, read], current.current.senses, ceilingOf(windowOf()), model.model);
            if (refused) problems.push(refused);
            else putPending([...current.current.pending, read]);
          } catch (error) {
            problems.push(error instanceof AttachError ? error.message : `${file.name} could not be read.`);
          }
        }
      } finally {
        setReading(false);
        if (problems.length) setAttachProblem([...new Set(problems)].join(' '));
      }
    },
    [putPending],
  );

  const detach = useCallback(
    (index: number) => {
      putPending(current.current.pending.filter((_, at) => at !== index));
      setAttachProblem(null);
    },
    [putPending],
  );

  const send = useCallback(
    (text: string) => {
      const files = current.current.pending;
      const message = text.trim() || (files.length ? 'See what I attached.' : '');
      if (!message || running.current || !current.current.settings) return;
      add({
        kind: 'user',
        text: message,
        ...(files.length ? { files: files.map(({ kind, name, seconds, preview }) => ({ kind, name, seconds, preview })) } : {}),
      });
      putPending([]);
      setAttachProblem(null);
      setBusy('waiting');
      void work((model, signal) =>
        runTurn(memory.current, message, depsFor(model), { window: windowOf(), autoCompact: model.autoCompact, onEvent, signal, files }),
      );
    },
    [add, work, depsFor, onEvent, putPending],
  );

  /** Summarise the conversation now, without waiting for it to get too long. */
  const compactNow = useCallback(() => {
    void work(async (model, signal) => {
      const done = await compactMemory(memory.current, depsFor(model), { window: windowOf(), onEvent, signal });
      if (!done) add({ kind: 'note', text: 'There is nothing to summarise yet.' });
    });
  }, [add, work, depsFor, onEvent]);

  const stop = useCallback(() => running.current?.abort(), []);

  const reset = useCallback(() => {
    running.current?.abort();
    memory.current = { ...newMemory(), textTools: memory.current.textTools, ratio: memory.current.ratio };
    ids.current.live = 0;
    setShown([]);
    setUse(null);
  }, []);

  const save = useCallback(
    async (next: LlmSettings) => {
      const before = current.current.settings;
      await browser.storage.local.set({ [KEY]: next });
      current.current.settings = next;
      setSettings(next);
      if (before?.url !== next.url || before.model !== next.model) {
        // Another model starts from scratch: it may count tokens differently and handle tools differently.
        running.current?.abort();
        memory.current = newMemory();
        current.current.detected = null;
        current.current.senses = UNKNOWN_SENSES;
        setDetected(null);
        setSenses(UNKNOWN_SENSES);
        putPending([]);
        setAttachProblem(null);
        setShown([]);
        setUse(null);
      }
      void measureWindow();
      void measureSenses();
    },
    [measureWindow, measureSenses, putPending],
  );

  const forget = useCallback(async () => {
    running.current?.abort();
    await browser.storage.local.remove(KEY);
    await passAsLocal(null);
    current.current = { settings: null, detected: null, senses: UNKNOWN_SENSES, pending: [] };
    memory.current = newMemory();
    setSettings(null);
    setDetected(null);
    setSenses(UNKNOWN_SENSES);
    setPending([]);
    setAttachProblem(null);
    setShown([]);
    setUse(null);
  }, []);

  const window = settings ? settings.window || detected || DEFAULT_WINDOW : DEFAULT_WINDOW;
  return {
    settings,
    save,
    forget,
    shown,
    busy,
    send,
    stop,
    reset,
    compactNow,
    /** What the model takes besides text, the files waiting to be sent, and why one was turned away. */
    senses,
    pending,
    attach,
    detach,
    attachProblem,
    reading,
    /** The model's context window in tokens, and whether the server said so itself. */
    window,
    windowKnown: Boolean(settings?.window || detected),
    /** How full the window is; before the first message, what the instructions and tools alone take. */
    use: use ?? (settings ? { used: contextUse(memory.current, depsFor(settings)), ceiling: ceilingOf(window) } : null),
  };
}

export type AssistantState = ReturnType<typeof useAssistant>;
