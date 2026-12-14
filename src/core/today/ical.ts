/**
 * Reads deadlines from an iCal feed (Toddle's calendar subscription). Only what the Today panel
 * needs: each event's id, title, due date, description and link. Pure, for tests.
 */
import { localDate } from '../common/dates'

export interface Deadline {
  uid: string
  title: string
  /** YYYY-MM-DD for all-day events, otherwise a UTC ISO time. */
  due: string
  allDay: boolean
  description: string | null
  url: string | null
}

const unescape = (v: string): string =>
  v
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .trim()

/** The UTC time of a wall-clock time in a named zone ("America/New_York"), or null. */
function zonedToUtc(parts: number[], zone: string): number | null {
  const [y, mo, d, h, mi, s] = parts
  const wall = Date.UTC(y, mo - 1, d, h, mi, s)
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
    // How far the zone is from UTC at a moment: its wall clock then, minus the moment.
    const offset = (ms: number): number => {
      const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms
    }
    const first = wall - offset(wall)
    return wall - offset(first) // a second pass settles times near a clock change
  } catch {
    return null // an unknown zone name
  }
}

/** "20261120", "20261124T225900Z", or local "20261124T225900" (in `zone` when the event names
 * one, else in the Mac's own zone) → ISO. */
function toIso(value: string, zone?: string): { due: string; allDay: boolean } | null {
  const d = /^(\d{4})(\d{2})(\d{2})$/.exec(value)
  if (d) return { due: `${d[1]}-${d[2]}-${d[3]}`, allDay: true }
  const t = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value)
  if (!t) return null
  const zoned = !t[7] && zone ? zonedToUtc(t.slice(1, 7).map(Number), zone) : null
  const iso = `${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}${t[7] ? 'Z' : ''}`
  const ms = zoned ?? Date.parse(iso)
  return Number.isNaN(ms) ? null : { due: new Date(ms).toISOString(), allDay: false }
}

export function parseIcal(text: string): Deadline[] {
  if (!/BEGIN:VCALENDAR/i.test(text))
    throw new Error(
      "That link didn't return a calendar. Check it's the calendar subscription link."
    )
  // Lines starting with a space or tab continue the previous one (RFC 5545 folding).
  const lines = text
    .replace(/\r\n|\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
  const events: Deadline[] = []
  let cur: Record<string, string> | null = null
  for (const line of lines) {
    if (/^BEGIN:VEVENT$/i.test(line)) cur = {}
    else if (/^END:VEVENT$/i.test(line)) {
      const key = cur?.DUE !== undefined ? 'DUE' : 'DTSTART'
      const when = toIso(cur?.[key] ?? '', cur?.[`${key};TZID`])
      if (cur && when)
        events.push({
          uid: cur.UID ?? `${cur.SUMMARY}-${when.due}`,
          title: unescape(cur.SUMMARY ?? 'Untitled'),
          ...when,
          description: cur.DESCRIPTION ? unescape(cur.DESCRIPTION) : null,
          url: cur.URL ? cur.URL.trim() : null
        })
      cur = null
    } else if (cur) {
      const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(line)
      if (m) {
        const name = m[1].toUpperCase()
        cur[name] = m[3]
        const tz = /;TZID=("?)([^;:"]+)\1/i.exec(m[2])
        if (tz) cur[`${name};TZID`] = tz[2]
      }
    }
  }
  return events
}

/** Deadlines from today through the next `days` days, soonest first. */
export function upcoming(events: Deadline[], today: string, days: number): Deadline[] {
  const end = new Date(`${today}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + days)
  const last = end.toISOString().slice(0, 10)
  // A timed deadline counts on its date on his Mac, not its date in UTC.
  const day = (e: Deadline): string => (e.allDay ? e.due : localDate(new Date(e.due)))
  return events
    .filter((e) => day(e) >= today && day(e) <= last)
    .sort((a, b) => a.due.localeCompare(b.due))
}
