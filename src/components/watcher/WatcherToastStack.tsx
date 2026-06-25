import React, { useEffect, useRef, useState } from 'react'
import { WatcherToast } from './WatcherToast'
import type { WatcherToastItem } from './WatcherToast'
import { api } from '../../utils/ipc'
import { useProjectStore } from '../../store/projectStore'
import { useTypeStore } from '../../store/typeStore'
import { useUIStore } from '../../store/uiStore'
import { useSettingsStore } from '../../store/settingsStore'
import { toastPositionClass } from '../../utils/toastPosition'

const BATCH_WINDOW_MS = 600
const STAGGER_MS = 80
const MAX_VISIBLE = 3

export function WatcherToastStack() {
  const [toasts, setToasts] = useState<WatcherToastItem[]>([])
  const queueRef = useRef<WatcherToastItem[]>([])
  const toastPosition = useSettingsStore((s) => s.settings.toastPosition)

  const setActivePage = useUIStore((s) => s.setActivePage)

  const batchCountRef = useRef(0)
  const batchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function enqueue(item: Omit<WatcherToastItem, 'entryDelay'>) {
    const entryDelay = batchCountRef.current * STAGGER_MS
    batchCountRef.current++
    if (batchTimerRef.current) clearTimeout(batchTimerRef.current)
    batchTimerRef.current = setTimeout(() => { batchCountRef.current = 0 }, BATCH_WINDOW_MS)

    const toast: WatcherToastItem = { ...item, entryDelay }

    setToasts((prev) => {
      if (prev.length < MAX_VISIBLE) return [...prev, toast]
      queueRef.current = [...queueRef.current, toast]
      return prev
    })
  }

  function dismiss(id: string) {
    setToasts((prev) => {
      const next = prev.filter((t) => t.id !== id)
      if (queueRef.current.length > 0 && next.length < MAX_VISIBLE) {
        const [first, ...rest] = queueRef.current
        queueRef.current = rest
        return [...next, { ...first, entryDelay: 0 }]
      }
      return next
    })
  }

  useEffect(() => {
    const unsub1 = api.onFileAdded((data) => {
      const s = useSettingsStore.getState().settings
      if (!s.watcherNotificationsEnabled) return
      if (!s.watcherNotifyOnAdded) return
      const project = useProjectStore.getState().projects.find((p) => p.id === data.projectId)
      const type = useTypeStore.getState().types.find((t) => t.id === data.type)
      const typeName = type?.name ?? (data.type === 'unassigned' ? 'unassigned' : data.type)
      enqueue({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        resourceId: data.resourceId,
        eventType: 'added',
        fileName: data.fileName,
        typeName,
        projectName: project?.name ?? data.projectId,
        duration: s.watcherNotificationDuration * 1000,
      })
    })

    const unsub2 = api.onFileMissing((data) => {
      const s = useSettingsStore.getState().settings
      if (!s.watcherNotificationsEnabled) return
      if (!s.watcherNotifyOnMissing) return
      const project = useProjectStore.getState().projects.find((p) => p.id === data.projectId)
      enqueue({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        eventType: 'missing',
        fileName: data.fileName,
        typeName: '',
        projectName: project?.name ?? data.projectId,
        duration: useSettingsStore.getState().settings.watcherNotificationDuration * 1000,
      })
    })

    const unsub3 = api.onFileMoved((data) => {
      const s = useSettingsStore.getState().settings
      if (!s.watcherNotificationsEnabled) return
      if (!s.watcherNotifyOnMove) return
      const project = useProjectStore.getState().projects.find((p) => p.id === data.projectId)
      enqueue({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        eventType: 'moved',
        fileName: data.fileName,
        typeName: '',
        projectName: project?.name ?? data.projectId,
        duration: useSettingsStore.getState().settings.watcherNotificationDuration * 1000,
      })
    })

    return () => { unsub1(); unsub2(); unsub3() }
  }, [])

  if (toasts.length === 0) return null

  function handleClick() {
    setActivePage('watcher')
    setToasts([])
    queueRef.current = []
  }

  return (
    <div className={`fixed ${toastPositionClass(toastPosition)} z-50 flex flex-col gap-2 pointer-events-auto`}>
      {toasts.map((t) => (
        <WatcherToast
          key={t.id}
          item={t}
          onDismiss={() => dismiss(t.id)}
          onClick={handleClick}
        />
      ))}
    </div>
  )
}
