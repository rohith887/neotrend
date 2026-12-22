import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:5166', headless: true },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5166',
    url: 'http://127.0.0.1:5166',
    reuseExistingServer: false,
    timeout: 30000,
  },
});
