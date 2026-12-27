/**
 * Moving the page gently instead of at once, when the assistant scrolls it:
 * so that the eye can follow where the page went, as it can follow the
 * assistant's cursor.
 *
 * The scrolling itself stays where it was (lib/pointer.ts), and stays at
 * once: what it reports (how far the page went, where an element now is) is
 * measured on the page as it will stand. Around it goes a track: it is told
 * what is about to move, and afterwards takes the move back and goes through
 * it again in small steps. Both happen before the browser draws the page
 * again, so the jump itself is never seen.
 *
 * Nothing here needs a browser that lays pages out: time and the drawing of
 * the page are handed in (Clock).
 */

/** Something with a scroll position: a window, or a part of the page with a scroll bar of its own. */
export type Scrollable = Element | Window;

/** Told before something is scrolled. */
export type Note = (target: Scrollable) => void;

interface Spot {
  x: number;
  y: number;
}

export interface Clock {
  /** Milliseconds, from any beginning. */
  now(): number;
  /** Run this before the page is next drawn. */
  frame(run: () => void): void;
  /** Run this after so many milliseconds, whether the page is drawn or not. */
  later(run: () => void, ms: number): void;
  /** Nobody sees the page: its tab is not in front. There is nothing to show then. */
  hidden(): boolean;
}

/** The real thing: the browser's own clock and drawing. */
export function clockOf(doc: Document): Clock {
  const win = doc.defaultView!;
  return {
    now: () => win.performance.now(),
    frame: (run) => void win.requestAnimationFrame(() => run()),
    later: (run, ms) => void win.setTimeout(run, ms),
    hidden: () => doc.hidden === true,
  };
}

const isWindow = (target: Scrollable): target is Window => 'scrollY' in target && 'document' in target;
const spot = (target: Scrollable): Spot => (isWindow(target) ? { x: target.scrollX, y: target.scrollY } : { x: target.scrollLeft, y: target.scrollTop });
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

function put(target: Scrollable, at: Spot, behavior: 'instant' | 'smooth' = 'instant'): void {
  // "instant" is said out loud: a page that asks for smooth scrolling in its styles would otherwise glide every small step.
  if (typeof target.scrollTo === 'function') target.scrollTo({ left: at.x, top: at.y, behavior: behavior as ScrollBehavior });
  else if (!isWindow(target)) {
    target.scrollLeft = at.x;
    target.scrollTop = at.y;
  }
}

/**
 * Whether what is scrolled stops only at set places (scroll snapping, as in
 * a row of pictures to swipe through). Small steps would each be pulled back
 * to the last such place: there the browser's own smooth scrolling is used.
 */
function snaps(target: Scrollable): boolean {
  try {
    const doc = isWindow(target) ? target.document : target.ownerDocument;
    const win = doc.defaultView;
    if (!win) return false;
    const snapping = (el: Element | null) => {
      const type = el ? win.getComputedStyle(el).scrollSnapType : '';
      return !!type && type !== 'none';
    };
    return isWindow(target) ? snapping(doc.documentElement) || snapping(doc.body) : snapping(target);
  } catch {
    return false;
  }
}

/**
 * How long a scroll takes, in milliseconds: a fifth of a second for a few
 * lines, about four tenths for a windowful, never more than nine tenths
 * however long the page is.
 */
export function scrollTime(distance: number): number {
  return distance < 1 ? 0 : Math.round(Math.max(200, Math.min(900, 180 + distance * 0.45)));
}

/** Starts gently, and slows down where it is going. `t` and the result run from 0 to 1. */
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** How much longer than its own time the browser's smooth scrolling is waited for. */
const SNAP_PATIENCE = 900;
/** How long after its time a scroll is ended by force: the page is not being drawn (its window is covered, or minimised). */
const OVERDUE = 400;

export interface ScrollTrack {
  /** Before something is scrolled: where it stands now is remembered. */
  note: Note;
  /**
   * What has been scrolled since is taken back and gone through again,
   * gently. Resolves when all of it has arrived where the scrolling put it.
   * Null when nothing moved.
   */
  glide(): Promise<void> | null;
}

export function scrollTrack(clock: Clock): ScrollTrack {
  const before = new Map<Scrollable, Spot>();
  return {
    note(target) {
      if (!before.has(target)) before.set(target, spot(target));
    },
    glide() {
      const moves = [...before]
        .map(([target, from]) => ({ target, from, to: spot(target) }))
        .filter((move) => apart(move.from, move.to) >= 1)
        .map((move) => ({ ...move, own: snaps(move.target) }));
      before.clear();
      if (!moves.length) return null;
      const time = scrollTime(Math.max(...moves.map((move) => apart(move.from, move.to))));
      // Nobody is looking: it stays where the scrolling put it.
      if (!time || clock.hidden()) return Promise.resolve();

      return new Promise<void>((resolve) => {
        const start = clock.now();
        const waiting = moves.some((move) => move.own);
        let over = false;
        let told = false;
        const tell = () => {
          if (told) return;
          told = true;
          resolve();
        };
        const finish = () => {
          if (over) return;
          over = true;
          // Exactly where it was measured to be, whatever became of the steps.
          for (const move of moves) if (apart(spot(move.target), move.to) >= 0.5) put(move.target, move.to);
          // One more drawing of the page, so that it has heard of the last step before anything else is done to it.
          clock.frame(tell);
          clock.later(tell, 120);
        };
        const step = () => {
          if (over) return;
          const passed = clock.now() - start;
          const t = Math.min(1, passed / time);
          for (const move of moves) {
            if (move.own) continue;
            const part = ease(t);
            put(move.target, { x: move.from.x + (move.to.x - move.from.x) * part, y: move.from.y + (move.to.y - move.from.y) * part });
          }
          const arrived = !moves.some((move) => move.own && apart(spot(move.target), move.to) >= 1);
          if (t < 1 || (!arrived && passed < time + SNAP_PATIENCE)) clock.frame(step);
          else finish();
        };

        // Back to where it was: nothing has been drawn in between.
        for (const move of moves) put(move.target, move.from);
        for (const move of moves) if (move.own) put(move.target, move.to, 'smooth');
        clock.frame(step);
        clock.later(finish, time + (waiting ? SNAP_PATIENCE : 0) + OVERDUE);
      });
    },
  };
}
