// @vitest-environment jsdom
//
// Verifies the "Remember page state when navigating" feature per page:
//  - Watcher: a deep link (pendingWatcherFolderId) overrides restored state
//  - All Tags: restored multi-select is pruned against refetched tag data
//  - Resource Types: state restores, and toggling the setting off discards
//    the cache so the next mount is fresh
//
// Pages are rendered for real (jsdom); assertions read the session cache,
// which mirrors live page state while the setting is on.
import { describe, it, expect, beforeEach, vi } from 'vitest'

const mock = vi.hoisted(() => {
  // Per-method results for window.electronAPI; unknown methods return a
  // promise that never resolves so dependent panes stay in loading state
  const data: Record<string, unknown> = {}
  const settings: Record<string, unknown> = { preservePageState: true }
  const settingsListeners: Array<(s: unknown) => void> = []
  const never = new Promise(() => {})

  const electronAPI = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'getAllSettings') return () => ({ ...settings })
        if (prop === 'updateSetting')
          return (key: string, value: unknown) => {
            settings[key] = value
            const snap = { ...settings }
            settingsListeners.forEach((cb) => cb(snap))
            return Promise.resolve()
          }
        if (prop === 'onSettingsChanged')
          return (cb: (s: unknown) => void) => {
            settingsListeners.push(cb)
            return () => {}
          }
        if (prop.startsWith('on')) return () => () => {}
        return () => (prop in data ? Promise.resolve(data[prop]) : never)
      },
    },
  )
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  ;(window as unknown as Record<string, unknown>).electronAPI = electronAPI
  if (!('ResizeObserver' in globalThis)) {
    ;(globalThis as Record<string, unknown>).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
  return { data, settings }
})

// Drag-and-drop is not under test and SortableJS needs real layout APIs
vi.mock('sortablejs', () => ({
  default: class {
    destroy() {}
  },
}))

import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import { usePageStateStore } from '../store/pageStateStore'
import { useSettingsStore } from '../store/settingsStore'
import { useUIStore } from '../store/uiStore'
import { WatcherPage } from './WatcherPage'
import { AllTags } from './AllTags'
import { Types } from './Types'

function makeFolder(id: string) {
  return {
    id,
    path: `C:/watched/${id}`,
    label: `Folder ${id}`,
    enabled: true,
    extensions: [],
    blacklist: [],
    depth: 1,
    extensionTypes: {},
    defaultType: null,
    createdAt: 0,
  }
}

let roots: Array<{ root: Root; container: HTMLElement }> = []

function renderPage(el: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(el)
  })
  roots.push({ root, container })
  return {
    container,
    unmount: () =>
      act(() => {
        root.unmount()
      }),
  }
}

async function flush(turns = 4) {
  for (let i = 0; i < turns; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
  }
}

const cache = () => usePageStateStore.getState().values

beforeEach(() => {
  // Tear down anything a previous test left mounted, then reset stores
  roots.forEach(({ root, container }) =>
    act(() => {
      root.unmount()
      container.remove()
    }),
  )
  roots = []
  usePageStateStore.getState().clearAll()
  useUIStore.getState().setPendingWatcherFolderId(null)
  mock.settings.preservePageState = true
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, preservePageState: true } }))

  mock.data.getWatchFolders = [makeFolder('A'), makeFolder('B')]
  mock.data.getWatchFolderAssignments = []
  mock.data.getAllTags = []
  mock.data.getWatcherEvents = []
  mock.data.getWatcherEventsByFolder = []
  mock.data.getGroups = []
  mock.data.search = []
  mock.data.getResourceTypes = [
    { id: 'tt1', name: 'Snippet', abbreviation: 'SN', color: '#3b82f6', description: '', fields: [], copyFieldKey: 'name', openFieldKey: null, autoTags: [], sortOrder: 0 },
  ]
  mock.data.getAllTagCategories = []
  mock.data.getAllTagsWithCategories = [{ id: 't1', name: 'alpha', count: 1, categoryId: null }]
  mock.data.getAllProjectTagCategories = []
  mock.data.getAllProjectTagsWithCategories = []
  mock.data.getAllGroupTagCategories = []
  mock.data.getAllGroupTagsWithCategories = []
})

describe('Watcher page', () => {
  it('restores cached selection and tab when no deep link is pending', async () => {
    const store = usePageStateStore.getState()
    store.setValue('watcher:selectedId', 'A')
    store.setValue('watcher:mode', 'activity')

    renderPage(React.createElement(WatcherPage))
    await flush()

    expect(cache()['watcher:selectedId']).toBe('A')
    expect(cache()['watcher:mode']).toBe('activity')
  })

  it('deep link (pendingWatcherFolderId) overrides restored selection and tab', async () => {
    const store = usePageStateStore.getState()
    store.setValue('watcher:selectedId', 'A')
    store.setValue('watcher:mode', 'activity')
    useUIStore.getState().setPendingWatcherFolderId('B')

    renderPage(React.createElement(WatcherPage))
    await flush()

    expect(cache()['watcher:selectedId']).toBe('B')
    expect(cache()['watcher:mode']).toBe('browse')
    expect(useUIStore.getState().pendingWatcherFolderId).toBeNull()
  })

  it('never restores the create wizard: cached mode maps create â†’ browse', async () => {
    renderPage(React.createElement(WatcherPage))
    await flush()
    // Open the create wizard, then leave the page with it open
    const setValueSpy = cache()
    expect(setValueSpy['watcher:mode']).toBe('browse')
    // Simulate the page writing while in create mode by checking the
    // snapshot the unmount leaves behind after entering create mode
    const addButtons = Array.from(document.querySelectorAll('button')).filter((b) => b.textContent?.includes('Add'))
    act(() => {
      addButtons[0]?.click()
    })
    await flush()
    expect(cache()['watcher:mode']).toBe('browse') // mapped, not 'create'
  })
})

describe('All Tags page', () => {
  it('prunes a restored multi-select against refetched tag data', async () => {
    usePageStateStore.getState().setValue('allTags:tagSelection', { scope: 'resource', tagIds: ['t1', 'deleted-tag'] })

    renderPage(React.createElement(AllTags))
    await flush()

    expect(cache()['allTags:tagSelection']).toEqual({ scope: 'resource', tagIds: ['t1'] })
  })

  it('drops the selection entirely when no restored tag still exists', async () => {
    usePageStateStore.getState().setValue('allTags:tagSelection', { scope: 'resource', tagIds: ['deleted-tag'] })

    renderPage(React.createElement(AllTags))
    await flush()

    expect(cache()['allTags:tagSelection']).toBeNull()
  })

  it('tag-category deep navigation (no item target) mounts cleanly with cached state', async () => {
    // AppLayout's onNavigateTo('tag-category') only calls setActivePage('allTags');
    // there is nothing item-specific to override â€” the page must simply mount
    usePageStateStore.getState().setValue('allTags:sortMode', 'alpha')
    useUIStore.getState().setActivePage('allTags')

    const { container } = renderPage(React.createElement(AllTags))
    await flush()

    expect(container.textContent).toContain('All Tags')
    expect(cache()['allTags:sortMode']).toBe('alpha')
  })
})

describe('Resource Types page', () => {
  it('restores search chips and selected type from the cache', async () => {
    const store = usePageStateStore.getState()
    store.setValue('types:searchActive', true)
    store.setValue('types:searchBar', { chips: [{ type: 'phrase', value: 'api' }], inputText: '' })
    store.setValue('types:searchTerms', ['api'])
    store.setValue('types:selectedTypeId', 'tt1')

    const { container } = renderPage(React.createElement(Types))
    await flush()

    // Restored chip is rendered in the search bar and selection survives
    expect(container.textContent).toContain('api')
    expect(cache()['types:selectedTypeId']).toBe('tt1')
    expect(cache()['types:searchActive']).toBe(true)
  })

  it('toggle off clears the cache immediately and the next mount is fresh', async () => {
    const store = usePageStateStore.getState()
    store.setValue('types:searchActive', true)
    store.setValue('types:searchBar', { chips: [{ type: 'phrase', value: 'api' }], inputText: '' })
    store.setValue('types:selectedTypeId', 'tt1')

    const first = renderPage(React.createElement(Types))
    await flush()
    first.unmount()

    await act(async () => {
      await useSettingsStore.getState().setSetting('preservePageState', false)
    })
    expect(cache()).toEqual({})

    const second = renderPage(React.createElement(Types))
    await flush()

    // Fresh mount: no restored chip, no cached writes while disabled
    expect(second.container.textContent).not.toContain('api')
    expect(cache()).toEqual({})
  })
})
