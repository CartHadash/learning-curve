import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { FoundFile } from '../../core/library/query'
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
 * and folders are skipped, and so are installed packages and Python virtual environments.
 */
export async function scanFolder(
  folder: string,
  limits: ScanLimits = LIMITS
): Promise<FoundFile[]> {
  const out: FoundFile[] = []
  let pdfs = 0
  let code = 0
  const full = (): boolean => pdfs >= limits.pdf && code >= limits.code
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || full()) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return // unreadable folder: skip it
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
  return out
}
