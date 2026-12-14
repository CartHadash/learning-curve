/**
 * The Deadlines list (final-version design §5.5): Toddle's deadlines and the ones he adds himself,
 * from today on, soonest first. School holidays from the calendar are not deadlines, and a Toddle
 * item he marked "Not a deadline" stays out. Pure, for tests.
 */
import { tEn, type TFunction } from '../../shared/i18n'
import { DEFAULT_LOCALE, dueDay, shortDay } from '../common/dates'
import type { Deadline } from './ical'

/** A deadline he added himself. */
export interface OwnDeadline {
  id: number
  title: string
  /** YYYY-MM-DD. */
  due: string
  subjectId: string | null
}

export interface DeadlineRow {
  /** "toddle:<uid>" or "own:<id>". */
  key: string
  title: string
  /** YYYY-MM-DD, the day on his Mac. */
  due: string
  source: 'toddle' | 'own'
  ownId: number | null
  uid: string | null
  subject: { id: string; name: string; colour: string } | null
}

/**
 * Titles that mark a day off rather than work due, in English and Spanish. Matched without case
 * or accents. "Break" counts only as a named break ("winter break"), so "Break-even" is safe.
 */
export const HOLIDAY_PATTERNS: RegExp[] = [
  /\bholidays?\b/,
  /\bvacations?\b/,
  /\b(winter|spring|summer|autumn|fall|easter|christmas|half[- ]term|mid[- ]term|october|february|semester|term) break\b/,
  /^\W*half[- ]term\W*$/,
  /\bno school\b/,
  /\bschool closed\b/,
  /\bday off\b/,
  /\bfestivos?\b/,
  /\bfiesta\b/,
  /\bpuente\b/,
  /\bvacaciones\b/,
  /\bsemana santa\b/,
  /\btodos los santos\b/,
  /\bdia (de|del) (la|los|las|el|san|santa|todos|trabajo|reyes|andalucia|madrid)?\b/,
  /\binmaculada\b/,
  /\bconstitucion\b/,
  /\bno lectivo\b/
]

/**
 * Words that mean there is work to hand in. A title with one of these is a deadline even when it
 * names a holiday ("Holiday homework", "Winter break essay"): hiding real work is the worst
 * mistake this list can make, so it never wins over these.
 */
export const WORK_PATTERNS: RegExp[] = [
  /\b(homework|assignment|due|reading|worksheet|project|essay|task|submit|submission|ia|ee|tok|draft|test|quiz|exam|paper|report|presentation|oral|deberes|tarea|trabajo de|proyecto|examen|entrega)\b/
]

const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function isHoliday(title: string): boolean {
  const t = plain(title)
  if (WORK_PATTERNS.some((p) => p.test(t))) return false
  return HOLIDAY_PATTERNS.some((p) => p.test(t))
}

export function deadlineRows(input: {
  toddle: Deadline[]
  own: OwnDeadline[]
  hidden: string[]
  today: string
  subjectOf: (title: string, subjectId: string | null) => DeadlineRow['subject']
  /** The subject he chose for a Toddle item, by uid; '' means he chose none (2026-12-07). */
  toddleSubjects?: Readonly<Record<string, string>>
}): DeadlineRow[] {
  const hidden = new Set(input.hidden)
  const chosen = input.toddleSubjects ?? {}
  // His choice wins over the guess from the title, "no subject" included.
  const toddleSubject = (d: Deadline): DeadlineRow['subject'] =>
    Object.hasOwn(chosen, d.uid)
      ? chosen[d.uid]
        ? input.subjectOf(d.title, chosen[d.uid])
        : null
      : input.subjectOf(d.title, null)
  const rows: DeadlineRow[] = [
    ...input.toddle
      .filter((d) => !hidden.has(d.uid) && !isHoliday(d.title))
      .map((d) => ({
        key: `toddle:${d.uid}`,
        title: d.title,
        due: d.allDay ? d.due.slice(0, 10) : dueDay(d.due),
        source: 'toddle' as const,
        ownId: null,
        uid: d.uid,
        subject: toddleSubject(d)
      })),
    ...input.own.map((d) => ({
      key: `own:${d.id}`,
      title: d.title,
      due: d.due,
      source: 'own' as const,
      ownId: d.id,
      uid: null,
      subject: input.subjectOf(d.title, d.subjectId)
    }))
  ]
  return rows
    .filter((r) => r.due >= input.today)
    .sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title))
}

const utc = (d: string): Date => new Date(`${d}T00:00:00Z`)

/**
 * "today", "tomorrow", the weekday within the next six days, else "Fri 18 Dec". The weekday and
 * date are date formatting, left to the Russian version's dates task (Task 5).
 */
export function whenLabel(
  due: string,
  today: string,
  t: TFunction = tEn,
  locale: string = DEFAULT_LOCALE
): string {
  const days = Math.round((utc(due).getTime() - utc(today).getTime()) / 86_400_000)
  if (days === 0) return t('library.when.today')
  if (days === 1) return t('library.when.tomorrow')
  if (days > 1 && days <= 6)
    return utc(due).toLocaleDateString(locale, { timeZone: 'UTC', weekday: 'long' })
  return shortDay(due.slice(0, 10), locale)
}
