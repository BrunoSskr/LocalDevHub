// Run vitest under Electron's bundled Node (ELECTRON_RUN_AS_NODE=1) so the
// better-sqlite3 native addon — built for Electron's ABI by `postinstall`
// (electron-rebuild) — loads with no NODE_MODULE_VERSION mismatch.
//
// This gives the whole project ONE native ABI: the app and the tests both use
// the Electron-built addon, so there is no pretest/posttest rebuild dance and
// `--watch` works. Forked vitest workers spawn from this process and inherit
// ELECTRON_RUN_AS_NODE, so they too run as Node (no Electron windows/GPU).
//
// Usage: `node scripts/vitest-electron.mjs run`  /  `node scripts/vitest-electron.mjs`
import { spawn } from 'node:child_process'
import electronPath from 'electron' // default export = absolute path to the electron binary

const child = spawn(
  electronPath,
  ['node_modules/vitest/vitest.mjs', ...process.argv.slice(2)],
  { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
)
child.on('exit', (code) => process.exit(code ?? 1))
