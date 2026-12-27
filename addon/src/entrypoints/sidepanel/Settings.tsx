import { DEFAULT_STEPS, MOST_STEPS } from '@/lib/agent';
import { MAX_TEMPERATURE } from '@/lib/llm';
import { customAddress, engineOf, ENGINES, type EngineId, QUERY_MARK } from '@/lib/web';
import {
  allowed,
  ASK_EVERYTHING,
  isYolo,
  PERMISSION_KEYS,
  PERMISSION_TEXT,
  type PermissionKey,
  setPermission,
  setYolo,
  type Standing,
} from '@/lib/permissions';
import { BackupCard } from './Backup';
import type { AssistantState } from './chat';
import { Icon } from './Icon';
import { OpenCodeCard } from './OpenCode';
import { savePermissions, usePermissions } from './permissions';
import { saveSearch, useSearch } from './search';

/** Where the slider starts when the temperature is first set by hand: low, which suits work with tools. */
const FIRST_TEMPERATURE = 0.2;

interface Props {
  a: AssistantState;
  /** SiteJanitor may see every site, not only the page its button was clicked on. */
  allSites: boolean;
  /** Called straight from a click: the browser only asks in direct answer to one. */
  setAccess: (everywhere: boolean) => void;
}

/**
 * Settings: what the assistant may do without asking, one thing at a time or all at once (YOLO),
 * the search engine it uses, how long it works on one message, the model's temperature, which pages SiteJanitor may see,
 * OpenCode mode (OpenCode.tsx), and a file to keep all of it in (Backup.tsx). Everything here can be taken back.
 */
export function Settings({ a, allSites, setAccess }: Props) {
  const model = a.settings;
  const temperature = model?.temperature ?? null;
  const steps = model?.steps ?? DEFAULT_STEPS;
  const permissions = usePermissions();
  const free = allowed(permissions);
  const yolo = isYolo(permissions);
  const set = (key: PermissionKey, standing: Standing) => savePermissions(setPermission(permissions, key, standing));
  const search = useSearch();
  const choose = (engine: EngineId) => saveSearch({ ...search, engine });
  /** The address of another search engine as searches would go to it; null while what is typed is none. */
  const own = customAddress(search.custom);

  return (
    <div className="scroll">
      <section className="card">
        <h2>
          <Icon name="shield" /> What the assistant may do without asking
        </h2>
        <p className="hint">
          The assistant asks before each of these. Switch the question off for one, or for all; every step still shows in the
          conversation.
        </p>

        <label className={`yolo${yolo ? ' on' : ''}`}>
          <input type="checkbox" checked={yolo} onChange={(event) => savePermissions(setYolo(permissions, event.target.checked))} />
          <span>
            <strong>YOLO mode</strong>
            <small>Ask about nothing below. Switching it off brings back what was set before.</small>
          </span>
        </label>

        {PERMISSION_KEYS.map((key) => (
          <div key={key} className="permission">
            <strong>{PERMISSION_TEXT[key].title}</strong>
            <div className="segmented" role="radiogroup" aria-label={PERMISSION_TEXT[key].title}>
              <button role="radio" aria-checked={permissions[key] === 'ask'} onClick={() => set(key, 'ask')}>
                Ask me
              </button>
              <button role="radio" className="risky" aria-checked={permissions[key] === 'allow'} onClick={() => set(key, 'allow')}>
                Don&apos;t ask
              </button>
            </div>
            <small>{PERMISSION_TEXT[key].risk}</small>
          </div>
        ))}

        {free.length > 0 && (
          <>
            <p className="permission-warning" role="status">
              <strong>
                {yolo ? 'Nothing is asked about.' : `Not asked about: ${free.map((key) => PERMISSION_TEXT[key].short).join(', ')}.`}
              </strong>{' '}
              A web page, a picture or a search result can hold text written to talk a model into things. With the question
              switched off, nothing stands between that and what the assistant does. Use it on sites you trust, and keep an eye
              on the conversation; <em>Stop</em> ends what it is doing. The assistant works from this computer and under your
              IP address: what it does there, to other people&apos;s property and rights included, is yours to answer for.
            </p>
            <button className="btn" onClick={() => savePermissions({ ...ASK_EVERYTHING })}>
              <Icon name="undo" /> Ask about everything again
            </button>
          </>
        )}
        {(permissions.search === 'allow' || permissions.open === 'allow' || permissions.mouse === 'allow') && !allSites && (
          <p className="hint">
            Good to know: a browser lets SiteJanitor see a site only in answer to your click. When the assistant opens a tab
            or follows a link without asking, there is no click, so it cannot read a site it may not see yet. Choose{' '}
            <em>On every site, automatically</em> below if it is to carry on there by itself.
          </p>
        )}
      </section>

      <section className="card">
        <h2>
          <Icon name="globe" /> Search engine
        </h2>
        <p className="hint">
          Where the assistant&apos;s searches and its research go. Only search engines that hand their results to a plain
          request are built in: Google, Brave, Startpage and most others answer research with a check for robots in place of
          results.
        </p>
        <div role="radiogroup" aria-label="Search engine" className="choices">
          <button role="radio" aria-checked={search.engine === 'duckduckgo'} className={`choice${search.engine === 'duckduckgo' ? ' on' : ''}`} onClick={() => choose('duckduckgo')}>
            <span className="radio" />
            <span>
              <strong>{ENGINES.duckduckgo.name}</strong>
              <small>Keeps no record of who searched. The one SiteJanitor comes with.</small>
            </span>
          </button>
          <button role="radio" aria-checked={search.engine === 'bing'} className={`choice${search.engine === 'bing' ? ' on' : ''}`} onClick={() => choose('bing')}>
            <span className="radio" />
            <span>
              <strong>{ENGINES.bing.name}</strong>
              <small>Microsoft&apos;s search. Often more results on technical and local questions.</small>
            </span>
          </button>
          <button role="radio" aria-checked={search.engine === 'custom'} className={`choice${search.engine === 'custom' ? ' on' : ''}`} onClick={() => choose('custom')}>
            <span className="radio" />
            <span>
              <strong>Another one</strong>
              <small>A search engine by its address, such as a SearXNG instance of your own.</small>
            </span>
          </button>
        </div>
        {search.engine === 'custom' && (
          <>
            <label className="engine-address">
              Address of the search, with {QUERY_MARK} where the search words go
              <input
                type="text"
                aria-label="Address of the search engine"
                value={search.custom}
                placeholder={`https://searx.example.org/search?q=${QUERY_MARK}`}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => saveSearch({ engine: 'custom', custom: event.target.value })}
              />
            </label>
            {own ? (
              <p className="hint">
                Searches go to <code>{own}</code>. For a SearXNG instance its address alone is enough. Its results are read as
                SearXNG writes them, and on any other page by the headings that are links.
              </p>
            ) : (
              <p className="error" role="alert">
                {search.custom.trim()
                  ? `This is no address a search can go to. It has to be a web address with ${QUERY_MARK} in it, like https://searx.example.org/search?q=${QUERY_MARK}.`
                  : 'No address yet.'}{' '}
                Until there is one, {ENGINES.duckduckgo.name} is used.
              </p>
            )}
          </>
        )}
        <p className="hint">
          In use now: <strong>{engineOf(search).name}</strong>. It holds from the next search on; a research that is running
          finishes with the one it began with.
        </p>
      </section>

      <section className="card">
        <h2>
          <Icon name="clock" /> How long it works on one message
        </h2>
        <p className="hint">
          The assistant works in steps: the model answers, uses its tools, and looks at what came back. After the number of
          steps set here it stops and says so; “carry on” lets it continue. That ends a model that goes in circles.
        </p>
        {model ? (
          <>
            <div className="step-limit">
              <label>
                Stop after
                <input
                  type="number"
                  aria-label="Steps on one message"
                  min={1}
                  max={MOST_STEPS}
                  disabled={steps === 0}
                  value={steps === 0 ? '' : steps}
                  placeholder="–"
                  onChange={(event) => {
                    const typed = Math.round(Number(event.target.value));
                    if (typed >= 1) a.setSteps(typed);
                  }}
                />
                steps
              </label>
              <label className="check">
                <input type="checkbox" checked={steps === 0} onChange={(event) => a.setSteps(event.target.checked ? 0 : DEFAULT_STEPS)} />
                No limit
              </label>
            </div>
            {steps === 0 ? (
              <p className="permission-warning" role="status">
                <strong>No limit.</strong> The assistant works until the model says it is done, or until you press <em>Stop</em>
                . A model that keeps trying the same thing keeps going{yolo ? ', and in YOLO mode nothing else pauses it' : ''}.
              </p>
            ) : (
              <p className="hint">
                {steps === DEFAULT_STEPS ? 'The usual number.' : `The usual number is ${DEFAULT_STEPS}.`} It holds from your next message on.
              </p>
            )}
          </>
        ) : (
          <p className="hint">No model is set up yet. Set one up in the Assistant below; the number of steps can then be set here.</p>
        )}
      </section>

      <section className="card">
        <h2>
          <Icon name="sliders" /> Temperature of the model
        </h2>
        <p className="hint">
          How freely the model picks its words. Low: steady, the same question gets much the same answer, and tools are used
          more reliably. High: more varied and inventive, and more often wrong.
        </p>
        {model ? (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={temperature !== null}
                onChange={(event) => a.setTemperature(event.target.checked ? FIRST_TEMPERATURE : null)}
              />
              Set it myself
            </label>
            {temperature !== null && (
              <div className="temperature">
                <input
                  type="range"
                  aria-label="Temperature"
                  min={0}
                  max={MAX_TEMPERATURE}
                  step={0.1}
                  value={temperature}
                  onChange={(event) => a.setTemperature(Number(event.target.value))}
                />
                <output>{temperature.toFixed(1)}</output>
                <span>0 · steady</span>
                <span>{MAX_TEMPERATURE} · varied</span>
              </div>
            )}
            <p className="hint">
              {temperature === null
                ? `Not set: ${model.model} runs at the temperature its program is set to.`
                : `Sent to ${model.model} with every request, from your next message on.`}
            </p>
          </>
        ) : (
          <p className="hint">No model is set up yet. Set one up in the Assistant below; its temperature can then be set here.</p>
        )}
      </section>

      <section className="card">
        <h2>
          <Icon name="shield" /> Which pages SiteJanitor may see
        </h2>
        <button className={`choice${allSites ? '' : ' on'}`} onClick={() => setAccess(false)}>
          <span className="radio" />
          <span>
            <strong>Only when I click its toolbar button</strong>
            <small>Most private. Recommended.</small>
          </span>
        </button>
        <button className={`choice${allSites ? ' on' : ''}`} onClick={() => setAccess(true)}>
          <span className="radio" />
          <span>
            <strong>On every site, automatically</strong>
            <small>Handy when working through many pages. The browser will ask you to confirm.</small>
          </span>
        </button>
        <p className="hint">The same choice as behind the shield icon at the top of the panel.</p>
      </section>

      <OpenCodeCard allSites={allSites} setAccess={setAccess} />

      <BackupCard working={a.busy !== null} />
    </div>
  );
}
