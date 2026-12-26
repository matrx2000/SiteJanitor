import { defineConfig } from 'wxt';
import base from '../wxt.config';

// The add-on's own build settings, with source maps and its own output folder.
// Only scripts/sbom.mjs uses this: the source maps name every file that ends
// up inside the add-on, which is how the list of libraries is made.
export default defineConfig({
  ...base,
  outDir: '.sbom-build',
  vite: () => ({ build: { sourcemap: true } }),
});
