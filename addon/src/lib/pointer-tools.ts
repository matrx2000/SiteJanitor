import type { Attachment } from './attachments';
import type { ToolSpec } from './llm';
import { changesText, type PageChanges } from './page-changes';
import {
  type AimProblem,
  type AimReport,
  type Clickable,
  DIRECTIONS,
  type Direction,
  KEY_COMBOS,
  KEY_NAMES,
  type KeyPressed,
  type Point,
  type Pressed,
  type Scrolled,
  type Typed,
  type TypeProblem,
  type Viewport,
} from './pointer';
import type { Outcome } from './tools';

/**
 * The assistant's eyes, mouse and keyboard on the page.
 *
 * - take_screenshot shows a model that can look at pictures what the user
 *   sees of the page: the page only, never the browser around it or the desktop.
 * - point_at moves the assistant's cursor, which the user sees travel, to
 *   something and rings it: "this is what I mean".
 * - click, type_text and press_key act on the page as the user would. The
 *   user is asked before the first of them on a site.
 * - scroll_page and go_back move about.
 *
 * Places are given as a CSS selector, or as x and y in the newest screenshot.
 */

/** A place as the model gives it: `x` and `y` are pixels of its newest screenshot. */
export type Place = { selector: string; number?: number } | { x: number; y: number };

/** What is pointed at, as the model is told: `at` in the pixels of its screenshots, null when it has taken none. */
export type Pointed = Omit<AimReport, 'x' | 'y'> & { at: Point | null };

/** A picture of the page, with what is needed to point at things in it. */
export interface Shot {
  file: Attachment;
  /** The picture's size. Places in it are counted in these pixels. */
  width: number;
  height: number;
  /** The window as it was when the picture was taken. */
  view: Viewport;
  /** Where the assistant's cursor is in the picture, when it is shown. */
  cursor: Point | null;
  /** What can be clicked, with its place in the picture. */
  clickables: Clickable[];
  more: number;
}

export type ShotProblem =
  /** The model cannot look at pictures. */
  | 'blind'
  /** The page is not the tab in front of its window. */
  | 'not-front'
  /** The browser would not take the picture. */
  | 'refused';

/**
 * The longer side of a screenshot, in pixels, for a model with this context
 * window: a picture takes room in it, and a small window has little to spare.
 */
export const shotSide = (window: number) => (window >= 32_000 ? 1280 : window >= 12_000 ? 1024 : 768);

/** Where things stand after something was done to the page. */
export interface PageNow {
  /** It is another page than before. */
  moved: boolean;
  /** Something on the page changed. */
  changed: boolean;
  /** SiteJanitor can reach the page. */
  reachable: boolean;
  url: string;
  title: string;
  /** What changed on the page, as far as it can be named. */
  did?: PageChanges;
}

/** A place that could not be pointed at. 'no-shot': x and y were given, and no screenshot has been taken. */
export type PlaceProblem = { error: AimProblem | 'no-shot'; detail?: string };

/** What these tools need from the panel. null: the page cannot be reached. 'denied': the user said no. */
export interface MouseHands {
  screenshot(): Promise<Shot | { error: ShotProblem } | null>;
  pointAt(place: Place): Promise<(Pointed & { changed: boolean }) | PlaceProblem | null>;
  click(place: Place, double: boolean): Promise<{ aim: Pointed; pressed: Pressed; now: PageNow } | 'denied' | PlaceProblem | null>;
  /** `place` null: the field that has the text cursor. `enter`: press Enter afterwards. */
  typeText(
    place: Place | null,
    text: string,
    append: boolean,
    enter: boolean,
  ): Promise<{ typed: Typed; entered?: KeyPressed; now: PageNow } | 'denied' | PlaceProblem | { error: TypeProblem; detail?: string } | null>;
  pressKey(key: string): Promise<{ pressed: KeyPressed; now: PageNow } | 'denied' | { error: 'unknown-key' } | null>;
  /** `pixels`: go this many pixels instead of `pages` windowfuls. */
  scroll(direction: Direction, pages: number, pixels?: number | null): Promise<Scrolled | null>;
  goBack(): Promise<PageNow | null>;
}

const place = {
  selector: { type: 'string', description: 'A CSS selector for it.' },
  number: { type: 'integer', description: 'Which match, counted from 1. Default: the first that is shown.' },
  x: { type: 'number', description: 'Or its place in your newest screenshot: pixels from the left.' },
  y: { type: 'number', description: 'Pixels from the top.' },
};

export const SCREENSHOT_TOOL = 'take_screenshot';

export const POINTER_TOOLS: ToolSpec[] = [
  {
    name: SCREENSHOT_TOOL,
    description:
      'A picture of what the user sees of the page right now (the page only), with your cursor in it, and a list of what can be clicked there with its place. Take a new one when the page has moved or changed.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'point_at',
    description:
      'Move your cursor to something on the page and draw a ring around it. The user sees the cursor travel there: use it to show what you mean. It also brings the mouse over the thing (a menu may open). Changes nothing else.',
    parameters: { type: 'object', properties: place },
  },
  {
    name: 'click',
    description:
      'Click something on the page with your cursor: follow a link, press a button, tick a box, open a menu, close a pop-up. The user is asked before your first click on a site. The result says what the page did.',
    parameters: { type: 'object', properties: { ...place, double: { type: 'boolean', description: 'Click twice. Default false.' } } },
  },
  {
    name: 'type_text',
    description:
      'Type into a field of the page: give its place, or leave the place out to type where the text cursor is. Replaces what the field holds. For a drop-down list, text is the option to choose. Passwords are never typed: the user does that.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string' },
        ...place,
        append: { type: 'boolean', description: 'Add to what the field holds instead of replacing it. Default false.' },
        enter: { type: 'boolean', description: 'Press Enter afterwards, e.g. to send a search. Default false.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'press_key',
    description: 'Press one key where the text cursor is, alone or held with others. The page is told of it; what only the browser does for a combination (its find bar, pasting, a new window) does not happen.',
    parameters: { type: 'object', properties: { key: { type: 'string', description: `One of ${KEY_NAMES.join(', ')}. ${KEY_COMBOS}` } }, required: ['key'] },
  },
  {
    name: 'scroll_page',
    description: 'Scroll the page, or the part under your cursor that has a scroll bar of its own: to see more of it, or to make it load more. The user sees it move. To bring one thing into the window, point_at it instead: that scrolls to it.',
    parameters: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: [...DIRECTIONS], description: 'top and bottom go all the way.' },
        pages: { type: 'number', description: 'How many windowfuls. Default 1.' },
        pixels: { type: 'number', description: 'Or how many pixels, for a smaller or an exact step. Then pages is not used.' },
      },
      required: ['direction'],
    },
  },
  {
    name: 'go_back',
    description: 'Go back to the page that was open before in this tab, like the Back button of the browser.',
    parameters: { type: 'object', properties: {} },
  },
];

/**
 * Tools that may be used twice in a row with the same arguments: scrolling
 * down again, clicking "next" again, looking again.
 */
export const REPEATABLE = new Set([SCREENSHOT_TOOL, 'click', 'press_key', 'scroll_page', 'go_back']);

type Args = Record<string, unknown>;

const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
const ok = (short: string, body: string): Outcome => ({ text: body, short, failed: false });
const fail = (body: string, short = body): Outcome => ({ text: body, short, failed: true });
const number = (value: unknown) => {
  const given = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof given === 'number' && Number.isFinite(given) ? given : null;
};

const NO_PAGE = fail(
  'The page cannot be reached. The user has to click the SiteJanitor toolbar button on this page first (browser pages cannot be opened at all).',
  'The page cannot be reached',
);
const DENIED = fail(
  'The user did not allow this. Nothing was done. Do not try it again: tell the user what you wanted to do and ask what they want instead.',
  'Not allowed by you',
);
const NO_PLACE = fail('Say where: give a selector, or x and y from your newest screenshot.', 'No place given');

/** The place in a tool's arguments; null when none is given. */
function placeIn(args: Args): Place | null {
  const selector = typeof args.selector === 'string' ? args.selector.trim() : '';
  if (selector) {
    const which = number(args.number);
    return { selector, ...(which && which >= 1 ? { number: Math.round(which) } : {}) };
  }
  const x = number(args.x);
  const y = number(args.y);
  return x !== null && y !== null ? { x, y } : null;
}

function placeProblem(given: Place, problem: PlaceProblem): Outcome {
  const selector = 'selector' in given ? `\`${given.selector}\`` : '';
  switch (problem.error) {
    case 'bad-selector':
      return fail(`${selector} is not a valid CSS selector. Nothing was done.`, 'Not a valid selector');
    case 'none':
      return problem.detail
        ? fail(`${selector} matches only ${problem.detail} elements: there is no such number. Nothing was done.`, 'No such match')
        : fail(`${selector} matches nothing on this page. Nothing was done.`, 'Nothing matches');
    case 'hidden':
      return fail(
        `${selector} matches ${problem.detail ?? 'something'}, but nothing that is shown on the page: it is hidden, or not opened yet (a menu, a tab). Nothing was done.`,
        'It is not shown',
      );
    case 'no-shot':
      return fail('x and y are places in a screenshot, and you have not taken one. Take one with take_screenshot, or give a selector.', 'No screenshot yet');
    case 'moved':
      return fail('The page has moved since your last screenshot, so its places no longer hold. Take a new screenshot, or give a selector.', 'The page has moved');
    case 'outside':
      return fail(`That place is outside the screenshot${problem.detail ? `, which is ${problem.detail} pixels` : ''}. Nothing was done.`, 'Outside the picture');
    case 'nothing':
      return fail('There is nothing at that place. Nothing was done.', 'Nothing is there');
  }
}

const spot = (at: Point | null) => (at ? ` at (${at.x}, ${at.y})` : '');

/** Where the window stands on the page, in words. */
export function placeText(view: Viewport): string {
  const bottom = Math.min(view.pageHeight, view.scrollY + view.height);
  const room = view.pageHeight - view.height;
  const share = room > 1 ? Math.round((100 * view.scrollY) / room) : 100;
  const where = room <= 1 ? 'all of it' : share <= 0 ? 'its top' : share >= 100 ? 'its end' : `${share}% of the way down`;
  return `The window shows ${view.scrollY} to ${bottom} of the page's ${view.pageHeight} pixels from the top (${where})`;
}

/** What became of the page, in words. `what`: how the thing that was acted on is called. */
function nowText(now: PageNow, what?: string): string {
  if (!now.reachable) {
    return `Another page is open now${now.url ? ` (${now.url})` : ''}, and SiteJanitor has no access to it: the user has to click the SiteJanitor toolbar button on it, or choose "On every site, automatically" under the shield at the top of the panel. Tell the user. Until then your tools do not reach the page.`;
  }
  if (now.moved) {
    return `The page is now "${clip(now.title, 80)}" ${now.url}. It is another page than before: look at it (page_overview, or take_screenshot) before you go on. The selection is looked up again on it.`;
  }
  if (!now.changed) return 'Nothing on the page changed, as far as SiteJanitor can tell.';
  const told = changesText(now.did, what);
  return `The page changed.${told ? ` ${told}` : ''} It is still ${now.url}.`;
}

/** What is special about the thing that was pointed at. */
function aimNotes(aim: Pointed): string {
  return [
    aim.count ? ` The selector matches ${aim.count} elements: this is one of them (the first that is shown, unless you gave a number).` : '',
    aim.scrolled ? ' The page was scrolled to bring it into the window.' : '',
    aim.covered ? ` Something lies over it there (${aim.covered}).` : '',
    aim.frame ? ' It is a page of another site shown inside this one: what is in it cannot be reached from here.' : '',
  ].join('');
}

/**
 * Run one of the tools above. Null when `name` is not one of them.
 * `budget`: the most characters of page material to give back.
 */
export async function runPointerTool(panel: MouseHands, name: string, args: Args, budget = 4000): Promise<Outcome | null> {
  switch (name) {
    case SCREENSHOT_TOOL: {
      const shot = await panel.screenshot();
      if (!shot) return NO_PAGE;
      if ('error' in shot) {
        if (shot.error === 'blind') {
          return fail('This model cannot look at pictures, so a screenshot is of no use to it. Work with page_overview, find_on_page and get_html, and point with selectors.', 'The model cannot look at pictures');
        }
        if (shot.error === 'not-front') {
          return fail('No picture can be taken: the page is not the tab in front of its window. Ask the user to bring it to the front.', 'The page is not in front');
        }
        return fail(
          // Browsers hand out pictures of a tab more sparingly than its HTML: access to the site alone is not enough.
          'The browser did not let SiteJanitor take a picture of this page. It only does on a page where the user clicked the SiteJanitor toolbar button, which a click that opened another page has ended, or when the user chose "On every site, automatically" under the shield at the top of the panel. Tell the user that one of the two is needed for screenshots here. Work with page_overview, find_on_page and get_html meanwhile: they still work.',
          'No picture could be taken',
        );
      }
      const lines = [
        `A screenshot of what the user sees of the page is attached: ${shot.width} × ${shot.height} pixels. x counts from 0 at the left to ${shot.width}, y from 0 at the top to ${shot.height}: give places to click, point_at and type_text in these pixels.`,
        `${placeText(shot.view)}. scroll_page shows more.`,
        shot.cursor ? `Your cursor is the teal arrow at (${shot.cursor.x}, ${shot.cursor.y}).` : 'Your cursor is not on the page yet: it appears when you point or click.',
      ];
      if (shot.clickables.length) {
        lines.push('What can be clicked in it, with the place of its middle:');
        let used = lines.join('\n').length;
        let listed = 0;
        for (const one of shot.clickables) {
          const line = `(${one.x}, ${one.y}) ${one.what}`;
          if (used + line.length > budget && listed >= 5) break;
          lines.push(line);
          used += line.length + 1;
          listed++;
        }
        const left = shot.clickables.length - listed + shot.more;
        if (left > 0) lines.push(`… and ${left} more.`);
      } else {
        lines.push('Nothing in it is a link, a button or a field.');
      }
      return { ...ok('Took a screenshot of the page', lines.join('\n')), files: [shot.file] };
    }

    case 'point_at': {
      const where = placeIn(args);
      if (!where) return NO_PLACE;
      const aim = await panel.pointAt(where);
      if (!aim) return NO_PAGE;
      if ('error' in aim) return placeProblem(where, aim);
      return ok(
        `Pointed at ${clip(aim.what, 50)}`,
        `Your cursor is over ${aim.what}${spot(aim.at)}, with a ring around it for the user to see.${aim.link ? ` It is a link to ${aim.link}.` : ''}${aimNotes(aim)}${
          aim.changed ? ' The page changed when the cursor came over it: something may have opened.' : ''
        }`,
      );
    }

    case 'click': {
      const where = placeIn(args);
      if (!where) return NO_PLACE;
      const done = await panel.click(where, args.double === true);
      if (!done) return NO_PAGE;
      if (done === 'denied') return DENIED;
      if ('error' in done) return placeProblem(where, done);
      const { aim, pressed, now } = done;
      if (pressed.disabled) return fail(`${aim.what} is switched off (disabled): it cannot be clicked now.`, 'It is switched off');
      const told = [
        pressed.ticked === undefined ? '' : ` It is ${pressed.ticked ? 'ticked' : 'not ticked'} now.`,
        pressed.focused ? ' It has the text cursor now: type_text without a place types into it.' : '',
        pressed.list ? ' It is a drop-down list, which does not open for you: choose its option with type_text, giving the text of the option.' : '',
        pressed.file ? ' It is a file chooser, which only the user can open.' : '',
      ].join('');
      const still = !now.moved && !now.changed && now.reachable && !told;
      const hint = still
        ? ` If it should have done something: ${aim.plain ? 'this is no link or button as far as its HTML tells, so click the link or button itself; or ' : ''}the page may only react to a real mouse.`
        : '';
      return {
        ...ok(
          `${args.double === true ? 'Double-clicked' : 'Clicked'} ${clip(aim.what, 50)}`,
          `${args.double === true ? 'Double-clicked' : 'Clicked'} ${aim.what}${spot(aim.at)}.${aimNotes(aim)}${told} ${nowText(now, 'What you clicked')}${hint}`,
        ),
        ...(still ? { missed: true } : {}),
      };
    }

    case 'type_text': {
      if (typeof args.text !== 'string') return fail('Give the text to type.', 'No text given');
      const text = args.text;
      const where = placeIn(args);
      const done = await panel.typeText(where, text, args.append === true, args.enter === true);
      if (!done) return NO_PAGE;
      if (done === 'denied') return DENIED;
      if ('error' in done) {
        switch (done.error) {
          case 'password':
            return fail('That is a password field. SiteJanitor does not type passwords: the user types them. Ask the user to fill it in.', 'Passwords are not typed');
          case 'no-field':
            return where
              ? fail(`${done.detail ?? 'That'} is not a field to type into. Point at the field itself: an input, a text area, a drop-down list.`, 'Not a field')
              : fail('No field has the text cursor. Give the field: its selector, or its place in your screenshot.', 'No field has the text cursor');
          case 'not-typed':
            return fail(`${done.detail ?? 'That'} is not typed into. Use click on it.`, 'Not typed into');
          case 'locked':
            return fail(`${done.detail ?? 'That field'} does not take input now: it is read-only or switched off.`, 'The field is locked');
          case 'no-option':
            return fail(`The list has no option like ${JSON.stringify(clip(text, 40))}. Its options: ${done.detail || 'none'}.`, 'No such option');
          default:
            return placeProblem(where ?? { x: 0, y: 0 }, done);
        }
      }
      const { typed, entered, now } = done;
      const what = typed.chose !== undefined ? `Chose the option ${JSON.stringify(typed.chose)} in ${typed.what}.` : `Typed into ${typed.what}. It now holds ${JSON.stringify(typed.value)}.`;
      const after = entered ? ` Pressed Enter${entered.effect === 'submit' ? ', which sent the form' : ''}. ${nowText(now)}` : now.changed ? ' The page changed as you typed: suggestions may have opened.' : '';
      return ok(typed.chose !== undefined ? `Chose “${clip(typed.chose, 30)}”` : `Typed “${clip(text, 30)}”`, what + after);
    }

    case 'press_key': {
      const key = typeof args.key === 'string' ? args.key : '';
      if (!key) return fail(`Give the key: ${KEY_NAMES.join(', ')}.`, 'No key given');
      const done = await panel.pressKey(key);
      if (!done) return NO_PAGE;
      if (done === 'denied') return DENIED;
      if ('error' in done) return fail(`There is no key "${clip(key, 20)}" here. The keys are: ${KEY_NAMES.join(', ')}. ${KEY_COMBOS} For text, use type_text.`, 'No such key');
      const { pressed, now } = done;
      const effect: Record<KeyPressed['effect'], string> = {
        none: '',
        submit: ' That sent the form it is in.',
        click: ' That pressed it.',
        focus: ` The focus moved to ${pressed.now ?? 'the next field'}.`,
        scroll: ' The page scrolled.',
        option: ` The list now shows ${JSON.stringify(pressed.now ?? '')}.`,
        select: pressed.on ? ' That selected everything in it.' : ' That selected everything on the page.',
      };
      // Keys held together that only the page was told of: the browser's own part did not happen.
      const only = pressed.combo
        ? " The page's code was told of it. What the browser itself does for such a combination (its find bar, pasting, a new tab or window) cannot be set off from inside a page."
        : '';
      return ok(
        `Pressed ${pressed.key}`,
        `Pressed ${pressed.key}${pressed.on ? ` on ${pressed.on}` : ' (nothing had the text cursor)'}.${effect[pressed.effect]}${only}${pressed.effect === 'scroll' || pressed.effect === 'focus' || pressed.effect === 'select' ? '' : ` ${nowText(now)}`}`,
      );
    }

    case 'scroll_page': {
      const direction = (typeof args.direction === 'string' ? args.direction.trim().toLowerCase() : '') as Direction;
      if (!DIRECTIONS.includes(direction)) return fail(`direction must be one of ${DIRECTIONS.join(', ')}.`, 'Not a direction');
      const pixels = number(args.pixels);
      const done = await panel.scroll(direction, number(args.pages) ?? 1, pixels !== null && pixels > 0 ? pixels : null);
      if (!done) return NO_PAGE;
      const part = done.inner ? ` What scrolled is a part of the page with a scroll bar of its own, ${done.inner.what}: it shows ${done.inner.top} to ${done.inner.top + done.inner.shows} of its ${done.inner.height} pixels.` : '';
      if (!done.moved) {
        const end = direction === 'down' || direction === 'bottom' ? 'the end' : direction === 'up' || direction === 'top' ? 'the top' : `its ${direction} edge`;
        return { ...ok('The page did not move', `Nothing moved: it is at ${end} already. ${placeText(done.view)}.`), missed: true };
      }
      return ok(
        `Scrolled ${direction}`,
        `Scrolled ${direction === 'top' || direction === 'bottom' ? `to the ${direction}` : direction} by ${done.moved} pixels. ${placeText(done.view)}.${part} Places from an earlier screenshot no longer hold.`,
      );
    }

    case 'go_back': {
      const now = await panel.goBack();
      if (!now) return NO_PAGE;
      if (now.reachable && !now.moved && !now.changed) {
        return { ...ok('Could not go back', 'Nothing happened: there is no earlier page in this tab.'), missed: true };
      }
      return ok('Went back a page', `Went back. ${nowText(now)}`);
    }

    default:
      return null;
  }
}
