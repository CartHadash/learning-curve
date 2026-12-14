import { describe, expect, it } from 'vitest'
import {
  deadlineRows,
  isHoliday,
  whenLabel,
  type OwnDeadline
} from '../../src/core/today/deadlines'
import type { Deadline } from '../../src/core/today/ical'
import { localDate } from '../../src/core/common/dates'
import { makeI18n } from '../../src/shared/i18n'

const toddle = (uid: string, title: string, due: string, allDay = true): Deadline => ({
  uid,
  title,
  due,
  allDay,
  description: null,
  url: null
})
const own = (
  id: number,
  title: string,
  due: string,
  subjectId: string | null = null
): OwnDeadline => ({
  id,
  title,
  due,
  subjectId
})
const MATHS = { id: 'math', name: 'Math AA HL', colour: '#A78BFA' }

describe('isHoliday', () => {
  it('recognises school holidays in English and Spanish', () => {
    for (const t of [
      'Puente (Bank Holiday)',
      'Día de la Inmaculada (Immaculate Conception Day)',
      'Winter break',
      'No school – staff training',
      'Vacaciones de Navidad',
      'Festivo local'
    ])
      expect(isHoliday(t), t).toBe(true)
  })

  it('leaves real deadlines alone', () => {
    for (const t of ['Paper 1 (02/12)', 'Physics lab report', 'Break-even worksheet'])
      expect(isHoliday(t), t).toBe(false)
  })

  it('a title that names work is a deadline even if it mentions a holiday', () => {
    for (const t of [
      'Holiday homework: Maths worksheet',
      'Summer holiday reading due',
      'Vacation assignment',
      'Día de la Ciencia project',
      'Winter break essay',
      'IA draft over the half term'
    ])
      expect(isHoliday(t), t).toBe(false)
  })

  it('knows the common Spanish and English days off', () => {
    for (const t of [
      'Día del Trabajo',
      'Fiesta Nacional de España',
      'Semana Santa',
      'Todos los Santos',
      'Half term',
      'Half-term'
    ])
      expect(isHoliday(t), t).toBe(true)
  })
})

describe('deadlineRows', () => {
  const today = '2026-12-01'
  const subjectOf = (_title: string, id: string | null): typeof MATHS | null =>
    id === 'math' ? MATHS : null

  it('keeps upcoming deadlines, soonest first, and leaves out holidays, hidden and past ones', () => {
    const rows = deadlineRows({
      toddle: [
        toddle('t1', 'Physics lab report', '2026-12-04'),
        toddle('t2', 'Puente (Bank Holiday)', '2026-12-07'),
        toddle('t3', 'Spanish oral', '2026-12-02'),
        toddle('t4', 'Old essay', '2026-11-28'),
        toddle('t5', 'Hidden thing', '2026-12-03')
      ],
      own: [own(1, 'Maths IA draft', '2026-12-01', 'math'), own(2, 'Another', '2026-12-04')],
      hidden: ['t5'],
      today,
      subjectOf
    })
    expect(rows.map((r) => r.title)).toEqual([
      'Maths IA draft',
      'Spanish oral',
      'Another',
      'Physics lab report'
    ])
    expect(rows[0]).toEqual({
      key: 'own:1',
      title: 'Maths IA draft',
      due: '2026-12-01',
      source: 'own',
      ownId: 1,
      uid: null,
      subject: MATHS
    })
    expect(rows[1]).toMatchObject({ key: 'toddle:t3', source: 'toddle', uid: 't3', ownId: null })
  })

  it('gives a timed Toddle event its day on his Mac', () => {
    const timed = new Date(2026, 11, 2, 9, 0).toISOString()
    const [row] = deadlineRows({
      toddle: [toddle('t1', 'Quiz', timed, false)],
      own: [],
      hidden: [],
      today,
      subjectOf
    })
    expect(row.due).toBe(localDate(new Date(timed)))
  })
})

describe('whenLabel', () => {
  it('says today, tomorrow, the weekday this week, else the date', () => {
    expect(whenLabel('2026-12-01', '2026-12-01')).toBe('today')
    expect(whenLabel('2026-12-02', '2026-12-01')).toBe('tomorrow')
    expect(whenLabel('2026-12-04', '2026-12-01')).toBe('Friday')
    expect(whenLabel('2026-12-18', '2026-12-01')).toBe('Fri 18 Dec')
  })
})

describe('whenLabel in Russian (Russian version, Task 5)', () => {
  const tRu = makeI18n('ru').t
  it('names a weekday this week in Russian', () => {
    expect(whenLabel('2026-12-07', '2026-12-04', tRu, 'ru')).toBe('понедельник')
  })

  it('writes a later date with a Russian month', () => {
    expect(whenLabel('2026-12-24', '2026-12-04', tRu, 'ru')).toMatch(/24 дек/)
  })

  it('keeps today’s English by default', () => {
    expect(whenLabel('2026-12-07', '2026-12-04')).toBe('Monday')
    expect(whenLabel('2026-12-24', '2026-12-04')).toBe('Thu 24 Dec')
  })
})
