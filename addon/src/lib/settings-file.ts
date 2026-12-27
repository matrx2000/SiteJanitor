import { readNotebook } from './notes';
import { readSettings as readOpenCode, SETTINGS_KEY as OPENCODE_KEY } from './opencode';
import { readPermissions } from './permissions';
import { readSearch } from './web';

/**
 * Everything SiteJanitor keeps in the browser, as one file: to carry it over
 * an update or a new installation of the add-on, or to another browser.
 *
 * A browser may throw an add-on's storage away when the add-on is removed,
 * and an add-on that is loaded from a folder is removed when it is loaded
 * anew. The file is the copy that stays.
 *
 * What is in it: the model the assistant talks to, what it may do without
 * asking, the search engine, OpenCode mode, the SiteJanitor server, saved
 * recipes, the assistant's memory, and how downloads and the panel were last
 * set. What is not: which sites the add-on may see (the browser keeps that,
 * and has to be asked again), and conversations (they are kept nowhere).
 *
 * Keys and tokens are in the file as plain text, unless it is saved without.
 */

const KIND = 'sitejanitor-settings';
/** The form of the file. A file of a later form is not read: it may mean something else. */
export const FORMAT = 1;

type Kept = Record<string, unknown>;

const isObject = (value: unknown): value is Kept => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** One thing that is kept, and how it is read back. */
interface Part {
  /** Where it is kept: the name in the browser's storage for add-ons, or in the panel's own storage (`panel`). */
  key: string;
  panel?: true;
  /** What it is, for the user. */
  title: string;
  /** What was in a file, checked. Undefined: it is not what belongs here, and is left out. */
  read(value: unknown): unknown;
  /** The same without its key or token. */
  plain?(value: Kept): Kept;
  /** What came from a file without keys, with the key that is kept here now: only where it is the key of the same address. */
  keep?(value: Kept, now: Kept | undefined): Kept;
}

/** A setting with an address and a key to it: the key is kept only for that address. */
const keyed = {
  plain: (value: Kept): Kept => ({ ...value, key: '' }),
  keep: (value: Kept, now: Kept | undefined): Kept => ({ ...value, key: now && now.url === value.url ? text(now.key) : '' }),
};

/** The names are those the panel keeps these under (sidepanel/chat.ts, permissions.ts, search.ts, server.ts, recipes.ts, Download.tsx, Dock.tsx, Research.tsx). */
const PARTS: Part[] = [
  {
    key: 'llm',
    title: 'The model the assistant talks to',
    read: (value) => (isObject(value) && text(value.url) && text(value.model) ? value : undefined),
    ...keyed,
  },
  { key: 'assistantPermissions', title: 'What the assistant may do without asking', read: (value) => (isObject(value) ? readPermissions(value) : undefined) },
  { key: 'assistantSearch', title: 'The search engine', read: (value) => (isObject(value) ? readSearch(value) : undefined) },
  {
    key: OPENCODE_KEY,
    title: 'OpenCode mode',
    read: (value) => (isObject(value) ? readOpenCode(value) : undefined),
    plain: (value) => ({ ...value, token: '' }),
    keep: (value, now) => ({ ...value, token: text(now?.token) }),
  },
  {
    key: 'server',
    title: 'The SiteJanitor server',
    read: (value) => (isObject(value) && text(value.url) ? { url: text(value.url), key: text(value.key) } : undefined),
    ...keyed,
  },
  { key: 'recipes', title: 'Saved recipes', read: (value) => (Array.isArray(value) ? value.filter((one) => isObject(one) && text(one.id)) : undefined) },
  { key: 'assistantNotes', title: "The assistant's memory", read: (value) => (isObject(value) ? readNotebook(value) : undefined) },
  { key: 'downloadPrefs', title: 'How files are downloaded', read: (value) => (isObject(value) ? value : undefined) },
  { key: 'sitejanitor.assistantDock', panel: true, title: 'How the panel is laid out', read: (value) => text(value) || undefined },
  { key: 'sitejanitor.researchDepth', panel: true, title: 'How deep a research goes', read: (value) => text(value) || undefined },
];

/** The names to ask the browser's storage for, and the panel's own. */
export const BROWSER_KEYS = PARTS.filter((part) => !part.panel).map((part) => part.key);
export const PANEL_KEYS = PARTS.filter((part) => part.panel).map((part) => part.key);

export interface SettingsToSave {
  /** What the browser's storage holds under BROWSER_KEYS. */
  browser: Kept;
  /** What the panel's own storage holds under PANEL_KEYS. */
  panel: Record<string, string | null | undefined>;
}

/** Whether there is a key or a token among what is kept. */
export function holdsSecrets(browser: Kept): boolean {
  return PARTS.some((part) => {
    const value = browser[part.key];
    return part.plain !== undefined && isObject(value) && (text(value.key) !== '' || text(value.token) !== '');
  });
}

/** What is kept, as a file that `readSettingsFile` takes back. `secrets` false: without keys and tokens. */
export function settingsFile(kept: SettingsToSave, options: { secrets: boolean; addon: string; when?: Date }): string {
  const settings: Kept = {};
  const panel: Record<string, string> = {};
  for (const part of PARTS) {
    if (part.panel) {
      const value = part.read(kept.panel[part.key]);
      if (typeof value === 'string') panel[part.key] = value;
      continue;
    }
    const value = part.read(kept.browser[part.key]);
    if (value === undefined) continue;
    settings[part.key] = !options.secrets && part.plain && isObject(value) ? part.plain(value) : value;
  }
  const file = { kind: KIND, format: FORMAT, addon: options.addon, saved: (options.when ?? new Date()).toISOString(), secrets: options.secrets, settings, panel };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** A settings file that was read. */
export interface SettingsRead {
  settings: Kept;
  panel: Record<string, string>;
  /** What is in it, by name, for the user. */
  titles: string[];
  /** It was saved with its keys and tokens. */
  secrets: boolean;
  /** When it was saved (as in the file), and by which version of the add-on. */
  saved: string;
  addon: string;
}

export type SettingsProblem =
  /** Not a file of this kind at all. */
  | 'not-ours'
  /** Saved by a later version of SiteJanitor, in a form this one does not know. */
  | 'newer'
  /** A settings file with nothing in it that can be used. */
  | 'empty';

/** Read a file. Only what is known is taken from it, and each part is checked as it is when the panel reads its storage. */
export function readSettingsFile(content: string): SettingsRead | { error: SettingsProblem } {
  let given: unknown;
  try {
    given = JSON.parse(content);
  } catch {
    return { error: 'not-ours' };
  }
  if (!isObject(given) || given.kind !== KIND || !isObject(given.settings)) return { error: 'not-ours' };
  if (typeof given.format !== 'number' || given.format > FORMAT) return { error: 'newer' };
  const from = given.settings;
  const fromPanel = isObject(given.panel) ? given.panel : {};
  const read: SettingsRead = { settings: {}, panel: {}, titles: [], secrets: given.secrets === true, saved: text(given.saved), addon: text(given.addon) };
  for (const part of PARTS) {
    const value = part.read(part.panel ? fromPanel[part.key] : from[part.key]);
    if (value === undefined) continue;
    if (part.panel) read.panel[part.key] = value as string;
    else read.settings[part.key] = value;
    read.titles.push(part.title);
  }
  return read.titles.length ? read : { error: 'empty' };
}

/**
 * What to put into the browser's storage for a file that was read. `now`:
 * what the storage holds. A file that was saved without keys does not wipe
 * the keys that are there: each stays with the address it belongs to.
 */
export function settingsToStore(read: SettingsRead, now: Kept): Kept {
  if (read.secrets) return { ...read.settings };
  const store: Kept = {};
  for (const part of PARTS) {
    const value = read.settings[part.key];
    if (value === undefined) continue;
    const before = now[part.key];
    store[part.key] = part.keep && isObject(value) ? part.keep(value, isObject(before) ? before : undefined) : value;
  }
  return store;
}

/** The name of the file: sitejanitor-settings-20261227-153000.json. */
export function settingsFileName(when: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `sitejanitor-settings-${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}.json`;
}
