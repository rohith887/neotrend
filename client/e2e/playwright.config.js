import { defineConfig } from '@playwright/test';

// Self-contained browser checks: every /api call is stubbed in the test, so no backend or database is needed.
// E2E_PREVIEW=1 serves a production build with `vite preview` instead of the dev server, e.g. to measure
// behaviour without React StrictMode's dev-only double effects. Build it first:
//   npx vite build --outDir e2e/.preview-dist --emptyOutDir
const preview = process.env.E2E_PREVIEW === '1';
const PORT = preview ? 5189 : 5188;

export default defineConfig({
  testDir: '.',
  timeout: 60000,
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${PORT}`, headless: true, viewport: { width: 1366, height: 768 } },
  webServer: {
    command: preview
      ? `npx vite preview --outDir e2e/.preview-dist --host 127.0.0.1 --port ${PORT} --strictPort`
      : `npx vite --host 127.0.0.1 --port ${PORT} --strictPort`,
    cwd: '..',
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 120000,
  },
});
