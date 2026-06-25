import { Menu, ipcMain, BrowserWindow, shell, clipboard } from 'electron'

type Payload = Record<string, string | undefined>

// All other menu types have been migrated to the React ContextMenu:
// resource/sidebar-project → Sidebar.tsx + ResourceCard.tsx · project →
// useProjectContextMenu · project-view-empty/type-group → ProjectPage.tsx ·
// group-* → Sidebar.tsx + GroupView.tsx · linked-path → LinkedFilesList.tsx ·
// tag-* → AllTags.tsx. Their native builders (which also mutated the DB from
// main, bypassing the data-event emit discipline) were deleted with the
// live-updates work — see audit/live-updates-design.md §8.
export function registerContextMenuHandlers(): void {
  ipcMain.on('contextmenu:show', (event, payload: Payload) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return

    switch (payload.type) {
      case 'sidebar-list-empty':
        buildSidebarListEmptyMenu(event.sender, win)
        break
      case 'url-field':
        buildUrlFieldMenu(event.sender, win, payload.url!)
        break
    }
  })
}

// ── Sidebar list-view empty space menu ───────────────────────────────────────

function buildSidebarListEmptyMenu(
  sender: Electron.WebContents,
  win: BrowserWindow,
): void {
  const menu = Menu.buildFromTemplate([
    {
      label: 'New project',
      click: () => sender.send('contextmenu:action', { action: 'sidebar-list:new-project', id: '' }),
    },
    { type: 'separator' },
    {
      label: 'Expand all',
      click: () => sender.send('contextmenu:action', { action: 'sidebar-list:expand-all', id: '' }),
    },
    {
      label: 'Collapse all',
      click: () => sender.send('contextmenu:action', { action: 'sidebar-list:collapse-all', id: '' }),
    },
  ])
  menu.popup({ window: win })
}

// ── URL field pill menu ───────────────────────────────────────────────────────

function buildUrlFieldMenu(
  sender: Electron.WebContents,
  win: BrowserWindow,
  url: string,
): void {
  const menu = Menu.buildFromTemplate([
    {
      label: 'Open URL',
      click: () => shell.openExternal(url),
    },
    { type: 'separator' },
    {
      label: 'Copy URL',
      click: () => {
        clipboard.writeText(url)
        sender.send('contextmenu:action', { action: 'copy-notification', id: '', extra: { text: url } })
      },
    },
  ])
  menu.popup({ window: win })
}
