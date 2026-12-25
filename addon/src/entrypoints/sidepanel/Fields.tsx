import { type FormEvent, useEffect, useState } from 'react';
import { flatten } from '@/lib/extract';
import type { Field, FieldPick, Take } from '@/lib/types';
import { copyText } from './bridge';
import { Icon } from './Icon';
import type { Session } from './session';

const MAX_FIELDS = 20;
const NAME = /^[a-z][a-z0-9_]{0,29}$/;
/** Every row already has these, so a field cannot be called the same. */
const RESERVED = ['text', 'url', 'image', 'file', 'key', 'id'];

const TAKES: { take: Take; label: string }[] = [
  { take: 'text', label: 'Its text' },
  { take: 'link', label: 'Its link' },
  { take: 'image', label: 'Its image' },
  { take: 'attr', label: 'An attribute…' },
  { take: 'html', label: 'Its HTML' },
];

interface Draft extends Field {
  /** Position of the field being changed, or -1 for a new one. */
  at: number;
  /** What the page said about the clicked element, for a new field. */
  pick: FieldPick | null;
}

const nameWhileTyping = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .slice(0, 30);

/** A name no other field has: price, price_2, price_3… */
function freeName(wanted: string, fields: Field[]): string {
  const stem = NAME.test(wanted) && !RESERVED.includes(wanted) ? wanted : 'field';
  const taken = new Set(fields.map((f) => f.name));
  let name = stem;
  for (let n = 2; taken.has(name); n++) name = `${stem}_${n}`;
  return name;
}

function draftFromPick(pick: FieldPick, fields: Field[]): Draft {
  const take: Take = pick.text ? 'text' : pick.link ? 'link' : pick.image ? 'image' : 'text';
  return { at: -1, pick, name: freeName(pick.suggestedName, fields), selector: pick.selector, take, attr: '', pattern: '' };
}

/** What the clicked element would give for this choice, before the pattern. */
function rawSample(draft: Draft): string | null {
  const { pick } = draft;
  if (!pick) return null;
  if (draft.take === 'text') return pick.text;
  if (draft.take === 'link') return pick.link;
  if (draft.take === 'image') return pick.image;
  if (draft.take === 'attr') return pick.attrs.find((a) => a.name === draft.attr)?.value ?? '';
  return null;
}

function patternProblem(pattern: string): string | null {
  if (!pattern) return null;
  try {
    new RegExp(pattern, 'i');
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'Not a valid regular expression.';
  }
}

/** The same rule the page and the server use: the first group, or else the whole match. */
function applyPattern(value: string, pattern: string): string {
  if (!pattern) return value;
  const found = new RegExp(pattern, 'i').exec(value);
  return found ? (found[1] ?? found[0]) : '';
}

function nameProblem(draft: Draft, fields: Field[]): string | null {
  if (!draft.name) return 'Give the field a name.';
  if (!NAME.test(draft.name)) return 'Use small letters, digits and _, starting with a letter.';
  if (RESERVED.includes(draft.name)) return `Every row already has "${draft.name}". Pick another name.`;
  if (fields.some((f, i) => f.name === draft.name && i !== draft.at)) return 'Another field already has this name.';
  return null;
}

/**
 * Named values inside each item: "price", "author", "date"…
 * Without fields a row is its text, link and image. With them it gets one more column per field.
 */
export function Fields({ s }: { s: Session }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const { fields, fieldPick, clearFieldPick } = s;

  // The page reports what was clicked: turn it into a field to name.
  useEffect(() => {
    if (!fieldPick) return;
    setDraft(draftFromPick(fieldPick, fields));
    clearFieldPick();
  }, [fieldPick]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (patch: Partial<Draft>) => setDraft((before) => (before ? { ...before, ...patch } : before));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const field: Field = {
      name: draft.name,
      selector: draft.selector.trim(),
      take: draft.take,
      attr: draft.take === 'attr' ? draft.attr.trim() : '',
      pattern: draft.pattern,
    };
    s.setFields(draft.at < 0 ? [...fields, field] : fields.map((f, i) => (i === draft.at ? field : f)));
    setDraft(null);
  };

  const remove = (at: number) => {
    s.setFields(fields.filter((_, i) => i !== at));
    setDraft(null);
  };

  if (s.picking === 'field') {
    return (
      <div className="picking">
        <p>
          <strong>Click the value you want inside one of the outlined items.</strong> A price, a date, an author…
        </p>
        <button className="btn" onClick={s.stopPick}>
          Cancel
        </button>
      </div>
    );
  }

  if (draft) {
    const badName = nameProblem(draft, fields);
    const badPattern = patternProblem(draft.pattern);
    const missingAttr = draft.take === 'attr' && !draft.attr.trim();
    const raw = rawSample(draft);
    const sample = raw === null || badPattern ? null : applyPattern(raw, draft.pattern);
    return (
      <form className="stack field-form" onSubmit={submit}>
        <label className="labelled">
          <span>Field name</span>
          <input
            value={draft.name}
            onChange={(e) => change({ name: nameWhileTyping(e.target.value) })}
            placeholder="e.g. price"
            spellCheck={false}
            autoFocus
          />
        </label>
        {badName && draft.name !== '' && <p className="error">{badName}</p>}

        <label className="labelled">
          <span>Take</span>
          <select value={draft.take} onChange={(e) => change({ take: e.target.value as Take })}>
            {TAKES.map(({ take, label }) => (
              <option key={take} value={take}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {draft.take === 'attr' && (
          <label className="labelled">
            <span>Attribute</span>
            <input
              value={draft.attr}
              onChange={(e) => change({ attr: e.target.value })}
              placeholder="e.g. datetime, title, data-price"
              list="sj-attrs"
              spellCheck={false}
            />
            <datalist id="sj-attrs">
              {draft.pick?.attrs.map((a) => (
                <option key={a.name} value={a.name}>
                  {a.value}
                </option>
              ))}
            </datalist>
          </label>
        )}

        <label className="labelled">
          <span>Only part</span>
          <input
            value={draft.pattern}
            onChange={(e) => change({ pattern: e.target.value })}
            placeholder="optional regex, e.g. (\d+[.,]\d+)"
            spellCheck={false}
          />
        </label>
        {badPattern && <p className="error">Not a valid regex: {badPattern}</p>}

        <details className="advanced">
          <summary>
            <Icon name="code" size={13} /> Where inside the item
          </summary>
          <input
            value={draft.selector}
            onChange={(e) => change({ selector: e.target.value })}
            placeholder="CSS selector inside the item; empty = the item itself"
            spellCheck={false}
            aria-label="Selector inside the item"
          />
        </details>

        {sample !== null && (
          <p className="hint sample">
            {sample ? (
              <>
                In the item you clicked: <b>{sample}</b>
              </>
            ) : (
              'The item you clicked has nothing for this choice.'
            )}
          </p>
        )}

        <div className="form-buttons">
          <button className="btn primary" disabled={Boolean(badName || badPattern || missingAttr)}>
            {draft.at < 0 ? 'Add field' : 'Save field'}
          </button>
          <button type="button" className="btn" onClick={() => setDraft(null)}>
            Cancel
          </button>
          {draft.at >= 0 && (
            <button type="button" className="linkish danger" onClick={() => remove(draft.at)}>
              Remove field
            </button>
          )}
        </div>
      </form>
    );
  }

  return (
    <div className="fields">
      {fields.length > 0 && (
        <div className="chips">
          {fields.map((field, at) => (
            <span key={field.name} className="chip">
              <button
                className="chip-main"
                title="Change this field"
                onClick={() => setDraft({ ...field, at, pick: null })}
              >
                <Icon name="tag" size={13} /> {field.name}
              </button>
              <button className="chip-x" title={`Remove the field "${field.name}"`} onClick={() => remove(at)}>
                <Icon name="x" size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {s.badField && (
        <p className="error">The page cannot use one of these fields. Check its selector and its “only part” pattern.</p>
      )}
      {fields.length < MAX_FIELDS && (
        <button className="linkish" disabled={s.rows.length === 0} onClick={() => s.startPick('field')}>
          <Icon name="plus" size={13} /> {fields.length ? 'Add another field' : 'Add a field, like a price or a date'}
        </button>
      )}
    </div>
  );
}

/** The exact selectors, and the first rows as programs will receive them. */
export function Advanced({ s, notify }: { s: Session; notify: (text: string) => void }) {
  const { source, fields, visible } = s;
  if (!source) return null;

  const sample = JSON.stringify(visible.slice(0, 3).map(flatten), null, 2);
  const copy = async (label: string, text: string) => {
    try {
      await copyText(text);
      notify(`Copied the ${label}`);
    } catch {
      notify('Copying was blocked by the browser');
    }
  };

  return (
    <details className="advanced">
      <summary>
        <Icon name="code" size={13} /> Advanced: selectors and sample output
      </summary>
      <div className="endpoint">
        <b>Items</b>
        <code title={source.selector}>{source.selector}</code>
        <button className="icon-btn" title="Copy the selector" onClick={() => void copy('selector', source.selector)}>
          <Icon name="copy" size={14} />
        </button>
      </div>
      {fields.map((field) => (
        <div className="endpoint" key={field.name}>
          <b>{field.name}</b>
          <code title={field.selector || '(the item itself)'}>
            {field.selector || '(the item itself)'}
            {field.take === 'attr' ? ` @${field.attr}` : field.take === 'text' ? '' : ` → ${field.take}`}
            {field.pattern && ` /${field.pattern}/`}
          </code>
        </div>
      ))}
      <p className="hint">
        {visible.length > 3 ? 'The first 3 rows' : 'The rows'}, as JSON export and a published API give them:
      </p>
      <pre className="sample-output">{sample}</pre>
    </details>
  );
}
