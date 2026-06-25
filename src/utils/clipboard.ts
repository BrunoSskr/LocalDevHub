import { api } from './ipc'
import { useUIStore } from '../store/uiStore'

export async function copyWithNotification(text: string): Promise<void> {
  if (!text) return
  await api.copyToClipboard(text)
  useUIStore.getState().showCopyNotification(text)
}

export async function copyPathsWithNotification(paths: string[]): Promise<void> {
  if (!paths.length) return
  await api.copyToClipboard(paths.join('\n'))
  const notification = paths.length === 1
    ? `Path copied: ${paths[0]}`
    : `Copied: ${paths.length} paths`
  useUIStore.getState().showCopyNotification(notification)
}
