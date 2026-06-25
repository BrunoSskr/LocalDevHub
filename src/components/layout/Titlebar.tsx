import React, { useEffect, useState } from 'react'

function WindowButton({
  onClick,
  children,
  isClose,
}: {
  onClick: () => void
  children: React.ReactNode
  isClose?: boolean
}) {
  const [hovered, setHovered] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: 46,
        height: 32,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: 'none',
        outline: 'none',
        borderRadius: 0,
        backgroundColor: hovered ? (isClose ? '#E81123' : 'var(--clr-bg-elevated)') : 'transparent',
        color: hovered && isClose ? 'white' : 'var(--clr-text-muted)',
        fontSize: 14,
        lineHeight: 1,
        cursor: 'default',
        flexShrink: 0,
        transition: 'background-color 0.1s',
      }}
    >
      {children}
    </button>
  )
}

export function Titlebar() {
  const [isMaximized, setIsMaximized] = useState(false)

  useEffect(() => {
    const offMax = window.electronAPI.onWindowMaximized(() => setIsMaximized(true))
    const offUnmax = window.electronAPI.onWindowUnmaximized(() => setIsMaximized(false))
    return () => {
      offMax()
      offUnmax()
    }
  }, [])

  return (
    <div
      className="titlebar-drag"
      onDoubleClick={() => window.electronAPI.maximizeWindow()}
      style={{
        height: 32,
        paddingTop: isMaximized ? 8 : 0,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        overflow: 'hidden',
        backgroundColor: 'var(--clr-bg-surface)',
        borderBottom: '0.5px solid var(--color-border-tertiary)',
        userSelect: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 12, gap: 8, flex: 1, minWidth: 0 }}>
        {/* App icon — blue rounded square with white "D" */}
        <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0, pointerEvents: 'none' }}>
          <rect width="16" height="16" rx="3" fill="var(--clr-project-default)" />
          <text x="4" y="12.5" fill="white" style={{ fontSize: '11px', fontWeight: 700, fontFamily: 'system-ui, -apple-system, sans-serif' }}>D</text>
        </svg>
        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--clr-text-muted)' }}>DevHub</span>
      </div>

      <div className="titlebar-nodrag" style={{ display: 'flex' }}>
        <WindowButton onClick={() => window.electronAPI.minimizeWindow()}>
          {/* Minimize — horizontal bar */}
          <svg width="10" height="1" viewBox="0 0 10 1" fill="currentColor">
            <rect width="10" height="1" />
          </svg>
        </WindowButton>
        <WindowButton onClick={() => window.electronAPI.maximizeWindow()}>
          {isMaximized ? (
            /* Restore — two overlapping squares, inset by 0.5 to avoid stroke clipping */
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
              <rect x="2.5" y="0.5" width="7" height="7" />
              <polyline points="0.5,2.5 0.5,9.5 7.5,9.5" />
            </svg>
          ) : (
            /* Maximize — single square */
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
              <rect x="0.5" y="0.5" width="9" height="9" />
            </svg>
          )}
        </WindowButton>
        <WindowButton onClick={() => window.electronAPI.closeWindow()} isClose>
          {/* Close — ×, inset by 0.5 to avoid stroke clipping */}
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
            <line x1="0.5" y1="0.5" x2="9.5" y2="9.5" />
            <line x1="9.5" y1="0.5" x2="0.5" y2="9.5" />
          </svg>
        </WindowButton>
      </div>
    </div>
  )
}
