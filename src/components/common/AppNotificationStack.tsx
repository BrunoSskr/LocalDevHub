import React, { useEffect, useRef, useState } from 'react'
import { useUIStore, type AppNotification } from '../../store/uiStore'
import { useSettingsStore } from '../../store/settingsStore'
import { toastPositionClass } from '../../utils/toastPosition'
import { XIcon } from './Icon'

const MAX_VISIBLE = 5

// ── Individual notification card ─────────────────────────────────────────────

interface CardProps {
  item: AppNotification
  entryDelay: number
  onDismiss: () => void
}

function NotificationCard({ item, entryDelay, onDismiss }: CardProps) {
  const [hovered, setHovered] = useState(false)
  const [animKey, setAnimKey] = useState(0)
  const timerRef = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => {
    timerRef.current = setTimeout(onDismiss, item.duration + entryDelay)
    return () => clearTimeout(timerRef.current)
  }, [])

  function handleMouseEnter() {
    clearTimeout(timerRef.current)
    setHovered(true)
  }

  function handleMouseLeave() {
    setHovered(false)
    setAnimKey((k) => k + 1)
    timerRef.current = setTimeout(onDismiss, item.duration)
  }

  const isWarning = item.kind === 'warning'
  const isError = item.kind === 'error'
  const isPathCopy = item.text.startsWith('Path copied:')
  const preview = isPathCopy
    ? item.text
    : item.text.length > 42 ? item.text.slice(0, 42) + '…' : item.text

  let borderColor = 'var(--clr-border)'
  let barColor = 'var(--clr-type-default)'
  let bgColor = 'var(--clr-bg-surface)'

  if (isWarning) {
    borderColor = 'color-mix(in srgb, var(--clr-accent-warn) 60%, transparent)'
    barColor = 'var(--clr-accent-warn)'
  } else if (isError) {
    borderColor = 'color-mix(in srgb, var(--color-error) 38%, transparent)'
    barColor = 'var(--color-error)'
    bgColor = 'var(--color-error-bg)'
  }

  const barDelay = animKey === 0 ? entryDelay : 0

  return (
    <div
      className="w-[320px] flex flex-col overflow-hidden cursor-pointer select-none"
      style={{
        backgroundColor: bgColor,
        border: `1px solid ${borderColor}`,
        borderRadius: 'var(--border-radius-md)',
        animation: `notification-enter 180ms ease ${entryDelay}ms both`,
      }}
      onClick={onDismiss}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {isError ? (
        <div className="flex items-start gap-2 px-3 py-2.5">
          <svg className="flex-shrink-0 mt-0.5" width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="var(--clr-accent-danger)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <div className="flex-1 min-w-0">
            <p className="text-xs text-red-300 font-medium">
              Could not open: <span className="font-normal">{preview}</span>
            </p>
            {item.detail && (
              <p className="text-micro text-red-500 mt-0.5 break-all line-clamp-2">{item.detail}</p>
            )}
          </div>
          <button
            onClick={(e) => { e.stopPropagation(); onDismiss() }}
            className="flex-shrink-0 text-red-600 hover:text-red-400 text-base leading-none ml-1"
          >×</button>
        </div>
      ) : (
        <div className="flex items-center gap-2 px-3 py-2">
          <p className="flex-1 text-xs text-gray-300 truncate">
            {isWarning ? (
              <span style={{ color: 'var(--clr-accent-warn)' }}>{preview}</span>
            ) : isPathCopy ? (
              <span className="text-gray-100 font-mono">{preview}</span>
            ) : (
              <>
                <span className="text-gray-500">Copied: </span>
                <span className="text-gray-100 font-mono">{preview}</span>
              </>
            )}
          </p>
          <button
            onClick={(e) => { e.stopPropagation(); onDismiss() }}
            className="flex-shrink-0 text-gray-600 hover:text-gray-400 leading-none p-0.5"
          >
            <XIcon size={10} />
          </button>
        </div>
      )}
      <div
        key={`bar-${item.id}-${animKey}`}
        style={{
          height: 3,
          width: '100%',
          flexShrink: 0,
          animationName: 'notification-timer',
          animationDuration: `${item.duration}ms`,
          animationTimingFunction: 'linear',
          animationFillMode: 'forwards',
          animationDelay: `${barDelay}ms`,
          backgroundColor: barColor,
          // Hidden while hovered — timer pauses, bar disappears; on leave animKey resets it
          opacity: hovered ? 0 : 1,
          transition: 'opacity 80ms ease',
        }}
        onAnimationEnd={onDismiss}
      />
    </div>
  )
}

// ── Stack ─────────────────────────────────────────────────────────────────────

export function AppNotificationStack() {
  const notifications = useUIStore((s) => s.notifications)
  const dismissNotification = useUIStore((s) => s.dismissNotification)
  const toastPosition = useSettingsStore((s) => s.settings.toastPosition)

  const queueRef = useRef<AppNotification[]>([])
  const [visible, setVisible] = useState<Array<AppNotification & { entryDelay: number }>>([])

  const batchCountRef = useRef(0)
  const batchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Sync: when notifications array gains new entries, add to visible (or queue)
  const prevIdsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const currentIds = new Set(notifications.map((n) => n.id))
    const newItems = notifications.filter((n) => !prevIdsRef.current.has(n.id))
    const removedIds = [...prevIdsRef.current].filter((id) => !currentIds.has(id))
    prevIdsRef.current = currentIds

    // Remove dismissed items from visible
    if (removedIds.length > 0) {
      setVisible((prev) => prev.filter((v) => !removedIds.includes(v.id)))
      queueRef.current = queueRef.current.filter((q) => !removedIds.includes(q.id))
    }

    // Add new items
    for (const item of newItems) {
      const entryDelay = batchCountRef.current * 80
      batchCountRef.current++
      if (batchTimerRef.current) clearTimeout(batchTimerRef.current)
      batchTimerRef.current = setTimeout(() => { batchCountRef.current = 0 }, 600)

      const withDelay = { ...item, entryDelay }
      setVisible((prev) => {
        if (prev.length < MAX_VISIBLE) return [...prev, withDelay]
        queueRef.current = [...queueRef.current, withDelay]
        return prev
      })
    }
  }, [notifications])

  function dismiss(id: string) {
    dismissNotification(id)
    setVisible((prev) => {
      const next = prev.filter((v) => v.id !== id)
      if (queueRef.current.length > 0 && next.length < MAX_VISIBLE) {
        const [first, ...rest] = queueRef.current
        queueRef.current = rest
        return [...next, { ...first, entryDelay: 0 }]
      }
      return next
    })
  }

  if (visible.length === 0) return null

  return (
    <div className={`fixed ${toastPositionClass(toastPosition)} z-50 flex flex-col gap-2 pointer-events-auto`}>
      {visible.map((item) => (
        <NotificationCard
          key={item.id}
          item={item}
          entryDelay={item.entryDelay}
          onDismiss={() => dismiss(item.id)}
        />
      ))}
    </div>
  )
}
