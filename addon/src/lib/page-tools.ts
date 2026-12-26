import type { ToolSpec } from './llm';
import { EDIT_ACTIONS, type EditAction, type EditProblem, MAX_EDIT_TARGETS, type PageEdit, type ScriptCode, type Scripts } from './page-edit';
import type { RunResult } from './page-script';
import type { Outcome } from './tools';

/**
 * The assistant's tools for changing the page itself: its HTML and its
 * JavaScript, live, for this visit (reloading the page brings the original
 * back).
 *
 * - HTML is edited by SiteJanitor on the assistant's word, and every edit can
 *   be taken back. Code is left out of HTML that is put into the page.
 * - Code has one way in, run_script, and the user is shown it and asked
 *   first: it runs with everything the page itself may do, in the user's
 *   signed-in session.
 * - stop_scripts stops the page's own JavaScript.
 */

/** What became of an edit, as the page reports it. */
export type EditReport = { changed: number; stripped: number; what: string } | { error: EditProblem; detail?: string };

/** What stopping the page's JavaScript did. */
export interface Stopped {
  /** It was stopped before. */
  already: boolean;
  /** Pieces of code taken out of attributes (onclick="…"). */
  handlers: number;
  /** Links that ran code (href="javascript:…"), now without it. */
  codeLinks: number;
}

/** What these tools need from the panel. A page answer of null means the page cannot be reached. */
export interface PageHands {
  scripts(limit: number): Promise<Scripts | null>;
  scriptCode(number: number, from: number, budget: number): Promise<ScriptCode | null>;
  editPage(edit: PageEdit): Promise<EditReport | null>;
  /** How many edits can be taken back. */
  edits(): number;
  /** Take back the last edit, or all of them. */
  undoEdit(all: boolean): Promise<void>;
  stopScripts(): Promise<Stopped | null>;
  /** Run code in the page, once the user has allowed it. 'denied' when they did not. */
  runScript(code: string, why: string, limit: number): Promise<RunResult | 'denied' | null>;
}

export const PAGE_TOOLS: ToolSpec[] = [
  {
    name: 'edit_page',
    description:
      'Change the HTML of every element the selector matches, for this visit to the page. set_html replaces what is inside the element, set_text does so with plain text, replace puts HTML in its place, insert_before and insert_after add HTML next to it, set_attribute and remove_attribute change one attribute (style and class too). <style> is allowed. Code in the HTML (scripts, onclick, javascript: addresses) is left out: use run_script for code. Look at the element with get_html first.',
    parameters: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'A CSS selector.' },
        action: { type: 'string', enum: [...EDIT_ACTIONS] },
        value: { type: 'string', description: 'The HTML, the text, or the attribute value.' },
        attribute: { type: 'string', description: 'For set_attribute and remove_attribute: its name.' },
      },
      required: ['selector', 'action'],
    },
  },
  {
    name: 'undo_edit',
    description: 'Take back the last edit_page, or all of them.',
    parameters: { type: 'object', properties: { all: { type: 'boolean', description: 'Take back every edit. Default false.' } } },
  },
  {
    name: 'page_scripts',
    description:
      "The page's JavaScript: its scripts in order (a file's address, or how code written into the page starts), how many elements carry code in an attribute such as onclick, and whether it has been stopped. With number: the code of that script.",
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'integer', description: 'The script to read, counted from 1.' },
        from: { type: 'integer', description: 'Start at this character. Default 0.' },
      },
    },
  },
  {
    name: 'run_script',
    description:
      'Run JavaScript inside the page, as the page itself: read and change its variables and functions, do what edit_page cannot. The user is shown the code and has to allow it. It may use await; what it returns, and what it writes with console.log, comes back to you. It cannot be taken back, except by reloading the page.',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'The JavaScript. End with a return, or make it one expression, to get a value back.' },
        why: { type: 'string', description: 'One sentence for the user: what this code does.' },
      },
      required: ['code', 'why'],
    },
  },
  {
    name: 'stop_scripts',
    description:
      "Stop the page's own JavaScript: its timers, its reactions to clicks, keys, scrolling and copying, and the code in its HTML. For pop-ups that come back, blocked right-click or copying, pages that refresh by themselves. Buttons and menus made with JavaScript stop working too. It cannot be taken back, except by reloading the page: only when the user asks for the JavaScript to be stopped or removed.",
    parameters: { type: 'object', properties: {} },
  },
];

type Args = Record<string, unknown>;

const text = (args: Args, name: string) => (typeof args[name] === 'string' ? (args[name] as string) : '');
function whole(args: Args, name: string, fallback: number, min: number, max: number): number {
  const value = typeof args[name] === 'string' ? Number(args[name]) : args[name];
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}
const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const ok = (short: string, body: string): Outcome => ({ text: body, short, failed: false });
const fail = (body: string, short = body): Outcome => ({ text: body, short, failed: true });

const NO_PAGE = fail(
  'The page cannot be reached. The user has to click the SiteJanitor toolbar button on this page first (browser pages cannot be opened at all).',
  'The page cannot be reached',
);

const DONE: Record<EditAction, string> = {
  set_html: 'Replaced the content of',
  set_text: 'Set the text of',
  replace: 'Replaced',
  insert_before: 'Added HTML before',
  insert_after: 'Added HTML after',
  set_attribute: 'Set an attribute of',
  remove_attribute: 'Removed an attribute of',
};

function editProblem(edit: PageEdit, problem: EditProblem, detail = ''): Outcome {
  switch (problem) {
    case 'bad-selector':
      return fail(`\`${edit.selector}\` is not a valid CSS selector. Nothing was changed.`, 'Not a valid selector');
    case 'none':
      return fail(`\`${edit.selector}\` matches nothing on this page. Nothing was changed.`, 'Nothing matches');
    case 'too-many':
      return fail(`\`${edit.selector}\` matches ${detail} elements. One edit changes ${MAX_EDIT_TARGETS} at most: use a more exact selector.`, 'Too many matches');
    case 'root':
      return fail('The page as a whole (html, head, body) cannot be replaced, and nothing can be put next to it. Change what is inside it: set_html, or a selector for an element in it.', 'Cannot replace the whole page');
    case 'bad-attribute':
      return fail(`${detail} Nothing was changed.`, 'Not a valid attribute');
    case 'refused':
      return fail(`${detail} edit_page does not put code into the page: use run_script for that, which asks the user first. Nothing was changed.`, 'Code is not put in with edit_page');
  }
}

/**
 * Run one of the tools above. Null when `name` is not one of them.
 * `budget`: the most characters of page material to give back.
 */
export async function runPageTool(panel: PageHands, name: string, args: Args, budget = 4000): Promise<Outcome | null> {
  switch (name) {
    case 'edit_page': {
      const selector = text(args, 'selector').trim();
      const action = text(args, 'action').trim() as EditAction;
      if (!selector) return fail('Give a selector.');
      if (!EDIT_ACTIONS.includes(action)) return fail(`action must be one of ${EDIT_ACTIONS.join(', ')}.`, 'Not a valid action');
      if (action !== 'remove_attribute' && typeof args.value !== 'string') return fail(`Give the ${action === 'set_text' ? 'text' : action === 'set_attribute' ? 'value of the attribute' : 'HTML'} as value.`, 'No value given');
      const edit: PageEdit = { selector, action, value: text(args, 'value'), attribute: text(args, 'attribute') };
      const done = await panel.editPage(edit);
      if (!done) return NO_PAGE;
      if ('error' in done) return editProblem(edit, done.error, done.detail);
      const where = `${plural(done.changed, 'element')} (${done.what})`;
      const left = done.stripped
        ? ` ${plural(done.stripped, 'piece')} of code in the HTML ${done.stripped === 1 ? 'was' : 'were'} left out: edit_page does not put code into the page. Use run_script for code.`
        : '';
      return ok(`${DONE[action]} ${plural(done.changed, 'element')} on the page`, `${DONE[action]} ${where}.${left} undo_edit takes it back. Check the result with get_html.`);
    }

    case 'undo_edit': {
      if (!panel.edits()) return fail('There is no edit to take back.', 'Nothing to take back');
      const all = args.all === true;
      await panel.undoEdit(all);
      return ok(all ? 'Took back every edit' : 'Took back the last edit', `Done. ${plural(panel.edits(), 'edit')} can still be taken back.`);
    }

    case 'page_scripts': {
      if (args.number !== undefined && args.number !== null) {
        const number = whole(args, 'number', 1, 1, 100000);
        const room = Math.max(600, Math.min(4000, budget - 300));
        const found = await panel.scriptCode(number, whole(args, 'from', 0, 0, 100_000_000), room);
        if (!found) return NO_PAGE;
        if ('error' in found) return fail(`There is no script number ${number} on this page.`, 'No such script');
        if ('file' in found) {
          return ok(
            `Script ${number} is a file`,
            `Script ${number} is loaded from ${found.file}: its code is not in the page. To read it, fetch it with run_script, e.g. \`return (await (await fetch(${JSON.stringify(found.file)})).text()).slice(0, 3000)\`.`,
          );
        }
        const end = found.from + found.code.length;
        return ok(
          `Read script ${number}`,
          `Script ${number}, characters ${found.from} to ${end} of ${found.size}${found.more ? ` (more follows: read on with from ${end})` : ''}:\n${found.code}`,
        );
      }
      const found = await panel.scripts(30);
      if (!found) return NO_PAGE;
      const lines = [
        found.stopped ? "The page's JavaScript has been stopped." : "The page's JavaScript is running.",
        `${plural(found.total, 'script')}${found.total > found.scripts.length ? ` (the first ${found.scripts.length} are listed)` : ''}, ${plural(found.handlers, 'element')} with code in an attribute (onclick and the like), ${plural(found.codeLinks, 'link that runs code', 'links that run code')}.`,
      ];
      for (const script of found.scripts) {
        if (script.kind === 'file') lines.push(`${script.number}. file ${script.src}${script.type ? ` (${script.type})` : ''}`);
        else lines.push(`${script.number}. ${script.kind === 'data' ? `data (${script.type}), not code` : 'written into the page'}, ${script.size} characters: ${JSON.stringify(script.start)}`);
      }
      if (found.total) {
        lines.push(
          'A script that has run stays in effect when its element is erased or edited: to change what it does, change what it set up with run_script, or stop everything with stop_scripts.',
        );
      }
      return ok(`Looked at the page's scripts: ${found.total}`, clip(lines.join('\n'), budget));
    }

    case 'run_script': {
      const code = text(args, 'code');
      if (!code.trim()) return fail('Give the code to run.');
      const done = await panel.runScript(code, text(args, 'why').trim(), Math.max(400, Math.min(3000, budget - 400)));
      if (!done) return NO_PAGE;
      if (done === 'denied') {
        return fail('The user did not allow this code to run. Nothing was run. Do not send it again: ask the user what they want instead.', 'Not allowed by you');
      }
      const logs = done.logs.length ? `\nIt wrote to the console:\n${done.logs.map((line) => `- ${line}`).join('\n')}` : '';
      if (done.blocked) {
        return fail(
          'This page does not let added code run: its security policy (Content-Security-Policy) forbids it. Nothing was run. edit_page, erase_from_page and stop_scripts work on such a page: use them if they can do it, or tell the user that code cannot be run on this page.',
          'This page does not let code run',
        );
      }
      if (!done.ok) return fail(`The code did not finish: ${done.error ?? 'unknown error'}.${logs}\nWhat it changed before that stays changed.`, 'The code failed');
      if (done.pending) return ok('Ran code on the page (still waiting)', `The code started, and was still waiting for something after 8 seconds. What it returns later is lost.${logs}`);
      return ok('Ran code on the page', `The code ran. It returned: ${done.value}${logs}`);
    }

    case 'stop_scripts': {
      const done = await panel.stopScripts();
      if (!done) return NO_PAGE;
      const took = `${plural(done.handlers, 'piece')} of code taken out of attributes, ${plural(done.codeLinks, 'link')} that ran code disarmed.`;
      if (done.already) return ok("The page's JavaScript was stopped already", `The page's JavaScript was stopped before. Checked again: ${took}`);
      return ok(
        "Stopped the page's JavaScript",
        `Stopped: the page's timers are cancelled, clicks, keys, scrolling and copying no longer reach its code, and it can no longer send requests. ${took} Not reached: code that was already waiting for an answer from the network, and code that watches the page for changes. Reloading the page brings its JavaScript back.`,
      );
    }

    default:
      return null;
  }
}
