import { useEffect, useState } from 'react';
import { exportFileName, formatBytes } from '@/lib/export';
import type { CleanOptions, SizeReport } from '@/lib/types';
import { copyText, EXPORT_FOLDER, saveFile, send } from './bridge';
import { Icon } from './Icon';
import type { Session } from './session';

const LEAVE_OUT: { key: keyof CleanOptions; label: string }[] = [
  { key: 'scripts', label: 'Scripts' },
  { key: 'comments', label: 'Comments' },
  { key: 'embeds', label: 'Embedded frames' },
  { key: 'styles', label: 'Styling (CSS)' },
  { key: 'media', label: 'Images and media' },
  { key: 'hidden', label: 'Hidden elements' },
];

interface Props {
  s: Session;
  options: CleanOptions;
  setOptions: (options: CleanOptions) => void;
  notify: (text: string) => void;
}

export function Clean({ s, options, setOptions, notify }: Props) {
  const [sizes, setSizes] = useState<SizeReport | null>(null);
  const { tabId, erased, edits, scriptsOff } = s;
  const [stopping, setStopping] = useState(false);
  const pageUrl = s.page?.url;
  const erasing = s.picking === 'erase';

  // Show how much smaller the clean copy is, as options change.
  useEffect(() => {
    if (tabId === null) return;
    let stale = false;
    const timer = setTimeout(() => {
      send<SizeReport>(tabId, { type: 'measure', options })
        .then((report) => !stale && setSizes(report))
        .catch(() => !stale && setSizes(null));
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [tabId, options, erased, edits, scriptsOff, pageUrl]);

  const stopScripts = async () => {
    setStopping(true);
    try {
      notify((await s.stopScripts()) ? 'Stopped the JavaScript of this page' : 'The page could not be reached');
    } finally {
      setStopping(false);
    }
  };

  const html = async () => {
    if (tabId === null) throw new Error('No page');
    return (await send<{ html: string }>(tabId, { type: 'getHtml', options })).html;
  };

  const copy = async () => {
    try {
      await copyText(await html());
      notify('Copied the clean HTML');
    } catch {
      notify('Copying was blocked by the browser');
    }
  };

  const save = async () => {
    try {
      const path = await saveFile(exportFileName(s.page?.host ?? '', 'html', new Date()), await html(), 'text/html');
      notify(`Saved to Downloads/${path}`);
    } catch {
      notify('The file could not be saved');
    }
  };

  const shrink = sizes && sizes.before > 0 ? Math.round((1 - sizes.after / sizes.before) * 100) : 0;

  return (
    <>
      <div className="scroll">
        <section className="card">
          <h2>
            <span className="step">1</span>Erase what you don&apos;t want
          </h2>
          {erasing ? (
            <div className="picking danger">
              <p>
                <strong>Click anything on the page to erase it.</strong> Press Esc on the page, or Done here,
                when you are finished.
              </p>
              <button className="btn" onClick={s.stopPick}>
                Done
              </button>
            </div>
          ) : (
            <button className="btn danger big" onClick={() => s.startPick('erase')}>
              <Icon name="eraser" /> Erase by clicking
            </button>
          )}
          <div className="erase-status">
            <span>{erased ? `${erased} erased` : 'Nothing erased yet'}</span>
            <button className="btn small" disabled={!erased} onClick={() => void s.undo()}>
              <Icon name="undo" size={13} /> Undo
            </button>
            <button className="btn small" disabled={!erased} onClick={() => void s.undo(true)}>
              Undo all
            </button>
          </div>
          {edits > 0 && (
            <div className="erase-status">
              <span>
                {edits} {edits === 1 ? 'edit' : 'edits'} by the assistant
              </span>
              <button className="btn small" onClick={() => void s.undoEdit()}>
                <Icon name="undo" size={13} /> Undo
              </button>
              <button className="btn small" onClick={() => void s.undoEdit(true)}>
                Undo all
              </button>
            </div>
          )}
          <p className="hint">Only your view of the page changes. Reloading it brings everything back.</p>
        </section>

        <section className="card">
          <h2>
            <Icon name="code" /> Stop the page&apos;s JavaScript
          </h2>
          {scriptsOff ? (
            <p className="outcome good">The JavaScript of this page is stopped. Reload the page to bring it back.</p>
          ) : (
            <button className="btn" disabled={stopping} onClick={() => void stopScripts()}>
              <Icon name="stop" filled /> Stop JavaScript on this page
            </button>
          )}
          <p className="hint">
            For pop-ups that keep coming back, blocked right-click or copying, and pages that refresh or move by
            themselves. The page&apos;s timers are cancelled, clicks and keys no longer reach its code, and the code
            written into its HTML is taken out. Buttons and menus that are made with JavaScript stop working too.
          </p>
        </section>

        <section className="card">
          <h2>
            <span className="step">2</span>Save a clean copy
          </h2>
          <p className="hint">Leave out of the saved HTML:</p>
          <div className="checks grid">
            {LEAVE_OUT.map(({ key, label }) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={options[key]}
                  onChange={(e) => setOptions({ ...options, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
          <label className="check ruled">
            <input
              type="checkbox"
              checked={options.absolute}
              onChange={(e) => setOptions({ ...options, absolute: e.target.checked })}
            />
            Turn relative links into full addresses
          </label>
          {sizes && (
            <div className="sizes">
              <span>{formatBytes(sizes.before)}</span>
              <span className="arrow">→</span>
              <strong>{formatBytes(sizes.after)}</strong>
              {shrink > 0 && <span className="badge">{shrink}% smaller</span>}
            </div>
          )}
        </section>
      </div>

      <footer className="export">
        <span className="export-label">Clean HTML</span>
        <button className="btn" onClick={() => void copy()}>
          <Icon name="copy" /> Copy
        </button>
        <button className="btn primary" title={`Saves into Downloads/${EXPORT_FOLDER}`} onClick={() => void save()}>
          <Icon name="download" /> Save
        </button>
      </footer>
    </>
  );
}
