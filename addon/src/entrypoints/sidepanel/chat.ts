import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from '#imports';
import { type AgentDeps, type AgentEvent, compactMemory, contextUse, type Memory, newMemory, runTurn, readSteps } from '@/lib/agent';
import { type Attachment, MAX_FILES, refusal, type Senses, UNKNOWN_SENSES } from '@/lib/attachments';
import { ceilingOf, clipMiddle, estimateRequest } from '@/lib/compaction';
import type { PanelView } from '@/lib/diagnose';
import { applyFilter } from '@/lib/filter';
import type { HtmlOf, Outline, Probe, SelectionReport, TextHits } from '@/lib/inspect';
import {
  chat,
  type ChatRequest,
  DEFAULT_WINDOW,
  detectSenses,
  detectThinking,
  detectWindow,
  type Listener,
  LlmError,
  type LlmSettings,
  readTemperature,
  refusesThinking,
  type Thinking,
  UNKNOWN_THINKING,
} from '@/lib/llm';
import type { ScriptCode, Scripts } from '@/lib/page-edit';
import { type AimProblem, type AimReport, isKey, type KeyPressed, type Pressed, type Scrolled, type Target, type Typed, type TypeProblem, type Viewport } from '@/lib/pointer';
import { type Place, type PlaceProblem, type Pointed, REPEATABLE, SCREENSHOT_TOOL, shotSide } from '@/lib/pointer-tools';
import { fetchPage, parseHtml, readableText, ReadError } from '@/lib/reading';
import { DEPTHS, type DepthName, research as runResearch, ResearchError, type ResearchEvent } from '@/lib/research';
import { type SearchEngine, searchResults, type SearchResult, turnedAway } from '@/lib/web';
import {
  addNote,
  emptyNotebook,
  isNoteTool,
  MAX_NOTES,
  memoryAsText,
  type Note,
  NOTE_TOOLS,
  type Notebook,
  noteBudget,
  type NoteStore,
  readNotebook,
  reflect,
  removeNote,
  runNoteTool,
  siteOf,
  type Merged,
  mergeNotes,
  readBackup,
} from '@/lib/notes';
import { permissionsAsText } from '@/lib/permissions';
import { type Panel, panelState, runTool, TOOLS } from '@/lib/tools';
import type { AfterAction, Look, ToPage } from '@/lib/types';
import { AttachError, mediaKind, readAttachment, readShot } from './attach';
import { passAsLocal } from './bridge';
import { askToAct, askToOpen, askToRun, cancelAsk, forgetTrust } from './consent';
import { permissionsNow } from './permissions';
import { engineNow } from './search';
import type { Peek, Session } from './session';

/**
 * The assistant, as the panel keeps it: which model it talks to, the
 * conversation so far, and what is going on right now.
 *
 * The conversation lives only in this panel's memory. It is gone when the
 * panel closes, and is sent nowhere but to the model you connected.
 *
 * What outlasts it are the assistant's notes ("Memory"): kept in the
 * browser's storage, apart from the model's settings, so that they stay when
 * the model is changed or forgotten.
 */

const KEY = 'llm';
const NOTES_KEY = 'assistantNotes';
/** The tools that work on the panel and the page, and the two that work on the memory. */
const ALL_TOOLS = [...TOOLS, ...NOTE_TOOLS];
/** The same for a model that cannot look at pictures: a screenshot is of no use to it. */
const BLIND_TOOLS = ALL_TOOLS.filter((tool) => tool.name !== SCREENSHOT_TOOL);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const MEMORY_FULL = `The memory is full: it holds ${MAX_NOTES} notes. Remove some under “Memory” first.`;
/** Where Ollama listens, the most common local model server. */
export const DEFAULT_LLM_ADDRESS = 'http://localhost:11434';

export async function loadLlm(): Promise<LlmSettings | null> {
  const stored = (await browser.storage.local.get(KEY))[KEY] as Partial<LlmSettings> | undefined;
  if (!stored?.url || !stored.model) return null;
  return {
    url: stored.url,
    key: stored.key ?? '',
    model: stored.model,
    window: stored.window ?? 0,
    autoCompact: stored.autoCompact ?? true,
    thinking: stored.thinking ?? '',
    showThinking: stored.showThinking ?? true,
    temperature: readTemperature(stored.temperature),
    steps: readSteps(stored.steps),
  };
}

/** One line of the conversation as the panel draws it. */
export type Shown =
  /** `research`: the message is a question to research, and this is how deep ("Standard"). */
  | { id: number; kind: 'user'; text: string; files?: ShownFile[]; research?: string }
  /** `report`: the text is a research report, and this is the question it answers. */
  | { id: number; kind: 'assistant'; text: string; live: boolean; report?: string }
  /** What the model reasoned before a reply or a step. `seconds`: how long it took, once it is over. */
  | { id: number; kind: 'thought'; text: string; live: boolean; seconds: number }
  /** `picture`: the screenshot that came with the result, as a data: address. */
  | { id: number; kind: 'tool'; name: string; args: string; short: string; result: string; state: 'running' | 'done' | 'failed'; picture?: string }
  /** A step of a research: a search that was made, a page that was read. `detail`: what came of it. */
  | { id: number; kind: 'step'; text: string; detail: string; state: 'running' | 'done' | 'failed' }
  | { id: number; kind: 'note'; text: string; detail?: string }
  /**
   * Something for the assistant's memory. 'asking': a lesson from failed
   * tries, which the user is asked about (`detail`: what failed and what
   * worked). 'kept': saved as the note numbered `note`.
   */
  | { id: number; kind: 'memory'; text: string; site: string; detail?: string; state: 'asking' | 'kept' | 'declined'; note?: number }
  | { id: number; kind: 'error'; text: string };

export type MemoryLine = Extract<Shown, { kind: 'memory' }>;
export type ThoughtLine = Extract<Shown, { kind: 'thought' }>;

/** A picture or recording as the conversation shows it: without the file itself. */
export type ShownFile = Pick<Attachment, 'kind' | 'name' | 'seconds' | 'preview'>;

type Draft = Shown extends infer One ? (One extends Shown ? Omit<One, 'id'> : never) : never;

export type Busy = null | 'waiting' | 'thinking' | 'writing' | 'working' | 'compacting' | 'reflecting' | 'researching';

/** Searches are spaced this far apart: a search engine turns away what asks too fast. */
const SEARCH_PAUSE = 900;
/** A page with less text than this shows nothing without its JavaScript. */
const LEAST_TEXT = 200;
/** How many results of a search are looked at. */
const RESULTS_READ = 10;

const siteIn = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** Run a search with this search engine, without opening it in a tab. */
async function searchFor(engine: SearchEngine, query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const got = await fetchPage(engine.address(query), signal);
  const doc = parseHtml(got.html, got.url);
  const results = searchResults(doc, RESULTS_READ);
  // Asked too often, a search answers with a puzzle for a person to solve in place of results.
  if (!results.length && turnedAway(doc)) {
    throw new ReadError(`${engine.name} is turning searches away for now: it wants to see that a person is asking. Try again in a few minutes, or choose another search engine on the Settings tab`);
  }
  return results;
}

/** Fetch a page and give back what a reader would read on it. */
async function readPage(url: string, signal?: AbortSignal): Promise<{ url: string; title: string; text: string }> {
  const got = await fetchPage(url, signal);
  const { title, text } = readableText(parseHtml(got.html, got.url));
  if (text.length < LEAST_TEXT) throw new ReadError('it shows next to no text without its JavaScript');
  return { url: got.url, title, text };
}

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

/** What the tools need to know about the model: its context window, and whether it can look at pictures (null: not known). */
interface ModelFacts {
  window(): number;
  sees(): boolean | null;
}

/**
 * The tools' way into the panel: always the session as it is now, not as it
 * was when a turn began. `forget`: a new conversation starts.
 */
function panelFor(session: () => Session, model: ModelFacts): { panel: Panel; forget(): void } {
  const page = async <R,>(message: ToPage) => (await session().ask<R>(message)) ?? null;
  /** The page the assistant is on, for the question before it uses its mouse or keyboard. */
  const here = () => {
    const now = session().peek().page;
    return { host: now?.host ?? '', url: now?.url ?? '' };
  };

  /**
   * The newest screenshot: how many of its pixels make one of the window's,
   * and the window as it was then (null once another page is open). The
   * model gives places in the picture's pixels; the page takes the window's.
   */
  let shot: { scale: number; view: Viewport | null } | null = null;

  const inPicture = (x: number, y: number) => (shot ? { x: Math.round(x * shot.scale), y: Math.round(y * shot.scale) } : null);
  const pointed = ({ x, y, ...rest }: AimReport): Pointed => ({ ...rest, at: inPicture(x, y) });
  /** Another page is open: places from the last screenshot mean nothing on it. */
  const pageMoved = (moved: boolean) => {
    if (moved && shot) shot = { ...shot, view: null };
  };

  /** Move the cursor to a place the model named. Null: the page cannot be reached. */
  const aimAt = async (place: Place, ring: boolean): Promise<AimReport | PlaceProblem | null> => {
    let at: Target;
    if ('selector' in place) at = place;
    else if (!shot) return { error: 'no-shot' };
    else if (!shot.view) return { error: 'moved' };
    else at = { x: place.x / shot.scale, y: place.y / shot.scale, seen: shot.view };
    const aim = await page<AimReport | { error: AimProblem; detail?: string }>({ type: 'aim', at, ring });
    // The page counts in its own pixels: the model is told the picture's.
    if (aim && 'error' in aim && aim.error === 'outside' && shot?.view) {
      return { error: 'outside', detail: `${Math.round(shot.view.width * shot.scale)} × ${Math.round(shot.view.height * shot.scale)}` };
    }
    return aim;
  };

  const panel: Panel = {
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
    // Changing the page itself, its HTML and its JavaScript: see lib/page-tools.ts.
    scripts: (limit) => page<Scripts>({ type: 'scripts', limit }),
    scriptCode: (number, from, budget) => page<ScriptCode>({ type: 'scriptCode', number, from, budget }),
    editPage: async (edit) => (await session().editPage(edit)) ?? null,
    edits: () => session().editsNow(),
    undoEdit: (all) => session().undoEdit(all),
    stopScripts: async () => (await session().stopScripts()) ?? null,
    runScript: async (code, why, limit) => {
      const now = session().peek();
      if (!now.ready) return null;
      // Code runs on the page only when the user has seen it and said yes.
      if (!(await askToRun(code, why, now.page?.host ?? ''))) return 'denied';
      return (await session().runScript(code, limit)) ?? null;
    },

    // Eyes, mouse and keyboard on the page: see lib/pointer-tools.ts.
    screenshot: async () => {
      if (model.sees() === false) return { error: 'blind' };
      const look = await page<Look>({ type: 'look', limit: 60 });
      if (!look) return null;
      const taken = await session().capture();
      if (taken === undefined) return null;
      if (taken === 'not-front') return { error: 'not-front' };
      if (taken === null) return { error: 'refused' };
      const read = await readShot(taken, shotSide(model.window()));
      shot = { scale: read.width / Math.max(1, look.view.width), view: look.view };
      return {
        file: read.file,
        width: read.width,
        height: read.height,
        view: look.view,
        cursor: look.cursor ? inPicture(look.cursor.x, look.cursor.y) : null,
        clickables: look.clickables.map((one) => ({ ...one, ...inPicture(one.x, one.y)! })),
        more: look.more,
      };
    },
    pointAt: async (place) => {
      const aim = await aimAt(place, true);
      if (!aim || 'error' in aim) return aim;
      // What coming over it sets off (a menu that opens) has shown by now.
      await sleep(250);
      const seen = await page<AfterAction | true>({ type: 'after' });
      return { ...pointed(aim), changed: seen !== null && seen !== true && seen.changed };
    },
    click: async (place, double) => {
      // The cursor goes there first: the user sees where the click would land before saying yes.
      const aim = await aimAt(place, false);
      if (!aim || 'error' in aim) return aim;
      if (!(await askToAct(`${double ? 'double-click' : 'click'} ${aim.what}`, here(), aim.link))) return 'denied';
      // No answer: the click took the page away before it could give one.
      const pressed = await page<Pressed | { error: 'gone' }>({ type: 'press', double });
      if (pressed && 'error' in pressed) return { error: 'nothing' };
      const now = await session().settle();
      if (!now) return null;
      pageMoved(now.moved);
      return { aim: pointed(aim), pressed: pressed ?? {}, now };
    },
    typeText: async (place, text, append, enter) => {
      let into = 'the field that has the text cursor';
      if (place) {
        const aim = await aimAt(place, false);
        if (!aim || 'error' in aim) return aim;
        if (aim.field === 'password') return { error: 'password' };
        into = aim.what;
      } else if (!session().peek().ready) return null;
      if (!(await askToAct(`type ${JSON.stringify(clip(text, 80))} into ${into}${enter ? ', and press Enter' : ''}`, here()))) return 'denied';
      const typed = await page<Typed | { error: TypeProblem; detail?: string }>({ type: 'typeText', text, append, aimed: place !== null });
      if (!typed) return null;
      if ('error' in typed) return typed;
      const key = enter ? await page<KeyPressed | { error: 'unknown-key' }>({ type: 'pressKey', key: 'Enter' }) : null;
      const now = await session().settle();
      if (!now) return null;
      pageMoved(now.moved);
      return { typed, ...(key && !('error' in key) ? { entered: key } : {}), now };
    },
    pressKey: async (key) => {
      if (!isKey(key)) return { error: 'unknown-key' };
      if (!session().peek().ready) return null;
      if (!(await askToAct(`press the ${key} key`, here()))) return 'denied';
      const pressed = await page<KeyPressed | { error: 'unknown-key' }>({ type: 'pressKey', key });
      if (pressed && 'error' in pressed) return pressed;
      const now = await session().settle();
      if (!now) return null;
      pageMoved(now.moved);
      // No answer from the page: the key took it away at once.
      return { pressed: pressed ?? { key, on: '', effect: 'none' }, now };
    },
    scroll: async (direction, pages, pixels) => {
      const done = await page<Scrolled>({ type: 'scrollPage', direction, pages, pixels });
      // Pages that load more as they are scrolled have begun to by the next step.
      if (done?.moved) await sleep(350);
      return done;
    },
    goBack: async () => {
      if (!(await page({ type: 'goBack' }))) return null;
      const now = (await session().settle()) ?? null;
      if (now) pageMoved(now.moved);
      return now;
    },

    // Leaving the page: see lib/web-tools.ts. Neither happens without the user's yes to that one address,
    // unless they switched that question off themselves in the Settings.
    openTab: async (url, search) => {
      const allowed = await askToOpen(url, search);
      if (!allowed) return 'denied';
      const opened = (await session().openTab(url)) ?? null;
      if (opened) pageMoved(true);
      return opened;
    },
    results: (limit) => page<SearchResult[]>({ type: 'searchResults', limit }),
    searchEngine: engineNow,
  };

  return {
    panel,
    forget() {
      shot = null;
      void session().ask({ type: 'hidePointer' });
    },
  };
}

/** What went wrong, in words that say what to do about it. */
export function explain(error: unknown): string {
  if (error instanceof ResearchError) return error.message;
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
  /** What a research is doing right now, in words. */
  const [stage, setStage] = useState('');
  /** Tokens the next request takes, and the most it may take. */
  const [use, setUse] = useState<{ used: number; ceiling: number } | null>(null);
  /** The context window the server reports for this model, when it does. */
  const [detected, setDetected] = useState<number | null>(null);
  /** Whether the model takes pictures and sound, when the server says. */
  const [senses, setSenses] = useState<Senses>(UNKNOWN_SENSES);
  /** How much the model can be made to think, when the server says. */
  const [thinks, setThinks] = useState<Thinking>(UNKNOWN_THINKING);
  /** Pictures and recordings waiting to go with the next message. */
  const [pending, setPending] = useState<Attachment[]>([]);
  /** Why a file could not be attached. */
  const [attachProblem, setAttachProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const session = useRef(s);
  session.current = s;
  // While the assistant works on a message, the panel stays on the tab it works in: you can use other tabs meanwhile.
  const working = busy !== null;
  useEffect(() => {
    session.current.hold(working);
  }, [working]);
  const memory = useRef<Memory>(newMemory());
  const running = useRef<AbortController | null>(null);
  const current = useRef({ settings: null as LlmSettings | null, detected: null as number | null, senses: UNKNOWN_SENSES, pending: [] as Attachment[] });
  const windowNow = () => current.current.settings?.window || current.current.detected || DEFAULT_WINDOW;
  const hands = useRef(panelFor(() => session.current, { window: windowNow, sees: () => current.current.senses.images })).current;
  const panel = hands.panel;
  /** `thought`: the line the model's reasoning is being written into, and `since` when it began. */
  const ids = useRef({ next: 1, live: 0, call: 0, thought: 0, since: 0 });
  /** The server would not take the amount of thinking that is set: it is no longer sent. */
  const effortRefused = useRef(false);

  /** What the assistant keeps for later conversations. It belongs to no model: changing or forgetting the model leaves it. */
  const [book, setBook] = useState<Notebook>(emptyNotebook);
  const kept = useRef<Notebook>(book);

  const putBook = useCallback(async (next: Notebook) => {
    kept.current = next;
    setBook(next);
    await browser.storage.local.set({ [NOTES_KEY]: next });
  }, []);

  useEffect(() => {
    const take = (stored: unknown) => {
      kept.current = readNotebook(stored);
      setBook(kept.current);
    };
    void browser.storage.local.get(NOTES_KEY).then((stored) => take(stored[NOTES_KEY]));
    // A panel in another window keeps notes in the same place.
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === 'local' && changes[NOTES_KEY]) take(changes[NOTES_KEY].newValue);
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => browser.storage.onChanged.removeListener(onChanged);
  }, []);

  /** The memory as the assistant's tools reach it. The site is that of the page as it is now. */
  const store = useRef<NoteStore>({
    book: () => kept.current,
    site: () => siteOf(session.current.page?.host),
    save: putBook,
  }).current;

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

  /** Ask the server how much this model can be made to think. */
  const measureThinking = useCallback(async () => {
    const now = current.current.settings;
    if (!now) return;
    const found = await detectThinking(now);
    if (current.current.settings?.url === now.url && current.current.settings.model === now.model) setThinks(found);
  }, []);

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

  /** The window was asked for since the last message was sent: once per message is enough. */
  const windowAsked = useRef(false);

  useEffect(() => {
    void loadLlm().then(async (stored) => {
      current.current.settings = stored;
      setSettings(stored);
      if (!stored) return;
      await passAsLocal(stored.url);
      // A model that is already loaded: its window is known before the first message, not only after it.
      void measureWindow();
      void measureSenses();
      void measureThinking();
    });
  }, [measureWindow, measureSenses, measureThinking]);

  const windowOf = windowNow;

  const add = useCallback((line: Draft): number => {
    const id = ids.current.next++;
    setShown((before) => [...before, { ...line, id } as Shown]);
    return id;
  }, []);
  const change = useCallback((id: number, patch: Partial<Shown>) => {
    setShown((before) => before.map((line) => (line.id === id ? ({ ...line, ...patch } as Shown) : line)));
  }, []);

  /** The model's reasoning has ended: its line stays, with how long it took. */
  const endThought = useCallback(() => {
    const at = ids.current;
    if (!at.thought) return;
    change(at.thought, { live: false, seconds: Math.round((Date.now() - at.since) / 1000) });
    at.thought = 0;
  }, [change]);

  /** Send to the model, with the temperature and the amount of thinking that are set, the latter as long as its server takes one. */
  const talk = useCallback(
    async (model: LlmSettings, asked: ChatRequest, on: Listener, signal?: AbortSignal) => {
      const request = model.temperature === null ? asked : { ...asked, temperature: model.temperature };
      const effort = effortRefused.current ? '' : model.thinking;
      if (!effort) return chat(model, request, on, signal);
      try {
        return await chat(model, { ...request, effort }, on, signal);
      } catch (error) {
        if (!refusesThinking(error)) throw error;
        effortRefused.current = true;
        add({ kind: 'note', text: 'The model’s program did not take the amount of thinking that is set, so the model thinks as much as it does by itself.' });
        return chat(model, request, on, signal);
      }
    },
    [add],
  );

  const depsFor = useCallback(
    (model: LlmSettings): AgentDeps => ({
      // Asked for at every step: a model that turns out not to take pictures loses the screenshot in the middle of the work.
      get tools() {
        return current.current.senses.images === false ? BLIND_TOOLS : ALL_TOOLS;
      },
      repeatable: (name) => REPEATABLE.has(name),
      chat: (request, on, signal) => talk(model, request, on, signal),
      run: async (name, args, budget) => {
        if (!isNoteTool(name)) return runTool(panel, name, args, budget);
        const outcome = await runNoteTool(store, name, args);
        // What was kept is shown where it can be taken back, not only as a step.
        if (outcome.note) add({ kind: 'memory', text: outcome.note.text, site: outcome.note.site, state: 'kept', note: outcome.note.id });
        return outcome;
      },
      state: (budget) => panelState(panel, budget),
      // With it goes what the user lets the assistant do without asking: its tools say that it is asked.
      remembered: () => [memoryAsText(kept.current.notes, store.site(), noteBudget(windowOf())), permissionsAsText(permissionsNow())].filter(Boolean).join('\n\n'),
      ...(kept.current.learn
        ? {
            reflect: (turns, signal) =>
              reflect(turns, {
                ask: async (messages, stop) => (await talk(model, { messages, tools: null }, {}, stop)).text,
                window: windowOf(),
                site: store.site(),
                known: kept.current.notes,
                signal,
              }),
          }
        : {}),
    }),
    // `book` is named so that what is sent, and its size, follow the notes as they change.
    [panel, store, add, book, talk, senses],
  );

  const onEvent = useCallback(
    (event: AgentEvent) => {
      const at = ids.current;
      switch (event.type) {
        case 'waiting':
          // A new request: what was thought for the one before is over.
          endThought();
          setBusy('waiting');
          break;
        case 'thinking':
          setBusy('thinking');
          // Some servers say that the model is thinking, and keep what it thinks to themselves.
          if (!event.text) break;
          if (at.thought) change(at.thought, { text: event.text });
          else {
            at.since = Date.now();
            at.thought = add({ kind: 'thought', text: event.text, live: true, seconds: 0 });
          }
          break;
        case 'text':
          if (!event.text) break;
          endThought();
          setBusy('writing');
          if (at.live) change(at.live, { text: event.text });
          else at.live = add({ kind: 'assistant', text: event.text, live: true });
          break;
        case 'said':
          endThought();
          // The model has answered, so it is loaded: only now does its server know the window it was loaded with.
          // Without this the whole of a first message, however many steps, would run on the assumed window.
          if (!windowAsked.current && !current.current.detected) {
            windowAsked.current = true;
            void measureWindow();
          }
          if (at.live && event.text) change(at.live, { text: event.text, live: false });
          else if (at.live) setShown((before) => before.filter((line) => line.id !== at.live));
          else if (event.text) add({ kind: 'assistant', text: event.text, live: false });
          at.live = 0;
          break;
        case 'call':
          setBusy('working');
          at.call = add({ kind: 'tool', name: event.call.name, args: event.call.arguments, short: '', result: '', state: 'running' });
          break;
        case 'result': {
          const picture = event.outcome.files?.find((file) => file.kind === 'image');
          change(at.call, {
            short: event.outcome.short,
            result: event.outcome.text,
            state: event.outcome.failed ? 'failed' : 'done',
            ...(picture ? { picture: `data:${picture.mime};base64,${picture.data}` } : {}),
          });
          break;
        }
        case 'no-pictures':
          // From here on the model is known not to take pictures: it is no longer offered screenshots.
          current.current.senses = { ...current.current.senses, images: false };
          setSenses(current.current.senses);
          add({
            kind: 'note',
            text: 'The model, or the program it runs in, did not take the screenshot. The assistant carries on without pictures: for screenshots, connect a model that can look at them (a “vision” model).',
          });
          break;
        case 'compacting':
          setBusy('compacting');
          break;
        case 'reflecting':
          setBusy('reflecting');
          break;
        case 'lesson':
          add({ kind: 'memory', text: event.lesson.text, site: event.lesson.site, state: 'asking', ...(event.lesson.analysis ? { detail: event.lesson.analysis } : {}) });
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
    [add, change, endThought, measureWindow],
  );

  /** Run something that talks to the model, one at a time, with its errors shown in the conversation. */
  const work = useCallback(
    async (job: (model: LlmSettings, signal: AbortSignal) => Promise<void>) => {
      const model = current.current.settings;
      if (!model || running.current) return;
      const controller = new AbortController();
      running.current = controller;
      // Stopped while it waits for a yes or no to running code: that is a no.
      controller.signal.addEventListener('abort', cancelAsk);
      try {
        await job(model, controller.signal);
      } catch (error) {
        const at = ids.current;
        // Whatever was being written stays, as far as it got.
        if (at.live) change(at.live, { live: false });
        at.live = 0;
        endThought();
        setShown((before) =>
          before.map((line) =>
            line.kind === 'tool' && line.state === 'running'
              ? { ...line, state: 'failed', short: 'Not finished' }
              : line.kind === 'step' && line.state === 'running'
                ? { ...line, state: 'failed', text: `${line.text.replace(/…$/, '')}: not finished` }
                : line,
          ),
        );
        if (error instanceof LlmError && error.kind === 'stopped') add({ kind: 'note', text: 'Stopped.' });
        else add({ kind: 'error', text: explain(error) });
      } finally {
        running.current = null;
        setBusy(null);
        void measureWindow();
      }
    },
    [add, change, endThought, measureWindow],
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
      windowAsked.current = false;
      void work((model, signal) =>
        // The window as it is at each step: see `windowAsked`.
        runTurn(memory.current, message, depsFor(model), { window: windowOf, autoCompact: model.autoCompact, maxSteps: model.steps, onEvent, signal, files }),
      );
    },
    [add, work, depsFor, onEvent, putPending],
  );

  /**
   * Research a question on the internet: several searches, the best pages
   * read in the background, and a report with its sources (lib/research.ts).
   * The panel must be allowed to see every site (the card that starts this
   * sees to it): the pages are on sites nobody knows beforehand.
   *
   * The question and the report become part of the conversation, so that
   * what follows can be about them.
   */
  const research = useCallback(
    (question: string, depthName: DepthName) => {
      const asked = question.trim();
      if (!asked || running.current || !current.current.settings) return;
      const depth = DEPTHS[depthName];
      add({ kind: 'user', text: asked, research: depth.label });
      setStage('Planning the searches…');
      setBusy('researching');
      windowAsked.current = false;
      void work(async (model, signal) => {
        const at = ids.current;
        /** The line of the search or the page that is under way. */
        let step = 0;
        let ratio = memory.current.ratio;
        const doing = (what: string) => {
          setStage(what);
          setBusy('researching');
        };
        const onResearch = (event: ResearchEvent) => {
          switch (event.type) {
            case 'planning':
              doing('Planning the searches…');
              break;
            case 'plan': {
              const count = event.queries.length;
              const searches = count === 1 ? 'search' : 'searches';
              add({
                kind: 'note',
                text: event.round === 1 ? `Planned ${count} ${searches}.` : `${count} more ${searches}, for what is still missing.`,
                detail: event.queries.map((query) => `- ${query}`).join('\n'),
              });
              break;
            }
            case 'searching':
              doing('Searching the internet…');
              step = add({ kind: 'step', text: `Searching for “${event.query}”…`, detail: '', state: 'running' });
              break;
            case 'searched':
              change(
                step,
                event.error
                  ? { text: `The search for “${event.query}” did not work: ${event.error}`, state: 'failed' }
                  : {
                      text: `Searched for “${event.query}”: ${event.results.length} ${event.results.length === 1 ? 'result' : 'results'}`,
                      detail: event.results.map((result, n) => `${n + 1}. ${result.title}\n   ${result.url}`).join('\n'),
                      state: 'done',
                    },
              );
              break;
            case 'choosing':
              doing('Choosing what to read…');
              break;
            case 'reading':
              doing('Reading the pages…');
              step = add({ kind: 'step', text: `Reading ${siteIn(event.url)}…`, detail: `${event.title}\n${event.url}`, state: 'running' });
              break;
            case 'read': {
              const about = `${event.title}\n${event.url}`;
              change(
                step,
                event.error
                  ? { text: `Could not read ${siteIn(event.url)}: ${event.error}`, detail: about, state: 'failed' }
                  : event.notes === null
                    ? { text: `Read ${siteIn(event.url)}: nothing on the question`, detail: about, state: 'done' }
                    : { text: `Read ${siteIn(event.url)}: notes taken`, detail: `${about}\n\n${event.notes}`, state: 'done' },
              );
              break;
            }
            case 'checking':
              doing('Looking for what is still missing…');
              break;
            case 'writing':
              doing('Writing the report…');
              break;
            // The report is written into the conversation as it comes, like any reply.
            case 'thinking':
            case 'text':
              onEvent(event);
              break;
          }
        };

        const page = session.current.page;
        // The search engine as it is chosen when the research starts: one research, one engine.
        const engine = engineNow();
        const report = await runResearch(
          asked,
          depth,
          {
            ask: async (messages, on, stop) => {
              const reply = await talk(model, { messages, tools: null }, on ?? {}, stop);
              if (reply.usage?.prompt) ratio = Math.max(0.5, Math.min(3, reply.usage.prompt / Math.max(1, estimateRequest(messages))));
              // The model has answered, so it is loaded: only now does its server know the window it was loaded with.
              if (!windowAsked.current && !current.current.detected) {
                windowAsked.current = true;
                await measureWindow();
              }
              return reply.text;
            },
            search: (query, stop) => searchFor(engine, query, stop),
            searchHost: engine.host,
            read: readPage,
            window: windowOf,
            ratio: () => ratio,
            page: page?.url ? { title: page.title, url: page.url } : null,
            today: new Date().toDateString(),
            pause: async () => {
              await sleep(SEARCH_PAUSE);
            },
          },
          onResearch,
          signal,
        );
        endThought();
        const shownAs = { text: report.markdown, live: false, ...(report.sources.length ? { report: asked } : {}) };
        if (at.live) change(at.live, shownAs);
        else add({ kind: 'assistant', ...shownAs });
        at.live = 0;
        // What follows in the conversation can be about the report. A long one is kept with its middle cut.
        const room = Math.min(12_000, Math.round(ceilingOf(windowOf()) * 4 * 0.25));
        memory.current.history.push(
          { role: 'user', text: `Research this on the internet (I pressed the Research button): ${asked}` },
          { role: 'assistant', text: clipMiddle(report.markdown, room), calls: [] },
        );
        setUse({ used: contextUse(memory.current, depsFor(model)), ceiling: ceilingOf(windowOf()) });
      });
    },
    [add, change, work, talk, onEvent, endThought, measureWindow, depsFor],
  );

  /** Summarise the conversation now, without waiting for it to get too long. */
  const compactNow = useCallback(() => {
    void work(async (model, signal) => {
      const done = await compactMemory(memory.current, depsFor(model), { window: windowOf(), onEvent, signal });
      if (!done) add({ kind: 'note', text: 'There is nothing to summarise yet.' });
    });
  }, [add, work, depsFor, onEvent]);

  const stop = useCallback(() => running.current?.abort(), []);

  /** Keep a note that was typed in. Gives back why not, when it was not kept. */
  const remember = useCallback(
    async (text: string, site: string): Promise<string | null> => {
      const added = addNote(kept.current, text, site, 'user');
      if ('known' in added) return 'A note already says this.';
      if ('problem' in added) return added.problem === 'full' ? MEMORY_FULL : 'Type what to remember first.';
      await putBook(added.book);
      return null;
    },
    [putBook],
  );

  const forgetNote = useCallback((id: number) => void putBook(removeNote(kept.current, id)), [putBook]);
  const forgetAllNotes = useCallback(() => void putBook({ ...kept.current, notes: [] }), [putBook]);
  const setLearn = useCallback((learn: boolean) => void putBook({ ...kept.current, learn }), [putBook]);

  /** Add the notes of a backup file to the memory. Null when the text is no backup. */
  const importNotes = useCallback(
    async (text: string): Promise<Merged | null> => {
      const saved = readBackup(text);
      if (!saved) return null;
      const merged = mergeNotes(kept.current, saved);
      if (merged.added) await putBook(merged.book);
      return merged;
    },
    [putBook],
  );

  /** The user's answer to "should this be remembered?". */
  const answerLesson = useCallback(
    async (line: MemoryLine, keep: boolean) => {
      if (!keep) return change(line.id, { state: 'declined' });
      const added = addNote(kept.current, line.text, line.site, 'lesson');
      if ('problem' in added) {
        add({ kind: 'error', text: MEMORY_FULL });
        return;
      }
      if ('book' in added) await putBook(added.book);
      change(line.id, { state: 'kept', note: 'known' in added ? added.known.id : added.note.id });
    },
    [add, change, putBook],
  );

  const reset = useCallback(() => {
    running.current?.abort();
    forgetTrust();
    hands.forget();
    memory.current = { ...newMemory(), textTools: memory.current.textTools, ratio: memory.current.ratio };
    ids.current.live = 0;
    ids.current.thought = 0;
    setShown([]);
    setUse(null);
  }, [hands]);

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
        setThinks(UNKNOWN_THINKING);
        putPending([]);
        setAttachProblem(null);
        setShown([]);
        setUse(null);
        ids.current.live = 0;
        ids.current.thought = 0;
        void measureThinking();
      }
      // Another amount of thinking, or another model: it is tried again.
      if (before?.url !== next.url || before.model !== next.model || before.thinking !== next.thinking) effortRefused.current = false;
      void measureWindow();
      void measureSenses();
    },
    [measureWindow, measureSenses, measureThinking, putPending],
  );

  /** Choose how much the model thinks before it answers. It holds from the next message on; the conversation stays. */
  const setThinking = useCallback(
    (thinking: string) => {
      const now = current.current.settings;
      if (now && now.thinking !== thinking) void save({ ...now, thinking });
    },
    [save],
  );

  /** Set the temperature (null: left to the model's program). It holds from the next message on; the conversation stays. */
  const setTemperature = useCallback((given: number | null) => {
    const now = current.current.settings;
    const temperature = readTemperature(given);
    if (!now || now.temperature === temperature) return;
    const next = { ...now, temperature };
    current.current.settings = next;
    setSettings(next);
    void browser.storage.local.set({ [KEY]: next });
  }, []);

  /** Set after how many steps on one message the assistant stops (0: never by itself). It holds from the next message on. */
  const setSteps = useCallback((given: number) => {
    const now = current.current.settings;
    const steps = readSteps(given);
    if (!now || now.steps === steps) return;
    const next = { ...now, steps };
    current.current.settings = next;
    setSettings(next);
    void browser.storage.local.set({ [KEY]: next });
  }, []);

  /** Whether the model's thinking is shown open as it comes: follows what the user last did with it. */
  const setShowThinking = useCallback(
    (showThinking: boolean) => {
      const now = current.current.settings;
      if (now && now.showThinking !== showThinking) void save({ ...now, showThinking });
    },
    [save],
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
    setThinks(UNKNOWN_THINKING);
    effortRefused.current = false;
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
    /** What a research is doing right now, while `busy` is "researching". */
    stage,
    send,
    research,
    stop,
    reset,
    compactNow,
    /** The assistant's memory: its notes, whether lessons are offered after failed tries, and what changes them. */
    notes: book.notes,
    learn: book.learn,
    remember,
    forgetNote,
    forgetAllNotes,
    importNotes,
    setLearn,
    answerLesson,
    /** How much the model can be made to think, and the two choices about it: how much, and whether it is shown open. */
    thinks,
    setThinking,
    setShowThinking,
    setTemperature,
    setSteps,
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
