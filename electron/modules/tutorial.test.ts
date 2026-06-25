import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'

// =============================================================================
// Tutorial system — seed / delete / restore (tutorial.ts)
// -----------------------------------------------------------------------------
// The CENTERPIECE is a data-loss guard, the direct analog of the import wipe-
// guard: deleteTutorialAssets must remove ONLY the manifested tutorial entities
// and NEVER the user's real data. A manifest-scoping slip or an over-eager
// count-0 tag cleanup could take a real resource or a shared tag, so that path
// gets the seed-tutorial-plus-user-data → delete → assert-user-data-survives
// treatment, with both sides of the count-0 tag boundary tested explicitly.
//
// Around it: the seed (copyDemoFolder + manifest + first-run gate), the
// suspend → rmSync → resume ordering (the 91251fa orchestration half — Step 7
// proved the pathTracker suspend() MECHANISM; here we test the tutorial
// ORCHESTRATION that uses it), and restore idempotency + its handle-race guard.
//
// DETERMINISM (no watcher timing):
//   - initTestDb (real schema + migrations) for rows.
//   - a temp `userData` dir for the demo-folder copy/delete (synchronous fs).
//   - a temp `appPath`/resources/tutorial as the "bundled" demo source.
//   - electron `app` mocked to point getPath('userData')/getAppPath() at those
//     temp dirs; chokidar + ./fileId mocked so seeding never watches/shells out.
//   - real settingsStore, reset per test via loadSettings on a temp file, so the
//     first-run gate and the manifest round-trip through the shipping code.
//
// SCOPE (hard): tutorial.ts + the settingsStore manifest + the delete IPC seam.
// NOT the 4-tier type/tag rules, NOT folder-move, NOT the pathTracker suspend
// mechanism (Step 7), NOT the coalescer/identity functions.
//
// CODEBASE-WINS DISCREPANCY: the prompt calls the delete IPC `settings:deleteAll`
// at ipc/settings.ts:73-74; the shipping handler is `tutorial:deleteAll`
// (ipc/settings.ts:73-74) → deleteTutorialAssets(opts). Reported, not "fixed".
// =============================================================================

// electron mock: app.getPath('userData') / getAppPath() read live from a hoisted
// mutable state object so beforeEach can repoint them at fresh temp dirs. Only
// `app` is consumed in tutorial.ts's transitive graph (watcher.ts pulls in
// ./mainWindow as a type-only import), so a minimal app stub is sufficient.
const electronState = vi.hoisted(() => ({ userData: '', appPath: '', isPackaged: false }))
vi.mock('electron', () => ({
  app: {
    getPath: (_name: string) => electronState.userData,
    getAppPath: () => electronState.appPath,
    get isPackaged() { return electronState.isPackaged },
  },
}))

// chokidar mock: an inert watcher. The tutorial tests never drive fs events —
// they only need watch() to hand back something with the chokidar surface so a
// Restore's watcherService.addFolder / pathTracker resume() don't touch real fs.
vi.mock('chokidar', () => ({
  default: {
    watch: () => ({
      on() { return this },
      add() { /* noop */ },
      unwatch() { /* noop */ },
      close() { return Promise.resolve() },
    }),
  },
}))

// fileId mock: keep createResource's getFileId off the fsutil subprocess (same
// resolved module database.ts imports), so seeding file cards never shells out.
const fileIdMock = vi.hoisted(() => ({
  getFileId: vi.fn((_path: string): string | null => null),
  findFileByFileId: vi.fn((_fileId: string, _drive: string): string | null => null),
}))
vi.mock('./fileId', () => fileIdMock)

import { initTestDb } from '../../test/fixtures/initTestDb'
import * as settingsStore from './settingsStore'
import type { TutorialManifest } from './settingsStore'
import {
  seedTutorial,
  seedTutorialIfFirstRun,
  deleteTutorialAssets,
  restoreTutorial,
  getTutorialStatus,
} from './tutorial'
import { pathTrackerService } from './pathTracker'
import { watcherService } from './watcher'
import {
  createGroup,
  createProject,
  createResource,
  setResourceTags,
  getGroups,
  getProjects,
  getProjectById,
  getResourcesByProject,
  getResourceById,
  getAllTagsWithCounts,
} from './database'

const DEMO = 'DevHub Tutorial'

let tmpRoot: string
let userDataDir: string
let appPathDir: string
let settingsFile: string

/** Lay down a "bundled" demo workspace the seeder copies from. */
function makeSourceTutorial(appDir: string): void {
  const srcDir = path.join(appDir, 'resources', 'tutorial')
  fs.mkdirSync(path.join(srcDir, 'samples'), { recursive: true })
  fs.writeFileSync(path.join(srcDir, 'README.md'), '# Demo\n')
  fs.writeFileSync(path.join(srcDir, 'samples', 'note.txt'), 'hello')
}

const demoRoot = () => path.join(userDataDir, DEMO)
const tagCount = (name: string) => getAllTagsWithCounts().find((t) => t.name === name)
const tagNames = () => getAllTagsWithCounts().map((t) => t.name)

beforeEach(() => {
  fileIdMock.getFileId.mockReset().mockReturnValue(null)
  fileIdMock.findFileByFileId.mockReset().mockReturnValue(null)

  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-tut-'))
  userDataDir = path.join(tmpRoot, 'userData')
  appPathDir = path.join(tmpRoot, 'appPath')
  fs.mkdirSync(userDataDir, { recursive: true })
  fs.mkdirSync(appPathDir, { recursive: true })
  makeSourceTutorial(appPathDir)

  electronState.userData = userDataDir
  electronState.appPath = appPathDir
  electronState.isPackaged = false

  // Reset the settingsStore singleton: an existing file is loaded so the internal
  // _tutorialSeeded / _tutorialManifest fields are reset (the non-existent-path
  // branch deliberately leaves them untouched — codebase-wins, see loadSettings).
  settingsFile = path.join(tmpRoot, 'settings.json')
  fs.writeFileSync(settingsFile, JSON.stringify({ _schemaVersion: 2 }), 'utf-8')
  settingsStore.loadSettings(settingsFile)

  initTestDb() // fresh in-memory DB through the real schema + migrations
})

afterEach(() => {
  vi.restoreAllMocks()
  pathTrackerService.stop()
  watcherService.stop()
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* best effort */ }
})

// -----------------------------------------------------------------------------
// Task 1 — seed copies the demo workspace + populates the manifest + is gated.
// -----------------------------------------------------------------------------
describe('tutorial seed + first-run gate', () => {
  it('copyDemoFolder lands the bundled files under userData/DevHub Tutorial', () => {
    seedTutorial()

    expect(fs.existsSync(path.join(demoRoot(), 'README.md'))).toBe(true)
    expect(fs.existsSync(path.join(demoRoot(), 'samples', 'note.txt'))).toBe(true)
  })

  it('populates a manifest of ids for the seeded entities, persisted to settingsStore', () => {
    const m = seedTutorial()

    expect(m.groupIds.length).toBeGreaterThan(0)
    expect(m.projectIds.length).toBeGreaterThan(0)
    expect(m.resourceIds.length).toBeGreaterThan(0)
    expect(m.tagNames.length).toBeGreaterThan(0)
    expect(m.watchFolderId).not.toBeNull()
    expect(m.folderPath).toBe(demoRoot())

    // The ids in the manifest map to real rows (the scope the delete relies on).
    expect(getProjectById(m.projectIds[0])).not.toBeNull()
    expect(getGroups().some((g) => g.id === m.groupIds[0])).toBe(true)
    expect(getResourceById(m.resourceIds[0])).not.toBeNull()
    // Every manifested resource tag was actually created in the global tags table.
    const dbTags = new Set(tagNames())
    for (const t of m.tagNames) expect(dbTags.has(t)).toBe(true)

    // saveTutorialManifest round-trips through the real settingsStore.
    expect(settingsStore.getTutorialManifest()).toMatchObject({ projectIds: m.projectIds })
  })

  it('first-run gate: seedTutorialIfFirstRun seeds once and never re-seeds', () => {
    expect(settingsStore.wasTutorialSeeded()).toBe(false)

    seedTutorialIfFirstRun()
    expect(settingsStore.wasTutorialSeeded()).toBe(true)
    const m1 = settingsStore.getTutorialManifest()!
    expect(m1.groupIds.length).toBeGreaterThan(0)
    const groupCount = getGroups().length

    // A subsequent boot: the gate short-circuits — no second copy of the workspace.
    seedTutorialIfFirstRun()
    expect(getGroups().length).toBe(groupCount)
    expect(settingsStore.getTutorialManifest()!.seededAt).toBe(m1.seededAt)
  })

  it('first-run gate is marked even when seeding throws (a broken seed never retries)', () => {
    // copyDemoFolder swallows its own errors, so to make seedTutorial throw we
    // break a DB call it depends on. createGroup is the first entity write.
    const spy = vi.spyOn(settingsStore, 'saveTutorialManifest').mockImplementation(() => {
      throw new Error('boom')
    })

    expect(() => seedTutorialIfFirstRun()).not.toThrow() // error is caught internally
    spy.mockRestore()
    expect(settingsStore.wasTutorialSeeded()).toBe(true) // gate set in the finally
  })
})

// -----------------------------------------------------------------------------
// Task 2 — deleteTutorialAssets removes ONLY tutorial assets (CENTERPIECE).
//
// Two angles:
//   A) the REAL seeder end-to-end: seed the shipping tutorial, add user data that
//      shares one of its tags, delete, and assert user data + the shared tag live.
//   B) a CONTROLLED manifest: hand-built tutorial + user rows so the count-0 tag
//      boundary is exercised crisply on BOTH sides (the subtle data-loss spot).
// -----------------------------------------------------------------------------
describe('deleteTutorialAssets spares user data (centerpiece)', () => {
  it('real seeder: deleting the tutorial leaves an independent user workspace untouched', async () => {
    const m = seedTutorial()
    expect(m.tagNames.length).toBeGreaterThanOrEqual(2)

    // A user shares ONE of the tutorial's resource tags, plus a private one.
    const sharedTag = m.tagNames[0]
    const ug = createGroup('My Real Group')
    const up = createProject({ name: 'My Real Project', groupName: 'My Real Group' })
    const ur = createResource({ projectId: up.id, type: 'note', name: 'My note', content: 'keep me' })
    setResourceTags(ur.id, [sharedTag, 'user-private'])

    // A tutorial-only tag: a manifested tag no user resource uses.
    const tutorialOnly = m.tagNames.find((t) => t !== sharedTag)!

    await deleteTutorialAssets() // no folder deletion — DB scope only

    // The user's world is intact, byte for byte.
    expect(getGroups().some((g) => g.id === ug.id)).toBe(true)
    expect(getProjectById(up.id)).not.toBeNull()
    const survivor = getResourceById(ur.id)
    expect(survivor).not.toBeNull()
    expect(survivor!.content).toBe('keep me')

    // The tutorial is gone.
    expect(getProjectById(m.projectIds[0])).toBeNull()
    expect(getGroups().some((g) => g.id === m.groupIds[0])).toBe(false)

    // Tag boundary: the shared tag survives (still on the user card); a purely
    // tutorial tag is swept; the user's private tag is never even a candidate.
    expect(tagNames()).toContain(sharedTag)
    expect(tagNames()).toContain('user-private')
    expect(tagNames()).not.toContain(tutorialOnly)
  })

  it('controlled manifest: count-0 boundary — tutorial-only tag swept, shared tag kept', async () => {
    // ── tutorial side ──
    const tg = createGroup('T-Group')
    const tp = createProject({ name: 'T-Proj', groupName: 'T-Group' })
    const r1 = createResource({ projectId: tp.id, type: 'note', name: 'R1', content: '' })
    const r2 = createResource({ projectId: tp.id, type: 'note', name: 'R2', content: '' })
    setResourceTags(r1.id, ['tut-only'])
    setResourceTags(r2.id, ['shared-tag'])

    // ── independent user side ──
    const ug = createGroup('U-Group')
    const up = createProject({ name: 'U-Proj', groupName: 'U-Group' })
    const ur = createResource({ projectId: up.id, type: 'note', name: 'UR', content: 'user data' })
    setResourceTags(ur.id, ['shared-tag', 'user-only'])

    const manifest: TutorialManifest = {
      version: 1,
      seededAt: Date.now(),
      folderPath: null,
      groupIds: [tg.id],
      projectIds: [tp.id],
      resourceIds: [r1.id, r2.id],
      tagNames: ['tut-only', 'shared-tag'],
      watchFolderId: null,
    }
    settingsStore.saveTutorialManifest(manifest)

    // Pre-delete: shared-tag sits on a tutorial card AND a user card (count 2).
    expect(tagCount('shared-tag')!.count).toBe(2)

    await deleteTutorialAssets()

    // User data fully survives.
    expect(getProjectById(up.id)).not.toBeNull()
    expect(getResourceById(ur.id)).not.toBeNull()
    expect(getResourcesByProject(up.id).map((r) => r.id)).toContain(ur.id)
    expect(getGroups().some((g) => g.id === ug.id)).toBe(true)

    // Only the manifested tutorial entities are gone.
    expect(getProjectById(tp.id)).toBeNull()
    expect(getResourceById(r1.id)).toBeNull()
    expect(getResourceById(r2.id)).toBeNull()
    expect(getGroups().some((g) => g.id === tg.id)).toBe(false)

    // BOTH sides of the count-0 boundary:
    //   tut-only  → dropped to 0 by the cascade → removed.
    //   shared-tag → still 1 (the user card) → MUST be kept.
    //   user-only  → outside the manifest entirely → kept.
    expect(tagNames()).not.toContain('tut-only')
    expect(tagNames()).toContain('shared-tag')
    expect(tagCount('shared-tag')!.count).toBe(1)
    expect(tagNames()).toContain('user-only')
  })

  it('a tutorial group never adopts a user group of the same name (scoping by id)', () => {
    // groups.name is UNIQUE; the seeder renames its group rather than reuse the
    // user's, so the manifest scopes the delete by a DISTINCT id — a same-named
    // user group is left out of scope. Pinned as part of the data-loss guard.
    createGroup('DevHub Basics') // pretend the user already owns this name
    const userGroupId = getGroups().find((g) => g.name === 'DevHub Basics')!.id

    const m = seedTutorial()

    // The seeded group got a distinct id (and a disambiguated name).
    expect(m.groupIds).not.toContain(userGroupId)
    expect(getGroups().some((g) => g.name === 'DevHub Basics (Tutorial)')).toBe(true)
  })
})

// -----------------------------------------------------------------------------
// Task 3 — delete orchestration: suspend → rmSync → resume (91251fa half).
//
// On Windows an open ReadDirectoryChangesW handle puts a removed directory into
// "delete pending" limbo, so the tutorial delete MUST release pathTracker's
// handles (await suspend()) BEFORE fs.rmSync, then resume() after. The suspend
// window tears the watcher down — a blind spot for real file changes — so only
// the rmSync may sit inside it; the heavy DB deletion runs BEFORE suspend.
// -----------------------------------------------------------------------------
describe('deleteTutorialAssets handle ordering (91251fa orchestration half)', () => {
  function seedDeletableFolder(): { projectId: string; folderPath: string } {
    const folderPath = path.join(userDataDir, DEMO)
    fs.mkdirSync(folderPath, { recursive: true })
    fs.writeFileSync(path.join(folderPath, 'f.txt'), 'x')
    const tg = createGroup('TG')
    const tp = createProject({ name: 'TP', groupName: 'TG' })
    const manifest: TutorialManifest = {
      version: 1,
      seededAt: Date.now(),
      folderPath,
      groupIds: [tg.id],
      projectIds: [tp.id],
      resourceIds: [],
      tagNames: [],
      watchFolderId: null,
    }
    settingsStore.saveTutorialManifest(manifest)
    return { projectId: tp.id, folderPath }
  }

  it('awaits suspend() (handle release) before rmSync, resumes after, with a TIGHT window', async () => {
    const { projectId } = seedDeletableFolder()

    const order: string[] = []
    let projectGoneAtSuspend: boolean | null = null
    let releaseSuspend!: () => void

    const suspendSpy = vi.spyOn(pathTrackerService, 'suspend').mockImplementation(() => {
      order.push('suspend')
      // The expensive DB deletions must already be done — only rmSync is allowed
      // inside the suspend window (the watcher-down blind spot).
      projectGoneAtSuspend = getProjectById(projectId) === null
      return new Promise<void>((res) => { releaseSuspend = res })
    })
    const resumeSpy = vi.spyOn(pathTrackerService, 'resume').mockImplementation(() => { order.push('resume') })
    const rmSpy = vi.spyOn(fs, 'rmSync').mockImplementation(() => { order.push('rmSync') })

    const pending = deleteTutorialAssets({ deleteFolder: true })

    // suspend() was issued and is still in flight: rmSync MUST be gated behind it.
    await Promise.resolve()
    await Promise.resolve()
    expect(order).toEqual(['suspend'])
    expect(rmSpy).not.toHaveBeenCalled()

    releaseSuspend() // the OS handle is now released
    await pending

    expect(order).toEqual(['suspend', 'rmSync', 'resume']) // tight: only rmSync between
    expect(projectGoneAtSuspend).toBe(true)
    expect(suspendSpy).toHaveBeenCalledTimes(1)
    expect(resumeSpy).toHaveBeenCalledTimes(1)
  })

  it('resume() still runs if rmSync throws (the suspend window is always closed)', async () => {
    seedDeletableFolder()

    const resumeSpy = vi.spyOn(pathTrackerService, 'resume')
    // rmSync throws a NON-transient error so withFsRetry does not retry; the
    // delete must still resume the watcher (the rmSync is wrapped in try/finally).
    vi.spyOn(fs, 'rmSync').mockImplementation(() => {
      const e = new Error('ENOSPC') as NodeJS.ErrnoException
      e.code = 'ENOSPC'
      throw e
    })

    await expect(deleteTutorialAssets({ deleteFolder: true })).resolves.toBeTruthy()
    expect(resumeSpy).toHaveBeenCalledTimes(1)
  })
})

// -----------------------------------------------------------------------------
// Task 4 — restoreTutorial idempotency + the restore handle-race guard.
//
// restoreTutorial = re-run the seeder, but never a second copy: if the manifest
// still lists live assets it's a no-op. The handle-race: a restore right after a
// delete-with-folder can hit "delete-pending" EPERM/EIO recreating the folder, so
// copyDemoFolder retries those transient codes (withFsRetry) — and ONLY those.
// -----------------------------------------------------------------------------
describe('restoreTutorial idempotency', () => {
  it('a second restore while assets are present adds no duplicate entities', () => {
    const s1 = restoreTutorial()
    expect(s1.present).toBe(true)
    const groups1 = getGroups().length
    const projects1 = getProjects().length
    const m1 = settingsStore.getTutorialManifest()!

    const s2 = restoreTutorial() // still present → no-op, never a second copy
    expect(s2.present).toBe(true)
    expect(getGroups().length).toBe(groups1)
    expect(getProjects().length).toBe(projects1)
    // The manifest is not re-minted: same seededAt, same ids.
    const m2 = settingsStore.getTutorialManifest()!
    expect(m2.seededAt).toBe(m1.seededAt)
    expect(m2.resourceIds).toEqual(m1.resourceIds)
  })

  it('restore re-seeds with FRESH ids after a delete (manifest + rows consistent)', async () => {
    const first = seedTutorial()
    await deleteTutorialAssets()
    expect(getTutorialStatus().present).toBe(false)

    const status = restoreTutorial()
    expect(status.present).toBe(true)
    const m = settingsStore.getTutorialManifest()!
    expect(m.projectIds.length).toBeGreaterThan(0)
    // Brand-new ids — none of the deleted projects' ids reappear.
    expect(m.projectIds.some((id) => first.projectIds.includes(id))).toBe(false)
    // Manifest and rows agree (every listed project exists).
    for (const id of m.projectIds) expect(getProjectById(id)).not.toBeNull()
  })

  it('handle-race: copyDemoFolder retries a transient EPERM and still lands the folder', () => {
    // Model Windows delete-pending limbo: the first cpSync into the recreated dir
    // fails EPERM; withFsRetry's backoff lets the retry succeed.
    const realCp = fs.cpSync.bind(fs)
    let calls = 0
    vi.spyOn(fs, 'cpSync').mockImplementation(((src: string, dest: string, opts?: fs.CopySyncOptions) => {
      calls++
      if (calls === 1) {
        const e = new Error('EPERM, operation not permitted') as NodeJS.ErrnoException
        e.code = 'EPERM'
        throw e
      }
      return realCp(src, dest, opts)
    }) as typeof fs.cpSync)

    seedTutorial() // triggers copyDemoFolder

    expect(calls).toBeGreaterThanOrEqual(2) // it retried, did not give up
    expect(fs.existsSync(path.join(demoRoot(), 'README.md'))).toBe(true) // and the copy landed
  })

  it('the retry is SCOPED to handle-race codes: a non-transient error is not retried', () => {
    // ENOSPC ∉ TRANSIENT_FS_CODES → withFsRetry fails fast; copyDemoFolder swallows
    // the throw (degrades gracefully) but makes exactly ONE attempt. This bounds
    // the guard so it can't mask a genuine, persistent failure behind 4 retries.
    let calls = 0
    vi.spyOn(fs, 'cpSync').mockImplementation((() => {
      calls++
      const e = new Error('ENOSPC, no space left on device') as NodeJS.ErrnoException
      e.code = 'ENOSPC'
      throw e
    }) as typeof fs.cpSync)

    expect(() => seedTutorial()).not.toThrow()
    expect(calls).toBe(1)
  })
})
