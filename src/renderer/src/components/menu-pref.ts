import { SESSION_FILTERS, type SessionFilter } from './sessionFilter'

type Store = Pick<Storage, 'getItem' | 'setItem'>
const local = (): Store => window.localStorage

/** Which lessons the sidebar shows (Teach, Practice or All), kept between launches. Anything
 * unreadable falls back to All. */
const FILTER_KEY = 'lc.sessionFilter'

export function loadSessionFilter(store: () => Store = local): SessionFilter {
  try {
    const v = store().getItem(FILTER_KEY)
    return SESSION_FILTERS.includes(v as SessionFilter) ? (v as SessionFilter) : 'all'
  } catch {
    return 'all'
  }
}

export function saveSessionFilter(filter: SessionFilter, store: () => Store = local): void {
  try {
    store().setItem(FILTER_KEY, filter)
  } catch {
    // Not remembered this time.
  }
}
