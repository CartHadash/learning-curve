/**
 * Asks Spotlight, which macOS keeps up to date anyway, which PDFs in his folders mention some words.
 * Used only for files Learning Curve hasn't indexed yet; it costs nothing and returns in milliseconds.
 */
import { execFile } from 'node:child_process'
import { spotlightQuery } from '../../core/library/query'

export async function spotlight(query: string, folders: string[]): Promise<string[]> {
  const q = spotlightQuery(query)
  if (!q) return []
  const found = await Promise.all(
    folders.map(
      (folder) =>
        new Promise<string[]>((resolve) =>
          execFile(
            '/usr/bin/mdfind',
            ['-onlyin', folder, q],
            { timeout: 3_000, encoding: 'utf8' },
            // Spotlight may be off or still indexing: then it just finds nothing.
            (err, stdout) => resolve(err ? [] : stdout.split('\n').filter(Boolean))
          )
        )
    )
  )
  return found.flat()
}
