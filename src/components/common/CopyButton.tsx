import React, { useCallback } from 'react'
import { copyWithNotification } from '../../utils/clipboard'

function ClipboardIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="2" width="6" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    </svg>
  )
}

interface CopyButtonProps {
  getText: () => string
  size?: number
  className?: string
  title?: string
}

export function CopyButton({ getText, size = 12, className = '', title }: CopyButtonProps) {
  const handleClick = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation()
    await copyWithNotification(getText())
  }, [getText])

  return (
    <button
      onClick={handleClick}
      title={title ?? 'Copy to clipboard'}
      className={`flex items-center justify-center text-gray-500 hover:text-gray-200 transition-none ${className}`}
    >
      <ClipboardIcon size={size} />
    </button>
  )
}
