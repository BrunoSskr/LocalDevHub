import type { Settings } from '../types/settings'

// Maps the toastPosition setting to the fixed-corner classes shared by
// AppNotificationStack and WatcherToastStack.
export const TOAST_POSITION_CLASS: Record<Settings['toastPosition'], string> = {
  'bottom-right': 'bottom-4 right-4',
  'bottom-left': 'bottom-4 left-4',
  'top-right': 'top-4 right-4',
  'top-left': 'top-4 left-4',
}

export function toastPositionClass(position: Settings['toastPosition']): string {
  return TOAST_POSITION_CLASS[position] ?? TOAST_POSITION_CLASS['bottom-right']
}
