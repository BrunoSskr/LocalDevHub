import { spawnSync } from 'child_process'
import { app } from 'electron'

const KEY_FILES = 'HKCU\\Software\\Classes\\*\\shell\\DevHub'
const KEY_DIRS  = 'HKCU\\Software\\Classes\\Directory\\shell\\DevHub'

function regAdd(key: string, valueName: string | null, data: string): void {
  const args = ['add', key, '/f']
  if (valueName === null) args.push('/ve')
  else args.push('/v', valueName)
  args.push('/d', data)
  spawnSync('reg', args, { stdio: 'ignore' })
}

function regDelete(key: string): void {
  spawnSync('reg', ['delete', key, '/f'], { stdio: 'ignore' })
}

export function readShellVerbState(): boolean {
  const result = spawnSync('reg', ['query', KEY_FILES], { stdio: 'pipe' })
  return result.status === 0
}

export function registerShellVerb(): void {
  if (!app.isPackaged) return
  const exePath = process.execPath
  for (const base of [KEY_FILES, KEY_DIRS]) {
    regAdd(base, null, 'Edit in DevHub')
    regAdd(base, 'Icon', `"${exePath}",0`)
    regAdd(`${base}\\command`, null, `"${exePath}" "%1"`)
  }
}

export function unregisterShellVerb(): void {
  for (const base of [KEY_FILES, KEY_DIRS]) {
    regDelete(base)
  }
}
