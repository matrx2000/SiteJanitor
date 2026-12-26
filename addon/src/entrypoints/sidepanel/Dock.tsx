import { type KeyboardEvent, type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

/** Where the panel remembers how the assistant was last shown. */
const KEY = 'sitejanitor.assistantDock';
/** The assistant's share of the panel's width: as small and as large as it can be dragged. */
const SMALLEST = 0.2;
const LARGEST = 0.8;
/**
 * Below this width, in pixels, the panel has no room for two columns: the
 * assistant then takes the place of the open tab instead of standing beside
 * it. The same number is in style.css ("One column").
 */
const TWO_COLUMNS = 560;

/** True while the panel is too narrow to show the open tab and the assistant side by side. */
export const oneColumn = () => window.matchMedia(`(max-width: ${TWO_COLUMNS - 1}px)`).matches;

interface Kept {
  open: boolean;
  share: number;
}

function load(): Kept {
  // Nothing kept yet: in a narrow panel the tabs come first, the assistant one click away.
  const fresh = { open: !oneColumn(), share: 0.5 };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    if (!kept) return fresh;
    const share = typeof kept.share === 'number' ? Math.min(LARGEST, Math.max(SMALLEST, kept.share)) : 0.5;
    return { open: kept.open !== false, share };
  } catch {
    return fresh;
  }
}

/** Whether the assistant shows and how much of the width it takes, remembered from one visit to the next. */
export function useDock() {
  const [kept, setKept] = useState<Kept>(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(kept));
    } catch {
      // Nowhere to keep it: it is asked for again next time.
    }
  }, [kept]);

  const setOpen = useCallback((open: boolean) => setKept((was) => (was.open === open ? was : { ...was, open })), []);
  const resize = useCallback((to: number) => setKept((was) => ({ ...was, share: Math.min(LARGEST, Math.max(SMALLEST, to)) })), []);
  return { ...kept, setOpen, resize };
}

export type DockState = ReturnType<typeof useDock>;

/**
 * The assistant's place in the panel: to the right of the open tab, in sight
 * together with it. The line between the two is dragged to give it more or
 * less room. Its bar hides it, down to a strip at the panel's right edge that
 * shows it again. While it is hidden the conversation carries on, and what
 * was typed into the message box stays.
 *
 * In a panel too narrow for two columns it takes the place of the open tab
 * while it shows (see `oneColumn`).
 *
 * `flag`: a word on the bar for when the assistant does things without asking ("YOLO").
 */
export function Dock({ state, busy, asking, flag, children }: { state: DockState; busy: boolean; asking: boolean; flag: string; children: ReactNode }) {
  const dock = useRef<HTMLElement>(null);
  const { open, share, setOpen, resize } = state;

  // A question nobody sees is never answered.
  useEffect(() => {
    if (asking) setOpen(true);
  }, [asking, setOpen]);

  // A box that was hidden forgets how far it was scrolled: back to the newest line.
  useEffect(() => {
    const chat = open ? dock.current?.querySelector('.chat') : null;
    if (chat) chat.scrollTop = chat.scrollHeight;
  }, [open]);

  const onDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const panel = dock.current?.parentElement?.getBoundingClientRect();
    if (panel?.width) resize((panel.right - event.clientX) / panel.width);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    // The line moves with the arrow: to the left, the assistant gets more room.
    resize(share + (event.key === 'ArrowLeft' ? 0.05 : -0.05));
  };

  return (
    <section ref={dock} className={`dock${open ? ' open' : ''}`} style={open ? { width: `${share * 100}%` } : undefined} aria-label="Assistant">
      {open && (
        <div
          className="dock-grip"
          role="separator"
          aria-orientation="vertical"
          aria-label="Room for the assistant"
          aria-valuenow={Math.round(share * 100)}
          aria-valuemin={SMALLEST * 100}
          aria-valuemax={LARGEST * 100}
          title="Drag to give the assistant more or less room"
          tabIndex={0}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={onDrag}
          onKeyDown={onKey}
        />
      )}
      <button
        className="dock-bar"
        aria-expanded={open}
        aria-label={open ? 'Hide the assistant' : 'Show the assistant'}
        title={open ? 'Hide the assistant. The conversation is kept.' : 'Show the assistant'}
        onClick={() => setOpen(!open)}
      >
        <Icon name="chat" /> <span className="dock-name">Assistant</span>
        {/* Questions are switched off in the Settings: said here, where the assistant is. */}
        {flag && (
          <span className="dock-flag" title="The assistant does some things without asking you first. See the Settings tab.">
            {flag}
          </span>
        )}
        {busy && !open && (
          <span className="dock-state" role="status">
            <span className="chat-dot" /> Working…
          </span>
        )}
        <span className="dock-chevron">
          <Icon name="chevron" />
        </span>
      </button>
      <div className="dock-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}
