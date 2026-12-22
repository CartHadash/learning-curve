import type { TFunction } from '../../../shared/i18n'

/** An IPC error as he should read it: without Electron's "Error invoking remote method" prefix. */
export const clean = (e: unknown): string =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/** The level after the name ("HL", "A2"); core subjects and learning tracks have none. */
export const fullName = (s: { name: string; level: string | null }): string =>
  s.level &&
  s.level !== 'core' &&
  s.level !== 'track' &&
  // A name given with its level ("Maths AA HL") doesn't get it twice.
  !s.name.trim().toLowerCase().endsWith(` ${s.level.trim().toLowerCase()}`)
    ? `${s.name} ${s.level}`
    : s.name

/** "a, b and c", with "and" in `t`'s language. */
export const listing = (xs: string[], t: TFunction): string =>
  xs.length <= 1
    ? (xs[0] ?? '')
    : t('library.subjects.list_and', {
        head: xs.slice(0, -1).join(', '),
        last: xs[xs.length - 1]
      })
