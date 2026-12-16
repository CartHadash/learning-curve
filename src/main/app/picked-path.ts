/**
 * Whether a path the window sends is a file he could have chosen or dropped: an absolute path to
 * an existing source file (a PDF, code or text), outside hidden folders and the app's own data.
 *
 * Main never sees a drop (the window turns a dropped File into its path), so it cannot keep a list
 * of paths it handed out for drops. With requests accepted only from the app's own page
 * (app-guard.ts), this check is what keeps even that page from reading ~/.ssh or the app's
 * database through "attach a file".
 */
import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, normalize, relative, sep } from 'node:path'
import { isSourceFile } from '../../core/library/text-files'

const hidden = (path: string): boolean => path.split(sep).some((part) => part.startsWith('.'))
const inside = (path: string, dir: string): boolean => {
  const r = relative(dir, path)
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

export function isPickedSource(
  path: unknown,
  refuseUnder: string[],
  /**
   * Files the app itself holds for him (his inbox's photos and PDFs, saved in its data folder):
   * named by the database, not chosen by the window, so they pass the folder check.
   */
  own?: (path: string) => boolean
): path is string {
  if (typeof path !== 'string' || !path || !isAbsolute(path) || normalize(path) !== path)
    return false
  if (!isSourceFile(path)) return false
  if (own?.(path)) {
    try {
      return statSync(path).isFile()
    } catch {
      return false
    }
  }
  if (hidden(path)) return false
  try {
    if (!statSync(path).isFile()) return false
    // Checked again where it really points, so a link cannot lead into a refused folder.
    const real = realpathSync(path)
    if (!isSourceFile(real) || hidden(real)) return false
    return !refuseUnder.some((dir) => {
      let realDir = dir
      try {
        realDir = realpathSync(dir)
      } catch {
        // A folder that does not exist yet holds nothing to protect.
      }
      return inside(real, realDir) || inside(path, dir)
    })
  } catch {
    return false
  }
}
