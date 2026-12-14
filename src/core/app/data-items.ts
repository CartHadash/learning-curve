/**
 * What "Start fresh" moves to the Bin: the app's own database, the files it copied in, the papers
 * it printed and its page cache. His
 * library folders and iCloud files live elsewhere and are never touched.
 */
export const START_FRESH_PHRASE = 'start fresh'

/** The phrase to type, in each of the app's languages; either one confirms. */
export const START_FRESH_PHRASES = { en: START_FRESH_PHRASE, ru: 'начать заново' } as const

const ITEMS = [
  'learning-curve.db',
  'learning-curve.db-wal',
  'learning-curve.db-shm',
  'uploads',
  'telegram',
  'papers',
  'page-cache'
]

export function dataItems(dir: string, exists: (path: string) => boolean): string[] {
  return ITEMS.map((name) => `${dir}/${name}`).filter(exists)
}

export const confirmsStartFresh = (text: string): boolean =>
  (Object.values(START_FRESH_PHRASES) as string[]).includes(text.trim().toLowerCase())
