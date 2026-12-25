import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browser } from '#imports';
import { applyFilter, DEFAULT_FILTER } from '@/lib/filter';
import { chosen } from '@/lib/selector';
import type {
  Activated,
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
} from '@/lib/types';
import { activeTabId, attach, holdOpen, pinnedToTab, send } from './bridge';

export type Connection = 'connecting' | 'ready' | 'blocked';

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

  const [filter, setFilter] = useState<FilterOptions>(DEFAULT_FILTER);
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());

  const [picking, setPicking] = useState<PickMode | null>(null);
  /** The "next page" link chosen for publishing, if any. */
  const [nextLink, setNextLink] = useState<{ selector: string; text: string } | null>(null);
  const [erased, setErased] = useState(0);

  // Mirrors of state for use inside event listeners.
  const live = useRef({
    tabId: null as number | null,
    ready: false,
    source: null as Source | null,
    fields: [] as Field[],
    recording: false,
    attempt: 0,
    line: null as { disconnect(): void } | null,
  });

  const scan = useCallback(async (next: Source | null) => {
    live.current.source = next;
    setSource(next);
    setRemoved(new Set());
    const tab = live.current.tabId;
    if (!next || tab === null || !live.current.ready) {
      setRows([]);
      setTotal(0);
      setBadSelector(false);
      setBadField(false);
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
    setRows(ok?.rows ?? []);
    setTotal(ok?.total ?? 0);
    setBadSelector(result !== undefined && 'error' in result && result.error === 'bad-selector');
    setBadField(result !== undefined && 'error' in result && result.error === 'bad-field');
  }, []);

  /** Replace the fields and read the page again with them. */
  const setFields = useCallback(
    (next: Field[]) => {
      live.current.fields = next;
      setFieldList(next);
      void scan(live.current.source);
    },
    [scan],
  );

  /** (Re)connect to whatever tab is in front. */
  const refresh = useCallback(
    async (viaToolbar = false) => {
      const attempt = ++live.current.attempt;
      const id = await activeTabId();
      if (attempt !== live.current.attempt || id === null) return;
      const info = await attach(id);
      if (attempt !== live.current.attempt) return;

      live.current.line?.disconnect();
      live.current.line = info ? holdOpen(id) : null;
      live.current.tabId = id;
      live.current.ready = info !== null;
      setTabId(id);
      setPage(info);
      setPicking(null);
      setErased(info?.erased ?? 0);
      setProtectedPage(info === null && viaToolbar);
      setConnection(info ? 'ready' : 'blocked');
      // Signing in usually loads a new page: carry on recording there.
      if (info && live.current.recording) void send(id, { type: 'startRecord' }).catch(() => {});
      await scan(live.current.source);
    },
    [scan],
  );

  useEffect(() => {
    void refresh();

    const onActivated = () => {
      if (!pinnedToTab) void refresh();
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
        setLadder({ candidates, index });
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
        setErased(message.count);
      }
    };

    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.runtime.onMessage.addListener(onMessage);
    return () => {
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.runtime.onMessage.removeListener(onMessage);
    };
  }, [refresh, scan]);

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

  const tell = useCallback((message: Parameters<typeof send>[1]) => {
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
      setLadder(null);
      live.current.fields = [];
      setFieldList([]);
      setFieldPick(null);
      void scan(next);
    },
    [scan, stopPick],
  );

  /** After a pick: step to a narrower (-1) or wider (+1) group. */
  const step = useCallback(
    (delta: number) => {
      if (!ladder) return;
      const index = Math.max(0, Math.min(ladder.candidates.length - 1, ladder.index + delta));
      if (index === ladder.index) return;
      setLadder({ ...ladder, index });
      void scan({ kind: 'pick', label: 'Picked on page', selector: chosen({ ...ladder, index }).selector });
    },
    [ladder, scan],
  );

  const applyRecipe = useCallback(
    (recipe: Recipe) => {
      stopPick();
      setLadder(null);
      setFilter(recipe.filter);
      live.current.fields = recipe.fields ?? [];
      setFieldList(live.current.fields);
      setFieldPick(null);
      void scan({ kind: 'recipe', id: recipe.id, label: recipe.name, selector: recipe.selector });
    },
    [scan, stopPick],
  );

  const removeRow = useCallback((id: number) => setRemoved((prev) => new Set(prev).add(id)), []);
  const restoreRows = useCallback(() => setRemoved(new Set()), []);

  const hover = useCallback(
    (id: number | null, scroll = false) => void tell({ type: 'hover', id, scroll }),
    [tell],
  );

  /** Delete the listed items from the page itself (undoable). */
  const eraseVisible = useCallback(async () => {
    await tell({ type: 'eraseRows', ids: visible.map((row) => row.id) });
    await scan(live.current.source);
  }, [tell, visible, scan]);

  const undo = useCallback(
    async (all = false) => {
      await tell({ type: 'undo', all });
      await scan(live.current.source);
    },
    [tell, scan],
  );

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
    refresh,
    rescan: () => scan(live.current.source),
    grab,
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
