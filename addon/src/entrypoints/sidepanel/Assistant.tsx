import { type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_STEPS } from '@/lib/agent';
import { clock, MAX_FILES } from '@/lib/attachments';
import { SMALLEST_USEFUL_WINDOW } from '@/lib/compaction';
import { diagnose } from '@/lib/diagnose';
import type { SelectionReport } from '@/lib/inspect';
import { listModels, LlmError, type LlmSettings, normalizeLlmAddress, whereIs } from '@/lib/llm';
import { exportFileName } from '@/lib/export';
import { MAX_NOTE_CHARS, MAX_NOTES, type Note, notesAsBackup, notesAsMarkdown, siteOf } from '@/lib/notes';
import { openHelp, passAsLocal, requestOrigin, saveFile } from './bridge';
import { type AssistantState, type Busy, DEFAULT_LLM_ADDRESS, explain, type MemoryLine, type Shown, type ShownFile, type ThoughtLine, viewOf } from './chat';
import { Question } from './consent';
import { Icon } from './Icon';
import { Markdown } from './Markdown';
import { ReportActions, ResearchCard } from './Research';
import type { Session } from './session';

interface Props {
  s: Session;
  a: AssistantState;
}

/** What a research needs of the browser: whether SiteJanitor may see every site, and a way to ask for it. */
interface Access {
  allSites: boolean;
  allowAllSites(): Promise<boolean>;
}

const BUSY: Record<Exclude<Busy, null>, string> = {
  waiting: 'Waiting for the model…',
  thinking: 'The model is thinking…',
  writing: 'Writing…',
  working: 'Working on the page…',
  compacting: 'Summarising the conversation so far…',
  reflecting: 'That took a few tries. Looking at what went wrong…',
  researching: 'Researching…',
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
  edit_page: 'Editing the page',
  undo_edit: 'Taking back an edit',
  page_scripts: "Looking at the page's scripts",
  run_script: 'Running code on the page',
  stop_scripts: "Stopping the page's JavaScript",
  take_screenshot: 'Taking a screenshot of the page',
  point_at: 'Pointing at something on the page',
  click: 'Clicking on the page',
  type_text: 'Typing on the page',
  press_key: 'Pressing a key',
  scroll_page: 'Scrolling the page',
  go_back: 'Going back a page',
  search_web: 'Searching the internet',
  open_tab: 'Opening a new tab',
  remember: 'Remembering',
  forget: 'Forgetting a note',
};

const thousands = (tokens: number) => (tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens));

/** How long something took, in words: "8 s", "1 min 20 s". */
const lasted = (seconds: number) => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`);

/**
 * Talk to a language model on your own computer about the page in front of
 * you. It sees what you have selected and what is wrong with it, and it can
 * look at the page and change the panel's setup for you.
 */
export function Assistant({ s, a, allSites, allowAllSites }: Props & Access) {
  const [editing, setEditing] = useState(false);
  const [remembering, setRemembering] = useState(false);
  if (a.settings === undefined) return <p className="quiet center">One moment…</p>;
  if (a.settings === null || editing) return <Setup a={a} onDone={() => setEditing(false)} canCancel={a.settings !== null} />;
  if (remembering) return <Memory s={s} a={a} onDone={() => setRemembering(false)} />;
  return (
    <Chat s={s} a={a} settings={a.settings} allSites={allSites} allowAllSites={allowAllSites} onEdit={() => setEditing(true)} onMemory={() => setRemembering(true)} />
  );
}

// ── The conversation ───────────────────────────────────────────────────────

function Chat({ s, a, settings, allSites, allowAllSites, onEdit, onMemory }: Props & Access & { settings: LlmSettings; onEdit: () => void; onMemory: () => void }) {
  const [draft, setDraft] = useState('');
  /** The card a research is started from is open. */
  const [researching, setResearching] = useState(false);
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

        {s.away && (
          <p className="chat-away" role="status">
            The assistant is working in the tab “{s.page?.title || s.page?.host || 'it began in'}”, not in the one in front. You can use other tabs meanwhile.{' '}
            <button type="button" className="linkish" onClick={s.showTab}>
              Show its tab
            </button>
          </p>
        )}

        {shown.length === 0 && (
          <div className="chat-intro">
            <p>
              <strong>Say what you want from this page.</strong> The assistant sees what you have selected, looks at the
              page and sets up the panel for you: what to grab, its fields, how to tidy it. It has a cursor of its own on
              the page, which you can watch: to show you what it means, and, when you allow it, to click, type and scroll.
            </p>
            <p>
              For a question this page cannot answer, press <Icon name="globe" size={13} /> below: the assistant then researches it on the internet, reads
              what it finds and writes a report with its sources.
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

        {shown.map((line) =>
          line.kind === 'memory' ? (
            <MemoryCard key={line.id} line={line} a={a} />
          ) : line.kind === 'thought' ? (
            <Thought key={line.id} line={line} startOpen={settings.showThinking} onToggle={a.setShowThinking} />
          ) : (
            <Line key={line.id} line={line} />
          ),
        )}
        <Question />
        {researching && !busy && (
          <ResearchCard
            draft={draft}
            settings={settings}
            allSites={allSites}
            allowAllSites={allowAllSites}
            onClose={() => setResearching(false)}
            onStart={(question, depth) => {
              setResearching(false);
              setDraft('');
              a.research(question, depth);
            }}
          />
        )}
        {/* While the thinking is being written into the conversation, it says so itself. */}
        {busy && busy !== 'writing' && !(busy === 'thinking' && shown.some((line) => line.kind === 'thought' && line.live)) && (
          <p className="chat-busy" role="status">
            <span className="chat-dot" /> {busy === 'researching' && a.stage ? a.stage : BUSY[busy]}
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
          <button
            type="button"
            className={`icon-btn chat-attach${researching ? ' on' : ''}`}
            title="Research a question on the internet: several searches, many pages read, and a report with its sources"
            aria-label="Research on the internet"
            aria-expanded={researching}
            disabled={Boolean(busy)}
            onClick={() => setResearching(!researching)}
          >
            <Icon name="globe" />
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
          <ThinkingChoice a={a} settings={settings} />
          <span
            className={`chat-meter${full >= 85 ? ' high' : ''}`}
            title={`The model can read about ${thousands(a.window)} tokens at once${a.windowKnown ? '' : ' (assumed: the server does not say)'}. This conversation takes ${full}% of what may be sent. When it is full, the earlier part is summarised.`}
          >
            <span style={{ width: `${full}%` }} />
          </span>
        </div>
        {/* The model and how it is set on one line, what to do with the conversation on the next. */}
        <div className="chat-meta">
          <button
            className="linkish"
            onClick={onMemory}
            title="What the assistant remembers from one conversation to the next, with any model. Say “remember that …”, or look here."
          >
            Memory{a.notes.length > 0 && ` (${a.notes.length})`}
          </button>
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

/**
 * How much the model thinks before it answers. The amounts are the model's
 * own when its server lists them (Ollama does), the usual ones otherwise.
 */
function ThinkingChoice({ a, settings }: { a: AssistantState; settings: LlmSettings }) {
  const { can, levels, usual } = a.thinks;
  if (can === false) {
    return (
      <span className="chat-think off" title={`${settings.model} does not think before it answers: its server says so.`}>
        No thinking
      </span>
    );
  }
  // An amount that was chosen before and is not on this model's list stays choosable, so that it is seen.
  const options = levels.some((level) => level.value === settings.thinking) || !settings.thinking ? levels : [...levels, { value: settings.thinking, label: settings.thinking }];
  const chosen = options.find((level) => level.value === settings.thinking);
  return (
    <select
      className="chat-think"
      value={settings.thinking}
      onChange={(e) => a.setThinking(e.target.value)}
      aria-label="How much the model thinks before it answers"
      title={`How much the model thinks before it answers: ${chosen ? chosen.label.toLowerCase() : `left to the model${usual ? ` (${usual.toLowerCase()})` : ''}`}. More thinking takes longer and is often better. ${
        can ? 'These are the amounts this model takes.' : 'The server does not say what this model takes, so the usual amounts are offered.'
      } It holds from your next message on.`}
    >
      <option value="">Thinking: default{usual && ` (${usual.toLowerCase()})`}</option>
      {options.map((level) => (
        <option key={level.value} value={level.value}>
          Thinking: {level.label.toLowerCase()}
        </option>
      ))}
    </select>
  );
}

/**
 * What the model reasoned before a reply or a step: a part of the
 * conversation that opens and closes. Open, it is a small window of its own
 * that follows the writing, so the conversation around it stays in sight.
 * New thinking comes open or closed as the user last left one.
 */
function Thought({ line, startOpen, onToggle }: { line: ThoughtLine; startOpen: boolean; onToggle: (open: boolean) => void }) {
  const [open, setOpen] = useState(startOpen);
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (line.live && open && text.current) text.current.scrollTop = text.current.scrollHeight;
  }, [line.text, line.live, open]);
  return (
    <details
      className={`chat-thought${line.live ? ' live' : ''}`}
      open={open}
      onToggle={(event) => {
        const now = event.currentTarget.open;
        if (now === open) return;
        setOpen(now);
        onToggle(now);
      }}
    >
      <summary title={open ? 'Hide what the model thought' : 'Show what the model thought'}>
        {line.live ? <span className="chat-dot" /> : <Icon name="bulb" size={13} />}
        <span>{line.live ? 'Thinking…' : line.seconds >= 1 ? `Thought for ${lasted(line.seconds)}` : 'Thought'}</span>
        <span className="chat-thought-toggle">{open ? 'Hide' : 'Show'}</span>
      </summary>
      <div className="chat-thought-text" ref={text}>
        {line.text}
      </div>
    </details>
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

/**
 * A note in the conversation. A lesson from failed tries is a question:
 * nothing is kept until "Remember" is pressed. A note that was kept can be
 * taken back right here.
 */
function MemoryCard({ line, a }: { line: MemoryLine; a: AssistantState }) {
  const where = line.site ? `only on ${line.site}` : 'on every page';
  if (line.state === 'asking') {
    return (
      <div className="chat-memory asking">
        <p>
          <Icon name="bookmark" size={14} /> <strong>That took a few tries. Should I remember this for next time?</strong>
        </p>
        <blockquote>{line.text}</blockquote>
        <p className="hint">It would hold {where}, with any model you connect.</p>
        {line.detail && (
          <details>
            <summary>What went wrong</summary>
            <p>{line.detail}</p>
          </details>
        )}
        <div className="form-buttons">
          <button className="btn primary small" onClick={() => void a.answerLesson(line, true)}>
            Remember
          </button>
          <button className="btn small" onClick={() => void a.answerLesson(line, false)}>
            No
          </button>
        </div>
      </div>
    );
  }
  if (line.state === 'declined') return <p className="chat-note">Not remembered.</p>;
  // Kept, unless it was removed since: here, by the assistant, or under "Memory".
  const there = a.notes.some((note) => note.id === line.note);
  return (
    <div className={`chat-memory${there ? '' : ' gone'}`}>
      <p>
        <Icon name="bookmark" size={14} filled={there} /> {there ? `Remembered, ${where}:` : 'Forgotten again:'}
      </p>
      <blockquote>{line.text}</blockquote>
      {there && line.note !== undefined && (
        <button className="linkish" onClick={() => a.forgetNote(line.note!)}>
          Forget it
        </button>
      )}
    </div>
  );
}

function Line({ line }: { line: Exclude<Shown, MemoryLine | ThoughtLine> }) {
  if (line.kind === 'user') {
    return (
      <div className="msg user">
        {line.research && (
          <span className="msg-tag">
            <Icon name="globe" size={12} /> Research · {line.research}
          </span>
        )}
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
        {line.report && !line.live && <ReportActions question={line.report} markdown={line.text} />}
      </div>
    );
  }
  if (line.kind === 'step') {
    return (
      <details className={`chat-step ${line.state}`}>
        <summary>
          <Icon name={line.state === 'failed' ? 'x' : line.state === 'done' ? 'check' : 'clock'} size={13} />
          <span>{line.text}</span>
        </summary>
        {line.detail && <pre>{line.detail}</pre>}
      </details>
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
      {line.picture && <img className="chat-shot" src={line.picture} alt="The screenshot of the page that the assistant was given" />}
    </details>
  );
}

// ── The memory ─────────────────────────────────────────────────────────────

const day = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
};

/** What the assistant remembers: every note, with a way to remove it or add one by hand. */
function Memory({ s, a, onDone }: Props & { onDone: () => void }) {
  const [draft, setDraft] = useState('');
  const [here, setHere] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** What came of saving the memory to a file, or of bringing one in. */
  const [filed, setFiled] = useState<string | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const site = siteOf(s.page?.host);

  const saveAs = async (ext: 'md' | 'json') => {
    const now = new Date();
    const text = ext === 'md' ? notesAsMarkdown(a.notes, now) : notesAsBackup(a.notes, now);
    try {
      setFiled(`Saved to Downloads/${await saveFile(exportFileName('sitejanitor-memory', ext, now), text, ext === 'md' ? 'text/markdown' : 'application/json')}`);
    } catch {
      setFiled('The file could not be saved.');
    }
  };

  const bringIn = async (file: File | undefined) => {
    if (!file) return;
    const merged = await file.text().then(a.importNotes, () => null);
    if (!merged) return setFiled(`${file.name} is not a memory backup: choose a JSON file that “Backup (JSON)” saved.`);
    setFiled(
      [
        merged.added ? `${merged.added} ${merged.added === 1 ? 'note' : 'notes'} brought in.` : 'Nothing new in this file.',
        merged.known ? `${merged.known} already here.` : '',
        merged.full ? `${merged.full} did not fit: the memory holds ${MAX_NOTES} notes.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  };

  // The notes that hold on the page that is open come first: those the assistant is told right now.
  const told = (note: Note) => !note.site || note.site === site;
  const notes = [...a.notes].sort((x, y) => Number(told(y)) - Number(told(x)) || y.id - x.id);

  const add = (event: FormEvent) => {
    event.preventDefault();
    void a.remember(draft, here ? site : '').then((why) => {
      setProblem(why);
      if (!why) setDraft('');
    });
  };

  return (
    <div className="scroll">
      <section className="card">
        <h2>
          <Icon name="bookmark" /> Memory
        </h2>
        <p className="hint">
          Notes the assistant keeps from one conversation to the next. They are kept in this browser and are part of
          the instructions of whichever model you connect. In the chat, say “remember that …” or “forget that …”.
        </p>

        {notes.length === 0 ? (
          <p className="quiet">Nothing is remembered yet.</p>
        ) : (
          <ul className="notes">
            {notes.map((note) => (
              <li key={note.id} className={told(note) ? undefined : 'elsewhere'}>
                <div>
                  <span>{note.text}</span>
                  <small>
                    {note.site ? `Only on ${note.site}` : 'Every page'}
                    {note.from === 'lesson' && ' · learned from failed tries'}
                    {day(note.added) && ` · ${day(note.added)}`}
                  </small>
                </div>
                <button className="icon-btn" title="Forget this note" aria-label={`Forget: ${note.text}`} onClick={() => a.forgetNote(note.id)}>
                  <Icon name="x" size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className="stack ruled" onSubmit={add}>
          <textarea
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setProblem(null);
            }}
            rows={2}
            maxLength={MAX_NOTE_CHARS}
            placeholder="Something to remember, e.g. “I want prices as plain numbers, without the currency.”"
            aria-label="A note to remember"
          />
          {site && (
            <label className="check">
              <input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} />
              Only on {site}
            </label>
          )}
          {problem && <p className="error">{problem}</p>}
          <div className="form-buttons">
            <button className="btn primary" disabled={!draft.trim() || a.notes.length >= MAX_NOTES}>
              Remember
            </button>
            <button type="button" className="btn" onClick={onDone}>
              Back to the chat
            </button>
          </div>
          {a.notes.length >= MAX_NOTES && <p className="hint">The memory is full: it holds {MAX_NOTES} notes. Remove one to add another.</p>}
        </form>

        <label className="check ruled">
          <input type="checkbox" checked={a.learn} onChange={(e) => a.setLearn(e.target.checked)} />
          After several failed tries, ask me whether to remember what was learned
        </label>
        <p className="hint">
          When steps fail and the work then goes right, the model is asked once more: what went wrong, and what would
          have made the first try work. You are shown the answer and decide whether it is kept.
        </p>

        <div className="stack ruled">
          <strong>A copy outside the browser</strong>
          <p className="hint">
            Save the notes as a file in your Downloads folder: as Markdown to read, or as a backup that can be brought in
            again, here or in another browser. Bringing one in adds its notes to those you have.
          </p>
          <div className="form-buttons">
            <button type="button" className="btn small" disabled={!a.notes.length} onClick={() => void saveAs('md')}>
              <Icon name="download" /> Markdown
            </button>
            <button type="button" className="btn small" disabled={!a.notes.length} onClick={() => void saveAs('json')}>
              <Icon name="download" /> Backup (JSON)
            </button>
            <button type="button" className="btn small" onClick={() => chooser.current?.click()}>
              Bring in a backup…
            </button>
            <input
              ref={chooser}
              type="file"
              hidden
              accept=".json,application/json"
              onChange={(e) => {
                void bringIn(e.target.files?.[0]);
                // So that choosing the same file again is noticed.
                e.target.value = '';
              }}
            />
          </div>
          {filed && (
            <p className="hint" role="status">
              {filed}
            </p>
          )}
        </div>

        {a.notes.length > 0 && (
          <button
            className="linkish danger"
            onClick={() => {
              if (confirm(`Forget all ${a.notes.length} notes? This cannot be undone.`)) a.forgetAllNotes();
            }}
          >
            Forget everything
          </button>
        )}
        <button className="linkish" onClick={() => void openHelp('assistant-memory')}>
          <Icon name="help" size={13} /> How the memory works
        </button>
      </section>
    </div>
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
    // An amount of thinking belongs to the model it was chosen for.
    const same = saved?.url === url && saved.model === model;
    await a.save({ url, key: key.trim(), model, window, autoCompact, thinking: same ? saved.thinking : '', showThinking: saved?.showThinking ?? true, temperature: saved?.temperature ?? null, steps: saved?.steps ?? DEFAULT_STEPS });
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
