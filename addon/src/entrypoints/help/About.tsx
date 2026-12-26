import { browser } from '#imports';
import { AUTHOR } from '@/lib/about';
import sbom from '@/lib/sbom.json';
import { Section } from './parts';

/** Libraries that share one licence text, so that the text is shown once. */
function licenceTexts(): { names: string[]; licence: string; text: string }[] {
  const groups: { names: string[]; licence: string; text: string }[] = [];
  for (const lib of sbom.shipped) {
    const same = groups.find((group) => group.text === lib.licenceText);
    if (same) same.names.push(lib.name);
    else groups.push({ names: [lib.name], licence: lib.licence, text: lib.licenceText });
  }
  return groups;
}

/**
 * Who made SiteJanitor, and the software bill of materials: every library
 * with code inside the add-on, with its version and licence.
 *
 * The list is not written by hand. `npm run sbom` reads it out of a build
 * (scripts/sbom.mjs) into src/lib/sbom.json.
 */
export function About() {
  return (
    <Section id="about" title="About SiteJanitor">
      <table>
        <tbody>
          <tr>
            <th>Version</th>
            <td>{browser.runtime.getManifest().version}</td>
          </tr>
          <tr>
            <th>Author</th>
            <td>
              {AUTHOR.name}, <a href={`mailto:${AUTHOR.email}`}>{AUTHOR.email}</a>
            </td>
          </tr>
          <tr>
            <th>Licence</th>
            <td>MIT: free to use, copy, change and pass on, without any warranty. The text is in the file LICENSE of the source code.</td>
          </tr>
        </tbody>
      </table>

      <h3>Software bill of materials</h3>
      <p>
        The libraries whose code is inside this add-on, in the versions this copy was built from. Everything else in the
        add-on was written for SiteJanitor.
      </p>
      <table className="h-sbom">
        <thead>
          <tr>
            <th>Library</th>
            <th>Version</th>
            <th>Licence</th>
            <th>What it is</th>
          </tr>
        </thead>
        <tbody>
          {sbom.shipped.map((lib) => (
            <tr key={lib.name}>
              <td>
                <a href={lib.link} target="_blank" rel="noreferrer">
                  {lib.name}
                </a>
              </td>
              <td>{lib.version}</td>
              <td>{lib.licence}</td>
              <td>{lib.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {licenceTexts().map((group) => (
        <details key={group.names.join()} className="h-licence">
          <summary>
            Licence text of {group.names.join(', ')} ({group.licence})
          </summary>
          <pre>{group.text}</pre>
        </details>
      ))}

      <h3>Used to build and test it</h3>
      <p>These tools make the add-on from its source code. They are not part of it.</p>
      <table className="h-sbom">
        <thead>
          <tr>
            <th>Tool</th>
            <th>Version</th>
            <th>Licence</th>
            <th>What it is</th>
          </tr>
        </thead>
        <tbody>
          {sbom.tools.map((lib) => (
            <tr key={lib.name}>
              <td>
                <a href={lib.link} target="_blank" rel="noreferrer">
                  {lib.name}
                </a>
              </td>
              <td>{lib.version}</td>
              <td>{lib.licence}</td>
              <td>{lib.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="h-foot">
        Not part of the add-on, and so not listed here: the SiteJanitor server, whose libraries are named in{' '}
        <code>server/requirements.txt</code>, and the language model and model program you connect to the assistant.
      </p>
    </Section>
  );
}
