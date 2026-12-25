import { defineConfig } from 'vitest/config';

// Everything in src/lib/ is plain logic with no browser-extension APIs,
// so it can be tested without launching a browser.
export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts'],
  },
});
