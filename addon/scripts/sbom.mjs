// Makes src/lib/sbom.json: the software bill of materials shown under "About"
// in the built-in guide.
//
//   npm run sbom
//
// "shipped" is every library with code inside the add-on. It is not guessed
// from package.json: the add-on is built once with source maps, and the maps
// name every file that went in. "tools" are the direct development
// dependencies: used to build and test, not part of the add-on.
//
// Versions, licences and licence texts are read from node_modules, so the
// list always describes what is installed. Run it after changing dependencies
// (npm run build does).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.sbom-build');
const target = path.join(root, 'src', 'lib', 'sbom.json');

fs.rmSync(out, { recursive: true, force: true });
execFileSync(process.execPath, [path.join(root, 'node_modules', 'wxt', 'bin', 'wxt.mjs'), 'build', '-b', 'chrome', '-c', 'scripts/sbom.wxt.config.ts'], {
  cwd: root,
  stdio: ['ignore', 'ignore', 'inherit'],
});

/** Every file under a folder. */
function* walk(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

// The packages whose files the source maps name.
const names = new Set();
let maps = 0;
for (const file of walk(out)) {
  if (!file.endsWith('.map')) continue;
  maps++;
  for (const source of JSON.parse(fs.readFileSync(file, 'utf8')).sources ?? []) {
    const at = source.lastIndexOf('node_modules/');
    if (at < 0) continue;
    const parts = source.slice(at + 'node_modules/'.length).split('/');
    names.add(parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]);
  }
}
fs.rmSync(out, { recursive: true, force: true });
if (!maps) throw new Error('The build wrote no source maps, so the libraries inside the add-on could not be listed.');

const text = (value) => (typeof value === 'string' ? value : '');

/** What a package says about itself. */
function describe(name, withLicenceText) {
  const folder = path.join(root, 'node_modules', name);
  const pkg = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  const licence = text(pkg.license) || text(pkg.license?.type);
  if (!licence) throw new Error(`${name} does not name its licence in package.json. Look it up and decide before shipping it.`);
  const repository = text(pkg.repository) || text(pkg.repository?.url);
  const entry = {
    name,
    version: pkg.version,
    licence,
    description: text(pkg.description),
    link: text(pkg.homepage) || repository.replace(/^git\+/, '').replace(/\.git$/, '') || `https://www.npmjs.com/package/${name}`,
  };
  if (!withLicenceText) return entry;
  // Most packages bring their licence text. For one that does not, the text is kept by hand in
  // scripts/licences/<name>.txt, copied from the package's own repository.
  const file = fs.readdirSync(folder).find((found) => /^(licen[sc]e|copying)(\.(md|txt))?$/i.test(found));
  const kept = path.join(root, 'scripts', 'licences', `${name.replace('/', '__')}.txt`);
  const from = file ? path.join(folder, file) : fs.existsSync(kept) ? kept : null;
  if (!from) {
    throw new Error(`${name} comes without a licence file. Its licence (${licence}) asks for the text to be passed on: save it as ${path.relative(root, kept)}.`);
  }
  return { ...entry, licenceText: fs.readFileSync(from, 'utf8').replace(/\r\n/g, '\n').trim() };
}

console.log(`Libraries found inside the build: ${[...names].sort().join(', ')}`);
const own = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const sbom = {
  shipped: [...names].sort().map((name) => describe(name, true)),
  tools: Object.keys(own.devDependencies ?? {})
    .sort()
    .map((name) => describe(name, false)),
};
fs.writeFileSync(target, `${JSON.stringify(sbom, null, 2)}\n`);
console.log(`Inside the add-on: ${sbom.shipped.map((lib) => `${lib.name} ${lib.version} (${lib.licence})`).join(', ')}`);
console.log(`Tools: ${sbom.tools.map((lib) => `${lib.name} ${lib.version} (${lib.licence})`).join(', ')}`);
