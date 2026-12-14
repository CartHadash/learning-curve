import type { TFunction } from '../../../shared/i18n'
import type { LibraryView } from '../../../shared/ipc'

const PAUSE_REASON = {
  'paused-battery': 'battery',
  'paused-low-power': 'low_power',
  'paused-heat': 'heat'
} as const

/** The sidebar's words for what the library is reading now; null when it is not reading. */
export function readingLabel(status: LibraryView['status'], t: TFunction): string | null {
  const { state, current: file } = status
  if (state === 'idle' || state === 'scanning') return null
  if (state === 'indexing') {
    return file ? t('app.sidebar.reading', { file }) : t('app.sidebar.reading_library')
  }
  if (state === 'reading-scans') {
    return file ? t('app.sidebar.reading_scans', { file }) : t('app.sidebar.reading_library')
  }
  const reason = t(`app.sidebar.pause_${PAUSE_REASON[state]}`)
  return file
    ? t('app.sidebar.reading_paused', { file, reason })
    : t('app.sidebar.reading_library_paused', { reason })
}
