import { defineConfig, devices } from '@playwright/test'

// End-to-end browser tests. These exist for the one thing no engine or server
// test can cover: that two real browsers, each holding their own seat, can
// actually play a game against each other through the UI.
//
// Both servers are started by Playwright so the suite is self-contained —
// `bunx playwright test` needs no `make play` running first.
// The ports can be moved (E2E_WEB_PORT, E2E_WORKER_PORT) so two checkouts can
// run the suite at once. On the same ports, reuseExistingServer would quietly
// test the other checkout's code.
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5173)
const WORKER_PORT = Number(process.env.E2E_WORKER_PORT ?? 8787)
// Per port, so two runs in one checkout don't overwrite each other's build.
const WEB_BUILD = `.vite/e2e-${WEB_PORT}`

export default defineConfig({
  testDir: './e2e',
  // NOT *.spec.ts: `bun test` claims that suffix too, and would try to run
  // these Playwright files as bun tests (they fail with "did not expect
  // test.describe() to be called here"). The two runners stay out of each
  // other's way by filename.
  testMatch: '**/*.e2e.ts',
  // Every test opens its own browsers and its own room (one Durable Object
  // each), so tests don't share anything. Fewer workers: E2E_WORKERS=2.
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 6),
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? 'list' : [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `bunx cf dev --port ${WORKER_PORT} --strictPort --bypass-lock`,
      env: { WORKER_INSPECTOR_PORT: String(WORKER_PORT + 1000) },
      // cf runs Vite in its own process group: the default SIGKILL would leave it running and hang the run.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      cwd: 'apps/worker',
      port: WORKER_PORT,
      reuseExistingServer: !process.env.CI,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      // One bundle instead of the dev server's ~150 modules per page load, which
      // was slow and, on a busy machine, slow enough to time tests out. Built in
      // development mode, so React's warnings and StrictMode stay on.
      command: `bunx vite build --outDir ${WEB_BUILD} --emptyOutDir --logLevel error && bunx vite preview --outDir ${WEB_BUILD} --port ${WEB_PORT} --strictPort`,
      env: { NODE_ENV: 'development', VITE_WORKER_PORT: String(WORKER_PORT) },
      cwd: 'apps/web',
      port: WEB_PORT,
      reuseExistingServer: !process.env.CI,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
})
