import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Dispatch, DependencyList, RefObject, SetStateAction, UIEvent } from 'react'
import { usePageStateStore } from '../store/pageStateStore'
import { useSettingsStore } from '../store/settingsStore'
import { useInvalidation } from '../utils/dataEvents'
import type { EntityType } from '../types/dataEvents'

function preserveEnabled(): boolean {
  return useSettingsStore.getState().settings.preservePageState
}

export function hasPreservedState(key: string): boolean {
  return preserveEnabled() && key in usePageStateStore.getState().values
}

export function readPreservedState<T>(key: string): T | undefined {
  if (!preserveEnabled()) return undefined
  const { values } = usePageStateStore.getState()
  return key in values ? (values[key] as T) : undefined
}

export function writePreservedState(key: string, value: unknown): void {
  if (preserveEnabled()) usePageStateStore.getState().setValue(key, value)
}

// Drop-in useState replacement whose value survives unmount while the
// "Remember page state" setting is on: restores from the session cache at
// mount and mirrors every change back into it. Behaves exactly like plain
// useState while the setting is off (cache is cleared on disable, so the
// next mount falls back to `initial`).
export function usePreservedState<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    if (hasPreservedState(key)) return usePageStateStore.getState().values[key] as T
    return typeof initial === 'function' ? (initial as () => T)() : initial
  })

  useEffect(() => {
    writePreservedState(key, value)
  }, [key, value])

  return [value, setValue]
}

// Preserves a container's scroll position across unmount. Attach `ref` and
// `onScroll` to the scrollable element and flip `ready` to true once the
// list content is actually rendered — restoring earlier would snap to top
// because the container has no height yet.
export function usePreservedScroll<E extends HTMLElement>(
  key: string,
  ready: boolean,
): { ref: RefObject<E>; onScroll: (e: UIEvent<E>) => void } {
  const ref = useRef<E>(null)
  const topRef = useRef(0)
  const restoredRef = useRef(false)
  // Capture the saved value once, before the save-on-unmount effect (or a
  // StrictMode dry-run cleanup) can overwrite the cache entry.
  const savedRef = useRef<number | undefined>(undefined)
  const initRef = useRef(false)
  if (!initRef.current) {
    initRef.current = true
    savedRef.current = readPreservedState<number>(key)
  }

  // Pre-paint restore: when the content is already rendered in the commit
  // where `ready` first holds (data served synchronously from the page-state
  // cache), apply the saved offset before the browser paints so no frame is
  // visible at scrollTop 0. If the container hasn't reached the saved offset
  // yet (content still loading), leave restoredRef unset so the rAF path
  // below retries after paint.
  useLayoutEffect(() => {
    if (!ready || restoredRef.current) return
    const saved = savedRef.current
    if (saved === undefined || saved <= 0) {
      restoredRef.current = true
      return
    }
    const el = ref.current
    if (!el) return
    el.scrollTop = saved
    if (el.scrollTop >= saved - 1) {
      restoredRef.current = true
      topRef.current = el.scrollTop
    }
  }, [ready, key])

  useEffect(() => {
    if (!ready || restoredRef.current) return
    restoredRef.current = true
    const saved = savedRef.current
    if (saved === undefined || saved <= 0) return
    // Deliberately not cancelled on cleanup: a stray frame on a detached
    // node is a no-op, while cancelling under StrictMode loses the restore.
    requestAnimationFrame(() => {
      if (ref.current) {
        ref.current.scrollTop = saved
        topRef.current = ref.current.scrollTop
      }
    })
  }, [ready, key])

  useEffect(
    () => () => {
      writePreservedState(key, topRef.current)
    },
    [key],
  )

  const onScroll = useCallback((e: UIEvent<E>) => {
    topRef.current = e.currentTarget.scrollTop
  }, [])

  return { ref, onScroll }
}

// Async fetch whose last result is mirrored into the page-state cache under
// `cacheKey`, so a preserved remount shows the previous data synchronously
// (first render == restored state) while the fresh fetch revalidates in the
// background. Pass `cacheKey: null` to disable fetching (returns null). With
// the setting off the cache is inert and this behaves like a plain
// fetch-on-mount hook. `errorFallback`, when provided, is set on fetch
// rejection (mirrors the old per-hook catch behavior).
//
// `invalidateOn` registers the fetch with the data-event invalidation
// registry: a batch touching any listed entity bumps an internal tick, which
// cancels any in-flight fetch and starts a fresh one. That cancel-and-restart
// is the race rule (design §5) in structural form — a completed fetch always
// wins because a stale one is never applied; an event during flight yields
// exactly one newer fetch. The unmounted-page case (dropping the cached
// snapshot itself) is handled by the CACHE_PREFIXES map in utils/dataEvents.
export function usePreservedFetch<T>(
  cacheKey: string | null,
  fetcher: () => Promise<T>,
  errorFallback?: T,
  invalidateOn?: EntityType[],
): T | null {
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher
  const errorFallbackRef = useRef(errorFallback)
  errorFallbackRef.current = errorFallback

  const [data, setData] = useState<T | null>(() =>
    cacheKey !== null ? (readPreservedState<T>(cacheKey) ?? null) : null,
  )

  const [tick, setTick] = useState(0)
  useInvalidation(invalidateOn ?? [], () => setTick((t) => t + 1))
  const prevKeyRef = useRef(cacheKey)

  useEffect(() => {
    const keyChanged = prevKeyRef.current !== cacheKey
    prevKeyRef.current = cacheKey
    if (cacheKey === null) {
      setData(null)
      return
    }
    // On key change, show the cached result for the new key (or nothing)
    // while revalidating; on mount this matches the initializer (no-op).
    // On an invalidation tick (same key) keep the current data visible while
    // the refetch is in flight — the cache entry was already dropped.
    if (keyChanged) setData(readPreservedState<T>(cacheKey) ?? null)
    let cancelled = false
    // Promise.resolve wrapper also catches synchronous throws from the fetcher
    Promise.resolve()
      .then(() => fetcherRef.current())
      .then((result) => {
        if (cancelled) return
        writePreservedState(cacheKey, result)
        setData(result)
      })
      .catch(() => {
        if (!cancelled && errorFallbackRef.current !== undefined) setData(errorFallbackRef.current)
      })
    return () => {
      cancelled = true
    }
  }, [cacheKey, tick])

  return data
}

// Runs `effect` only when `deps` actually change after mount — unlike a bare
// useEffect it does not fire on the initial render (or on a StrictMode
// re-run with identical deps). Used for "reset X when Y changes" effects
// that must not wipe state restored at mount.
export function useEffectOnDepChange(effect: () => void, deps: DependencyList): void {
  const prevRef = useRef<DependencyList | null>(null)
  const effectRef = useRef(effect)
  effectRef.current = effect
  useEffect(() => {
    if (prevRef.current === null) {
      prevRef.current = deps
      return
    }
    const changed = deps.length !== prevRef.current.length || deps.some((d, i) => !Object.is(d, prevRef.current![i]))
    if (changed) {
      prevRef.current = deps
      effectRef.current()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
