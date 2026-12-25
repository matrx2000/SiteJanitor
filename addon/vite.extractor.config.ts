import { defineConfig } from 'vite';

// Bundles the add-on's extraction code into one plain script for the server.
export default defineConfig({
  publicDir: false,
  build: {
    lib: {
      entry: 'src/lib/server-extractor.ts',
      formats: ['iife'],
      name: 'SiteJanitorExtractor',
      fileName: () => 'extractor.js',
    },
    outDir: '../server/apis',
    emptyOutDir: false, // that folder holds the server's Python code
    minify: false,
    rollupOptions: {
      output: {
        banner:
          '// GENERATED from addon/src/lib by "npm run build" in addon/. Do not edit: change the add-on code instead.',
      },
    },
    target: 'es2020',
  },
});
