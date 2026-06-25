import { execSync } from 'child_process'

export function getFileId(filePath: string): string | null {
  try {
    const output = execSync(
      `fsutil file queryfileid "${filePath}"`,
      { encoding: 'utf8', timeout: 3000 },
    )
    // Output: "File ID is 0x0000000000000000000200000000614e"
    const match = output.match(/0x([0-9a-fA-F]+)/)
    return match ? match[1].toLowerCase() : null
  } catch {
    return null
  }
}

// Extracts the last Windows absolute path from fsutil queryfilenamebyid output.
// The output can contain extra text before the actual path, e.g.:
//   "C:\A random link name to this file is \\?\C:\Posao\Projekti\file.txt"
// The regex finds all drive-letter paths and returns the last (most specific) one.
function sanitizeFsutilOutput(raw: string): string | null {
  const matches = raw.match(/[A-Za-z]:\\[^\n\r"]+/g)
  if (!matches || matches.length === 0) return null
  return matches[matches.length - 1].trim()
}

export function findFileByFileId(fileId: string, driveLetter: string): string | null {
  try {
    const paddedId = fileId.padStart(16, '0')
    const output = execSync(
      `fsutil file queryfilenamebyid ${driveLetter}: 0x${paddedId}`,
      { encoding: 'utf8', timeout: 5000 },
    )
    return sanitizeFsutilOutput(output)
  } catch {
    return null
  }
}
