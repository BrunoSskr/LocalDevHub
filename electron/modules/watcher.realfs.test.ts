import { describe, it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import chokidar, { FSWatcher } from 'chokidar'

// =============================================================================
// Real-fs watcher smoke (tolerated-quarantine tier).
// -----------------------------------------------------------------------------
// The deterministic tier (watcher.test.ts) owns correctness with a mocked
// chokidar + fake timers. This thin tier proves the WIRING actually fires on real
// filesystem events: real temp dir + real chokidar + the shipping watcher service.
//
// Discipline (non-negotiable, per the brief): NO fixed setTimeout sleeps in
// assertions — poll-until-condition only (expect.poll), generous timeouts, and
// `retry` configured. The one non-sleep wait is awaiting chokidar's own 'ready'
// event before writing, so `ignoreInitial` does not swallow the test file — that
// is condition-driven (the event), not a fixed delay. If these prove flaky they
// move to a tagged non-gating group; they are wiring confidence, not the gate.
// =============================================================================

import { initTestDb } from '../../test/fixtures/initTestDb'
import { watcherService } from './watcher'
import {
  createProject,
  createWatchFolder,
  assignFolderToProject,
  getResourceByPath,
  getResourceById,
} from './database'

let cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  // Reverse order: release the chokidar handle (awaited) BEFORE removing the dir,
  // so Windows never hits the "delete pending" limbo this whole subsystem guards
  // against — the same ordering 91251fa enforces in production.
  for (const c of cleanups.reverse()) {
    try { await c() } catch { /* best effort cleanup */ }
  }
  cleanups = []
  vi.restoreAllMocks()
})

/**
 * Boot the real watcher on a real directory and wait for chokidar's initial scan
 * to finish (so ignoreInitial won't drop the file we then write). Returns the
 * seeded project + folder; registers the awaited handle-release cleanup.
 */
async function startRealWatcher(dir: string, tags: string[] = []) {
  const project = createProject({ name: 'RealFS' })
  const folder = createWatchFolder({ path: dir, label: 'Inbox', extensions: [], blacklist: [], depth: 99 })
  assignFolderToProject(folder.id, project.id, tags)

  // Spy ONLY to capture the real FSWatcher (the spy calls through to real chokidar)
  // so we can await its 'ready' event — no fixed sleep.
  const watchSpy = vi.spyOn(chokidar, 'watch')
  watcherService.start()
  const fsw = watchSpy.mock.results[0].value as FSWatcher
  await once(fsw, 'ready')

  cleanups.push(async () => { await watcherService.removeFolder(folder.id) })
  return { project, folder }
}

describe('real-fs watcher smoke', () => {
  it('tracks a file that appears in the watched dir', { retry: 2, timeout: 20000 }, async () => {
    initTestDb()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-watcher-'))
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }))

    const { project } = await startRealWatcher(dir, ['inbox'])

    const file = path.join(dir, 'appeared.txt')
    fs.writeFileSync(file, 'hello from a real file')

    // Poll until the watcher's add handler has created the resource — never a sleep.
    await expect
      .poll(() => getResourceByPath(project.id, file) !== null, { interval: 100, timeout: 12000 })
      .toBe(true)

    const res = getResourceByPath(project.id, file)!
    expect(res.content).toBe(file)
    expect(res.isMissing).toBe(false)
    expect(res.tags.map((t) => t.name)).toEqual(['inbox'])
  })

  it('repoints the resource when a watched file is moved into a subfolder', { retry: 2, timeout: 20000 }, async () => {
    initTestDb()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-watcher-'))
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }))
    const sub = path.join(dir, 'sub')
    fs.mkdirSync(sub)

    const { project } = await startRealWatcher(dir)

    const src = path.join(dir, 'movable.txt')
    fs.writeFileSync(src, 'x')
    await expect
      .poll(() => getResourceByPath(project.id, src) !== null, { interval: 100, timeout: 12000 })
      .toBe(true)
    const res = getResourceByPath(project.id, src)!

    // Move keeps the basename, so the unlink+add cross the watcher's move window
    // and resolve to a path update rather than a delete + create.
    const dest = path.join(sub, 'movable.txt')
    fs.renameSync(src, dest)

    await expect
      .poll(() => getResourceById(res.id)?.content === dest, { interval: 100, timeout: 12000 })
      .toBe(true)
    expect(getResourceById(res.id)!.isMissing).toBe(false)
  })
})
