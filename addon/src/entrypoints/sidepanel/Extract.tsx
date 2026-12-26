import { type FormEvent, useState } from 'react';
import { exportFileName, type Format, FORMATS, serialize } from '@/lib/export';
import { PRESETS } from '@/lib/presets';
import type { FilterOptions } from '@/lib/types';
import { copyText, EXPORT_FOLDER, saveFile } from './bridge';
import { Download } from './Download';
import { Advanced, Fields } from './Fields';
import { Icon } from './Icon';
import { Publish } from './Publish';
import type { Recipes } from './recipes';
import type { Session } from './session';

/** Rows drawn in the list. Copy and Save always include every row. */
const SHOWN = 300;

interface Props {
  s: Session;
  recipes: Recipes;
  notify: (text: string) => void;
}

export function Extract({ s, recipes, notify }: Props) {
  const [format, setFormat] = useState<Format>('json');
  const [custom, setCustom] = useState('');
  const [recipeName, setRecipeName] = useState<string | null>(null);
  const [everywhere, setEverywhere] = useState(false);

  const host = s.page?.host ?? '';
  const offered = recipes.recipes.filter((r) => r.host === '*' || r.host === host);
  const { source, filter, visible } = s;
  const count = visible.length;

  const setFilter = (patch: Partial<FilterOptions>) => s.setFilter({ ...filter, ...patch });

  const output = () =>
    serialize(visible, format, {
      url: s.page?.url ?? '',
      title: s.page?.title ?? '',
      selector: source?.selector ?? '',
      extractedAt: new Date(),
    });

  const copy = async () => {
    try {
      await copyText(output());
      notify(`Copied ${count} ${count === 1 ? 'row' : 'rows'} as ${FORMATS[format].label}`);
    } catch {
      notify('Copying was blocked by the browser');
    }
  };

  const save = async () => {
    const { ext, mime } = FORMATS[format];
    try {
      const path = await saveFile(exportFileName(host, ext, new Date()), output(), mime);
      notify(`Saved to Downloads/${path}`);
    } catch {
      notify('The file could not be saved');
    }
  };

  const grabCustom = (event: FormEvent) => {
    event.preventDefault();
    const selector = custom.trim();
    if (selector) s.grab({ kind: 'css', label: selector, selector });
  };

  const saveRecipe = (event: FormEvent) => {
    event.preventDefault();
    const name = recipeName?.trim();
    if (!name || !source) return;
    recipes.save({
      name,
      host: everywhere ? '*' : host,
      selector: source.selector,
      filter,
      ...(s.fields.length ? { fields: s.fields } : {}),
    });
    setRecipeName(null);
    notify(`Recipe "${name}" saved`);
  };

  const erase = async () => {
    await s.eraseVisible();
    notify(`Erased ${count} from the page. Undo under "Clean page".`);
  };

  return (
    <>
      <div className="scroll">
        <section className="card">
          <h2>
            <span className="step">1</span>What do you want from this page?
          </h2>

          {s.picking === 'similar' ? (
            <div className="picking">
              <p>
                <strong>Now click one item on the page.</strong> SiteJanitor finds the others like it.
              </p>
              <button className="btn" onClick={s.stopPick}>
                Cancel
              </button>
            </div>
          ) : (
            <button
              className={`btn primary big${source?.kind === 'pick' ? ' on' : ''}`}
              onClick={() => s.startPick('similar')}
            >
              <Icon name="pointer" /> Pick something on the page
            </button>
          )}

          <div className="divider">or grab all the</div>
          <div className="tiles">
            {PRESETS.map((preset) => (
              <button
                key={preset.id}
                className={`tile${source?.kind === 'preset' && source.id === preset.id ? ' on' : ''}`}
                onClick={() =>
                  s.grab({ kind: 'preset', id: preset.id, label: preset.label, selector: preset.selector })
                }
              >
                <Icon name={preset.icon} />
                {preset.label}
              </button>
            ))}
          </div>

          {offered.length > 0 && (
            <>
              <div className="divider">or use a recipe</div>
              <div className="chips">
                {offered.map((recipe) => (
                  <span
                    key={recipe.id}
                    className={`chip${source?.kind === 'recipe' && source.id === recipe.id ? ' on' : ''}`}
                  >
                    <button className="chip-main" onClick={() => s.applyRecipe(recipe)}>
                      <Icon name="bookmark" size={13} /> {recipe.name}
                    </button>
                    <button
                      className="chip-x"
                      title={`Delete recipe "${recipe.name}"`}
                      onClick={() => recipes.remove(recipe.id)}
                    >
                      <Icon name="x" size={12} />
                    </button>
                  </span>
                ))}
              </div>
            </>
          )}

          <details className="advanced">
            <summary>
              <Icon name="code" size={13} /> Use a CSS selector
            </summary>
            <form className="inline-form" onSubmit={grabCustom}>
              <input
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="e.g. article h2 a"
                spellCheck={false}
                aria-label="CSS selector"
              />
              <button className="btn">Grab</button>
            </form>
            {s.badSelector && <p className="error">That is not a valid CSS selector.</p>}
          </details>
        </section>

        {!source && (
          <p className="quiet center">
            What you grab shows up here, ready to filter and export.
          </p>
        )}

        {source && (
          <section className="card">
            <h2>
              <span className="step">2</span>Tidy up
            </h2>
            <label className="field">
              <span className="tag keep">Keep</span>
              <input
                type="search"
                value={filter.keep}
                onChange={(e) => setFilter({ keep: e.target.value })}
                placeholder={filter.regex ? 'regex, e.g. \\.pdf$' : 'only rows containing…'}
                spellCheck={false}
              />
            </label>
            {s.filtered.keepError && <p className="error">Not a valid regex: {s.filtered.keepError}</p>}
            <label className="field">
              <span className="tag drop">Drop</span>
              <input
                type="search"
                value={filter.drop}
                onChange={(e) => setFilter({ drop: e.target.value })}
                placeholder={filter.regex ? 'regex, e.g. ^https?://ads\\.' : 'rows containing…'}
                spellCheck={false}
              />
            </label>
            {s.filtered.dropError && <p className="error">Not a valid regex: {s.filtered.dropError}</p>}
            <div className="checks">
              <label>
                <input
                  type="checkbox"
                  checked={filter.dedupe}
                  onChange={(e) => setFilter({ dedupe: e.target.checked })}
                />
                No duplicates
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={filter.regex}
                  onChange={(e) => setFilter({ regex: e.target.checked })}
                />
                Regex
              </label>
            </div>
            <p className="hint">
              {filter.regex
                ? 'Regular expressions, checked against text, links and fields, ignoring case.'
                : 'Checked against text, links and fields, ignoring case. Use * for "anything".'}
            </p>
          </section>
        )}

        {source && (
          <section className="card">
            <div className="results-head">
              <h2>
                <span className="step">3</span>
                {count} {count === 1 ? 'row' : 'rows'}
              </h2>
              {s.rows.length !== count && <span className="quiet">of {s.rows.length}</span>}
              <button className="icon-btn" title="Scan the page again" onClick={() => void s.rescan()}>
                <Icon name="refresh" />
              </button>
            </div>

            {source.kind === 'pick' && s.ladder && s.ladder.candidates.length > 1 && (
              <div className="stepper">
                <button className="btn small" disabled={s.ladder.index === 0} onClick={() => s.step(-1)}>
                  <Icon name="minus" size={13} /> Fewer
                </button>
                <span>Not quite right?</span>
                <button
                  className="btn small"
                  disabled={s.ladder.index === s.ladder.candidates.length - 1}
                  onClick={() => s.step(1)}
                >
                  More <Icon name="plus" size={13} />
                </button>
              </div>
            )}

            <Fields s={s} />

            {s.total > s.rows.length && (
              <p className="hint">
                This page has {s.total} matches. Working with the first {s.rows.length}.
              </p>
            )}
            {s.removedCount > 0 && (
              <p className="hint">
                {s.removedCount} removed by hand.{' '}
                <button className="linkish" onClick={s.restoreRows}>
                  Put back
                </button>
              </p>
            )}

            {count === 0 ? (
              <p className="empty">
                {s.rows.length
                  ? 'Nothing left after tidying. Loosen the filters above.'
                  : 'Nothing like that on this page.'}
              </p>
            ) : (
              <ul className="rows" onMouseLeave={() => s.hover(null)}>
                {visible.slice(0, SHOWN).map((row) => (
                  <li
                    key={row.id}
                    onMouseEnter={() => s.hover(row.id)}
                    onClick={() => s.hover(row.id, true)}
                    title="Click to show on the page"
                  >
                    {row.image && (
                      <img
                        className="thumb"
                        src={row.image}
                        alt=""
                        loading="lazy"
                        onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
                      />
                    )}
                    <div className="row-body">
                      <div className="row-text">{row.text || <span className="faint">(no text)</span>}</div>
                      {(row.url || row.image) && <div className="row-url">{row.url || row.image}</div>}
                      {row.fields && (
                        <div className="row-fields">
                          {Object.entries(row.fields).map(([name, value]) => (
                            <span key={name} className={value ? '' : 'missing'} title={`${name}: ${value || '(nothing)'}`}>
                              <b>{name}</b> {value || '—'}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      className="icon-btn row-x"
                      title="Remove this row"
                      onClick={(e) => {
                        e.stopPropagation();
                        s.removeRow(row.id);
                      }}
                    >
                      <Icon name="x" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {count > SHOWN && (
              <p className="hint">
                Showing the first {SHOWN}. Copy and Save include all {count}.
              </p>
            )}

            <Advanced s={s} notify={notify} />

            {recipeName === null ? (
              <div className="row-actions">
                <button
                  className="linkish"
                  onClick={() => {
                    setRecipeName(filter.keep.trim() ? `${source.label}: ${filter.keep.trim()}` : source.label);
                    setEverywhere(source.kind === 'preset');
                  }}
                >
                  <Icon name="bookmark" size={13} /> Save as recipe
                </button>
                <button className="linkish danger" disabled={count === 0} onClick={() => void erase()}>
                  <Icon name="eraser" size={13} /> Erase these from the page
                </button>
              </div>
            ) : (
              <form className="recipe-form" onSubmit={saveRecipe}>
                <label className="hint" htmlFor="recipe-name">
                  A recipe remembers what you grabbed, its fields and how you tidied it.
                </label>
                <input
                  id="recipe-name"
                  value={recipeName}
                  onChange={(e) => setRecipeName(e.target.value)}
                  placeholder="Recipe name"
                  autoFocus
                />
                <label className="check">
                  <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
                  Offer on every site, not only {host || 'this one'}
                </label>
                <div className="form-buttons">
                  <button className="btn primary" disabled={!recipeName.trim()}>
                    Save recipe
                  </button>
                  <button type="button" className="btn" onClick={() => setRecipeName(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        <Download s={s} />
        <Publish s={s} notify={notify} />
      </div>

      {source && (
        <footer className="export">
          <div className="segmented" role="radiogroup" aria-label="Export format">
            {(Object.keys(FORMATS) as Format[]).map((f) => (
              <button key={f} role="radio" aria-checked={format === f} onClick={() => setFormat(f)}>
                {FORMATS[f].label}
              </button>
            ))}
          </div>
          <button className="btn" disabled={count === 0} onClick={() => void copy()}>
            <Icon name="copy" /> Copy
          </button>
          <button
            className="btn primary"
            disabled={count === 0}
            title={`Saves into Downloads/${EXPORT_FOLDER}`}
            onClick={() => void save()}
          >
            <Icon name="download" /> Save
          </button>
        </footer>
      )}
    </>
  );
}
