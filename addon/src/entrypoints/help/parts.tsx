import type { ReactNode } from 'react';

/** The name of a button, tab or box in the panel, written the way it looks there. */
export function Ui({ children }: { children: ReactNode }) {
  return <span className="h-ui">{children}</span>;
}

/** A part of the guide that the menu links to. */
export function Section({ id, title, lead, children }: { id: string; title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="h-section" data-nav>
      <h2>{title}</h2>
      {lead && <p className="h-lead">{lead}</p>}
      {children}
    </section>
  );
}

/** Text on one side, a picture of the panel on the other. */
export function Split({ children, picture }: { children: ReactNode; picture: ReactNode }) {
  return (
    <div className="h-split">
      <div className="h-split-text">{children}</div>
      <div className="h-split-picture">{picture}</div>
    </div>
  );
}

export interface ExampleProps {
  id: string;
  n: number;
  title: string;
  /** Shown as a small label: what the example needs. */
  needs?: string;
  situation: ReactNode;
  steps: ReactNode[];
  picture?: ReactNode;
  result: ReactNode;
  tips?: ReactNode[];
}

/** One worked example: the situation, the clicks, what the panel looks like, what you get. */
export function Example({ id, n, title, needs, situation, steps, picture, result, tips }: ExampleProps) {
  return (
    <article id={id} className="h-example" data-nav>
      <header>
        <span className="h-num">{n}</span>
        <h3>{title}</h3>
        {needs && <span className="h-needs">{needs}</span>}
      </header>
      <p className="h-situation">{situation}</p>
      <div className={picture ? 'h-split' : undefined}>
        <ol className="h-steps">
          {steps.map((step, at) => (
            <li key={at}>{step}</li>
          ))}
        </ol>
        {picture && <div className="h-split-picture">{picture}</div>}
      </div>
      <div className="h-result">
        <b>You get</b>
        <div>{result}</div>
      </div>
      {tips && tips.length > 0 && (
        <ul className="h-tips">
          {tips.map((tip, at) => (
            <li key={at}>{tip}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

/** A block of text to copy: a file's contents, an address, a command. */
export function Code({ children }: { children: string }) {
  return <pre className="h-code">{children}</pre>;
}
