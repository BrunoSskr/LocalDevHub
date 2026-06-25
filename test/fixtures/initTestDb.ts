import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import type DatabaseType from 'better-sqlite3'
import { initDatabase } from '../../electron/modules/database'

// better-sqlite3 is a native CJS addon; load it the way the electron modules do
// (eval('require')) so vitest's bundler leaves it alone. Used only for the
// read-only introspection connection in file mode.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const BetterSqlite3 = eval('require')('better-sqlite3') as typeof DatabaseType

let counter = 0

export interface TestDb {
  /** ':memory:' (default) or the temp-file path (file mode). */
  path: string
  /**
   * Read-only connection for raw schema/data introspection. Present only in file
   * mode — a second connection can't attach to a private ':memory:' database, so
   * this is null for the in-memory default.
   */
  introspect: DatabaseType.Database | null
  cleanup: () => void
}

/**
 * Boot a fresh DB through the REAL schema + migration chain. This calls the real
 * `initDatabase()` from electron/modules/database — the exact mechanism
 * cascadeMap.test.ts uses — so the database module's exported functions operate
 * on this database, and the migrations under test are the ones that ship.
 *
 *  - default            → in-memory (fast, isolated; no introspection connection)
 *  - `{ file: true }`   → temp file + a read-only introspection connection
 *  - `{ seed }`         → run a seed callback (using the database module's own
 *                          functions) immediately after boot
 *
 * Re-calling reassigns the module's singleton `db`; that's how a test gets a
 * second, empty database (e.g. for an import round-trip).
 */
export function initTestDb(opts: { file?: boolean; seed?: () => void } = {}): TestDb {
  let result: TestDb

  if (opts.file) {
    const dbFile = path.join(os.tmpdir(), `devhub-test-${process.pid}-${counter++}.db`)
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(dbFile + suffix) } catch { /* nothing to clean */ }
    }
    initDatabase(dbFile)
    const introspect = new BetterSqlite3(dbFile, { readonly: true })
    result = {
      path: dbFile,
      introspect,
      cleanup() {
        try { introspect.close() } catch { /* already closed */ }
        // The module still holds the read-write handle, so on Windows the unlink
        // can lose a race — best effort; a stray temp DB is harmless.
        for (const suffix of ['', '-wal', '-shm']) {
          try { fs.unlinkSync(dbFile + suffix) } catch { /* best effort */ }
        }
      },
    }
  } else {
    initDatabase(':memory:')
    result = { path: ':memory:', introspect: null, cleanup() { /* freed with the connection */ } }
  }

  opts.seed?.()
  return result
}
