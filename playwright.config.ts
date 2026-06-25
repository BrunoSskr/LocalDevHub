import { defineConfig } from '@playwright/test'

// E2E smoke tier — launches the BUILT Electron app via Playwright's _electron
// (see e2e/fixtures/electron.ts). Deliberately decoupled from the fast vitest
// unit tier (scripts/vitest-electron.mjs); run with `npm run test:e2e`.
export default defineConfig({
  testDir: 'e2e',
  // DevHub is single-instance (tray, one userData/DB, HKCU registry,
  // requestSingleInstanceLock). Parallel app instances would lock/corrupt —
  // serial is mandatory.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  // Electron launch + first-run tutorial seeding is slower than a browser tab.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['html', { outputFolder: 'playwright-report', open: 'never' }], ['list']],
  // trace is the "see exactly what happened on failure" artifact (§5). NOTE:
  // these `use` flags do not auto-apply to a manually-launched _electron app, so
  // the fixture starts/stops tracing explicitly and attaches it on failure.
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
})
