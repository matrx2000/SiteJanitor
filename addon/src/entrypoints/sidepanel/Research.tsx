import { type FormEvent, useState } from 'react';
import { exportFileName } from '@/lib/export';
import { type LlmSettings, whereIs } from '@/lib/llm';
import { DEPTHS, type DepthName, mostSearches, readDepth } from '@/lib/research';
import { engineOf } from '@/lib/web';
import { copyText, openHelp, saveFile } from './bridge';
import { Icon } from './Icon';
import { useSearch } from './search';

/**
 * Research, as the panel shows it: the card a research is started from, and
 * the buttons under a report.
 *
 * The card is where the user says yes to what research does that the rest of
 * the assistant does not: searching and reading pages by itself, without a
 * question before each one. So it says what is sent where, before anything is.
 */

const DEPTH_KEY = 'sitejanitor.researchDepth';

const storedDepth = (): DepthName => {
  try {
    return readDepth(localStorage.getItem(DEPTH_KEY));
  } catch {
    return 'standard';
  }
};

/** How long a research of each depth takes with a model on one's own computer, roughly. */
const TAKES: Record<DepthName, string> = {
  quick: 'a few minutes',
  standard: 'five to fifteen minutes',
  deep: 'a quarter of an hour or more',
};

const MODEL_IS = {
  here: 'which runs on your own computer',
  network: 'which runs on your own network',
  internet: 'which is on the internet',
};

interface Props {
  /** What is typed in the message box: the question to begin with. */
  draft: string;
  settings: LlmSettings;
  /** Whether SiteJanitor may see every site already. */
  allSites: boolean;
  /** Put the browser's question about every site. Must be called straight from a click. */
  allowAllSites(): Promise<boolean>;
  onStart(question: string, depth: DepthName): void;
  onClose(): void;
}

export function ResearchCard({ draft, settings, allSites, allowAllSites, onStart, onClose }: Props) {
  const [question, setQuestion] = useState(draft);
  const [depth, setDepth] = useState<DepthName>(storedDepth);
  const [refused, setRefused] = useState(false);
  const chosen = DEPTHS[depth];
  const engine = engineOf(useSearch());
  // A question nobody sees is never answered.
  const inSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

  const choose = (name: DepthName) => {
    setDepth(name);
    try {
      localStorage.setItem(DEPTH_KEY, name);
    } catch {
      // Not kept: it is asked again next time.
    }
  };

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!question.trim()) return;
    // The browser's own question has to be asked straight from this click.
    const access = allSites ? Promise.resolve(true) : allowAllSites();
    void access.then((given) => {
      if (given) onStart(question, depth);
      else setRefused(true);
    });
  };

  return (
    <form className="run-ask research-ask" role="dialog" aria-label="Research on the internet" ref={inSight} onSubmit={start}>
      <p>
        <Icon name="globe" size={14} /> <strong>Research a question on the internet</strong>
      </p>
      <textarea
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        rows={3}
        autoFocus
        placeholder="What do you want to find out? A full question works best, e.g. “How do heat pumps and gas boilers compare in running costs in Germany?”"
        aria-label="The question to research"
      />
      <div className="segmented wide" role="radiogroup" aria-label="How deep to research">
        {(Object.keys(DEPTHS) as DepthName[]).map((name) => (
          <button type="button" key={name} role="radio" aria-checked={depth === name} onClick={() => choose(name)}>
            {DEPTHS[name].label}
          </button>
        ))}
      </div>
      <p className="hint">
        {chosen.label}: up to {mostSearches(chosen)} searches and {chosen.sources} pages
        {chosen.rounds > 1 ? `, in ${chosen.rounds} rounds: after each, the assistant looks for what is still missing` : ''}. With a model on your own
        computer that takes {TAKES[depth]}. You can stop it at any time.
      </p>
      <p className="hint">
        The assistant searches with {engine.name} (change it on the Settings tab), reads the pages it finds, takes notes on each and writes a report with its sources. It does this by
        itself, without asking before each search and page. No tabs are opened: the pages are fetched in the background, as a visitor who is not signed in
        anywhere. The searches go to {engine.name}, each site sees one visit, and the text of the pages goes to your model ({settings.model},{' '}
        {MODEL_IS[whereIs(settings.url)]}).
      </p>
      {!allSites && (
        <p className="hint">
          <strong>Your browser will ask you to let SiteJanitor read every site.</strong> Research reads pages on sites nobody knows beforehand. It is the
          “On every site” choice under the shield at the top, and can be taken back there.
        </p>
      )}
      {refused && (
        <p className="error" role="alert">
          Without that access no page can be read, so the research was not started. Press “Start research” again and allow it. If your browser did not
          ask, choose “On every site” under the shield at the top, then start again.
        </p>
      )}
      <div className="form-buttons">
        <button className="btn primary" disabled={!question.trim()}>
          <Icon name="globe" /> Start research
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="linkish" onClick={() => void openHelp('assistant-research')}>
          <Icon name="help" size={13} /> How it works
        </button>
      </div>
    </form>
  );
}

/** The report as a file of its own: the question as its title, and when it was written. */
export function reportAsFile(question: string, markdown: string, when: Date): string {
  return `# ${question.replace(/\s+/g, ' ').trim()}\n\n*Researched with SiteJanitor on ${when.toLocaleDateString()}. Written by a language model from the sources listed at the end: check what matters against them.*\n\n${markdown}\n`;
}

/** Under a report: take it along as Markdown. */
export function ReportActions({ question, markdown }: { question: string; markdown: string }) {
  const [done, setDone] = useState<string | null>(null);

  const copy = async () => {
    try {
      await copyText(reportAsFile(question, markdown, new Date()));
      setDone('Copied');
    } catch {
      setDone('Could not be copied');
    }
  };
  const save = async () => {
    const now = new Date();
    try {
      setDone(`Saved to Downloads/${await saveFile(exportFileName('research', 'md', now), reportAsFile(question, markdown, now), 'text/markdown')}`);
    } catch {
      setDone('The file could not be saved');
    }
  };

  return (
    <div className="report-actions">
      <button className="btn small" onClick={() => void copy()} title="Copy the report as Markdown, with its sources">
        <Icon name="copy" /> Copy
      </button>
      <button className="btn small" onClick={() => void save()} title="Save the report as a Markdown file in your Downloads folder">
        <Icon name="download" /> Save as Markdown
      </button>
      {done && (
        <span className="quiet" role="status">
          {done}
        </span>
      )}
    </div>
  );
}
