import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import own from '../package.json';
import sbom from '../src/lib/sbom.json';

const installed = (name: string) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')) as { version: string };

describe('the software bill of materials', () => {
  it('names the libraries inside the add-on, each with its licence and the licence text', () => {
    expect(sbom.shipped.map((lib) => lib.name)).toEqual(expect.arrayContaining(['react', 'react-dom']));
    for (const lib of sbom.shipped) {
      expect(lib.licence, lib.name).not.toBe('');
      expect(lib.licenceText.length, lib.name).toBeGreaterThan(200);
    }
  });

  it('is up to date with what is installed (if not: npm run sbom)', () => {
    for (const lib of [...sbom.shipped, ...sbom.tools]) expect(lib.version, lib.name).toBe(installed(lib.name).version);
    expect(sbom.tools.map((lib) => lib.name)).toEqual(Object.keys(own.devDependencies).sort());
  });

  it('holds only licences that were looked at', () => {
    // A new licence here is a decision to take, not a test to loosen without reading it.
    const accepted = ['MIT', 'Apache-2.0', 'MPL-2.0'];
    for (const lib of [...sbom.shipped, ...sbom.tools]) expect(accepted, `${lib.name}: ${lib.licence}`).toContain(lib.licence);
    // Inside the add-on itself: permissive licences only.
    for (const lib of sbom.shipped) expect(['MIT', 'Apache-2.0'], `${lib.name}: ${lib.licence}`).toContain(lib.licence);
  });
});
