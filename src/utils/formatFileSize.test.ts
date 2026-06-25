/**
 * Unit tests for the formatFileSize helper extracted from MetadataPanel.tsx.
 *
 * The function is inlined in MetadataPanel.tsx; this test file
 * imports it from a thin re-export we can add, or tests the logic directly
 * since it is a straightforward pure function.
 *
 * Run with:  npx vitest run src/utils/formatFileSize.test.ts
 */

import { describe, it, expect } from 'vitest'

// Mirror the function from MetadataPanel.tsx so tests don't need to
// import the React component (which would drag in Electron globals).
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

describe('formatFileSize', () => {
  it('formats byte-range values correctly', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(1)).toBe('1 B')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(1023)).toBe('1023 B')
  })

  it('transitions to KB at exactly 1024 bytes', () => {
    expect(formatFileSize(1024)).toBe('1.0 KB')
  })

  it('formats KB-range values correctly', () => {
    expect(formatFileSize(1024 * 12.4)).toMatch(/^12\.\d KB$/)
    expect(formatFileSize(1024 * 50)).toBe('50.0 KB')
    expect(formatFileSize(1024 * 1023)).toBe('1023.0 KB')
  })

  it('transitions to MB at exactly 1 MiB', () => {
    expect(formatFileSize(1024 * 1024)).toBe('1.0 MB')
  })

  it('formats MB-range values correctly', () => {
    expect(formatFileSize(1024 * 1024 * 2.4)).toMatch(/^2\.\d MB$/)
    expect(formatFileSize(1024 * 1024 * 500)).toBe('500.0 MB')
  })

  it('transitions to GB at exactly 1 GiB', () => {
    expect(formatFileSize(1024 * 1024 * 1024)).toBe('1.00 GB')
  })

  it('formats GB-range values correctly', () => {
    expect(formatFileSize(1024 * 1024 * 1024 * 1.5)).toBe('1.50 GB')
    expect(formatFileSize(1024 * 1024 * 1024 * 10)).toBe('10.00 GB')
  })

  it('GB uses 2 decimal places (unlike KB/MB which use 1)', () => {
    expect(formatFileSize(1024 * 1024 * 1024 * 1.23)).toMatch(/^\d+\.\d{2} GB$/)
    expect(formatFileSize(1024 * 1024 * 100)).toMatch(/^\d+\.\d{1} MB$/)
  })

  it('spec example values from implementation doc', () => {
    // "bytes < 1024 → 512 B, KB range → 12.4 KB, MB range → 2.4 MB"
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(Math.round(12.4 * 1024))).toMatch(/^12\.\d KB$/)
    expect(formatFileSize(Math.round(2.4 * 1024 * 1024))).toMatch(/^2\.\d MB$/)
    // "1.2 GB"
    expect(formatFileSize(Math.round(1.2 * 1024 * 1024 * 1024))).toMatch(/^1\.2\d GB$/)
  })
})
