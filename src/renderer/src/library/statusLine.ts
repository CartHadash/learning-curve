import type { LibraryView } from '../../../shared/ipc'
import { tEn, type TFunction } from '../../../shared/i18n'

/** One sentence about what the library indexer is doing, in `t`'s language. */
export function statusLine(
  s: LibraryView['status'],
  t: TFunction = tEn,
  locale: string = 'en-GB'
): string {
  const n = (x: number): string => x.toLocaleString(locale)
  switch (s.state) {
    case 'scanning':
      return t('library.status.scanning')
    case 'indexing':
      return s.current
        ? t('library.status.indexing_file', {
            name: s.current,
            indexed: n(s.indexed),
            files: n(s.files)
          })
        : t('library.status.indexing', { indexed: n(s.indexed), files: n(s.files) })
    case 'reading-scans': {
      const total = s.scansPending + s.scansDone
      return s.current
        ? t('library.status.scans_file', { name: s.current, done: n(s.scansDone), total: n(total) })
        : t('library.status.scans', { done: n(s.scansDone), total: n(total) })
    }
    case 'paused-battery':
      return t('library.status.paused_battery')
    case 'paused-low-power':
      return t('library.status.paused_low_power')
    case 'paused-heat':
      return t('library.status.paused_heat')
    case 'idle':
      if (!s.files) return t('library.status.empty')
      return s.scansDone
        ? t('library.status.up_to_date_scans', {
            indexed: n(s.indexed),
            pages: n(s.pages),
            scans: n(s.scansDone)
          })
        : t('library.status.up_to_date', { indexed: n(s.indexed), pages: n(s.pages) })
  }
}
