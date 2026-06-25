import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures/electron'

// Promoted from audit/demo-acceptance.mjs — the S2 scenario (rename a tag / type /
// project and watch every visible occurrence update live). Expressed as
// deterministic, IPC-driven assertions with expect.poll instead of fixed sleeps.
// This is the gating smoke: does the app boot, isolate its data, and run its core
// live-update loop. (demo-acceptance's S3 "ghost-selection prune" is deferred to a
// later increment — see the Step 1 summary.)

const SEED = {
  project: { name: 'zz-acc-project', description: '', color: '#378ADD', groupName: '', projectTags: [] },
  type: { name: 'zz-acc-type', abbreviation: 'ZAT', color: '#10b981', description: '', fields: [] },
}

test('boots, isolates userData, and propagates renames live', async ({ mainWindow, overlayWindow, userDataDir }) => {
  // App shell mounted (these nav buttons exist regardless of seeded content)
  await expect(mainWindow.getByRole('button', { name: 'All Tags', exact: true })).toBeVisible()
  await expect(mainWindow.getByRole('button', { name: 'Home', exact: true })).toBeVisible()

  // Isolation proof: the DB was created under the temp --user-data-dir, so the
  // run never touched the developer's real profile.
  expect(fs.existsSync(path.join(userDataDir, 'devhub.db'))).toBe(true)

  // Let first-run tutorial seeding settle before mutating.
  await mainWindow.waitForTimeout(1500)

  // Seed a project + custom type + typed resource with a tag, all via IPC.
  const seed = await mainWindow.evaluate(async ({ project, type }) => {
    const p = await window.electronAPI.createProject(project)
    const t = await window.electronAPI.createResourceType(type)
    const r = await window.electronAPI.createResource({
      projectId: p.id, type: t.id, name: 'zz-acc-resource', description: '', content: 'x', extra: {},
    })
    await window.electronAPI.setResourceTags(r.id, ['zz-acc-tag'])
    return { pid: p.id, tid: t.id, rid: r.id }
  }, SEED)

  // Project created via IPC appears in the sidebar live (no reload).
  await expect.poll(() => mainWindow.evaluate(() => document.body.innerText), { timeout: 15_000 })
    .toContain('zz-acc-project')

  // Open the project page through the real overlay→main navigation channel.
  await overlayWindow.evaluate((pid) => window.electronAPI.navigateTo({ kind: 'project', projectId: pid }), seed.pid)
  await expect.poll(() => mainWindow.evaluate(() => document.body.innerText), { timeout: 15_000 })
    .toContain('zz-acc-resource')
  const projectView = await mainWindow.evaluate(() => document.body.innerText)
  expect(projectView).toContain('zz-acc-tag')
  expect(projectView.toLowerCase()).toContain('zz-acc-type')

  // S2a: tag rename propagates to the resource chip live.
  const tagId = await mainWindow.evaluate(async () => {
    const tags = await window.electronAPI.getAllTags()
    return tags.find((t) => t.name === 'zz-acc-tag')?.id ?? null
  })
  expect(tagId).toBeTruthy()
  await mainWindow.evaluate((id) => window.electronAPI.renameTag(id, 'zz-acc-tag-renamed'), tagId)
  await expect.poll(() => mainWindow.evaluate(() => document.body.innerText), { timeout: 15_000 })
    .toContain('zz-acc-tag-renamed')

  // S2b: type rename propagates to the type header/badge live.
  await mainWindow.evaluate((id) =>
    window.electronAPI.updateResourceType(id, { name: 'zz-acc-type-renamed', abbreviation: 'ZRT' }), seed.tid)
  await expect.poll(async () => (await mainWindow.evaluate(() => document.body.innerText)).toLowerCase(), { timeout: 15_000 })
    .toContain('zz-acc-type-renamed')

  // S2c: project rename propagates to sidebar + view header live.
  await mainWindow.evaluate((id) => window.electronAPI.updateProject(id, { name: 'zz-acc-project-renamed' }), seed.pid)
  await expect.poll(() => mainWindow.evaluate(() => document.body.innerText), { timeout: 15_000 })
    .toContain('zz-acc-project-renamed')
})
