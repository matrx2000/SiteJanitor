import type { ReactNode } from 'react';
import { PRESETS } from '@/lib/presets';
import { Icon } from '../sidepanel/Icon';
import { Logo } from '../sidepanel/Logo';

/**
 * Pictures of the panel for the guide.
 *
 * They are drawn with the panel's own classes and icons, so they follow the
 * real panel when its looks change. They are for looking at only: `inert`
 * keeps them out of the tab order and away from clicks.
 */

/** A frame around a picture of (part of) the panel. */
export function Mock({ children, caption }: { children: ReactNode; caption?: ReactNode }) {
  return (
    <figure className="h-figure">
      <div className="h-mock" inert>
        {children}
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

/** A card heading with its step number, as in the panel. */
function Title({ n, children }: { n?: number; children: ReactNode }) {
  return (
    <div className="h-mock-title">
      {n !== undefined && <span className="step">{n}</span>}
      {children}
    </div>
  );
}

/** The browser toolbar with the SiteJanitor button. */
export function MockToolbar() {
  return (
    <div className="toolbar-mock h-toolbar">
      <span className="mock-address" />
      <span className="mock-icon">
        <Icon name="puzzle" size={15} />
      </span>
      <span className="mock-icon ours">
        <Logo size={24} />
      </span>
    </div>
  );
}

/** The panel's header and tabs. */
export function MockHeader({ tab = 'extract' }: { tab?: 'extract' | 'clean' | 'logins' }) {
  return (
    <div className="h-mock-top">
      <div className="brand">
        <Logo />
        <span className="brand-name">SiteJanitor</span>
        <span className="host">shop.example</span>
        <span className="icon-btn">
          <Icon name="shield" />
        </span>
        <span className="icon-btn">
          <Icon name="help" />
        </span>
      </div>
      {/* As in a panel of ordinary width: four tabs fit with short names and without their icons. */}
      <div className="tabs">
        <button aria-selected={tab === 'extract'}>Extract</button>
        <button aria-selected={tab === 'clean'}>Clean</button>
        <button aria-selected={tab === 'logins'}>Sign-ins</button>
        <button aria-selected={false}>Settings</button>
      </div>
    </div>
  );
}

/** The two choices behind the shield icon. */
export function MockAccess({ everywhere = false }: { everywhere?: boolean }) {
  return (
    <div className="card">
      <Title>SiteJanitor may see a page…</Title>
      <button className={`choice${everywhere ? '' : ' on'}`}>
        <span className="radio" />
        <span>
          <strong>Only when I click its toolbar button</strong>
          <small>Most private. Recommended.</small>
        </span>
      </button>
      <button className={`choice${everywhere ? ' on' : ''}`}>
        <span className="radio" />
        <span>
          <strong>On every site, automatically</strong>
          <small>Handy when working through many pages. The browser will ask you to confirm.</small>
        </span>
      </button>
    </div>
  );
}

/** Step 1. `on` is "pick", "css" or the id of a "grab all" button. */
export function MockGrab({ on, picking = false, css }: { on?: string; picking?: boolean; css?: string }) {
  return (
    <div className="card">
      <Title n={1}>What do you want from this page?</Title>
      {picking ? (
        <div className="picking">
          <p>
            <strong>Now click one item on the page.</strong> SiteJanitor finds the others like it.
          </p>
          <button className="btn">Cancel</button>
        </div>
      ) : (
        <button className={`btn primary big${on === 'pick' ? ' on' : ''}`}>
          <Icon name="pointer" /> Pick something on the page
        </button>
      )}
      <div className="divider">or grab all the</div>
      <div className="tiles">
        {PRESETS.map((preset) => (
          <button key={preset.id} className={`tile${on === preset.id ? ' on' : ''}`}>
            <Icon name={preset.icon} />
            {preset.label}
          </button>
        ))}
      </div>
      {css !== undefined && (
        <div className="inline-form">
          <input defaultValue={css} aria-label="CSS selector" />
          <button className="btn">Grab</button>
        </div>
      )}
    </div>
  );
}

/** What the page shows while you pick: the outline and its label. */
export function MockPagePick({ label }: { label: string }) {
  return (
    <div className="h-page">
      <div className="h-page-item h-page-target">
        <span className="h-page-label">{label}</span>
      </div>
      <div className="h-page-item" />
      <div className="h-page-item" />
    </div>
  );
}

/** Step 2. */
export function MockTidy({
  keep = '',
  drop = '',
  regex = false,
  dedupe = true,
}: {
  keep?: string;
  drop?: string;
  regex?: boolean;
  dedupe?: boolean;
}) {
  return (
    <div className="card">
      <Title n={2}>Tidy up</Title>
      <div className="field">
        <span className="tag keep">Keep</span>
        <input defaultValue={keep} placeholder={regex ? 'regex, e.g. \\.pdf$' : 'only rows containing…'} aria-label="Keep" />
      </div>
      <div className="field">
        <span className="tag drop">Drop</span>
        <input defaultValue={drop} placeholder={regex ? 'regex, e.g. ^https?://ads\\.' : 'rows containing…'} aria-label="Drop" />
      </div>
      <div className="checks">
        <label>
          <input type="checkbox" defaultChecked={dedupe} />
          No duplicates
        </label>
        <label>
          <input type="checkbox" defaultChecked={regex} />
          Regex
        </label>
      </div>
    </div>
  );
}

export interface MockRow {
  text: string;
  url?: string;
  fields?: Record<string, string>;
}

/** Step 3: the row list, with the field chips and "Fewer / More" when asked for. */
export function MockRows({
  count,
  of,
  rows,
  stepper = false,
  fields = [],
  addField = false,
}: {
  count: number;
  of?: number;
  rows: MockRow[];
  stepper?: boolean;
  fields?: string[];
  addField?: boolean;
}) {
  return (
    <div className="card">
      <div className="results-head">
        <Title n={3}>
          {count} {count === 1 ? 'row' : 'rows'}
        </Title>
        {of !== undefined && <span className="quiet">of {of}</span>}
        <span className="icon-btn">
          <Icon name="refresh" />
        </span>
      </div>
      {stepper && (
        <div className="stepper">
          <button className="btn small">
            <Icon name="minus" size={13} /> Fewer
          </button>
          <span>Not quite right?</span>
          <button className="btn small">
            More <Icon name="plus" size={13} />
          </button>
        </div>
      )}
      {(fields.length > 0 || addField) && (
        <div className="fields h-mock-fields">
          {fields.length > 0 && (
            <div className="chips">
              {fields.map((name) => (
                <span key={name} className="chip">
                  <button className="chip-main">
                    <Icon name="tag" size={13} /> {name}
                  </button>
                  <button className="chip-x">
                    <Icon name="x" size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {addField && (
            <button className="linkish">
              <Icon name="plus" size={13} /> {fields.length ? 'Add another field' : 'Add a field, like a price or a date'}
            </button>
          )}
        </div>
      )}
      <ul className="rows">
        {rows.map((row) => (
          <li key={row.text + (row.url ?? '')}>
            <div className="row-body">
              <div className="row-text">{row.text}</div>
              {row.url && <div className="row-url">{row.url}</div>}
              {row.fields && (
                <div className="row-fields">
                  {Object.entries(row.fields).map(([name, value]) => (
                    <span key={name} className={value ? '' : 'missing'}>
                      <b>{name}</b> {value || '—'}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The form that names a field. */
export function MockField({
  name,
  take = 'Its text',
  attr,
  pattern = '',
  sample,
}: {
  name: string;
  take?: string;
  attr?: string;
  pattern?: string;
  sample?: string;
}) {
  return (
    <div className="stack field-form h-mock-field">
      <div className="labelled">
        <span>Field name</span>
        <input defaultValue={name} aria-label="Field name" />
      </div>
      <div className="labelled">
        <span>Take</span>
        <select defaultValue={take} aria-label="Take">
          <option>{take}</option>
        </select>
      </div>
      {attr !== undefined && (
        <div className="labelled">
          <span>Attribute</span>
          <input defaultValue={attr} aria-label="Attribute" />
        </div>
      )}
      <div className="labelled">
        <span>Only part</span>
        <input defaultValue={pattern} placeholder="optional regex, e.g. (\d+[.,]\d+)" aria-label="Only part" />
      </div>
      {sample !== undefined && (
        <p className="hint sample">
          In the item you clicked: <b>{sample}</b>
        </p>
      )}
      <div className="form-buttons">
        <button className="btn primary">Add field</button>
        <button className="btn">Cancel</button>
      </div>
    </div>
  );
}

/** The export bar at the bottom of the panel. */
export function MockExport({ format }: { format: 'JSON' | 'CSV' | 'List' }) {
  return (
    <div className="export h-mock-bar">
      <div className="segmented">
        {(['JSON', 'CSV', 'List'] as const).map((label) => (
          <button key={label} aria-checked={format === label}>
            {label}
          </button>
        ))}
      </div>
      <button className="btn">
        <Icon name="copy" /> Copy
      </button>
      <button className="btn primary">
        <Icon name="download" /> Save
      </button>
    </div>
  );
}

/** "Save as recipe". */
export function MockRecipe({ name, everywhere = false, host = 'shop.example' }: { name: string; everywhere?: boolean; host?: string }) {
  return (
    <div className="recipe-form">
      <input defaultValue={name} aria-label="Recipe name" />
      <label className="check">
        <input type="checkbox" defaultChecked={everywhere} />
        Offer on every site, not only {host}
      </label>
      <div className="form-buttons">
        <button className="btn primary">Save recipe</button>
        <button className="btn">Cancel</button>
      </div>
    </div>
  );
}

/** Saved recipes, offered as chips. */
export function MockRecipeChips({ names, on }: { names: string[]; on?: string }) {
  return (
    <div className="card">
      <div className="divider">or use a recipe</div>
      <div className="chips">
        {names.map((name) => (
          <span key={name} className={`chip${on === name ? ' on' : ''}`}>
            <button className="chip-main">
              <Icon name="bookmark" size={13} /> {name}
            </button>
            <button className="chip-x">
              <Icon name="x" size={12} />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}

/** The "Advanced: selectors and sample output" part. */
export function MockAdvanced({ items, fields = [] }: { items: string; fields?: [string, string][] }) {
  return (
    <div className="card">
      <div className="h-mock-summary">
        <Icon name="code" size={13} /> Advanced: selectors and sample output
      </div>
      <div className="endpoint">
        <b>Items</b>
        <code>{items}</code>
        <span className="icon-btn">
          <Icon name="copy" size={14} />
        </span>
      </div>
      {fields.map(([name, selector]) => (
        <div className="endpoint" key={name}>
          <b>{name}</b>
          <code>{selector}</code>
        </div>
      ))}
    </div>
  );
}

/** The "Clean page" tab. */
export function MockClean({
  erased = 0,
  out = ['Scripts', 'Comments', 'Embedded frames'],
  before = '412 KB',
  after = '96 KB',
  smaller = 77,
}: {
  erased?: number;
  out?: string[];
  before?: string;
  after?: string;
  smaller?: number;
}) {
  const all = ['Scripts', 'Comments', 'Embedded frames', 'Styling (CSS)', 'Images and media', 'Hidden elements'];
  return (
    <>
      <div className="card">
        <Title n={1}>Erase what you don&apos;t want</Title>
        <button className="btn danger big">
          <Icon name="eraser" /> Erase by clicking
        </button>
        <div className="erase-status">
          <span>{erased ? `${erased} erased` : 'Nothing erased yet'}</span>
          <button className="btn small">
            <Icon name="undo" size={13} /> Undo
          </button>
          <button className="btn small">Undo all</button>
        </div>
      </div>
      <div className="card">
        <Title n={2}>Save a clean copy</Title>
        <div className="checks grid">
          {all.map((label) => (
            <label key={label}>
              <input type="checkbox" defaultChecked={out.includes(label)} />
              {label}
            </label>
          ))}
        </div>
        <label className="check ruled">
          <input type="checkbox" defaultChecked />
          Turn relative links into full addresses
        </label>
        <div className="sizes">
          <span>{before}</span>
          <span className="arrow">→</span>
          <strong>{after}</strong>
          <span className="badge">{smaller}% smaller</span>
        </div>
      </div>
    </>
  );
}

/** The bar of the assistant, which stands to the right of the open tab. */
export function MockDockBar() {
  return (
    <div className="dock-bar h-mock-dockbar">
      <Icon name="chat" /> Assistant
      <span className="dock-chevron">
        <Icon name="chevron" />
      </span>
    </div>
  );
}

/** The assistant: connecting a model. */
export function MockModel({ model = 'qwen3:14b' }: { model?: string }) {
  return (
    <div className="card">
      <Title>
        <Icon name="chat" /> Connect a model
      </Title>
      <div className="stack">
        <label className="labelled">
          <span>Address</span>
          <input defaultValue="http://localhost:11434" readOnly />
        </label>
        <p className="hint">This address is on your own computer. What the assistant reads of a page stays on it.</p>
        <label className="labelled">
          <span>Model</span>
          <select defaultValue={model}>
            <option>{model}</option>
          </select>
        </label>
        <label className="labelled">
          <span>Context</span>
          <select defaultValue="ask">
            <option value="ask">Ask the server</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" defaultChecked />
          Summarise the conversation when it gets too long for the model
        </label>
        <div className="form-buttons">
          <button className="btn primary">Use this model</button>
        </div>
      </div>
    </div>
  );
}

/** The assistant in the middle of a conversation. */
export function MockAssistant({
  ask,
  steps,
  answer,
  sees = { rows: 12, fields: 3 },
  attached,
  full = 18,
  summarised = false,
}: {
  ask: string;
  steps: string[];
  answer: ReactNode;
  sees?: { rows: number; fields: number; findings?: number };
  /** The name of a picture waiting to be sent. */
  attached?: string;
  /** How full the context meter is, in percent. */
  full?: number;
  summarised?: boolean;
}) {
  return (
    <>
      <MockDockBar />
      <div className="sees">
        <Icon name="list" size={14} />
        <span>
          Sees <b>{sees.rows} rows</b>, {sees.fields} fields
          {sees.findings ? <span className="sees-note"> · {sees.findings} {sees.findings === 1 ? 'thing' : 'things'} to look at</span> : null}
        </span>
      </div>
      <div className="scroll chat h-mock-chat">
        {summarised && <p className="chat-note">The conversation was getting long for the model, so its earlier part was summarised.</p>}
        <div className="msg user">{ask}</div>
        {steps.map((step) => (
          <div key={step} className="chat-step done h-mock-step">
            <Icon name="check" size={13} />
            <span>{step}</span>
          </div>
        ))}
        <div className="msg assistant">{answer}</div>
      </div>
      <div className="chat-bar h-mock-bar">
        {attached && (
          <div className="chat-files">
            <span className="chat-file">
              <Icon name="image" size={15} />
              <span className="chat-file-name">{attached}</span>
              <span className="chip-x">
                <Icon name="x" size={12} />
              </span>
            </span>
          </div>
        )}
        <form>
          <span className="icon-btn chat-attach">
            <Icon name="clip" />
          </span>
          <textarea rows={2} readOnly placeholder="Ask about your selection, or say what to change…" />
          <button className="btn primary">
            <Icon name="send" /> Send
          </button>
        </form>
        <div className="chat-meta">
          <span className="linkish chat-model">qwen3:14b</span>
          <span className={`chat-meter${full >= 85 ? ' high' : ''}`}>
            <span style={{ width: `${full}%` }} />
          </span>
          <span className="linkish">Summarise</span>
          <span className="linkish">New chat</span>
        </div>
      </div>
    </>
  );
}

export interface PublishMock {
  name: string;
  /** What is typed under "Refresh". Empty = on demand. */
  refresh: string;
  /** How the server reads it, shown under the box. */
  reading?: string;
  paging?: 'none' | 'next' | 'scroll';
  nextText?: string;
  limit?: number;
  download?: boolean;
  parts?: { name: string; value: string; on: boolean }[];
  login?: string;
  adaptive?: boolean;
  changeCheck?: boolean;
  watch?: string;
}

/** Step 4, showing only the settings an example is about. */
export function MockPublish(p: PublishMock) {
  const paging = p.paging ?? 'none';
  const triggers = p.adaptive !== undefined || p.changeCheck !== undefined || p.watch !== undefined;
  return (
    <div className="card">
      <Title n={4}>Publish as an API</Title>
      <div className="stack">
        <div className="labelled">
          <span>Name</span>
          <input defaultValue={p.name} aria-label="Name" />
        </div>
        <p className="hint mono">…/data/{p.name}.json</p>
        <div className="labelled">
          <span>Refresh</span>
          <input defaultValue={p.refresh} placeholder="on demand only" aria-label="Refresh" />
        </div>
        {p.reading && (
          <p className="hint reading">
            <Icon name="clock" size={13} /> {p.reading}
          </p>
        )}
        {p.paging !== undefined && (
          <>
            <div className="labelled">
              <span>More pages</span>
              <div className="segmented wide">
                <button aria-checked={paging === 'none'}>This page</button>
                <button aria-checked={paging === 'next'}>&quot;Next&quot; link</button>
                <button aria-checked={paging === 'scroll'}>Scrolling</button>
              </div>
            </div>
            {paging === 'next' && (
              <div className="server-line">
                <Icon name="check" size={14} />
                <span>Next link: “{p.nextText ?? 'Next'}”</span>
              </div>
            )}
            {paging !== 'none' && (
              <label className="check">
                Stop after
                <input className="number" type="number" defaultValue={p.limit ?? 5} aria-label="Page limit" />
                {paging === 'scroll' ? 'loads' : 'pages'}
              </label>
            )}
          </>
        )}
        {p.download !== undefined && (
          <label className="check ruled">
            <input type="checkbox" defaultChecked={p.download} />
            Also download the files these rows link to
          </label>
        )}
        {p.parts && (
          <div className="ruled group">
            <span className="group-title">Parts of the address a caller may change</span>
            {p.parts.map((part) => (
              <label className="check" key={part.name}>
                <input type="checkbox" defaultChecked={part.on} />
                <span className="part">
                  <b>{part.name}</b> = {part.value}
                </span>
              </label>
            ))}
          </div>
        )}
        {p.login !== undefined && (
          <div className="labelled ruled">
            <span>Sign in first</span>
            <select defaultValue={p.login} aria-label="Sign in first">
              <option>{p.login}</option>
            </select>
          </div>
        )}
        {triggers && (
          <div className="ruled group">
            <span className="group-title">More ways to trigger a crawl</span>
            {p.adaptive !== undefined && (
              <label className="check">
                <input type="checkbox" defaultChecked={p.adaptive} />
                Slow down while nothing changes
              </label>
            )}
            {p.changeCheck !== undefined && (
              <label className="check">
                <input type="checkbox" defaultChecked={p.changeCheck} />
                Ask the site first whether the page changed
              </label>
            )}
            {p.watch !== undefined && (
              <div className="labelled">
                <span>Watch a feed</span>
                <input defaultValue={p.watch} aria-label="Watch a feed" />
              </div>
            )}
          </div>
        )}
        <div className="form-buttons">
          <button className="btn primary">
            <Icon name="send" /> Publish
          </button>
          <button className="btn">Close</button>
        </div>
      </div>
    </div>
  );
}

/** What the panel shows after a successful publish. */
export function MockPublished({ name, rows, reading }: { name: string; rows: number; reading: string }) {
  return (
    <div className="card">
      <Title n={4}>Publish as an API</Title>
      <div className="outcome good">
        <strong>Live.</strong> The server found {rows} rows. {reading}.
      </div>
      {(['json', 'csv', 'rss'] as const).map((format) => (
        <div className="endpoint" key={format}>
          <b>{format.toUpperCase()}</b>
          <code>
            http://127.0.0.1:8787/data/{name}.{format}
          </code>
          <span className="icon-btn">
            <Icon name="copy" size={14} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** A recorded sign-in, ready to save. */
export function MockRecording({ steps }: { steps: ReactNode[] }) {
  return (
    <div className="card">
      <Title>
        <Icon name="record" /> Record a sign-in
      </Title>
      <ol className="steps">
        {steps.map((step, at) => (
          <li key={at}>
            <div className="step-row">
              <span className="step-text">{step}</span>
              <span className="icon-btn">
                <Icon name="x" size={13} />
              </span>
            </div>
          </li>
        ))}
      </ol>
      <div className="labelled">
        <span>Name</span>
        <input defaultValue="supplier-portal" aria-label="Name" />
      </div>
      <div className="form-buttons">
        <button className="btn primary">
          <Icon name="send" /> Save on the server
        </button>
        <button className="btn">Discard</button>
      </div>
    </div>
  );
}

/** The "Download the files" card, set up and ready to start. */
export function MockDownload({
  folder,
  mode,
  files,
  first,
  atOnce = 3,
}: {
  folder: string;
  mode: 'All at once' | 'A few at a time' | 'One by one';
  files: number;
  first: string;
  atOnce?: number;
}) {
  return (
    <div className="card">
      <Title>
        <span className="step">
          <Icon name="download" size={12} />
        </span>
        Download the files
      </Title>
      <div className="stack">
        <label className="labelled">
          <span>Save into</span>
          <span className="prefix">Downloads/</span>
          <input defaultValue={folder} aria-label="Folder inside Downloads" />
        </label>
        <div className="segmented wide">
          {(['All at once', 'A few at a time', 'One by one'] as const).map((label) => (
            <button key={label} aria-checked={mode === label}>
              {label}
            </button>
          ))}
        </div>
        {mode === 'All at once' && <p className="hint">Every file starts right away. Good for a handful of small files.</p>}
        {mode === 'A few at a time' && (
          <p className="hint at-once">
            <input className="number" type="number" defaultValue={atOnce} aria-label="Files at a time" />
            files at a time. The next one starts when one is finished.
          </p>
        )}
        {mode === 'One by one' && (
          <p className="hint">One file after the other, in the order of the list. Kindest to the site.</p>
        )}
        <label className="labelled">
          <span>File names</span>
          <select defaultValue="site" aria-label="File names">
            <option value="site">As on the site</option>
          </select>
        </label>
        <p className="hint mono">{first}</p>
        <div className="form-buttons">
          <button className="btn primary">
            <Icon name="download" /> Download {files} files
          </button>
          <button className="btn">Close</button>
        </div>
      </div>
    </div>
  );
}

/** The "Download the files" card while the queue runs. `items`: name, state, note. */
export function MockDownloading({
  saved,
  total,
  items,
}: {
  saved: number;
  total: number;
  items: [name: string, state: 'done' | 'active' | 'waiting' | 'failed', note?: string][];
}) {
  const icon = { done: 'check', active: 'download', waiting: 'clock', failed: 'x' } as const;
  return (
    <div className="card">
      <Title>
        <span className="step">
          <Icon name="download" size={12} />
        </span>
        Download the files
      </Title>
      <div className="outcome wait">
        <strong>Downloading…</strong> {saved} of {total} saved.
      </div>
      <div className="dl-bar">
        <span style={{ width: `${(100 * saved) / total}%` }} />
      </div>
      <ul className="dl-list">
        {items.map(([name, state, note]) => (
          <li key={name} className={state}>
            <Icon name={icon[state]} size={13} />
            <span className="dl-name">{name}</span>
            <span className="dl-note">{note}</span>
          </li>
        ))}
      </ul>
      <div className="form-buttons">
        <button className="btn">Pause</button>
        <button className="btn danger">
          <Icon name="stop" filled /> Stop
        </button>
      </div>
    </div>
  );
}
