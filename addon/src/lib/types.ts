import type { ElementList } from './element-ids';
import type { PageEdit } from './page-edit';
import type { Slice } from './page-markdown';
import type { PageChanges } from './page-changes';
import type { Clickable, Direction, Revealed, Scrolled, Target, Viewport } from './pointer';

/** One extracted item, as shown in the results list. */
export interface Row {
  /** Index of the element in the page's last scan. Used to highlight it. */
  id: number;
  text: string;
  /** Link the item points at (its own, or the first one inside it). */
  url: string;
  /** Image the item shows (its own, or the first one inside it). */
  image: string;
  /** What "the same item" means when removing duplicates. Not exported. */
  key: string;
  /** Values of the named fields, when the recipe has any. */
  fields?: Record<string, string>;
}

/** What a field takes from its element. */
export type Take = 'text' | 'link' | 'image' | 'html' | 'attr';

/** A named value taken from inside each item, e.g. "price" from `.price`. */
export interface Field {
  name: string;
  /** Where to look inside the item. Empty = the item itself. */
  selector: string;
  take: Take;
  /** The attribute to read when `take` is "attr". */
  attr: string;
  /** Optional regular expression: keep only its first group (or whole match). */
  pattern: string;
}

/** What the page reports about an element clicked while adding a field. */
export interface FieldPick {
  selector: string;
  suggestedName: string;
  text: string;
  link: string;
  image: string;
  attrs: { name: string; value: string }[];
}

/** One recorded step of signing in to a site. */
export interface LoginStep {
  action: 'fill' | 'click' | 'press';
  selector: string;
  /** fill: what was typed. For a password this never leaves the panel except to your server. */
  value?: string;
  secret?: boolean;
  /** press: which key. */
  key?: 'Enter' | 'Tab';
  /** For display only: the field's label or the button's text. */
  label?: string;
}

/** A CSS selector and how many elements it matches on the page. */
export interface Candidate {
  selector: string;
  count: number;
}

/** Selectors for "things like the one you clicked", narrowest first. */
export interface Ladder {
  candidates: Candidate[];
  index: number;
}

export interface PageInfo {
  url: string;
  host: string;
  title: string;
  /** How many elements have been erased from the page so far. */
  erased: number;
  /** How many edits to the page's HTML can still be taken back. */
  edits?: number;
  /** True once the page's JavaScript has been stopped. */
  scriptsOff?: boolean;
}

/**
 * similar: grab things like the clicked one. erase: delete it.
 * next: choose the "next page" link. field: choose a value inside an item.
 */
export type PickMode = 'similar' | 'erase' | 'next' | 'field';

/** Where the rows come from. Always boils down to a CSS selector. */
export interface Source {
  kind: 'preset' | 'pick' | 'css' | 'recipe';
  id?: string;
  label: string;
  selector: string;
}

export interface FilterOptions {
  keep: string;
  drop: string;
  regex: boolean;
  dedupe: boolean;
}

/** A saved "grab this, filtered like that" setup. */
export interface Recipe {
  id: string;
  name: string;
  /** Hostname it belongs to, or "*" for every site. */
  host: string;
  selector: string;
  filter: FilterOptions;
  fields?: Field[];
}

export interface CleanOptions {
  scripts: boolean;
  comments: boolean;
  embeds: boolean;
  styles: boolean;
  media: boolean;
  hidden: boolean;
  absolute: boolean;
}

export type ScanResult = { rows: Row[]; total: number } | { error: 'bad-selector' | 'bad-field' };

export interface SizeReport {
  before: number;
  after: number;
}

/** Messages the side panel sends to the page. */
export type ToPage =
  | { type: 'ping' }
  | { type: 'scan'; selector: string; fields?: Field[] }
  | { type: 'startRecord' }
  | { type: 'stopRecord' }
  | { type: 'mark'; ids: number[] }
  | { type: 'hover'; id: number | null; scroll?: boolean }
  | { type: 'startPick'; mode: PickMode }
  | { type: 'stopPick' }
  | { type: 'eraseRows'; ids: number[] }
  | { type: 'undo'; all?: boolean }
  | { type: 'measure'; options: CleanOptions }
  | { type: 'getHtml'; options: CleanOptions }
  // For the assistant (see lib/inspect.ts): looking at the page without changing it…
  | { type: 'inspect'; budget: number }
  | { type: 'outline' }
  | { type: 'probe'; selector: string; limit: number }
  | { type: 'html'; selector: string; index: number; budget: number }
  | { type: 'findText'; text: string; limit: number }
  // …and erasing by selector instead of by click.
  | { type: 'eraseSelector'; selector: string }
  // Changing the page itself (see lib/page-edit.ts): its scripts, its HTML.
  | { type: 'scripts'; limit: number }
  | { type: 'scriptCode'; number: number; from: number; budget: number }
  | { type: 'editPage'; edit: PageEdit }
  | { type: 'undoEdit'; all?: boolean }
  | { type: 'stopScripts' }
  // The assistant's eyes, mouse and keyboard (see lib/pointer.ts).
  /** What is in the window: its size and place, where the cursor is, and what can be clicked. */
  | { type: 'look'; limit: number }
  /** Move the cursor to something. `ring`: draw a ring around it, to show the user what is meant. */
  | { type: 'aim'; at: Target; ring?: boolean }
  /** Click what the cursor was last moved to. */
  | { type: 'press'; double?: boolean }
  /** Type into what the cursor was last moved to (`aimed`), or into what has the focus. */
  | { type: 'typeText'; text: string; append: boolean; aimed: boolean }
  | { type: 'pressKey'; key: string }
  /** `pixels`: go this many pixels instead of `pages` windowfuls. */
  | { type: 'scrollPage'; direction: Direction; pages: number; pixels?: number | null }
  /**
   * Bring something into the middle of the window without touching it: the element with this name (`id`),
   * the first shown match of a selector, the element that holds a text, or the place `y` pixels from the page's top.
   */
  | { type: 'reveal'; id?: string; selector?: string; text?: string; y?: number }
  /** Whether the page shows a text, and how many shown elements a selector matches (see lib/page-find.ts). */
  | { type: 'present'; text: string; selector: string }
  | { type: 'goBack' }
  /** What the page did since the last click, key or text. */
  | { type: 'after' }
  | { type: 'hidePointer' }
  /** The results on a page of search results (see lib/web.ts). */
  | { type: 'searchResults'; limit: number }
  // For OpenCode mode (see lib/opencode.ts): asked by the background script, not by the side panel.
  /** Whether the page is a search engine's check for robots instead of results. */
  | { type: 'turnedAway' }
  /** The page as Markdown, a piece at a time (see lib/page-markdown.ts). */
  | { type: 'readPage'; offset: number; budget: number; query: string }
  /** What can be clicked in the window, each with a short name (see lib/element-ids.ts). */
  | { type: 'listElements'; limit: number }
  /** Move the cursor to the element with this name, as 'aim' does to a place. */
  | { type: 'aimElement'; id: string; ring?: boolean }
  /** What a selector matches, as rows, without making it the panel's selection. */
  | { type: 'extract'; selector: string; fields: Field[]; from: number; limit: number };

/** A piece of the page's text, for OpenCode mode. */
export interface PageRead extends Slice {
  url: string;
  title: string;
  /** The page is a check for robots and little else. */
  challenge: boolean;
}

/** What can be clicked in the window, for OpenCode mode. */
export interface PageElements extends ElementList {
  url: string;
  title: string;
}

/** What a selector matches, as rows. `total`: how many elements it matches in all. */
export type Extracted = { total: number; rows: Record<string, string>[] } | { error: 'bad-selector' | 'bad-field' };

/** What the page says it did after the assistant acted on it. */
export interface AfterAction {
  /** False when this is another page than the one that was acted on. */
  watched: boolean;
  /** Something on the page changed. */
  changed: boolean;
  url: string;
  title: string;
  /** What changed, as far as it can be named (see lib/page-changes.ts). */
  did?: PageChanges;
}

/** What became of asking for something to be brought into the window. */
export type RevealAnswer =
  | Revealed
  /** `y` was given: the page was scrolled to that place. */
  | Scrolled
  | { error: 'stale' | 'bad-selector' | 'none' | 'hidden' | 'nothing-given'; detail?: string };

/** What is in the window, for a screenshot. Places are in the window's own (CSS) pixels. */
export interface Look {
  view: Viewport;
  /** Where the assistant's cursor is, when it is shown. */
  cursor: { x: number; y: number } | null;
  clickables: Clickable[];
  /** How many more things can be clicked than are listed. */
  more: number;
}

/** Messages the page sends to the side panel. */
export type FromPage =
  | { type: 'picked'; candidates: Candidate[]; index: number }
  | { type: 'pickedNext'; selector: string; text: string }
  | { type: 'pickedField'; pick: FieldPick }
  | { type: 'recorded'; step: LoginStep }
  | { type: 'pickCancelled' }
  | { type: 'erased'; count: number }
  /** The page was edited, or an edit was taken back: how many edits can still be taken back. */
  | { type: 'edited'; edits: number };

// ── Publishing to a SiteJanitor server ─────────────────────────────────────

export interface ServerSettings {
  /** e.g. http://127.0.0.1:8787 */
  url: string;
  key: string;
}

export type PagingMode = 'none' | 'next' | 'scroll';

/** What the add-on sends to the server: PUT /api/apis/<name>. */
export interface PublishRequest {
  /** May contain {placeholders} for the parts that change per call. */
  url: string;
  /** Default value of every placeholder. */
  params: Record<string, string>;
  selector: string;
  fields: Field[];
  /** Name of a sign-in stored on the server, or "" for none. */
  login: string;
  adaptive: boolean;
  changeCheck: boolean;
  /** Address of a feed or sitemap that triggers a crawl when it changes, or "". */
  watch: string;
  filter: FilterOptions;
  paging: { mode: PagingMode; nextSelector: string };
  pageLimit: number;
  download: boolean;
  schedule: string;
}

/** What the server says about an API. */
export interface PublishedApi {
  name: string;
  state: 'running' | 'queued' | 'failing' | 'ok' | 'waiting';
  scheduleDescription: string;
  nextRunAt: string | null;
  lastError: string | null;
  rowCount: number | null;
  endpoints: { json: string; csv: string; rss: string };
  params: Record<string, string>;
}

/** What the server says about a stored sign-in. Never the password. */
export interface ServerLogin {
  name: string;
  url: string;
  steps: LoginStep[];
  usedBy: string[];
  lastOkAt: string | null;
  lastError: string | null;
  testing?: boolean;
}

/** Sent by the background script when the toolbar button is clicked. */
export interface Activated {
  type: 'activated';
  tabId: number | undefined;
}
