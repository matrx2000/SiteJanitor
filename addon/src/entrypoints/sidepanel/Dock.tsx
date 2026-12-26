import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

/** Where the panel remembers how the assistant was last shown. */
const KEY = 'sitejanitor.assistantDock';
/** The assistant's share of the panel's height: as small and as large as it can be dragged. */
const SMALLEST = 0.2;
const LARGEST = 0.85;

interface Kept {
  open: boolean;
  share: number;
}

function load(): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    const share = typeof kept?.share === 'number' ? Math.min(LARGEST, Math.max(SMALLEST, kept.share)) : 0.5;
    return { open: kept?.open !== false, share };
  } catch {
    return { open: true, share: 0.5 };
  }
}

/**
 * The assistant's place in the panel: below the tabs, in sight together with whichever tab is open.
 * Its bar hides and shows it, and the line above the bar is dragged to give it more or less room.
 * While it is hidden the conversation carries on, and what was typed into the message box stays.
 * `flag`: a word on the bar for when the assistant does things without asking ("YOLO").
 */
export function Dock({ busy, asking, flag, children }: { busy: boolean; asking: boolean; flag: string; children: ReactNode }) {
  const [kept, setKept] = useState<Kept>(load);
  const dock = useRef<HTMLElement>(null);
  const { open, share } = kept;

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(kept));
    } catch {
      // Nowhere to keep it: it is asked for again next time.
    }
  }, [kept]);

  // A question nobody sees is never answered.
  useEffect(() => {
    if (asking) setKept((was) => (was.open ? was : { ...was, open: true }));
  }, [asking]);

  // A box that was hidden forgets how far it was scrolled: back to the newest line.
  useEffect(() => {
    const chat = open ? dock.current?.querySelector('.chat') : null;
    if (chat) chat.scrollTop = chat.scrollHeight;
  }, [open]);

  const resize = (to: number) => setKept((was) => ({ ...was, share: Math.min(LARGEST, Math.max(SMALLEST, to)) }));
  const onDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const panel = dock.current?.parentElement?.getBoundingClientRect();
    if (panel?.height) resize((panel.bottom - event.clientY) / panel.height);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    resize(share + (event.key === 'ArrowUp' ? 0.05 : -0.05));
  };

  return (
    <section ref={dock} className={`dock${open ? ' open' : ''}`} style={open ? { height: `${share * 100}%` } : undefined} aria-label="Assistant">
      {open && (
        <div
          className="dock-grip"
          role="separator"
          aria-orientation="horizontal"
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
        title={open ? 'Hide the assistant. The conversation is kept.' : 'Show the assistant'}
        onClick={() => setKept((was) => ({ ...was, open: !was.open }))}
      >
        <Icon name="chat" /> Assistant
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
