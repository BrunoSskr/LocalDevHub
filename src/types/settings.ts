export interface Settings {
  // Appearance
  skin: string

  // Keyboard
  hotkey: string
  homeKey: string

  // Window & Tray
  rememberWindowBounds: boolean
  minimizeButtonAction: 'tray' | 'taskbar'
  closeButtonAction: 'tray' | 'quit'
  startMinimized: boolean
  trayClickAction: 'show' | 'overlay'

  // Overlay
  overlayWidth: number
  overlayHeight: number
  overlayVerticalPosition: number
  overlayResultLimit: 3 | 5 | 8 | 10
  overlayEscBehavior: 'close' | 'clear'
  overlayEnterAction: 'open' | 'reveal'

  // Notifications — watcher
  watcherNotificationsEnabled: boolean
  watcherNotifyOnAdded: boolean
  watcherNotifyOnMissing: boolean
  watcherNotifyOnMove: boolean
  watcherNotificationDuration: number

  // Notifications — copy & clipboard
  copyNotificationsEnabled: boolean
  copyNotificationDuration: number

  // Notifications — display
  toastPosition: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'

  // Navigation
  recentItemsCount: 3 | 6 | 9 | 12
  rememberGroupExpansion: boolean
  preservePageState: boolean

  // Integrations
  launchOnLogin: boolean
  explorerContextMenu: boolean
}

export const DEFAULTS: Settings = {
  skin: 'default',
  hotkey: 'CommandOrControl+Shift+Space',
  homeKey: 'Backspace',
  rememberWindowBounds: true,
  minimizeButtonAction: 'tray',
  closeButtonAction: 'tray',
  startMinimized: false,
  trayClickAction: 'show',
  overlayWidth: 660,
  overlayHeight: 520,
  overlayVerticalPosition: 18,
  overlayResultLimit: 5,
  overlayEscBehavior: 'close',
  overlayEnterAction: 'open',
  watcherNotificationsEnabled: true,
  watcherNotifyOnAdded: true,
  watcherNotifyOnMissing: true,
  watcherNotifyOnMove: false,
  watcherNotificationDuration: 6,
  copyNotificationsEnabled: true,
  copyNotificationDuration: 3,
  toastPosition: 'bottom-right',
  recentItemsCount: 6,
  rememberGroupExpansion: true,
  preservePageState: true,
  launchOnLogin: false,
  explorerContextMenu: false,
}
