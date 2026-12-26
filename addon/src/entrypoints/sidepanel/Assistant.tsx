import { type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { clock, MAX_FILES } from '@/lib/attachments';
import { SMALLEST_USEFUL_WINDOW } from '@/lib/compaction';
import { diagnose } from '@/lib/diagnose';
import type { SelectionReport } from '@/lib/inspect';
import { listModels, LlmError, type LlmSettings, normalizeLlmAddress, whereIs } from '@/lib/llm';
import { openHelp, passAsLocal, requestOrigin } from './bridge';
import { type AssistantState, type Busy, DEFAULT_LLM_ADDRESS, explain, type Shown, type ShownFile, viewOf } from './chat';
import { Icon } from './Icon';
import { Markdown } from './Markdown';
import type { Session } from './session';

interface Props {
  s: Session;
  a: AssistantState;
}

const BUSY: Record<Exclude<Busy, null>, string> = {
  waiting: 'Waiting for the model…',
  thinking: 'The model is thinking…',
  writing: 'Writing…',
  working: 'Working on the page…',
  compacting: 'Summarising the conversation so far…',
};

/** Shorter names for the model's tools, for the conversation. */
const TOOL_NAMES: Record<string, string> = {
  look_at_selection: 'Looking at the selection',
  page_overview: 'Looking over the page',
  find_on_page: 'Looking for text on the page',
  test_selector: 'Testing a selector',
  get_html: 'Reading an element',
  select_items: 'Selecting items',
  set_fields: 'Setting fields',
  set_filter: 'Tidying',
  get_rows: 'Reading the rows',
  show_on_page: 'Showing a row on the page',
  erase_from_page: 'Erasing from the page',
  undo_erase: 'Bringing back what was erased',
};

const thousands = (tokens: number) => (tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens));

/**
 * Talk to a language model on your own computer about the page in front of
 * you. It sees what you have selected and what is wrong with it, and it can
 * look at the page and change the panel's setup for you.
 */
export function Assistant({ s, a }: Props) {
  const [editing, setEditing] = useState(false);
  if (a.settings === undefined) return <p className="quiet center">One moment…</p>;
  if (a.settings === null || editing) return <Setup a={a} onDone={() => setEditing(false)} canCancel={a.settings !== null} />;
  return <Chat s={s} a={a} settings={a.settings} onEdit={() => setEditing(true)} />;
}

// ── The conversation ───────────────────────────────────────────────────────

function Chat({ s, a, settings, onEdit }: Props & { settings: LlmSettings; onEdit: () => void }) {
  const [draft, setDraft] = useState('');
  const [dropping, setDropping] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const { shown, busy, pending, senses } = a;

  // Keep the newest line in sight while the model writes.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [shown, busy]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || a.reading || (!draft.trim() && !pending.length)) return;
    a.send(draft);
    setDraft('');
  };

  // What may be attached, as far as the model's server says.
  const takes = senses.images === false && senses.audio === false ? null : senses.images === false ? 'audio' : senses.audio === false ? 'image' : 'both';
  const attachHint =
    takes === null
      ? `${settings.model} takes neither pictures nor sound`
      : takes === 'image'
        ? 'Attach a picture (this model does not take sound). You can also paste or drop one.'
        : takes === 'audio'
          ? 'Attach a sound recording (this model does not take pictures). You can also drop one.'
          : 'Attach a picture or a sound recording. You can also paste or drop one.';

  /** A picture pasted into the box (a screenshot, usually) is attached, not typed. */
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files);
    if (!files.length) return;
    event.preventDefault();
    void a.attach(files);
  };
  const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');
  const onDragOver = (event: DragEvent) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    setDropping(true);
  };
  const onDrop = (event: DragEvent) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    setDropping(false);
    void a.attach(Array.from(event.dataTransfer.files));
  };
  const drop = { onDragOver, onDrop, onDragLeave: () => setDropping(false) };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const ready = s.connection === 'ready';
  const ideas = !ready
    ? []
    : s.source
      ? ['Is anything wrong with my selection?', 'Add a field for every detail of an item', 'Keep only the rows that …']
      : ['What can I get from this page?', 'Get me the main list on this page, with its details as fields'];

  const full = a.use ? Math.min(100, Math.round((100 * a.use.used) / Math.max(1, a.use.ceiling))) : 0;

  return (
    <>
      <div className={`scroll chat${dropping ? ' dropping' : ''}`} {...drop}>
        <Sees s={s} />

        {shown.length === 0 && (
          <div className="chat-intro">
            <p>
              <strong>Say what you want from this page.</strong> The assistant sees what you have selected, looks at the
              page and sets up the panel for you: what to grab, its fields, how to tidy it.
            </p>
            <div className="chat-ideas">
              {ideas.map((idea) => (
                <button key={idea} className="btn small" onClick={() => (idea.endsWith('…') ? setDraft(idea.slice(0, -1)) : a.send(idea))}>
                  {idea}
                </button>
              ))}
            </div>
          </div>
        )}

        {shown.map((line) => (
          <Line key={line.id} line={line} />
        ))}
        {busy && busy !== 'writing' && (
          <p className="chat-busy" role="status">
            <span className="chat-dot" /> {BUSY[busy]}
          </p>
        )}
        <div ref={end} />
      </div>

      <footer className={`chat-bar${dropping ? ' dropping' : ''}`} {...drop}>
        {(pending.length > 0 || a.reading) && (
          <div className="chat-files">
            {pending.map((file, at) => (
              <FileChip key={at} file={file} onRemove={() => a.detach(at)} />
            ))}
            {a.reading && <span className="quiet">Reading…</span>}
          </div>
        )}
        {a.attachProblem && (
          <p className="error" role="alert">
            {a.attachProblem}
          </p>
        )}
        <form onSubmit={submit}>
          <input
            ref={chooser}
            type="file"
            hidden
            multiple
            accept={takes === 'image' ? 'image/*' : takes === 'audio' ? 'audio/*' : 'image/*,audio/*'}
            onChange={(e) => {
              void a.attach(Array.from(e.target.files ?? []));
              // So that choosing the same file again is noticed.
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="icon-btn chat-attach"
            title={pending.length >= MAX_FILES ? `No more than ${MAX_FILES} files on one message` : attachHint}
            aria-label="Attach a picture or a sound recording"
            disabled={takes === null || pending.length >= MAX_FILES || a.reading}
            onClick={() => chooser.current?.click()}
          >
            <Icon name="clip" />
          </button>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            onPaste={onPaste}
            rows={2}
            placeholder={s.source ? 'Ask about your selection, or say what to change…' : 'Say what you want from this page…'}
            aria-label="Message to the assistant"
          />
          {busy ? (
            <button type="button" className="btn danger" onClick={a.stop} title="Stop the assistant">
              <Icon name="stop" filled /> Stop
            </button>
          ) : (
            <button className="btn primary" disabled={a.reading || (!draft.trim() && !pending.length)} title="Send (Enter)">
              <Icon name="send" /> Send
            </button>
          )}
        </form>
        <div className="chat-meta">
          <button className="linkish chat-model" title={`${settings.model} at ${settings.url}. Click to change.`} onClick={onEdit}>
            {settings.model}
          </button>
          <span
            className={`chat-meter${full >= 85 ? ' high' : ''}`}
            title={`The model can read about ${thousands(a.window)} tokens at once${a.windowKnown ? '' : ' (assumed: the server does not say)'}. This conversation takes ${full}% of what may be sent. When it is full, the earlier part is summarised.`}
          >
            <span style={{ width: `${full}%` }} />
          </span>
          <button className="linkish" disabled={Boolean(busy) || shown.length === 0} onClick={a.compactNow} title="Summarise the conversation so far, to make room">
            Summarise
          </button>
          <button className="linkish" disabled={shown.length === 0} onClick={a.reset} title="Forget this conversation and start again">
            New chat
          </button>
        </div>
      </footer>
    </>
  );
}

/** What the assistant is told about the panel with every message, so you can see it too. */
function Sees({ s }: { s: Session }) {
  const view = useMemo(
    () =>
      viewOf({
        ready: s.connection === 'ready',
        page: s.page,
        source: s.source,
        ladder: s.ladder,
        fields: s.fields,
        rows: s.rows,
        total: s.total,
        badSelector: s.badSelector,
        badField: s.badField,
        filter: s.filter,
        removed: new Set(),
        erased: s.erased,
      }),
    [s.connection, s.page, s.source, s.ladder, s.fields, s.rows, s.total, s.badSelector, s.badField, s.filter, s.erased],
  );
  // Some findings need a look at the page itself: items that sit inside other items.
  const [report, setReport] = useState<SelectionReport | null>(null);
  const selector = s.source?.selector;
  const ask = s.ask;
  useEffect(() => {
    let stale = false;
    setReport(null);
    if (s.connection !== 'ready' || !selector) return;
    void ask<SelectionReport>({ type: 'inspect', budget: 200 }).then(
      (found) => {
        if (!stale) setReport(found ?? null);
      },
      () => {},
    );
    return () => {
      stale = true;
    };
    // `ask` is left out on purpose: it always reaches the page as it is now.
  }, [s.connection, selector, s.rows]);
  const issues = useMemo(() => diagnose(view, report), [view, report]);
  const problems = issues.filter((issue) => issue.level === 'problem').length;
  const count = s.visible.length;

  if (s.connection !== 'ready') {
    return (
      <div className="sees off">
        <Icon name="shield" size={14} />
        <span>
          The assistant cannot see this page. Click the SiteJanitor button in the browser toolbar while the page is open.
        </span>
      </div>
    );
  }
  if (s.picking === 'similar') {
    return (
      <div className="picking">
        <p>
          <strong>Now click one item on the page.</strong> The assistant will see what you picked.
        </p>
        <button className="btn" onClick={s.stopPick}>
          Cancel
        </button>
      </div>
    );
  }
  if (!s.source) {
    return (
      <div className="sees">
        <Icon name="pointer" size={14} />
        <span>
          Nothing is selected yet. Say what you want, or{' '}
          <button className="linkish" onClick={() => s.startPick('similar')}>
            pick something on the page
          </button>{' '}
          first.
        </span>
      </div>
    );
  }
  return (
    <details className="sees">
      <summary>
        <Icon name="list" size={14} />
        <span>
          Sees <b>{count} {count === 1 ? 'row' : 'rows'}</b>
          {s.fields.length > 0 && `, ${s.fields.length} ${s.fields.length === 1 ? 'field' : 'fields'}`}
          {issues.length > 0 && (
            <span className={problems ? 'sees-bad' : 'sees-note'}>
              {' '}
              · {issues.length} {issues.length === 1 ? 'thing' : 'things'} to look at
            </span>
          )}
        </span>
      </summary>
      <code title={s.source.selector}>{s.source.selector}</code>
      {issues.length > 0 ? (
        <ul>
          {issues.map((issue, at) => (
            <li key={at} className={issue.level === 'problem' ? 'sees-bad' : undefined}>
              {issue.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">SiteJanitor found nothing wrong with this selection.</p>
      )}
      <button className="linkish" onClick={() => s.startPick('similar')}>
        <Icon name="pointer" size={13} /> Pick something else on the page
      </button>
    </details>
  );
}

/** A picture or a recording: waiting to be sent (with a ✕), or in a message that was. */
function FileChip({ file, onRemove }: { file: ShownFile; onRemove?: () => void }) {
  return (
    <span className="chat-file" title={file.name}>
      {file.kind === 'image' && file.preview ? <img src={file.preview} alt="" /> : <Icon name={file.kind === 'image' ? 'image' : 'sound'} size={15} />}
      <span className="chat-file-name">{file.name}</span>
      {file.seconds !== undefined && <span className="quiet">{clock(file.seconds)}</span>}
      {onRemove && (
        <button type="button" className="chip-x" title="Take it off" aria-label={`Take ${file.name} off`} onClick={onRemove}>
          <Icon name="x" size={12} />
        </button>
      )}
    </span>
  );
}

function Line({ line }: { line: Shown }) {
  if (line.kind === 'user') {
    return (
      <div className="msg user">
        {line.text}
        {line.files && line.files.length > 0 && (
          <div className="chat-files">
            {line.files.map((file, at) => (
              <FileChip key={at} file={file} />
            ))}
          </div>
        )}
      </div>
    );
  }
  if (line.kind === 'assistant') {
    return (
      <div className={`msg assistant${line.live ? ' live' : ''}`}>
        <Markdown text={line.text} />
      </div>
    );
  }
  if (line.kind === 'error') {
    return (
      <div className="outcome bad" role="alert">
        {line.text}
      </div>
    );
  }
  if (line.kind === 'note') {
    return line.detail ? (
      <details className="chat-note">
        <summary>{line.text}</summary>
        <div className="msg assistant">
          <Markdown text={line.detail} />
        </div>
      </details>
    ) : (
      <p className="chat-note">{line.text}</p>
    );
  }
  return (
    <details className={`chat-step ${line.state}`}>
      <summary>
        <Icon name={line.state === 'failed' ? 'x' : line.state === 'done' ? 'check' : 'clock'} size={13} />
        <span>{line.short || `${TOOL_NAMES[line.name] ?? line.name}…`}</span>
      </summary>
      <pre>
        {line.name}({line.args})
        {line.result && `\n\n${line.result}`}
      </pre>
    </details>
  );
}

// ── Connecting a model ─────────────────────────────────────────────────────

const WINDOWS: { tokens: number; label: string }[] = [
  { tokens: 0, label: 'Ask the server' },
  { tokens: 4096, label: '4k tokens' },
  { tokens: 8192, label: '8k tokens' },
  { tokens: 16384, label: '16k tokens' },
  { tokens: 32768, label: '32k tokens' },
  { tokens: 65536, label: '64k tokens' },
  { tokens: 131072, label: '128k tokens' },
];

const WHERE = {
  here: 'This address is on your own computer. What the assistant reads of a page stays on it.',
  network: 'This address is on your own network. What the assistant reads of a page is sent to that machine.',
  internet: 'This address is on the internet. Parts of the pages you use the assistant on will be sent there.',
};

function Setup({ a, onDone, canCancel }: { a: AssistantState; onDone: () => void; canCancel: boolean }) {
  const saved = a.settings ?? null;
  const [address, setAddress] = useState(saved?.url ?? DEFAULT_LLM_ADDRESS);
  const [key, setKey] = useState(saved?.key ?? '');
  const [models, setModels] = useState<string[] | null>(null);
  const [model, setModel] = useState(saved?.model ?? '');
  const [window, setWindow] = useState(saved?.window ?? 0);
  const [autoCompact, setAutoCompact] = useState(saved?.autoCompact ?? true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const url = normalizeLlmAddress(address);
  const where = whereIs(url);

  const connect = (event: FormEvent) => {
    event.preventDefault();
    // Straight from the click: the browser only asks for access in direct response to one.
    const allowed = requestOrigin(url);
    setBusy(true);
    setProblem(null);
    setModels(null);
    void (async () => {
      const granted = await allowed;
      await passAsLocal(url);
      try {
        const found = await listModels({ url, key: key.trim() });
        if (!found.length) throw new LlmError('rejected', 'The server is running but has no models yet. Download one first (with Ollama: ollama pull, then the name of a model).');
        setModels(found);
        setModel((before) => (found.includes(before) ? before : (found[0] ?? '')));
      } catch (error) {
        const denied = granted ? '' : ' The browser was not given access to that address: press Connect again and allow it.';
        setProblem(error instanceof LlmError && error.kind === 'rejected' ? error.message : explain(error) + denied);
      } finally {
        setBusy(false);
      }
    })();
  };

  const use = async () => {
    if (!model) return;
    await a.save({ url, key: key.trim(), model, window, autoCompact });
    onDone();
  };

  return (
    <div className="scroll">
      <section className="card">
        <h2>
          <Icon name="chat" /> Connect a model
        </h2>
        <p className="hint">
          The assistant is a language model that runs on your own computer, in a program such as Ollama, LM Studio or
          llama.cpp. SiteJanitor has none built in: point it at yours.
        </p>
        <form className="stack" onSubmit={connect}>
          <label className="labelled">
            <span>Address</span>
            <input
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setModels(null);
              }}
              placeholder={DEFAULT_LLM_ADDRESS}
              list="sj-llm-addresses"
              spellCheck={false}
              required
            />
            <datalist id="sj-llm-addresses">
              <option value="http://localhost:11434">Ollama</option>
              <option value="http://localhost:1234">LM Studio</option>
              <option value="http://localhost:8080">llama.cpp</option>
            </datalist>
          </label>
          <label className="labelled">
            <span>API key</span>
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="usually none" autoComplete="off" />
          </label>
          <p className={where === 'internet' ? 'outcome warn' : 'hint'}>{WHERE[where]}</p>
          {problem && <p className="error">{problem}</p>}
          {!models && (
            <div className="form-buttons">
              <button className="btn primary" disabled={busy || !address.trim()}>
                {busy ? 'Connecting…' : 'Connect'}
              </button>
              {canCancel && (
                <button type="button" className="btn" onClick={onDone}>
                  Cancel
                </button>
              )}
            </div>
          )}
        </form>

        {models && (
          <div className="stack ruled">
            <label className="labelled">
              <span>Model</span>
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                {models.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint">
              Pick one that can use tools (most recent models can). Larger models make fewer mistakes with selectors.
              To attach pictures or sound recordings, the model has to take them: a “vision” model for pictures, and
              few take sound.
            </p>
            <label className="labelled">
              <span>Context</span>
              <select value={window} onChange={(e) => setWindow(Number(e.target.value))}>
                {WINDOWS.map((option) => (
                  <option key={option.tokens} value={option.tokens}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint">
              How much the model can read at once, as it is set up in its program. Ollama and llama.cpp tell
              SiteJanitor; for others choose it here, or 8k is assumed.
              {window > 0 && window < SMALLEST_USEFUL_WINDOW && ' 4k is very little: the assistant’s instructions alone take most of it.'}
            </p>
            <label className="check">
              <input type="checkbox" checked={autoCompact} onChange={(e) => setAutoCompact(e.target.checked)} />
              Summarise the conversation when it gets too long for the model
            </label>
            <div className="form-buttons">
              <button className="btn primary" disabled={!model} onClick={() => void use()}>
                Use this model
              </button>
              {canCancel && (
                <button className="btn" onClick={onDone}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {saved && (
          <button
            className="linkish danger"
            onClick={() => {
              void a.forget();
              onDone();
            }}
          >
            Forget this model
          </button>
        )}
        <button className="linkish" onClick={() => void openHelp('assistant')}>
          <Icon name="help" size={13} /> How the assistant works, and what it sends
        </button>
      </section>
    </div>
  );
}
