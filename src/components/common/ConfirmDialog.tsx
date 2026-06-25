import React, { useEffect, useRef } from 'react'
import { useFocusTrap } from '../../hooks/useFocusTrap'

interface ConfirmDialogProps {
  title: string
  message: string
  confirmLabel?: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ title, message, confirmLabel = 'Delete', onConfirm, onCancel }: ConfirmDialogProps) {
  const onConfirmRef = useRef(onConfirm)
  onConfirmRef.current = onConfirm
  const onCancelRef = useRef(onCancel)
  onCancelRef.current = onCancel

  const trapRef = useFocusTrap<HTMLDivElement>(true)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancelRef.current()
      // Only fire when no button is focused — focused buttons handle their own Enter click
      if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') onConfirmRef.current()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={(e) => { if (e.target === e.currentTarget) onCancel() }}
    >
      <div ref={trapRef} role="dialog" aria-modal="true" className="bg-gray-800 border border-gray-700 w-80 flex flex-col overflow-hidden" style={{ borderRadius: 'var(--border-radius-lg)' }}>
        <div className="px-4 py-3 border-b border-gray-700">
          <h3 className="text-sm font-semibold text-gray-100">{title}</h3>
        </div>
        <div className="px-4 py-3">
          <p className="text-sm text-gray-300">{message}</p>
        </div>
        <div className="px-4 py-3 border-t border-gray-700 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-sm btn-ghost"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-3 py-1.5 text-sm btn-danger"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
