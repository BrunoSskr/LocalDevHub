export interface SkinMeta {
  id: string
  name: string
  description: string
  base: 'light' | 'dark'
  bgColor: string
}

export const SKIN_META: SkinMeta[] = [
  { id: 'default', name: 'Slate',        description: 'Blue-slate surfaces, DevHub classic', base: 'dark',  bgColor: '#0d1520' },
  { id: '02',      name: 'Terminal Pro', description: 'Dracula palette, monospace',            base: 'dark',  bgColor: '#1E1F29' },
  { id: '05',      name: 'Editorial',    description: 'Warm paper, rust accent',              base: 'light', bgColor: '#F9F7F4' },
  { id: '08',      name: 'Clean White',  description: 'GitHub Light palette, pill tags',      base: 'light', bgColor: '#FFFFFF' },
  { id: '14',      name: 'Notebook',     description: 'Sepia parchment, serif',               base: 'light', bgColor: '#D4C9B0' },
]

function getSkinMeta(skinId: string): SkinMeta {
  return SKIN_META.find((s) => s.id === skinId) ?? SKIN_META[0]
}

export function applySkin(skinId: string): void {
  const root = document.documentElement
  const meta = getSkinMeta(skinId)

  if (skinId === 'default') {
    root.removeAttribute('data-skin')
  } else {
    root.setAttribute('data-skin', skinId)
  }

  root.classList.remove('theme-light', 'theme-dark')
  root.classList.add(`theme-${meta.base}`)

  window.electronAPI.setWindowBackground(meta.bgColor)
}
