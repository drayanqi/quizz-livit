import { defineConfig } from '@playwright/test';
import { ADMIN_PASSWORD, BASE_URL } from './e2e/helpers';

const PORT = Number(BASE_URL.split(':').pop());

export default defineConfig({
  testDir: 'e2e',
  // The suite shares one server and one game at a time (INV-4): a single
  // worker keeps file order deterministic — admin → live → play — and every
  // file ends the games it created so the next one starts clean.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 45_000,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  webServer: {
    // Fresh database per run (data/ is gitignored), SPA built before start —
    // the Fastify process serves dist/web, exactly like production.
    command: 'rm -rf data/e2e && npm run build && node src/server/index.ts',
    url: `${BASE_URL}/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { ADMIN_PASSWORD, DATA_DIR: 'data/e2e', PORT: String(PORT) },
  },
});
