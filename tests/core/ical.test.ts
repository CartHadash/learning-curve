import { describe, expect, it } from 'vitest'
import { parseIcal, upcoming } from '../../src/core/today/ical'

// A made-up feed in the shape school platforms export.
const FEED = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:a1',
  'SUMMARY:Business IA draft',
  'DTSTART;VALUE=DATE:20261120',
  'DESCRIPTION:Submit the first draft of the IA\\, with the research proposal at the',
  '  end.',
  'URL:https://example.invalid/a1',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:a2',
  'SUMMARY:Physics lab report',
  'DTSTART:20261124T225900Z',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:a3',
  'SUMMARY:No date at all',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:a4',
  'SUMMARY:Old essay',
  'DUE;VALUE=DATE:20261001',
  'END:VEVENT',
  'END:VCALENDAR'
].join('\r\n')

describe('parseIcal', () => {
  it('reads all-day and timed events, unfolds lines and skips events without a date', () => {
    const events = parseIcal(FEED)
    expect(events.map((e) => e.uid)).toEqual(['a1', 'a2', 'a4'])
    expect(events[0]).toEqual({
      uid: 'a1',
      title: 'Business IA draft',
      due: '2026-11-20',
      allDay: true,
      description: 'Submit the first draft of the IA, with the research proposal at the end.',
      url: 'https://example.invalid/a1'
    })
    expect(events[1]).toMatchObject({ due: '2026-11-24T22:59:00.000Z', allDay: false })
  })

  it('upcoming keeps the next N days, soonest first', () => {
    const next = upcoming(parseIcal(FEED), '2026-11-19', 14)
    expect(next.map((e) => e.uid)).toEqual(['a1', 'a2'])
    expect(upcoming(parseIcal(FEED), '2026-11-19', 3).map((e) => e.uid)).toEqual(['a1'])
  })

  it('rejects text that is not a calendar', () => {
    expect(() => parseIcal('<html>Sign in</html>')).toThrow(/calendar/)
  })

  it('a deadline with a named time zone is read in that zone', () => {
    const [e] = parseIcal(
      'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nSUMMARY:IA draft\nDTSTART;TZID=America/New_York:20261124T233000\nEND:VEVENT\nEND:VCALENDAR'
    )
    expect(e.due).toBe('2026-11-25T04:30:00.000Z')
  })

  it('a deadline just after midnight on his Mac counts on that day, not the day before', () => {
    const zone = process.env.TZ
    process.env.TZ = 'Europe/Madrid'
    const e = {
      uid: 'b',
      title: 'Essay',
      due: '2026-11-30T23:30:00.000Z', // 00:30 on 1 December in Madrid
      allDay: false,
      description: null,
      url: null
    }
    expect(upcoming([e], '2026-12-01', 14).map((x) => x.uid)).toEqual(['b'])
    process.env.TZ = zone
  })
})
