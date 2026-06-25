import { test, expect } from './fixtures/electron'

// Promoted from audit/demo-live-tags.mjs. The change is driven via IPC
// (setResourceTags — the sidebar ctx-menu/Edit code path), NOT the filesystem
// watcher, so this is DETERMINISTIC and gating. It exercises the full
// bus→coalescer→broadcaster→renderer live-invalidation path in the main window
// (All Tags) AND across to the overlay window — both open throughout.

test('tag changes propagate live to All Tags and the overlay', async ({ mainWindow, overlayWindow }) => {
  await expect(mainWindow.getByRole('button', { name: 'All Tags' })).toBeVisible()
  await mainWindow.waitForTimeout(1500) // first-run seed settle

  // Seed a project + two untagged resources.
  const seed = await mainWindow.evaluate(async () => {
    const p = await window.electronAPI.createProject({
      name: 'zz-claude-verify-proj', description: '', color: '#378ADD', groupName: '', projectTags: [],
    })
    const r1 = await window.electronAPI.createResource({
      projectId: p.id, type: 'unassigned', name: 'zz-claude-res-one', description: '', content: 'demo', extra: {},
    })
    const r2 = await window.electronAPI.createResource({
      projectId: p.id, type: 'unassigned', name: 'zz-claude-res-two', description: '', content: 'demo', extra: {},
    })
    return { pid: p.id, r1: r1.id, r2: r2.id }
  })

  // All Tags open; the tag does not exist yet.
  await mainWindow.getByRole('button', { name: 'All Tags' }).click()
  await expect.poll(() => mainWindow.evaluate(() => document.body.innerText)).toContain('All Tags')
  expect(await mainWindow.evaluate(() => document.body.innerText)).not.toContain('zz-claude-tag')

  // Overlay: arm a tag-filter query (`#`) before the tag exists → no match.
  await overlayWindow.evaluate(() => (document.querySelector('input') as HTMLInputElement | null)?.focus())
  await overlayWindow.keyboard.press('#')
  await overlayWindow.keyboard.type('zz-claude-tag')
  await overlayWindow.waitForTimeout(400)
  expect(await overlayWindow.evaluate(() => document.body.innerText)).not.toContain('zz-claude-res-one')

  // Add the tag to r1 via the sidebar-Edit IPC path while All Tags stays mounted.
  await mainWindow.evaluate((rid) => window.electronAPI.setResourceTags(rid, ['zz-claude-tag']), seed.r1)
  await expect.poll(() => mainWindow.evaluate(() => document.body.innerText), { timeout: 15_000 })
    .toContain('zz-claude-tag')

  // Tag r2 too; the overlay (open the whole time) returns BOTH resources live on
  // the next keystrokes — cross-window live propagation.
  await mainWindow.evaluate((rid) => window.electronAPI.setResourceTags(rid, ['zz-claude-tag']), seed.r2)
  await overlayWindow.evaluate(() => (document.querySelector('input') as HTMLInputElement | null)?.focus())
  for (let i = 0; i < 'zz-claude-tag'.length; i++) await overlayWindow.keyboard.press('Backspace')
  await overlayWindow.keyboard.type('zz-claude-tag')
  await expect.poll(async () => {
    const body = await overlayWindow.evaluate(() => document.body.innerText)
    return body.includes('zz-claude-res-one') && body.includes('zz-claude-res-two')
  }, { timeout: 15_000 }).toBe(true)
})
