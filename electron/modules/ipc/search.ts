import { ipcMain } from 'electron'
import { searchResources } from '../database'

export function registerSearchHandlers(): void {
  ipcMain.handle('search:query', (_, query, filters) => searchResources(query, filters))
}
