/**
 * How new files in watched folders become inbox items: photos that arrive within two minutes of
 * each other (in the same folder) make one item, as a set of pages of working usually does; each
 * PDF is an item of its own.
 */

export const GROUP_WINDOW_MS = 2 * 60_000

const PHOTO = /\.(jpe?g|png|webp|heic|heif)$/i

/** Whether a file name is something the inbox takes; hidden files never are. */
export function isInboxFile(name: string): 'photo' | 'pdf' | null {
  if (name.startsWith('.')) return null
  if (PHOTO.test(name)) return 'photo'
  if (/\.pdf$/i.test(name)) return 'pdf'
  return null
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

export interface NewGroup {
  /** The open item these photos join, or null for a new item. */
  itemId: number | null
  folder: string
  kind: 'photos' | 'pdf'
  paths: string[]
}

export function groupNew(
  files: Array<{ path: string; folder: string; at: number }>,
  open: Array<{ id: number; folder: string; lastAt: number }>,
  windowMs = GROUP_WINDOW_MS
): NewGroup[] {
  const groups: NewGroup[] = []
  // Photo groups that can still take photos: open items first, then ones formed here.
  const live: Array<{
    group: NewGroup | null
    itemId: number | null
    folder: string
    lastAt: number
  }> = open.map((o) => ({ group: null, itemId: o.id, folder: o.folder, lastAt: o.lastAt }))
  const sorted = [...files].sort((a, b) => a.at - b.at)
  for (const f of sorted) {
    const kind = isInboxFile(baseName(f.path))
    if (!kind) continue
    if (kind === 'pdf') {
      groups.push({ itemId: null, folder: f.folder, kind: 'pdf', paths: [f.path] })
      continue
    }
    const target = live
      .filter(
        (l) => l.folder === f.folder && f.at - l.lastAt <= windowMs && f.at >= l.lastAt - windowMs
      )
      .sort((a, b) => b.lastAt - a.lastAt)[0]
    if (target) {
      if (!target.group) {
        target.group = { itemId: target.itemId, folder: f.folder, kind: 'photos', paths: [] }
        groups.push(target.group)
      }
      target.group.paths.push(f.path)
      target.lastAt = Math.max(target.lastAt, f.at)
    } else {
      const group: NewGroup = { itemId: null, folder: f.folder, kind: 'photos', paths: [f.path] }
      groups.push(group)
      live.push({ group, itemId: null, folder: f.folder, lastAt: f.at })
    }
  }
  return groups
}
