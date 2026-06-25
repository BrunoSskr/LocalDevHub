import { describe, it, expect, vi, beforeEach } from 'vitest'

// =============================================================================
// File-identity machinery — fileId.ts (deterministic, no real fsutil subprocess)
// -----------------------------------------------------------------------------
// fileId.ts is the layer the Step 4 watcher-core tests took on faith by mocking
// ./fileId wholesale. Here we test the REAL functions, mocking only the one
// non-deterministic boundary they own: the `execSync` call into Windows
// `fsutil`. We feed controlled stdout (and forced throws) and assert the parse
// and graceful-failure behaviour the watcher's move/recovery flow relies on.
//
// The genuine NTFS property (a file's id surviving a rename) is OS behaviour,
// already smoke-covered by Step 4's moved-file-repoints real-fs test, so it is
// not repeated — this file is the deterministic parse/robustness tier only.
// =============================================================================

// fileId.ts does `import { execSync } from 'child_process'` — mock that exact
// specifier so neither getFileId nor findFileByFileId ever shells out.
const cpMock = vi.hoisted(() => ({ execSync: vi.fn() }))
vi.mock('child_process', () => ({ execSync: cpMock.execSync }))

import { getFileId, findFileByFileId } from './fileId'

beforeEach(() => {
  cpMock.execSync.mockReset()
})

describe('getFileId — fsutil queryfileid parsing', () => {
  it('extracts the hex file id from well-formed output (lowercased)', () => {
    // The shipping output format documented at fileId.ts:9.
    cpMock.execSync.mockReturnValue('\r\nFile ID is 0x0000000000000000000200000000614e\r\n')
    expect(getFileId('C:\\Posao\\file.txt')).toBe('0000000000000000000200000000614e')
  })

  it('normalises uppercase hex to lowercase', () => {
    cpMock.execSync.mockReturnValue('File ID is 0x00000000000000000002000000ABCDEF\r\n')
    expect(getFileId('C:\\Posao\\file.txt')).toBe('00000000000000000002000000abcdef')
  })

  it('invokes fsutil with the quoted path and the shipping timeout', () => {
    cpMock.execSync.mockReturnValue('File ID is 0x000000000000000000020000000000aa')
    getFileId('C:\\Posao\\my file.txt')
    expect(cpMock.execSync).toHaveBeenCalledWith(
      'fsutil file queryfileid "C:\\Posao\\my file.txt"',
      { encoding: 'utf8', timeout: 3000 },
    )
  })

  // --- graceful degradation: a bad/unavailable id must NOT crash the caller ---

  it('returns null on output with no 0x token (e.g. "file not found" text)', () => {
    cpMock.execSync.mockReturnValue('Error:  The system cannot find the file specified.\r\n')
    expect(getFileId('C:\\nope.txt')).toBeNull()
  })

  it('returns null on empty output', () => {
    cpMock.execSync.mockReturnValue('')
    expect(getFileId('C:\\empty.txt')).toBeNull()
  })

  it('returns null on garbage output', () => {
    cpMock.execSync.mockReturnValue('lorem ipsum dolor sit amet')
    expect(getFileId('C:\\garbage.txt')).toBeNull()
  })

  it('degrades gracefully (returns null, does not throw) when fsutil throws', () => {
    // access denied / non-NTFS volume / path missing → execSync throws.
    // File-id resolution failing must only disable id-based move detection for
    // that file, never bring down the watcher.
    cpMock.execSync.mockImplementation(() => {
      throw new Error('Access is denied.')
    })
    let result: string | null = 'unset'
    expect(() => {
      result = getFileId('D:\\non-ntfs\\file.txt')
    }).not.toThrow()
    expect(result).toBeNull()
  })
})

describe('findFileByFileId — fsutil queryfilenamebyid recovery lookup', () => {
  // NOTE (codebase wins): the real findFileByFileId is the *OS* lookup the
  // Step 4 watcher mocked (file_id → current path, via fsutil), NOT a DB query —
  // it never touches initTestDb. The DB-side "file_id → resource" mapping the
  // brief describes is path_file_ids (covered in pathFileIds.test.ts) and the
  // shell-path resolver findResourceIdsByShellPaths (deferred 4-tier work). So
  // we close the gap Step 4 took on faith — that the REAL function returns a
  // path on hit and null on miss — at the boundary the function actually owns.

  it('hit: extracts the recovered path from a clean fsutil result', () => {
    // The exact behaviour Step 4 simulated with `mockReturnValue(recovered)`.
    cpMock.execSync.mockReturnValue('C:\\Posao\\Projekti\\moved.txt\r\n')
    expect(findFileByFileId('0000000000abc123', 'C')).toBe('C:\\Posao\\Projekti\\moved.txt')
  })

  it('hit: strips the \\\\?\\ device prefix down to the drive-letter path', () => {
    cpMock.execSync.mockReturnValue('\\\\?\\C:\\Posao\\Projekti\\moved.txt\r\n')
    expect(findFileByFileId('abc123', 'C')).toBe('C:\\Posao\\Projekti\\moved.txt')
  })

  it('hit: returns the last drive-letter path when output carries several', () => {
    // fsutil can emit extra text/links; sanitizeFsutilOutput takes the last.
    cpMock.execSync.mockReturnValue(
      'A random link name to this file is D:\\junk\\stale.txt\r\nC:\\Posao\\real.txt\r\n',
    )
    expect(findFileByFileId('abc123', 'C')).toBe('C:\\Posao\\real.txt')
  })

  it('invokes fsutil with the drive arg and the id left-padded to 16 hex chars', () => {
    // Locks the real ('abc123', 'C') → command shape Step 4 only asserted the
    // *call args* of against the mock.
    cpMock.execSync.mockReturnValue('C:\\Posao\\x.txt')
    findFileByFileId('abc123', 'C')
    expect(cpMock.execSync).toHaveBeenCalledWith(
      'fsutil file queryfilenamebyid C: 0x0000000000abc123',
      { encoding: 'utf8', timeout: 5000 },
    )
  })

  it('miss: returns null when fsutil throws (id not found / non-NTFS / bad id)', () => {
    // The default-mock path Step 4 leaned on: null → the watcher treats it as a
    // genuine delete and marks the resource missing.
    cpMock.execSync.mockImplementation(() => {
      throw new Error('Error:  The system cannot find the file specified.')
    })
    let result: string | null = 'unset'
    expect(() => {
      result = findFileByFileId('deadbeef', 'C')
    }).not.toThrow()
    expect(result).toBeNull()
  })

  it('miss: returns null when output contains no drive-letter path', () => {
    cpMock.execSync.mockReturnValue('\r\n')
    expect(findFileByFileId('abc123', 'C')).toBeNull()
  })
})
