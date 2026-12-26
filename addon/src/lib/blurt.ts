/**
 * Dictation with Blurt, a separate add-on that turns speech into text on this computer.
 *
 * A browser never runs one add-on's scripts inside another add-on's pages, so Blurt cannot put its
 * microphone button into this panel by itself. Instead the panel shows a small page of Blurt's in a
 * frame: the button. The frame holds the microphone and the speech model; this panel only gets the
 * finished text. The messages below are Blurt's side of the agreement (its embed-protocol.ts).
 *
 * Nothing here needs Blurt to be installed: without it the panel simply has no microphone button.
 */

/** Blurt's add-on id in Firefox. */
export const BLURT_ID = 'blurt@local-dictation';

/** A key combination, as Blurt stores it. `code` is the physical key, as in KeyboardEvent.code. */
export interface BlurtKey {
  code: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

/** The parts of a keyboard event that matter here. */
export interface KeyLike {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export type BlurtPhase = 'idle' | 'starting' | 'recording' | 'finishing';

/** What the frame tells the panel. */
export type FromBlurt =
  | { blurt: 'ready'; key: BlurtKey | null; buttons: boolean }
  | { blurt: 'phase'; phase: BlurtPhase }
  | { blurt: 'text'; text: string }
  | { blurt: 'problem'; problem: string; message: string };

/** What the panel tells the frame. */
export type ToBlurt = { blurt: 'down' | 'up' | 'end' | 'cancel' | 'allowed' | 'settings' };

const PHASES: BlurtPhase[] = ['idle', 'starting', 'recording', 'finishing'];

/** The frame's message, checked piece by piece, or null if it is not one we know. */
export function fromBlurt(data: unknown): FromBlurt | null {
  if (typeof data !== 'object' || data === null) return null;
  const message = data as Record<string, unknown>;
  switch (message.blurt) {
    case 'ready':
      return { blurt: 'ready', key: asKey(message.key), buttons: message.buttons !== false };
    case 'phase':
      return PHASES.includes(message.phase as BlurtPhase) ? { blurt: 'phase', phase: message.phase as BlurtPhase } : null;
    case 'text':
      return typeof message.text === 'string' ? { blurt: 'text', text: message.text } : null;
    case 'problem':
      return typeof message.problem === 'string' && typeof message.message === 'string'
        ? { blurt: 'problem', problem: message.problem, message: message.message }
        : null;
    default:
      return null;
  }
}

function asKey(value: unknown): BlurtKey | null {
  if (typeof value !== 'object' || value === null) return null;
  const key = value as Record<string, unknown>;
  if (typeof key.code !== 'string' || !key.code) return null;
  return { code: key.code, ctrl: key.ctrl === true, alt: key.alt === true, shift: key.shift === true, meta: key.meta === true };
}

/** True when exactly this combination is pressed: the key and the same modifiers, no others. */
export function pressesKey(event: KeyLike, key: BlurtKey | null): boolean {
  return (
    key !== null &&
    event.code === key.code &&
    event.ctrlKey === key.ctrl &&
    event.altKey === key.alt &&
    event.shiftKey === key.shift &&
    event.metaKey === key.meta
  );
}

/** True when a key release ends a held combination: the main key itself, or one of its modifiers. */
export function releasesKey(event: KeyLike, key: BlurtKey | null): boolean {
  if (key === null) return false;
  if (event.code === key.code) return true;
  if (key.ctrl && event.code.startsWith('Control')) return true;
  if (key.alt && event.code.startsWith('Alt')) return true;
  if (key.shift && event.code.startsWith('Shift')) return true;
  if (key.meta && event.code.startsWith('Meta')) return true;
  return false;
}

/**
 * The spoken words as they should go in between `before` and `after`: with a space in front when
 * they would otherwise stick to the word before them, and one behind when a word follows.
 */
export function spokenBetween(before: string, spoken: string, after: string): string {
  let text = spoken.trim();
  if (!text) return '';
  const last = before.slice(-1);
  if (last !== '' && !/\s/.test(last) && !/[([{"'“‘/-]/.test(last) && !/^[.,;:!?)\]}]/.test(text)) text = ` ${text}`;
  const next = after.slice(0, 1);
  if (next !== '' && !/[\s.,;:!?)\]}]/.test(next)) text = `${text} `;
  return text;
}

/** Text boxes Blurt may write into: several-line boxes and plain one-line ones. Never passwords. */
export function takesDictation(type: string, readOnly: boolean, disabled: boolean): boolean {
  return !readOnly && !disabled && ['textarea', 'text', 'search', 'url', 'tel', ''].includes(type);
}
