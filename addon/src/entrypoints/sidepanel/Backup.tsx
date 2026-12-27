import { useRef, useState } from 'react';
import { browser } from '#imports';
import { BROWSER_KEYS, holdsSecrets, PANEL_KEYS, readSettingsFile, type SettingsProblem, type SettingsRead, settingsFile, settingsFileName, settingsToStore } from '@/lib/settings-file';
import { requestOrigin, saveFile } from './bridge';
import { Icon } from './Icon';

const PROBLEMS: Record<SettingsProblem, string> = {
  'not-ours': 'is not a SiteJanitor settings file: choose a file that “Save to a file” made.',
  newer: 'was saved by a later version of SiteJanitor, in a form this one cannot read. Update SiteJanitor first.',
  empty: 'is a settings file, but there is nothing in it that can be used.',
};

/** A day and time as the file names it, in words. */
function when(saved: string): string {
  const date = new Date(saved);
  return Number.isNaN(date.getTime()) ? 'at an unknown time' : `on ${date.toLocaleDateString()} at ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * The card on the Settings tab that saves everything SiteJanitor keeps in the
 * browser to a file, and brings such a file in again (lib/settings-file.ts):
 * so that an update, a new installation or another browser does not mean
 * setting everything up anew.
 */
export function BackupCard({ working }: { working: boolean }) {
  const [secrets, setSecrets] = useState(true);
  const [told, setTold] = useState<{ text: string; bad?: boolean } | null>(null);
  /** A file that was read, waiting for the user's yes. */
  const [chosen, setChosen] = useState<{ name: string; read: SettingsRead } | null>(null);
  const chooser = useRef<HTMLInputElement>(null);

  const save = async () => {
    try {
      const stored = await browser.storage.local.get(BROWSER_KEYS);
      const panel = Object.fromEntries(PANEL_KEYS.map((key) => [key, localStorage.getItem(key)]));
      const now = new Date();
      const file = settingsFile({ browser: stored, panel }, { secrets, addon: browser.runtime.getManifest().version, when: now });
      const where = await saveFile(settingsFileName(now), file, 'application/json');
      setTold({
        text: `Saved to Downloads/${where}.${secrets && holdsSecrets(stored) ? ' It holds your keys and tokens as plain text: keep it where only you can read it.' : ''}`,
      });
    } catch {
      setTold({ text: 'The file could not be saved.', bad: true });
    }
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setTold(null);
    const read = await file.text().then(readSettingsFile, () => ({ error: 'not-ours' as const }));
    if ('error' in read) {
      setChosen(null);
      return setTold({ text: `${file.name} ${PROBLEMS[read.error]}`, bad: true });
    }
    setChosen({ name: file.name, read });
  };

  const bringIn = ({ read }: { read: SettingsRead }) => {
    // Straight from the click: the browser only asks for access in direct answer to one. A new installation may not reach the model yet.
    const model = (read.settings.llm as { url?: string } | undefined)?.url;
    const asked = model ? requestOrigin(model) : Promise.resolve(true);
    void asked
      .then(async () => {
        const now = await browser.storage.local.get(BROWSER_KEYS);
        await browser.storage.local.set(settingsToStore(read, now));
        for (const [key, value] of Object.entries(read.panel)) localStorage.setItem(key, value);
        // The panel starts afresh, with everything as the file has it.
        location.reload();
      })
      .catch(() => setTold({ text: 'The settings could not be stored in the browser.', bad: true }));
  };

  return (
    <section className="card">
      <h2>
        <Icon name="download" /> Keep your settings
      </h2>
      <p className="hint">
        SiteJanitor keeps its settings in this browser, and a browser may throw them away when the add-on is removed or
        installed anew. Save them to a file before you update, and bring the file in afterwards: the model and its key,
        what the assistant may do without asking, the search engine, OpenCode mode, the server, your recipes and the
        assistant&apos;s memory.
      </p>

      <label className="check">
        <input type="checkbox" checked={secrets} onChange={(event) => setSecrets(event.target.checked)} />
        With keys and tokens
      </label>
      <p className="hint">
        {secrets
          ? 'The file then holds the API keys and the OpenCode token as plain text. Keep it where only you can read it.'
          : 'Keys and tokens are left out. Brought in again, the file leaves the keys alone that are here then; on a new installation you type them once more.'}
      </p>

      <div className="form-buttons">
        <button type="button" className="btn" onClick={() => void save()}>
          <Icon name="download" /> Save to a file
        </button>
        <button type="button" className="btn" onClick={() => chooser.current?.click()}>
          Bring in a file…
        </button>
        <input
          ref={chooser}
          type="file"
          hidden
          accept=".json,application/json"
          aria-label="Settings file to bring in"
          onChange={(event) => {
            void choose(event.target.files?.[0]);
            // So that choosing the same file again is noticed.
            event.target.value = '';
          }}
        />
      </div>

      {chosen && (
        <div className="stack ruled" role="group" aria-label="Bring in these settings">
          <strong>Bring in {chosen.name}?</strong>
          <p className="hint">
            Saved {when(chosen.read.saved)}
            {chosen.read.addon ? ` by SiteJanitor ${chosen.read.addon}` : ''}. It holds:
          </p>
          <ul className="backup-parts">
            {chosen.read.titles.map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ul>
          <p className="hint">
            These replace what is set here now; what the file does not hold stays as it is.{' '}
            {chosen.read.secrets ? 'Its keys and tokens come with it.' : 'It was saved without keys and tokens: those that are here stay.'} The panel then
            starts afresh{working ? ', which ends what the assistant is doing right now' : ''}: a conversation that is open is closed. Which sites
            SiteJanitor may see is not in the file; the browser keeps that, and asks again.
          </p>
          <div className="form-buttons">
            <button type="button" className="btn primary" onClick={() => bringIn(chosen)}>
              Bring them in
            </button>
            <button type="button" className="btn" onClick={() => setChosen(null)}>
              Leave it
            </button>
          </div>
        </div>
      )}

      {told && (
        <p className={told.bad ? 'error' : 'hint'} role={told.bad ? 'alert' : 'status'}>
          {told.text}
        </p>
      )}
    </section>
  );
}
