import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { FolderScan, FoundFile } from '../../core/library/query'
import { isLibraryFile, isTextFile } from '../../core/library/text-files'

/**
 * How many PDFs and how many code files one folder may add. They are counted apart, so a big code
 * project can never push his books out of the index.
 */
export interface ScanLimits {
  pdf: number
  code: number
}
const LIMITS: ScanLimits = { pdf: 5000, code: 5000 }
const MAX_DEPTH = 12
/** Folders of installed packages, not his own work: thousands of .py files nobody studies. */
const SKIP = new Set([
  'node_modules',
  '__pycache__',
  'site-packages',
  'dist-packages',
  'anaconda3',
  'miniconda3',
  'pkgs'
])
/** A Python installation's own library folder (lib/python3.11). */
const PYTHON_LIB = /^python\d+(\.\d+)*$/

/**
 * Every PDF, Python file and notebook under `folder`, with its size and modified time. Hidden files
 * and folders are skipped, and so are installed packages and Python virtual environments. Folders
 * that can't be read (the folder itself on an unplugged drive, say) are listed as unreadable.
 */
export async function scanFolder(folder: string, limits: ScanLimits = LIMITS): Promise<FolderScan> {
  const out: FoundFile[] = []
  const unreadable: string[] = []
  let pdfs = 0
  let code = 0
  const full = (): boolean => pdfs >= limits.pdf && code >= limits.code
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || full()) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
      // The disk gives names in no fixed order: sorted, a folder past the limit keeps the same
      // files from one pass to the next instead of dropping some and reading others again.
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    } catch {
      unreadable.push(dir) // its files are kept, not removed, until it can be read again
      return
    }
    // A Python virtual environment (it has pyvenv.cfg) holds installed packages, not his code.
    if (entries.some((e) => e.isFile() && e.name === 'pyvenv.cfg')) return
    for (const e of entries) {
      if (e.name.startsWith('.') || full()) continue
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        if (!SKIP.has(e.name) && !PYTHON_LIB.test(e.name)) await walk(p, depth + 1)
      } else if (e.isFile() && isLibraryFile(e.name)) {
        const isCode = isTextFile(e.name)
        if (isCode ? code >= limits.code : pdfs >= limits.pdf) continue
        try {
          const s = await stat(p)
          out.push({ path: p, size: s.size, mtimeMs: Math.floor(s.mtimeMs) })
          if (isCode) code++
          else pdfs++
        } catch {
          // vanished while scanning
        }
      }
    }
  }
  await walk(folder, 0)
  return { files: out, unreadable }
}
