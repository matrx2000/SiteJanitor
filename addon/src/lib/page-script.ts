/**
 * Code that runs inside the page itself, beside the page's own scripts: the
 * only place from which the page's JavaScript can be reached.
 *
 * The side panel hands each of these functions to the browser, which carries
 * it into the page as text. So each one has to stand alone: nothing from
 * outside its own body, no imports, and plain promises instead of `await`
 * (a build may put helpers around `await` that would not come along).
 */

/** What became of a piece of code that was run in the page. */
export interface RunResult {
  ok: boolean;
  /** What the code gave back, as text. */
  value: string;
  /** What it wrote to the console while it ran. */
  logs: string[];
  /** What it threw, or why it could not be read as JavaScript. */
  error?: string;
  /** The page does not let added code run (its Content-Security-Policy). */
  blocked?: boolean;
  /** It started, and was still waiting for something when the time was up. */
  pending?: boolean;
}

/**
 * Run `code` in the page and give back what it returns. The code may use
 * `await` and `return`; a single expression gives its value without `return`.
 * `limit`: the most characters of the result. `patience`: how many
 * milliseconds to wait for code that waits for something.
 */
export function runInPage(code: string, limit: number, patience: number): Promise<RunResult> {
  type Holder = Record<string | symbol, unknown>;
  const page = window as unknown as Holder;
  const logs: string[] = [];
  const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

  /** A value as text a model can read. */
  const show = (value: unknown, max: number): string => {
    try {
      if (value === undefined) return 'undefined';
      if (value === null) return 'null';
      if (typeof value === 'string') return short(value, max);
      if (typeof value === 'function') return `[function ${(value as { name?: string }).name || 'without a name'}]`;
      if (typeof value !== 'object') return short(String(value), max);
      if (value instanceof Error) return short(`${value.name}: ${value.message}`, max);
      const node = value as { nodeType?: number; outerHTML?: string; nodeName?: string; textContent?: string | null };
      if (typeof node.nodeType === 'number' && typeof node.nodeName === 'string') {
        return short(node.outerHTML ?? `${node.nodeName} ${node.textContent ?? ''}`, max);
      }
      const seen = new WeakSet<object>();
      const json = JSON.stringify(value, (_key, inner: unknown) => {
        if (typeof inner === 'function') return '[function]';
        if (typeof inner === 'bigint') return String(inner);
        if (inner && typeof inner === 'object') {
          const el = inner as { nodeType?: number; outerHTML?: string; nodeName?: string };
          if (typeof el.nodeType === 'number' && typeof el.nodeName === 'string') return short(el.outerHTML ?? el.nodeName, 200);
          if (seen.has(inner)) return '[the same object again]';
          seen.add(inner);
          // Lists of elements, and the like: as a plain list.
          const list = inner as { length?: unknown; item?: unknown };
          if (!Array.isArray(inner) && typeof list.length === 'number' && typeof list.item === 'function') return Array.from(inner as ArrayLike<unknown>);
        }
        return inner;
      });
      return short(json ?? String(value), max);
    } catch {
      try {
        return short(String(value), max);
      } catch {
        return '[a value that cannot be shown]';
      }
    }
  };

  // What the code writes to the console is part of its answer.
  const original: Record<string, unknown> = {};
  const box = console as unknown as Record<string, (...args: unknown[]) => void>;
  const NAMES = ['log', 'info', 'warn', 'error', 'debug'];
  for (const name of NAMES) {
    const before = box[name];
    if (typeof before !== 'function') continue;
    original[name] = before;
    box[name] = (...args: unknown[]) => {
      if (logs.length < 20) logs.push(short(args.map((arg) => show(arg, 300)).join(' '), 400));
      before.apply(console, args);
    };
  }
  const restore = () => {
    for (const name of Object.keys(original)) box[name] = original[name] as (...args: unknown[]) => void;
  };

  const expression = code.trim().replace(/;+\s*$/, '');
  const asExpression = `(async () => (\n${expression}\n))()`;
  const asStatements = `(async () => {\n${code}\n})()`;

  type Started = { state: 'ran'; promise: unknown } | { state: 'syntax'; message: string } | { state: 'blocked' };

  /** The usual way: build a function from the text. A page may forbid that. */
  const viaFunction = (body: string): Started => {
    let made: () => unknown;
    try {
      made = new Function(`return ${body}`) as () => unknown;
    } catch (error) {
      if (error instanceof SyntaxError) return { state: 'syntax', message: error.message };
      return { state: 'blocked' };
    }
    try {
      return { state: 'ran', promise: made() };
    } catch (error) {
      return { state: 'ran', promise: Promise.reject(error) };
    }
  };

  /** The other way: a <script> element, signed with the page's own nonce when it uses one. */
  const viaElement = (body: string): Started => {
    const key = `__sj${Math.random().toString(36).slice(2)}`;
    let problem = '';
    const onError = (event: ErrorEvent) => {
      problem = event.message || 'It could not be read as JavaScript.';
    };
    window.addEventListener('error', onError, true);
    const el = document.createElement('script');
    try {
      const signed = document.querySelector('script[nonce]') as HTMLScriptElement | null;
      const nonce = signed?.nonce || signed?.getAttribute('nonce') || '';
      if (nonce) el.nonce = nonce;
      let source: unknown = `window[${JSON.stringify(key)}] = ${body};`;
      const trusted = page.trustedTypes as { createPolicy?(name: string, rules: { createScript(text: string): string }): { createScript(text: string): unknown } } | undefined;
      if (trusted?.createPolicy) {
        try {
          source = trusted.createPolicy(`sitejanitor-${key}`, { createScript: (text) => text }).createScript(source as string);
        } catch {
          // The page names the policies it allows: try without one.
        }
      }
      el.text = source as string;
      (document.head ?? document.documentElement).appendChild(el);
    } catch {
      // Refused outright.
    } finally {
      el.remove();
      window.removeEventListener('error', onError, true);
    }
    if (key in page) {
      const promise = page[key];
      delete page[key];
      return { state: 'ran', promise };
    }
    return problem ? { state: 'syntax', message: problem } : { state: 'blocked' };
  };

  const start = (via: (body: string) => Started): Started => {
    const first = via(asExpression);
    // Not one expression: then it is statements, with their own `return`.
    return first.state === 'syntax' ? via(asStatements) : first;
  };

  let started = start(viaFunction);
  if (started.state === 'blocked') started = start(viaElement);

  if (started.state !== 'ran') {
    restore();
    return Promise.resolve(
      started.state === 'blocked' ? { ok: false, value: '', logs, blocked: true } : { ok: false, value: '', logs, error: `SyntaxError: ${started.message}` },
    );
  }

  const promise = started.promise;
  return new Promise<RunResult>((resolve) => {
    let over = false;
    // Once the page's JavaScript is stopped (freezePage), its timers do nothing: the real ones are kept aside.
    const kept = page[Symbol.for('sitejanitor.kept')] as { setTimeout?: typeof setTimeout; clearTimeout?: typeof clearTimeout } | undefined;
    const later = kept?.setTimeout ?? setTimeout;
    const never = kept?.clearTimeout ?? clearTimeout;
    const finish = (result: RunResult) => {
      if (over) return;
      over = true;
      never(timer);
      restore();
      resolve(result);
    };
    const timer = later(() => finish({ ok: true, value: '', logs, pending: true }), patience);
    Promise.resolve(promise).then(
      (value) => finish({ ok: true, value: show(value, limit), logs }),
      (error: unknown) => finish({ ok: false, value: '', logs, error: show(error, 600) }),
    );
  });
}

/** What stopping the page's JavaScript did. */
export interface Frozen {
  /** It was stopped before: nothing was done again. */
  already: boolean;
}

/**
 * Stop the page's own JavaScript, as far as that can be done to a page that
 * is already running: what is waiting to run is cancelled, and what the
 * page's code would use to carry on is taken away from it.
 *
 * Not reached: code that is waiting for an answer from the network that was
 * asked for before, and code that watches the page for changes. Only loading
 * the page again without scripts stops those.
 */
export function freezePage(): Frozen {
  type Holder = Record<string | symbol, unknown>;
  const page = window as unknown as Holder;
  const mark = Symbol.for('sitejanitor.kept');
  if (page[mark]) return { already: true };
  // For SiteJanitor's own use afterwards (runInPage).
  page[mark] = { setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window) };

  // Timers are numbered in one run, so the newest number bounds them all. On a
  // page that has been open for days the run is long: then the oldest (set up
  // when the page loaded) and the newest are cancelled.
  const SPAN = 500_000;
  const newest = Number(window.setTimeout(() => {}, 0)) || 0;
  const cancel = (from: number, to: number) => {
    for (let id = from; id <= to; id++) {
      window.clearTimeout(id);
      window.clearInterval(id);
    }
  };
  if (newest <= SPAN * 2) {
    cancel(0, newest);
  } else {
    cancel(0, SPAN);
    cancel(newest - SPAN, newest);
  }
  if (typeof window.requestAnimationFrame === 'function') {
    const frame = window.requestAnimationFrame(() => {});
    for (let id = Math.max(0, frame - 2000); id <= frame; id++) window.cancelAnimationFrame(id);
  }
  const idle = page.requestIdleCallback as ((run: () => void) => number) | undefined;
  const cancelIdle = page.cancelIdleCallback as ((id: number) => void) | undefined;
  if (typeof idle === 'function' && typeof cancelIdle === 'function') {
    const last = idle.call(window, () => {});
    for (let id = Math.max(0, last - 2000); id <= last; id++) cancelIdle.call(window, id);
  }

  // Nothing new gets scheduled, and nothing new is sent.
  const put = (owner: object | undefined | null, name: string, value: unknown) => {
    if (!owner) return;
    try {
      (owner as Holder)[name] = value;
    } catch {
      // Protected by the page or the browser: leave it.
    }
  };
  const nothing = () => 0;
  for (const name of ['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'setImmediate']) {
    if (typeof page[name] === 'function') put(page, name, nothing);
  }
  const stopped = () => Promise.reject(new TypeError('JavaScript was stopped on this page.'));
  if (typeof page.fetch === 'function') put(page, 'fetch', stopped);
  put((page.XMLHttpRequest as { prototype?: object } | undefined)?.prototype, 'send', () => {});
  put((page.WebSocket as { prototype?: object } | undefined)?.prototype, 'send', () => {});
  if (typeof navigator.sendBeacon === 'function') put(navigator, 'sendBeacon', () => false);

  // What the page's code attached as "onclick", "onscroll", "onbeforeunload"… properties.
  for (const owner of [window, document, document.documentElement, document.body]) {
    if (!owner) continue;
    for (const name in owner) {
      if (!name.startsWith('on')) continue;
      try {
        if (typeof (owner as unknown as Holder)[name] === 'function') (owner as unknown as Holder)[name] = null;
      } catch {
        // Not ours to clear.
      }
    }
  }
  return { already: false };
}
