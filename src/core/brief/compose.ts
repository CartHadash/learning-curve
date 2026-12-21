/**
 * The daily brief (spec §5.7): a short notification and a Telegram message that lead with what
 * he is learning, then the exam tools' Today sections when they are on, built from his data with no model call. Written in the language of `t` with dates in `locale`
 * (English and 'en-GB' unless the main process passes its own).
 */
import { tEn, type TFunction } from '../../shared/i18n'
import { DEFAULT_LOCALE, dueDay } from '../common/dates'
import { addDays, reviewLine } from '../review/schedule'
import type { TodayView } from '../today/view'
import { isEmptyDay, smallThing, variantIndex, type LearningView } from './learning'

const date = (iso: string, locale: string, opts: Intl.DateTimeFormatOptions): string =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(locale, {
    timeZone: 'UTC',
    ...opts
  })

/** Capitalises the first letter, for a date that starts a line (Russian writes «четверг»). */
const upperFirst = (s: string): string => s.charAt(0).toLocaleUpperCase() + s.slice(1)

const daysFrom = (from: string, to: string): number =>
  Math.round((Date.parse(`${dueDay(to)}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

function when(today: string, due: string, t: TFunction, locale: string): string {
  const d = daysFrom(today, due)
  if (d <= 0) return t('main.brief.compose.today')
  if (d === 1) return t('main.brief.compose.tomorrow')
  // Russian's short month ends in a full stop («нояб.»), which reads badly before the colon.
  return upperFirst(
    date(dueDay(due), locale, {
      weekday: 'short',
      day: 'numeric',
      month: locale.startsWith('ru') ? 'long' : 'short'
    })
  )
}

/** Lowercases the first letter to run on from a colon, unless the first word is an acronym
 * ("IA draft", "GDC use") or a name with more capitals, which keep theirs. Any alphabet. */
const lowerFirst = (s: string): string =>
  s.replace(
    /^([^\p{L}\p{N}_]*)([\p{L}\p{N}_])([\p{L}\p{N}_]*)/u,
    (all: string, p: string, c: string, rest: string) =>
      /\p{Lu}/u.test(rest) ? all : p + c.toLocaleLowerCase() + rest
  )

const P = 'main.brief.learning.'

/** Each line's phrasings; the day picks one (see variantIndex). */
const LINES = {
  greeting: [`${P}greeting.a`, `${P}greeting.b`, `${P}greeting.c`],
  greeting_exam: [`${P}greeting_exam.a`, `${P}greeting_exam.b`],
  yesterday: [`${P}yesterday.a`, `${P}yesterday.b`],
  earlier: [`${P}earlier.a`, `${P}earlier.b`],
  fading_single: [`${P}fading_single.a`, `${P}fading_single.b`],
  fading: [`${P}fading.a`, `${P}fading.b`],
  fading_time: [`${P}fading_time.a`, `${P}fading_time.b`],
  lesson_step: [`${P}lesson_step.a`, `${P}lesson_step.b`],
  lesson_planning: [`${P}lesson_planning.a`, `${P}lesson_planning.b`],
  small_continue: [`${P}small_continue.a`, `${P}small_continue.b`],
  small_review: [`${P}small_review.a`, `${P}small_review.b`],
  small_next: [`${P}small_next.a`, `${P}small_next.b`],
  empty: [`${P}empty.a`, `${P}empty.b`],
  quiet: [`${P}quiet.a`, `${P}quiet.b`]
} as const
type Line = keyof typeof LINES

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

export function composeBrief(
  v: TodayView,
  l: LearningView,
  t: TFunction = tEn,
  locale: string = DEFAULT_LOCALE
): { title: string; body: string; text: string } {
  const phrase = (line: Line, opts: Record<string, unknown> = {}): string =>
    t(LINES[line][variantIndex(v.date, line, LINES[line].length)], opts)
  const and = (names: string[]): string =>
    names.length < 2
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} ${t(`${P}and`)} ${names[names.length - 1]}`
  const minutes = (count: number): string => t(`${P}minutes`, { count: reviewLine(count).minutes })

  const dateText = upperFirst(
    date(v.date, locale, { weekday: 'long', day: 'numeric', month: 'long' })
  )
  const greeting =
    l.examTools && v.daysLeft !== null
      ? phrase('greeting_exam', { date: dateText, count: v.daysLeft })
      : phrase('greeting', { date: dateText })

  const learnedLine = (): string | null => {
    if (!l.learned) return null
    const names = l.learned.names
    const list =
      names.length <= 3
        ? and(names)
        : t(`${P}more`, { list: names.slice(0, 3).join(', '), count: names.length - 3 })
    if (l.learned.day === addDays(v.date, -1)) return phrase('yesterday', { list })
    const wd = WEEKDAYS[new Date(`${l.learned.day}T12:00:00Z`).getUTCDay()]
    const table = l.learned.day === addDays(v.date, -7) ? 'on_last_day' : 'on_day'
    return phrase('earlier', { when: t(`${P}${table}.${wd}`), list })
  }
  // Exactly one idea has its own line, since Russian's "one" plural form also covers 21 and 31.
  // When the small thing is a review, that line gives the minutes, so this one leaves them out.
  const fadingLine = (): string | null => {
    const count = l.fading.count
    if (count === 0) return null
    const line = phrase(count === 1 ? 'fading_single' : 'fading', {
      count,
      names: and(l.fading.names)
    })
    if (smallThing(l) === 'review') return line
    return `${line} ${phrase('fading_time', { minutes: minutes(count) })}`
  }
  const lessonLine = (): string | null => {
    const o = l.openLesson
    if (!o) return null
    return o.step
      ? phrase('lesson_step', {
          name: o.name,
          n: o.step.n,
          total: o.step.total,
          step: o.step.title
        })
      : phrase('lesson_planning', { name: o.name })
  }
  const smallLine = (): string | null => {
    switch (smallThing(l)) {
      case 'continue':
        return phrase('small_continue', { name: l.openLesson?.name })
      case 'review':
        return phrase('small_review', { minutes: minutes(l.fading.count) })
      case 'next':
        return phrase('small_next', { name: l.nextIdea })
      default:
        return null
    }
  }

  const small = smallLine()
  const empty = isEmptyDay(l)
  const blocks = [greeting]
  if (empty) blocks.push(phrase('empty'))
  else {
    const learning = [learnedLine(), fadingLine(), lessonLine(), small].filter(Boolean)
    if (learning.length) blocks.push(learning.join('\n'))
  }

  const due: string[] = []
  if (l.examTools) {
    const soon = v.deadlines.filter((d) => daysFrom(v.date, d.due) <= 1)
    due.push(
      ...soon
        .slice(0, 2)
        .map((d) =>
          daysFrom(v.date, d.due) <= 0
            ? t('main.brief.compose.body_due_today', { title: d.title })
            : t('main.brief.compose.body_due_tomorrow', { title: d.title })
        )
    )
    if (v.deadlines.length)
      blocks.push(
        [
          t('main.brief.compose.due_soon'),
          ...v.deadlines
            .slice(0, 6)
            .map(
              (d) =>
                `• ${when(v.date, d.due, t, locale)}: ${d.title}${d.subject ? ` (${d.subject.name})` : ''}`
            )
        ].join('\n')
      )
    if (v.plan.length)
      blocks.push(
        [
          t('main.brief.compose.suggestions_heading'),
          ...v.plan.map((r, i) => `${i + 1}. ${r.title}: ${lowerFirst(r.why)}`)
        ].join('\n')
      )
    if (v.mistakes.length)
      blocks.push(
        t('main.brief.compose.watch_out', {
          list: v.mistakes
            .map((m, i) =>
              i === 0
                ? t('main.brief.compose.mistake_first', {
                    label: lowerFirst(m.label),
                    count: m.count
                  })
                : `${lowerFirst(m.label)} (${m.count})`
            )
            .join(', ')
        })
      )
  }

  const lead = small ?? (empty ? phrase('empty') : due.length ? null : phrase('quiet'))
  return {
    title: greeting,
    body: [lead, ...due].filter(Boolean).join(' · '),
    text: blocks.join('\n\n')
  }
}
