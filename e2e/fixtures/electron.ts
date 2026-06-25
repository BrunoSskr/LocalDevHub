import { test as base, _electron, expect as baseExpect, type ElectronApplication, type Page } from '@playwright/test'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'

type Fixtures = {
  userDataDir: string
  app: ElectronApplication
  mainWindow: Page
  overlayWindow: Page
}

// Mirror the window discrimination proven in audit/demo-acceptance.mjs: the built
// app opens a main window (index.html) and an overlay window (overlay.html), both
// asynchronously, so poll app.windows() by URL rather than trusting firstWindow().
async function findWindow(app: ElectronApplication, match: (url: string) => boolean): Promise<Page> {
  for (let i = 0; i < 50; i++) {
    for (const w of app.windows()) {
      if (match(w.url())) return w
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('Expected DevHub window not found within 10s (another instance holding the single-instance lock?)')
}

export const test = base.extend<Fixtures>({
  // A throwaway userData per test isolates the run from the developer's real
  // DevHub DB/settings. Verified safe: devhub.db (main.ts:234), devhub-settings.json
  // (main.ts:215) and the tutorial folder (tutorial.ts:44) all derive from
  // app.getPath('userData'), which Electron's --user-data-dir switch overrides.
  userDataDir: async ({}, use) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-e2e-'))
    await use(dir)
    // Best-effort: a watcher attached during first-run tutorial seeding can hold a
    // handle for a beat after app.close(); a leftover temp dir is harmless.
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch { /* disposable temp dir */ }
  },

  app: async ({ userDataDir }, use) => {
    // Step 0's unit runner sets ELECTRON_RUN_AS_NODE=1; if it (or NODE_OPTIONS)
    // leaked into this env the app would boot headless as Node with no windows and
    // every E2E would fail confusingly. The demos strip both — preserve that.
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.NODE_OPTIONS

    const app = await _electron.launch({
      args: [path.join(process.cwd(), 'out', 'main', 'index.js'), `--user-data-dir=${userDataDir}`],
      env,
    })
    await app.context().tracing.start({ screenshots: true, snapshots: true, sources: true })
    await use(app)
    await app.close()
  },

  mainWindow: async ({ app }, use) => {
    const win = await findWindow(app, (url) => url.includes('index.html'))
    await win.waitForLoadState('domcontentloaded')
    await use(win)
  },

  overlayWindow: async ({ app }, use) => {
    const win = await findWindow(app, (url) => url.includes('overlay'))
    await win.waitForLoadState('domcontentloaded')
    await use(win)
  },
})

// Stop tracing while the app is still alive (afterEach runs before fixture
// teardown); keep + attach the trace only on failure, so the HTML report's trace
// viewer shows per-step DOM snapshots for exactly the runs that broke.
test.afterEach(async ({ app }, testInfo) => {
  const failed = testInfo.status !== testInfo.expectedStatus
  const tracePath = failed ? testInfo.outputPath('trace.zip') : undefined
  await app.context().tracing.stop({ path: tracePath })
  if (tracePath) await testInfo.attach('trace', { path: tracePath, contentType: 'application/zip' })
})

export const expect = baseExpect
