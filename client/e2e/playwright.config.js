import { defineConfig } from '@playwright/test';

// Self-contained browser checks: every /api call is stubbed in the test, so no backend or database is needed.
export default defineConfig({
  testDir: '.',
  timeout: 60000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5188', headless: true, viewport: { width: 1366, height: 768 } },
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5188 --strictPort',
    cwd: '..',
    url: 'http://127.0.0.1:5188',
    reuseExistingServer: false,
    timeout: 60000,
  },
});
