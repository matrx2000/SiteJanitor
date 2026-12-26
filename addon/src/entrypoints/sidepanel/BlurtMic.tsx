import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from '#imports';
import { BLURT_ID, type BlurtKey, type BlurtPhase, fromBlurt, pressesKey, releasesKey, spokenBetween, takesDictation, type ToBlurt } from '@/lib/blurt';

type Field = HTMLTextAreaElement | HTMLInputElement;

/** The text box the words go into, and where the cursor was when it was last seen there. */
interface Target {
  field: Field;
  start: number;
  end: number;
}

interface Note {
  text: string;
  problem?: boolean;
  /** Offers to open Blurt's settings. */
  settings?: boolean;
  /** Offers to open the page that asks for the microphone. */
  microphone?: boolean;
  /** Spoken words that could not be put anywhere; offered for copying. */
  copy?: string;
  /** Stays until something else replaces it. */
  stays?: boolean;
  /** Where on the panel, from the top or from the bottom. */
  place: { top: number } | { bottom: number };
}

/** The button's size; Blurt draws it to fill its frame. */
const SIZE = 26;
/** On a text box narrower than this the button would cover what is typed; the key still works there. */
const NARROW = 120;
const NOTE_MS = 6000;

const openMicrophonePage = () => void browser.tabs.create({ url: browser.runtime.getURL('/microphone.html') }).catch(() => {});

function fieldFrom(element: unknown): Field | null {
  if (element instanceof HTMLTextAreaElement) return takesDictation('textarea', element.readOnly, element.disabled) ? element : null;
  if (element instanceof HTMLInputElement) return takesDictation(element.type, element.readOnly, element.disabled) ? element : null;
  return null;
}

/**
 * Dictation into the panel's text boxes, with the Blurt add-on (Firefox). While the cursor is in a
 * text box, Blurt's microphone button sits at the box's right end: hold it and talk, or click it to
 * start and again to stop. Blurt's dictation key works too. Without Blurt this shows nothing.
 *
 * The button is a page of Blurt's in a frame; see lib/blurt.ts. It stays loaded for as long as the
 * panel is open, because it also keeps Blurt working on web pages meanwhile: Firefox shows one side
 * panel per window, so Blurt's own panel, which does the listening otherwise, is closed.
 */
export function BlurtMic() {
  const [address, setAddress] = useState<string | null>(null);
  const [spot, setSpot] = useState<{ top: number; left: number } | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const target = useRef<Target | null>(null);
  const phase = useRef<BlurtPhase>('idle');
  const settings = useRef<{ key: BlurtKey | null; buttons: boolean } | null>(null);
  /** The dictation key is down. */
  const keyHeld = useRef(false);
  /** The page that asks for the microphone has been opened once since the panel was opened. */
  const shownPage = useRef(false);

  // Is Blurt there? It answers with the address of its button page.
  useEffect(() => {
    if (!import.meta.env.FIREFOX) return;
    let gone = false;
    void (async () => {
      try {
        const answer = (await browser.runtime.sendMessage(BLURT_ID, { blurt: 'widget' })) as { widget?: unknown } | undefined;
        if (gone || typeof answer?.widget !== 'string' || !answer.widget.startsWith('moz-extension://')) return;
        const here = await browser.windows.getCurrent();
        if (!gone) setAddress(`${answer.widget}?window=${here.id ?? ''}`);
      } catch {
        // Blurt is not installed, or is switched off.
      }
    })();
    return () => {
      gone = true;
    };
  }, []);

  const post = useCallback(
    (message: ToBlurt) => {
      if (address) frame.current?.contentWindow?.postMessage(message, new URL(address).origin);
    },
    [address],
  );

  /** Puts the button on the text box in use, or takes it away. */
  const place = useCallback(() => {
    const field = target.current?.field;
    const active = document.activeElement;
    const busy = phase.current !== 'idle';
    const inUse = field !== undefined && field.isConnected && (busy || active === field || active === frame.current);
    if (!inUse || !(busy || settings.current?.buttons)) return setSpot(null);
    const box = field.getBoundingClientRect();
    if (box.height === 0 || (!busy && box.width < NARROW)) return setSpot(null);
    const top = Math.round(box.height < 44 ? box.top + (box.height - SIZE) / 2 : box.top + 3);
    const left = Math.round(box.right - SIZE - 3);
    setSpot((was) => (was && was.top === top && was.left === left ? was : { top, left }));
  }, []);

  /** Shows a line of text near the text box in use. */
  const say = useCallback((text: string, more: Omit<Note, 'text' | 'place'> = {}) => {
    const field = target.current?.field;
    const box = field?.isConnected ? field.getBoundingClientRect() : null;
    const place = !box || box.height === 0 ? { bottom: 58 } : box.top > window.innerHeight / 2 ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 };
    setNote({ text, place, ...more });
  }, []);

  useEffect(() => {
    if (!note || note.stays) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  /**
   * Firefox decides about the microphone by the panel around the button, not by Blurt, so SiteJanitor
   * has to be allowed it. That is asked on a page of its own in a tab (entrypoints/microphone): asked
   * from this panel, Firefox's question did not reach the user.
   */
  const needMicrophone = useCallback(() => {
    say('Firefox has not allowed SiteJanitor the microphone yet, and Blurt listens through this panel. Allow it once on the page that opens, then press the microphone button again.', {
      microphone: true,
      stays: true,
    });
    // By itself only once: after that the note's button opens the page.
    if (shownPage.current) return;
    shownPage.current = true;
    openMicrophonePage();
  }, [say]);

  /** Types the spoken words into the text box, at the cursor. False if the box is gone. */
  const insert = useCallback((spoken: string): boolean => {
    const aim = target.current;
    const field = aim?.field;
    if (!aim || !field || !field.isConnected || !fieldFrom(field)) return false;
    const here = document.activeElement === field;
    const length = field.value.length;
    const start = Math.min(length, here ? (field.selectionStart ?? aim.start) : aim.start);
    const end = Math.min(length, Math.max(start, here ? (field.selectionEnd ?? aim.end) : aim.end));
    const text = spokenBetween(field.value.slice(0, start), spoken, field.value.slice(end));
    if (!text) return true;
    field.focus();
    field.setSelectionRange(start, end);
    // As if typed: the box's undo keeps working and the panel notices the change.
    if (!document.execCommand('insertText', false, text)) {
      field.setRangeText(text, start, end, 'end');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    aim.start = aim.end = field.selectionStart ?? start + text.length;
    return true;
  }, []);

  // What the button says.
  useEffect(() => {
    if (!address) return;
    const origin = new URL(address).origin;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      const message = fromBlurt(event.data);
      if (!message) return;
      switch (message.blurt) {
        case 'ready':
          settings.current = { key: message.key, buttons: message.buttons };
          place();
          break;
        case 'phase':
          phase.current = message.phase;
          if (message.phase === 'starting') setNote(null);
          place();
          break;
        case 'text':
          // Never into another box than the one that was in use: offer the words for copying instead.
          if (!insert(message.text)) say('The text box is gone. This is what you said:', { copy: message.text, stays: true });
          break;
        case 'problem':
          if (message.problem === 'mic-permission') needMicrophone();
          else if (message.problem === 'empty') say('Nothing was heard.');
          else say(message.message, { problem: true, settings: message.problem === 'no-model', stays: message.problem === 'mic-not-kept' });
          break;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [address, needMicrophone, insert, place, say]);

  // Which text box is in use, and the dictation key.
  useEffect(() => {
    if (!address) return;
    const aimAt = (field: Field) => {
      target.current = { field, start: field.selectionStart ?? field.value.length, end: field.selectionEnd ?? field.value.length };
    };
    /** Looks where the cursor is. While a recording runs, its words still belong to the box it was started in. */
    const look = () => {
      if (phase.current === 'idle') {
        const active = document.activeElement;
        const field = fieldFrom(active);
        if (field && field !== target.current?.field) aimAt(field);
        else if (!field && active !== frame.current) target.current = null;
      }
      place();
    };
    const onFocusOut = (event: FocusEvent) => {
      const aim = target.current;
      if (aim && event.target === aim.field) {
        aim.start = aim.field.selectionStart ?? aim.start;
        aim.end = aim.field.selectionEnd ?? aim.end;
      }
      setTimeout(look, 0);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const busy = phase.current !== 'idle';
      if (pressesKey(event, settings.current?.key ?? null)) {
        const field = fieldFrom(document.activeElement);
        if (!field && !busy) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || keyHeld.current) return;
        keyHeld.current = true;
        if (field && !busy) aimAt(field);
        post({ blurt: 'down' });
      } else if (event.code === 'Escape' && (phase.current === 'starting' || phase.current === 'recording')) {
        event.preventDefault();
        event.stopPropagation();
        keyHeld.current = false;
        post({ blurt: 'cancel' });
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!keyHeld.current || !releasesKey(event, settings.current?.key ?? null)) return;
      keyHeld.current = false;
      post({ blurt: 'up' });
    };
    // The key's release goes unseen when another window comes to the front.
    const onBlur = () => {
      if (!keyHeld.current) return;
      keyHeld.current = false;
      post({ blurt: 'end' });
    };
    document.addEventListener('focusin', look, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place, { passive: true });
    // Follows text boxes that move or grow without an event.
    const follow = setInterval(look, 300);
    look();
    return () => {
      document.removeEventListener('focusin', look, true);
      document.removeEventListener('focusout', onFocusOut, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      clearInterval(follow);
    };
  }, [address, place, post]);

  if (!address) return null;
  return (
    <>
      <iframe
        ref={frame}
        className={`blurt-mic${spot ? '' : ' away'}`}
        style={spot ?? undefined}
        src={address}
        allow="microphone"
        title="Blurt: dictate into this text box"
        tabIndex={-1}
      />
      {note && (
        <div className={`blurt-note${note.problem ? ' problem' : ''}`} style={note.place} role="status">
          <span>{note.text}</span>
          {note.copy && <q>{note.copy}</q>}
          {note.copy && (
            <button
              onClick={() => {
                void navigator.clipboard.writeText(note.copy ?? '');
                setNote(null);
              }}
            >
              Copy
            </button>
          )}
          {note.settings && <button onClick={() => post({ blurt: 'settings' })}>Blurt settings</button>}
          {note.microphone && <button onClick={openMicrophonePage}>Allow the microphone…</button>}
          {note.stays && <button onClick={() => setNote(null)}>Close</button>}
        </div>
      )}
    </>
  );
}
