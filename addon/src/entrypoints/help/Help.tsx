import { useEffect, useState } from 'react';
import { Icon } from '../sidepanel/Icon';
import { Logo } from '../sidepanel/Logo';
import { About } from './About';
import { AddonExamples, Closing, ServerExamples } from './examples';
import { Reference } from './reference';

/** The menu. Every id is the id of a section or an example in the page. */
const MENU: { title: string; items: [id: string, label: string][] }[] = [
  {
    title: 'Start here',
    items: [
      ['start', 'Open the panel'],
      ['four-steps', 'The four steps'],
      ['access', 'Page access'],
    ],
  },
  {
    title: 'The panel',
    items: [
      ['grab', 'Grab'],
      ['tidy', 'Tidy up'],
      ['rows', 'The row list'],
      ['fields', 'Fields'],
      ['export', 'Export'],
      ['download', 'Download the files'],
      ['recipes', 'Recipes'],
      ['clean', 'Clean page'],
      ['assistant', 'Assistant'],
    ],
  },
  {
    title: 'Examples',
    items: [
      ['ex-pdf-list', '1 · Every PDF on a page'],
      ['ex-products', '2 · Products as a spreadsheet'],
      ['ex-table', '3 · A table as CSV'],
      ['ex-images', '4 · Images of a gallery'],
      ['ex-article', '5 · A clean copy of an article'],
      ['ex-many-pages', '6 · The same grab on many pages'],
      ['ex-selector', '7 · A selector for your code'],
    ],
  },
  {
    title: 'With a server',
    items: [
      ['publish', 'Publish as an API'],
      ['ex-feed', '8 · A page in your feed reader'],
      ['ex-prices', '9 · Price watch'],
      ['ex-catalogue', '10 · Many pages'],
      ['ex-scroll', '11 · Loads more as you scroll'],
      ['ex-search', '12 · A search API'],
      ['ex-documents', '13 · An archive of documents'],
      ['ex-feed-watch', '14 · Crawl when something is posted'],
      ['ex-sign-in', '15 · Data behind a sign-in'],
    ],
  },
  {
    title: 'More',
    items: [
      ['problems', 'Problems'],
      ['privacy', 'What is stored and sent'],
      ['about', 'About and licences'],
    ],
  },
];

/** Which part of the page is being read, to mark it in the menu. */
function useCurrentPart(): string {
  const [current, setCurrent] = useState('start');

  useEffect(() => {
    const parts = Array.from(document.querySelectorAll<HTMLElement>('[data-nav]'));
    const update = () => {
      // The last part whose top has passed the upper third of the window.
      const line = window.innerHeight / 3;
      let found = parts[0]?.id ?? 'start';
      for (const part of parts) {
        if (part.getBoundingClientRect().top <= line) found = part.id;
      }
      // A section that only holds examples is not in the menu: its first example is.
      setCurrent(found === 'examples' ? 'ex-pdf-list' : found === 'server-examples' ? 'ex-feed' : found === 'sign-ins' ? 'ex-sign-in' : found);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return current;
}

/** The guide that comes with the add-on: how the panel works, with worked examples. */
export function Help() {
  const current = useCurrentPart();

  // Opened with an address such as help.html#fields: go there once the page is drawn.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  return (
    <div className="h-page-frame">
      <header className="h-top">
        <Logo />
        <span className="brand-name">SiteJanitor</span>
        <span className="h-top-title">Guide</span>
      </header>

      <div className="h-layout">
        <nav className="h-menu" aria-label="Contents">
          {MENU.map((group) => (
            <div key={group.title} className="h-menu-group">
              <div className="h-menu-title">{group.title}</div>
              {group.items.map(([id, label]) => (
                <a key={id} href={`#${id}`} aria-current={current === id ? 'true' : undefined}>
                  {label}
                </a>
              ))}
            </div>
          ))}
        </nav>

        <main className="h-doc">
          <div className="h-hero">
            <h1>Pull clean data out of messy web pages</h1>
            <p>
              Point at one thing on a page and SiteJanitor finds the others like it. Tidy the list, add the values you
              need, and export it as JSON, CSV or a plain list. This guide shows how, with examples you can follow.
            </p>
            <div className="h-hero-links">
              <a className="btn primary" href="#ex-pdf-list">
                <Icon name="pointer" /> Try the first example
              </a>
              <a className="btn" href="#grab">
                <Icon name="list" /> Tour of the panel
              </a>
            </div>
          </div>

          <Reference />
          <AddonExamples />
          <ServerExamples />
          <Closing />
          <About />
        </main>
      </div>
    </div>
  );
}
