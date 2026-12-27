import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browser } from '#imports';
import { applyFilter, DEFAULT_FILTER } from '@/lib/filter';
import type { PageEdit } from '@/lib/page-edit';
import type { RunResult } from '@/lib/page-script';
import type { EditReport, Stopped } from '@/lib/page-tools';
import type { PageNow } from '@/lib/pointer-tools';
import type { Opened } from '@/lib/web-tools';
import { chosen } from '@/lib/selector';
import type {
  Activated,
  AfterAction,
  Field,
  FieldPick,
  FilterOptions,
  FromPage,
  Ladder,
  LoginStep,
  PageInfo,
  PickMode,
  Recipe,
  Row,
  ScanResult,
  Source,
  ToPage,
} from '@/lib/types';
import { activeTabId, attach, captureTab, freezeScripts, frontTabId, heldTab, holdOpen, holdTab, openTab as openInBrowser, pinnedToTab, runScript as runInTab, send, showTab as showInBrowser, tabLoading } from './bridge';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type Connection = 'connecting' | 'ready' | 'blocked';

/** The session as it is this instant, for code that cannot wait for the panel to be drawn again. */
export interface Peek {
  ready: boolean;
  page: PageInfo | null;
  source: Source | null;
  ladder: Ladder | null;
  fields: Field[];
  rows: Row[];
  total: number;
  badSelector: boolean;
  badField: boolean;
  filter: FilterOptions;
  removed: ReadonlySet<number>;
  erased: number;
}

/**
 * All the state of one SiteJanitor session: which tab we are looking at,
 * what we grabbed from it and how it is filtered.
 */
export function useSession() {
  const [connection, setConnection] = useState<Connection>('connecting');
  /** True when the toolbar button was clicked and the browser still said no. */
  const [protectedPage, setProtectedPage] = useState(false);
  const [tabId, setTabId] = useState<number | null>(null);
  const [page, setPage] = useState<PageInfo | null>(null);
  /** The assistant is working in a tab that is not the one in front. */
  const [away, setAway] = useState(false);

  const [source, setSource] = useState<Source | null>(null);
  const [ladder, setLadder] = useState<Ladder | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [badSelector, setBadSelector] = useState(false);
  /** Named values taken from inside each item. */
  const [fields, setFieldList] = useState<Field[]>([]);
  const [badField, setBadField] = useState(false);
  /** The element just clicked for a new field, waiting to be named. */
  const [fieldPick, setFieldPick] = useState<FieldPick | null>(null);

  /** Recording a sign-in: the steps so far, and the page it started on. */
  const [recording, setRecording] = useState(false);
  const [steps, setSteps] = useState<LoginStep[]>([]);
  const [recordedFrom, setRecordedFrom] = useState('');

  const [filter, setFilterState] = useState<FilterOptions>(DEFAULT_FILTER);
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());

  const [picking, setPicking] = useState<PickMode | null>(null);
  /** The "next page" link chosen for publishing, if any. */
  const [nextLink, setNextLink] = useState<{ selector: string; text: string } | null>(null);
  const [erased, setErased] = useState(0);
  /** Edits to the page's HTML that can still be taken back, and whether its JavaScript has been stopped. */
  const [edits, setEdits] = useState(0);
  const [scriptsOff, setScriptsOff] = useState(false);

  // Mirrors of state for use inside event listeners, and for the assistant,
  // which acts and looks again without waiting for the panel to be redrawn.
  const live = useRef({
    tabId: null as number | null,
    ready: false,
    source: null as Source | null,
    fields: [] as Field[],
    recording: false,
    attempt: 0,
    line: null as { disconnect(): void } | null,
    page: null as PageInfo | null,
    ladder: null as Ladder | null,
    rows: [] as Row[],
    total: 0,
    badSelector: false,
    badField: false,
    filter: DEFAULT_FILTER,
    removed: new Set() as ReadonlySet<number>,
    erased: 0,
    edits: 0,
    scriptsOff: false,
    /** How many times the page is being looked at afresh right now. */
    refreshing: 0,
  });

  const putLadder = useCallback((next: Ladder | null) => {
    live.current.ladder = next;
    setLadder(next);
  }, []);
  const setFilter = useCallback((next: FilterOptions) => {
    live.current.filter = next;
    setFilterState(next);
  }, []);
  const putRemoved = useCallback((next: ReadonlySet<number>) => {
    live.current.removed = next;
    setRemoved(next);
  }, []);
  const putErased = useCallback((count: number) => {
    live.current.erased = count;
    setErased(count);
  }, []);
  const putEdits = useCallback((count: number) => {
    live.current.edits = count;
    setEdits(count);
  }, []);
  const putScriptsOff = useCallback((off: boolean) => {
    live.current.scriptsOff = off;
    setScriptsOff(off);
  }, []);

  const scan = useCallback(async (next: Source | null) => {
    live.current.source = next;
    setSource(next);
    putRemoved(new Set());
    const put = (found: Row[], count: number, badSel: boolean, badFld: boolean) => {
      Object.assign(live.current, { rows: found, total: count, badSelector: badSel, badField: badFld });
      setRows(found);
      setTotal(count);
      setBadSelector(badSel);
      setBadField(badFld);
    };
    const tab = live.current.tabId;
    if (!next || tab === null || !live.current.ready) {
      put([], 0, false, false);
      return;
    }
    const wanted = live.current.fields;
    let result: ScanResult | undefined;
    try {
      result = await send<ScanResult>(tab, { type: 'scan', selector: next.selector, fields: wanted });
    } catch {
      result = undefined;
    }
    if (live.current.source !== next || live.current.fields !== wanted) return; // superseded by a newer scan
    const ok = result && 'rows' in result ? result : null;
    const failed = result !== undefined && 'error' in result ? result.error : null;
    put(ok?.rows ?? [], ok?.total ?? 0, failed === 'bad-selector', failed === 'bad-field');
  }, [putRemoved]);

  /** Replace the fields and read the page again with them. */
  const setFields = useCallback(
    (next: Field[]) => {
      live.current.fields = next;
      setFieldList(next);
      return scan(live.current.source);
    },
    [scan],
  );

  /** (Re)connect to whatever tab is in front. */
  const refresh = useCallback(
    async (viaToolbar = false) => {
      const attempt = ++live.current.attempt;
      live.current.refreshing++;
      try {
        const id = await activeTabId();
        if (attempt !== live.current.attempt || id === null) return;
        const info = await attach(id);
        if (attempt !== live.current.attempt) return;

        live.current.line?.disconnect();
        live.current.line = info ? holdOpen(id) : null;
        live.current.tabId = id;
        live.current.ready = info !== null;
        live.current.page = info;
        setTabId(id);
        setPage(info);
        setPicking(null);
        putErased(info?.erased ?? 0);
        putEdits(info?.edits ?? 0);
        putScriptsOff(info?.scriptsOff ?? false);
        setProtectedPage(info === null && viaToolbar);
        setConnection(info ? 'ready' : 'blocked');
        // Signing in usually loads a new page: carry on recording there.
        if (info && live.current.recording) void send(id, { type: 'startRecord' }).catch(() => {});
        await scan(live.current.source);
      } finally {
        live.current.refreshing--;
      }
    },
    [scan, putErased, putEdits, putScriptsOff],
  );

  useEffect(() => {
    void refresh();

    const onActivated = () => {
      if (pinnedToTab) return;
      // While the assistant works, the panel stays on its tab: you can look at others meanwhile.
      if (heldTab() === null) return void refresh();
      void frontTabId().then((front) => {
        if (heldTab() !== null) setAway(front !== heldTab());
      });
    };
    const onRemoved = (id: number) => {
      if (id !== heldTab()) return;
      // The tab the assistant worked in was closed: back to the one in front.
      holdTab(null);
      setAway(false);
      void refresh();
    };
    const onUpdated = (id: number, change: { status?: string }) => {
      if (id === live.current.tabId && change.status === 'complete') void refresh();
    };
    const onMessage = (message: FromPage | Activated, sender: { tab?: { id?: number } }) => {
      if (message.type === 'activated') {
        if (!(live.current.ready && live.current.tabId === message.tabId)) void refresh(true);
        return;
      }
      if (sender.tab?.id !== live.current.tabId) return;
      if (message.type === 'picked') {
        const { candidates, index } = message;
        setPicking(null);
        putLadder({ candidates, index });
        live.current.fields = [];
        setFieldList([]);
        void scan({ kind: 'pick', label: 'Picked on page', selector: chosen({ candidates, index }).selector });
      } else if (message.type === 'pickedField') {
        setPicking(null);
        setFieldPick(message.pick);
      } else if (message.type === 'recorded') {
        if (!live.current.recording) return;
        const { step } = message;
        setSteps((before) => {
          // Typing into the same field again replaces what was recorded for it.
          const at = step.action === 'fill' ? before.findIndex((s) => s.action === 'fill' && s.selector === step.selector) : -1;
          return at < 0 ? [...before, step] : before.map((s, i) => (i === at ? step : s));
        });
      } else if (message.type === 'pickedNext') {
        setPicking(null);
        setNextLink({ selector: message.selector, text: message.text });
      } else if (message.type === 'pickCancelled') {
        setPicking(null);
      } else if (message.type === 'erased') {
        putErased(message.count);
      } else if (message.type === 'edited') {
        putEdits(message.edits);
      }
    };

    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.onRemoved.addListener(onRemoved);
    browser.runtime.onMessage.addListener(onMessage);
    return () => {
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.tabs.onRemoved.removeListener(onRemoved);
      browser.runtime.onMessage.removeListener(onMessage);
    };
  }, [refresh, scan, putLadder, putErased, putEdits]);

  const filtered = useMemo(() => applyFilter(rows, filter), [rows, filter]);
  const visible = useMemo(() => filtered.rows.filter((row) => !removed.has(row.id)), [filtered, removed]);

  // Keep the outlines on the page in step with the list in the panel.
  useEffect(() => {
    if (connection !== 'ready' || tabId === null || picking) return;
    const timer = setTimeout(() => {
      void send(tabId, { type: 'mark', ids: visible.map((row) => row.id) }).catch(() => {});
    }, 60);
    return () => clearTimeout(timer);
  }, [visible, connection, tabId, picking]);

  const tell = useCallback((message: ToPage) => {
    const tab = live.current.tabId;
    if (tab === null || !live.current.ready) return Promise.resolve(undefined);
    return send(tab, message).catch(() => undefined);
  }, []);

  const stopPick = useCallback(() => {
    setPicking(null);
    void tell({ type: 'stopPick' });
  }, [tell]);

  const startPick = useCallback(
    (mode: PickMode) => {
      setPicking(mode);
      void tell({ type: 'startPick', mode });
    },
    [tell],
  );

  /** Grab everything a preset or custom selector matches. */
  const grab = useCallback(
    (next: Source | null) => {
      stopPick();
      putLadder(null);
      live.current.fields = [];
      setFieldList([]);
      setFieldPick(null);
      void scan(next);
    },
    [scan, stopPick, putLadder],
  );

  /** Grab what a selector matches, as the assistant does: the fields can stay. Resolves when the rows are in. */
  const select = useCallback(
    (selector: string, keepFields: boolean) => {
      stopPick();
      putLadder(null);
      if (!keepFields) {
        live.current.fields = [];
        setFieldList([]);
      }
      setFieldPick(null);
      return scan({ kind: 'css', label: selector, selector });
    },
    [scan, stopPick, putLadder],
  );

  /** After a pick: step to a narrower (-1) or wider (+1) group. */
  const step = useCallback(
    (delta: number) => {
      if (!ladder) return;
      const index = Math.max(0, Math.min(ladder.candidates.length - 1, ladder.index + delta));
      if (index === ladder.index) return;
      putLadder({ ...ladder, index });
      void scan({ kind: 'pick', label: 'Picked on page', selector: chosen({ ...ladder, index }).selector });
    },
    [ladder, scan, putLadder],
  );

  const applyRecipe = useCallback(
    (recipe: Recipe) => {
      stopPick();
      putLadder(null);
      setFilter(recipe.filter);
      live.current.fields = recipe.fields ?? [];
      setFieldList(live.current.fields);
      setFieldPick(null);
      void scan({ kind: 'recipe', id: recipe.id, label: recipe.name, selector: recipe.selector });
    },
    [scan, stopPick, putLadder, setFilter],
  );

  const removeRow = useCallback((id: number) => putRemoved(new Set(live.current.removed).add(id)), [putRemoved]);
  const restoreRows = useCallback(() => putRemoved(new Set()), [putRemoved]);

  const hover = useCallback(
    (id: number | null, scroll = false) => void tell({ type: 'hover', id, scroll }),
    [tell],
  );

  /** Delete the listed items from the page itself (undoable). */
  const eraseVisible = useCallback(async () => {
    await tell({ type: 'eraseRows', ids: visible.map((row) => row.id) });
    await scan(live.current.source);
  }, [tell, visible, scan]);

  /** The page's own count of what is erased: its message about a change can arrive after the answer. */
  const syncErased = useCallback(async () => {
    const info = (await tell({ type: 'ping' })) as PageInfo | undefined;
    if (!info) return;
    putErased(info.erased);
    putEdits(info.edits ?? 0);
    putScriptsOff(info.scriptsOff ?? false);
  }, [tell, putErased, putEdits, putScriptsOff]);

  const undo = useCallback(
    async (all = false) => {
      await tell({ type: 'undo', all });
      await syncErased();
      await scan(live.current.source);
    },
    [tell, scan, syncErased],
  );

  /** Erase everything a selector matches from the page (undoable), as the assistant does. */
  const eraseSelector = useCallback(
    async (selector: string) => {
      const done = (await tell({ type: 'eraseSelector', selector })) as { erased: number } | { error: 'bad-selector' } | undefined;
      await syncErased();
      await scan(live.current.source);
      return done;
    },
    [tell, scan, syncErased],
  );

  /** Change the page's HTML (can be taken back with undoEdit). Undefined when the page cannot be reached. */
  const editPage = useCallback(
    async (edit: PageEdit) => {
      const done = (await tell({ type: 'editPage', edit })) as EditReport | undefined;
      await syncErased();
      await scan(live.current.source);
      return done;
    },
    [tell, scan, syncErased],
  );

  /** Take back the last edit to the page's HTML, or all of them. */
  const undoEdit = useCallback(
    async (all = false) => {
      await tell({ type: 'undoEdit', all });
      await syncErased();
      await scan(live.current.source);
    },
    [tell, scan, syncErased],
  );

  /**
   * Stop the page's own JavaScript: what is running (from inside the page's
   * world), then the code in its HTML and the events that would reach it.
   * Only reloading the page brings it back.
   */
  const stopScripts = useCallback(async (): Promise<Stopped | undefined> => {
    const tab = live.current.tabId;
    if (tab === null || !live.current.ready) return undefined;
    const frozen = await freezeScripts(tab);
    const stripped = (await tell({ type: 'stopScripts' })) as { handlers: number; codeLinks: number } | undefined;
    if (!frozen || !stripped) return undefined;
    await syncErased();
    await scan(live.current.source);
    return { already: frozen.already, ...stripped };
  }, [tell, scan, syncErased]);

  /** Run JavaScript inside the page, as the page itself. Undefined when the page cannot be reached. */
  const runScript = useCallback(
    async (code: string, limit: number): Promise<RunResult | undefined> => {
      const tab = live.current.tabId;
      if (tab === null || !live.current.ready) return undefined;
      const done = await runInTab(tab, code, limit);
      // The code may have changed anything on the page.
      await syncErased();
      await scan(live.current.source);
      return done ?? undefined;
    },
    [scan, syncErased],
  );

  /** Look at the page afresh, and wait until every such look that is under way has ended. */
  const lookAgain = useCallback(async () => {
    await refresh();
    while (live.current.refreshing > 0) await sleep(50);
  }, [refresh]);

  /**
   * After the assistant clicked, typed or pressed a key: wait until the page
   * has come to rest, on whichever page that now is, and say where things
   * stand. Undefined when there is no tab at all.
   */
  const settle = useCallback(async (): Promise<PageNow | undefined> => {
    const tab = live.current.tabId;
    if (tab === null) return undefined;
    const before = live.current.page?.url ?? '';
    // A page that is going to load another one has begun to by now.
    await sleep(400);
    for (let waited = 0; waited < 12_000 && (await tabLoading(live.current.tabId ?? tab)); waited += 250) await sleep(250);

    const seen = (await tell({ type: 'after' })) as AfterAction | true | undefined;
    if (seen && seen !== true && seen.watched && seen.url === before) {
      // The same page: what was done may have changed anything on it.
      await syncErased();
      await scan(live.current.source);
      return { moved: false, changed: seen.changed, reachable: true, url: seen.url, title: seen.title, ...(seen.did ? { did: seen.did } : {}) };
    }
    // Another page, or another address of this one: connect to it as to any page that is opened.
    await lookAgain();
    const now = live.current.page;
    return { moved: true, changed: true, reachable: live.current.ready, url: now?.url ?? '', title: now?.title ?? '' };
  }, [tell, scan, syncErased, lookAgain]);

  /** A picture of the page as its tab shows it. Undefined when the page cannot be reached. */
  const capture = useCallback(async (): Promise<string | 'not-front' | null | undefined> => {
    const tab = live.current.tabId;
    if (tab === null || !live.current.ready) return undefined;
    return captureTab(tab);
  }, []);

  /** Open an address in a new tab and carry on there. Undefined when the browser did not open it. */
  const openTab = useCallback(
    async (url: string): Promise<Opened | undefined> => {
      const id = await openInBrowser(url);
      if (id === null) return undefined;
      await sleep(300);
      for (let waited = 0; waited < 15_000 && (await tabLoading(id)); waited += 250) await sleep(250);
      await lookAgain();
      // The panel is on the new tab: it came to the front, or the assistant was held on its tab and moved to this one.
      const onIt = live.current.tabId === id;
      const now = onIt ? live.current.page : null;
      return { url: now?.url ?? url, title: now?.title ?? '', reachable: onIt && live.current.ready };
    },
    [lookAgain],
  );

  /**
   * Stay on the tab the panel is on now, whichever tab comes to the front
   * (`on`), or follow the tab in front again. The assistant holds its tab
   * for as long as it works on a message.
   */
  const hold = useCallback(
    (on: boolean) => {
      if (pinnedToTab) return;
      if (on) {
        if (heldTab() === null && live.current.tabId !== null) holdTab(live.current.tabId);
        return;
      }
      if (heldTab() === null) return;
      holdTab(null);
      setAway(false);
      // You may have gone to another tab meanwhile: the panel is on that one from here on.
      void frontTabId().then((front) => {
        if (front !== null && front !== live.current.tabId) void refresh();
      });
    },
    [refresh],
  );

  /** Bring the tab the panel works with to the front. */
  const showTab = useCallback(() => {
    if (live.current.tabId !== null) showInBrowser(live.current.tabId);
  }, []);

  /** Ask the page something and wait for its answer; undefined when the page cannot be reached. */
  const ask = useCallback(<R,>(message: ToPage) => tell(message) as Promise<R | undefined>, [tell]);

  const peek = useCallback((): Peek => {
    const now = live.current;
    return {
      ready: now.ready,
      page: now.page,
      source: now.source,
      ladder: now.ladder,
      fields: now.fields,
      rows: now.rows,
      total: now.total,
      badSelector: now.badSelector,
      badField: now.badField,
      filter: now.filter,
      removed: now.removed,
      erased: now.erased,
    };
  }, []);

  const startRecording = useCallback(() => {
    stopPick();
    live.current.recording = true;
    setRecording(true);
    setSteps([]);
    setRecordedFrom(page?.url ?? '');
    void tell({ type: 'startRecord' });
  }, [page, stopPick, tell]);

  const stopRecording = useCallback(() => {
    live.current.recording = false;
    setRecording(false);
    void tell({ type: 'stopRecord' });
  }, [tell]);

  return {
    fields,
    setFields,
    badField,
    fieldPick,
    clearFieldPick: () => setFieldPick(null),
    recording,
    steps,
    setSteps,
    recordedFrom,
    startRecording,
    stopRecording,
    connection,
    protectedPage,
    tabId,
    page,
    away,
    hold,
    showTab,
    source,
    ladder,
    rows,
    total,
    badSelector,
    filter,
    setFilter,
    filtered,
    visible,
    removedCount: removed.size,
    picking,
    nextLink,
    setNextLink,
    erased,
    edits,
    /** The same, as it is this instant. */
    editsNow: () => live.current.edits,
    scriptsOff,
    editPage,
    undoEdit,
    stopScripts,
    runScript,
    settle,
    capture,
    openTab,
    refresh,
    rescan: () => scan(live.current.source),
    grab,
    select,
    eraseSelector,
    ask,
    peek,
    step,
    applyRecipe,
    startPick,
    stopPick,
    removeRow,
    restoreRows,
    hover,
    eraseVisible,
    undo,
  };
}

export type Session = ReturnType<typeof useSession>;
