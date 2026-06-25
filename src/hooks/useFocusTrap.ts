import { useEffect, useRef } from 'react'

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.closest('[aria-hidden="true"]') && el.offsetWidth > 0,
  )
}

export function useFocusTrap<T extends HTMLElement>(isOpen: boolean) {
  const ref = useRef<T>(null)
  const previousFocus = useRef<Element | null>(null)

  useEffect(() => {
    if (!isOpen) return

    const el = ref.current
    previousFocus.current = document.activeElement

    // Don't steal focus if something inside is already focused (e.g. autoFocus)
    if (el && !el.contains(document.activeElement)) {
      getFocusable(el)[0]?.focus()
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Tab' || !el) return
      const focusable = getFocusable(el)
      if (focusable.length === 0) { e.preventDefault(); return }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus() }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const prev = previousFocus.current
      if (prev instanceof HTMLElement) prev.focus()
    }
  }, [isOpen])

  return ref
}
