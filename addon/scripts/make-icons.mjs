// Turns the SiteJanitor icon (public/icon/icon.svg, the only file to edit)
// into everything that is made from it:
//   - public/icon/{16,32,48,96,128}.png  the toolbar and add-on manager icons
//   - ../server/apis/static/apis/icon.svg  the copy the server's console shows
// Run `npm run icons` after changing the drawing.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const SIZES = [16, 32, 48, 96, 128];

const addon = join(dirname(fileURLToPath(import.meta.url)), '..');
const iconDir = join(addon, 'public', 'icon');
const serverDir = join(addon, '..', 'server', 'apis', 'static', 'apis');

const svg = readFileSync(join(iconDir, 'icon.svg'), 'utf8');

for (const size of SIZES) {
  const picture = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();
  // The drawing is a hair taller than wide; a size that came out one pixel off
  // would be scaled by the browser and look soft.
  if (picture.width !== size || picture.height !== size) {
    throw new Error(`icon.svg is not square enough: ${size}px came out ${picture.width}x${picture.height}`);
  }
  writeFileSync(join(iconDir, `${size}.png`), picture.asPng());
}

const note = '<!-- Copied from addon/public/icon/icon.svg by `npm run icons`. Edit that file, not this one. -->';
const declaration = svg.match(/^\s*<\?xml[^>]*\?>\s*/)?.[0] ?? '';
mkdirSync(serverDir, { recursive: true });
writeFileSync(
  join(serverDir, 'icon.svg'),
  declaration ? `${declaration.trimEnd()}\n${note}\n${svg.slice(declaration.length)}` : `${note}\n${svg}`,
);

console.log(`Wrote ${SIZES.length} PNG icons to ${iconDir}`);
console.log(`Copied icon.svg to ${serverDir}`);
