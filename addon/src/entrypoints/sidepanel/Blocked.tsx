import { openHelp } from './bridge';
import { Icon } from './Icon';
import { Logo } from './Logo';

/** Shown when SiteJanitor has not been let into the current page (yet). */
export function Blocked({ protectedPage, onAllowAll }: { protectedPage: boolean; onAllowAll: () => void }) {
  if (protectedPage) {
    return (
      <section className="hero">
        <div className="hero-badge">
          <Icon name="shield" size={26} />
        </div>
        <h2>This page is off limits</h2>
        <p>
          Browsers do not let extensions touch their own pages, the add-on store or built-in viewers. Open a
          regular website and click the SiteJanitor button there.
        </p>
      </section>
    );
  }

  return (
    <section className="hero">
      <div className="toolbar-mock" aria-hidden="true">
        <span className="mock-address" />
        <span className="mock-icon">
          <Icon name="puzzle" size={15} />
        </span>
        <span className="mock-icon ours">
          <Logo size={24} />
        </span>
      </div>
      <h2>Click the SiteJanitor button to start</h2>
      <p>
        For your privacy, SiteJanitor only sees a page after you click its button in the browser toolbar while
        that page is open.
      </p>
      <p className="quiet">
        Can&apos;t find the button? Look in the Extensions menu (the puzzle piece), or press <kbd>Alt</kbd>{' '}
        <kbd>Shift</kbd> <kbd>J</kbd>.
      </p>
      <div className="hero-alt">
        <p>Rather not click on each page?</p>
        <button className="btn" onClick={onAllowAll}>
          Allow on every site
        </button>
      </div>
      <button className="linkish" onClick={() => void openHelp()}>
        <Icon name="help" size={13} /> New here? Open the guide, with examples
      </button>
    </section>
  );
}
