/**
 * Everything the Today panel shows, gathered from his data (spec §5.7): Toddle deadlines, the
 * plan for today, recurring mistakes and the countdown. The Toddle feed is cached in his local
 * database, so the panel still shows deadlines when the internet is down.
 */
import type { Subject } from '../../core/subjects/types'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { MarksRepo } from '../db/marks-repo'
import type { SessionsRepo } from '../db/sessions-repo'
import type { DeadlinesRepo } from '../db/deadlines-repo'
import { deadlineRows, type DeadlineRow } from '../../core/today/deadlines'
import { isRealDate } from '../../core/common/dates'
import { parseIcal, type Deadline } from '../../core/today/ical'
import type { TodayView } from '../../core/today/view'
import { examDateFor } from '../../core/today/exam-date'
import type { StoredProfile } from '../../core/profile/profile'
export type { TodayView }
import { recommend, type RecommendInput } from '../../core/today/recommend'
import { daysBefore, recurring } from '../../core/marks/topic-stats'
import { patternLabel } from '../../core/marks/mistakes'
import { mainLocale, tMain } from '../language/i18n'

const DUE_SOON_DAYS = 14
const TRACK_DAYS = 14

type Settings = { get(key: string): string | null; set(key: string, value: string | null): void }

const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export class TodayService {
  constructor(
    private readonly deps: {
      subjects: SubjectsRepo
      marks: MarksRepo
      sessions: SessionsRepo
      settings: Settings
      /** His Toddle calendar link, decrypted, or null when not connected. */
      toddleUrl: () => string | null
      deadlines: DeadlinesRepo
      /** His setup profile, for the exam dates it noted. */
      profile?: () => StoredProfile | null
    }
  ) {}

  /** Toddle uids he marked "Not a deadline" (a broken value reads as none). */
  private hidden(): string[] {
    try {
      const v = JSON.parse(this.deps.settings.get('deadline_hidden') ?? '[]') as unknown
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  }

  /** The subjects he chose for Toddle items, by uid ('' = none); a broken value reads as none. */
  private toddleSubjects(): Record<string, string> {
    try {
      const v = JSON.parse(this.deps.settings.get('deadline_subjects') ?? '{}') as unknown
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
      return Object.fromEntries(
        Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')
      )
    } catch {
      return {}
    }
  }

  /**
   * Sets the subject of a deadline in the list (2026-12-07): his own deadline keeps it, and a
   * Toddle one keeps his choice beside the feed, where it wins over the guess from the title.
   * `key` is a row's key; null means no subject.
   */
  setDeadlineSubject(key: string, subjectId: string | null): void {
    if (subjectId !== null && !this.current(subjectId))
      throw new Error(tMain('main.brief.today.unknown_subject'))
    if (key.startsWith('toddle:') && key.length > 'toddle:'.length) {
      const uid = key.slice('toddle:'.length)
      this.deps.settings.set(
        'deadline_subjects',
        JSON.stringify({ ...this.toddleSubjects(), [uid]: subjectId ?? '' })
      )
      return
    }
    const id = key.startsWith('own:') ? Number(key.slice('own:'.length)) : NaN
    const own = this.deps.deadlines.list().find((d) => d.id === id)
    if (!own) throw new Error(tMain('main.brief.today.unknown_deadline'))
    this.deps.deadlines.update(id, { title: own.title, due: own.due, subjectId })
  }

  /**
   * A subject he has now, or null. A removed subject stays stored (re-adding it brings back its
   * lessons and marks), so a deadline keeps its link to one but shows no subject meanwhile, rather
   * than the name and colour of a subject he no longer has.
   */
  private current(id: string): Subject | null {
    return this.deps.subjects.subjects().find((s) => s.id === id) ?? null
  }

  private subjectOf(title: string, subjectId: string | null): DeadlineRow['subject'] {
    const id = subjectId ?? this.deps.subjects.matchSubject(title)
    const s = id ? this.current(id) : null
    if (!s) return null
    const name = s.level === 'HL' || s.level === 'SL' ? `${s.name} ${s.level}` : s.name
    return { id: s.id, name, colour: s.colour }
  }

  /** The Deadlines list: Toddle's and his own, from today on, holidays and hidden ones left out. */
  deadlines(today: string): DeadlineRow[] {
    return deadlineRows({
      toddle: this.cached(),
      own: this.deps.deadlines.list(),
      hidden: this.hidden(),
      today,
      subjectOf: (title, id) => this.subjectOf(title, id),
      toddleSubjects: this.toddleSubjects()
    })
  }

  private checkDeadline(
    p: { title: string; due: string; subjectId: string | null },
    today: string
  ): { title: string; due: string; subjectId: string | null } {
    const title = String(p.title ?? '').trim()
    if (!title) throw new Error(tMain('main.brief.today.say_whats_due'))
    if (title.length > 200) throw new Error(tMain('main.brief.today.too_long'))
    if (!isRealDate(String(p.due))) throw new Error(tMain('main.brief.today.choose_day'))
    if (p.due < today) throw new Error(tMain('main.brief.today.choose_later_day'))
    const subjectId = p.subjectId && this.current(p.subjectId) ? p.subjectId : null
    return { title, due: p.due, subjectId }
  }

  addDeadline(p: { title: string; due: string; subjectId: string | null }, today: string): void {
    this.deps.deadlines.add(this.checkDeadline(p, today))
  }

  updateDeadline(
    id: number,
    p: { title: string; due: string; subjectId: string | null },
    today: string
  ): void {
    this.deps.deadlines.update(id, this.checkDeadline(p, today))
  }

  removeDeadline(id: number): void {
    this.deps.deadlines.remove(id)
  }

  hideToddle(uid: string): void {
    this.deps.settings.set('deadline_hidden', JSON.stringify([...new Set([...this.hidden(), uid])]))
  }

  unhideToddle(uid: string): void {
    this.deps.settings.set(
      'deadline_hidden',
      JSON.stringify(this.hidden().filter((u) => u !== uid))
    )
  }

  private cached(): Deadline[] {
    const raw = this.deps.settings.get('toddle_events')
    try {
      return raw ? (JSON.parse(raw) as Deadline[]) : []
    } catch {
      return []
    }
  }

  get(today: string): TodayView {
    const { subjects, marks, settings } = this.deps
    const examDate = examDateFor(settings.get('exam_date'), this.deps.profile?.() ?? null, today)
    const last = new Date(`${today}T00:00:00Z`)
    last.setUTCDate(last.getUTCDate() + DUE_SOON_DAYS)
    const until = last.toISOString().slice(0, 10)
    const deadlines = this.deadlines(today).filter((d) => d.due <= until)

    const gaps: RecommendInput['gaps'] = []
    const weak: RecommendInput['weak'] = []
    const notes = new Map(marks.notes().map((n) => [n.topicId, n]))
    for (const s of subjects.subjects()) {
      if (s.track) continue
      const overall =
        subjects.boundaries(s.id).find((b) => b.component === 'overall')?.lower ?? null
      const grade5 = overall && overall.length >= 5 ? overall[4] : null
      const names = new Map(subjects.topics(s.id).map((t) => [t.id, t.name]))
      const rows = marks.topicTable(s.id, today, (id) => subjects.topicUnderstood(id), overall)
      for (const r of rows) {
        const topicName = names.get(r.topicId)
        if (!topicName) continue
        if (r.gap)
          gaps.push({
            subjectId: s.id,
            subjectName: s.level === 'HL' || s.level === 'SL' ? `${s.name} ${s.level}` : s.name,
            topicId: r.topicId,
            topicName,
            percent: r.percent
          })
        const flagged = notes.get(r.topicId)?.may === 'weak'
        if ((r.percent !== null && grade5 !== null && r.percent < grade5) || flagged)
          weak.push({
            subjectId: s.id,
            topicId: r.topicId,
            topicName,
            percent: r.percent,
            trend: r.trend,
            flagged
          })
      }
      // Topics flagged weak in his notes that have no marks yet.
      for (const [topicId, n] of notes) {
        if (n.may !== 'weak' || !names.has(topicId) || weak.some((w) => w.topicId === topicId))
          continue
        weak.push({
          subjectId: s.id,
          topicId,
          topicName: names.get(topicId)!,
          percent: null,
          trend: null,
          flagged: true
        })
      }
    }
    gaps.sort((a, b) => (a.percent ?? 100) - (b.percent ?? 100))
    weak.sort(
      (a, b) =>
        (a.percent ?? 101) - (b.percent ?? 101) ||
        (notes.get(b.topicId)?.severity ?? 0) - (notes.get(a.topicId)?.severity ?? 0)
    )

    const since = daysBefore(today, TRACK_DAYS)
    const tracks: RecommendInput['tracks'] = []
    const trackSubjects = new Map(
      subjects
        .subjects()
        .filter((s) => s.track)
        .map((s) => [s.id, s.name])
    )
    for (const session of this.deps.sessions.listActiveSessions()) {
      if (session.updatedAt.slice(0, 10) < since) continue
      const tag = subjects
        .tags(session.id)
        .find((t) => trackSubjects.has(t.subjectId) && t.confirmed)
      if (!tag || tracks.some((t) => t.trackName === trackSubjects.get(tag.subjectId))) continue
      tracks.push({
        sessionId: session.id,
        title: session.title,
        trackName: trackSubjects.get(tag.subjectId)!
      })
    }

    const { plan } = recommend(
      {
        today,
        deadlines: deadlines.map((d) => ({
          uid: d.key,
          title: d.title,
          due: d.due,
          subjectName: d.subject?.name ?? null
        })),
        gaps,
        weak,
        tracks
      },
      tMain
    )
    const mistakes = recurring(marks.mistakes(null), today)
      .slice(0, 3)
      .map((m) => ({ pattern: m.pattern, label: patternLabel(m.pattern, tMain), count: m.count }))

    return {
      date: today,
      examDate,
      examDateSet: settings.get('exam_date') != null,
      daysLeft: examDate ? Math.max(0, daysBetween(today, examDate)) : null,
      deadlines,
      plan,
      mistakes,
      toddle: {
        connected: !!this.deps.toddleUrl(),
        error: settings.get('toddle_error'),
        fetchedAt: settings.get('toddle_fetched')
      }
    }
  }

  set(p: { examDate?: string }): void {
    if (p.examDate !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(p.examDate) || Number.isNaN(Date.parse(p.examDate)))
        throw new Error(tMain('main.brief.today.exam_date'))
      this.deps.settings.set('exam_date', p.examDate)
    }
  }

  /** Fetches his Toddle calendar. On failure the cached deadlines stay and the error is kept
   * (with the private link removed from it). */
  async refreshToddle(fetchText: (url: string) => Promise<string>): Promise<void> {
    const url = this.deps.toddleUrl()
    if (!url) return
    const { settings } = this.deps
    // Disconnected (or the link changed) while fetching: this answer no longer counts.
    const stillCurrent = (): boolean => this.deps.toddleUrl() === url
    try {
      const text = await fetchText(url)
      if (!stillCurrent()) return
      let events: Deadline[]
      try {
        events = parseIcal(text)
      } catch (e) {
        // Not a calendar (a sign-in page, say): said in his language.
        throw new Error(tMain('main.brief.today.not_calendar'), { cause: e })
      }
      settings.set('toddle_events', JSON.stringify(events))
      settings.set('toddle_fetched', new Date().toISOString())
      settings.set('toddle_error', null)
    } catch (e) {
      if (!stillCurrent()) return
      const raw = e instanceof Error ? e.message : String(e)
      const network =
        (e instanceof Error &&
          (e.name === 'TypeError' || e.name === 'TimeoutError' || e.name === 'AbortError')) ||
        /fetch failed|timeout|aborted|ENOTFOUND|ECONN|network/i.test(raw)
      const fetched = settings.get('toddle_fetched')
      const since = fetched
        ? new Date(fetched).toLocaleString(mainLocale(), {
            weekday: 'short',
            hour: '2-digit',
            minute: '2-digit'
          })
        : null
      // The private link is removed, in both its webcal:// and https:// forms.
      const message = network
        ? since
          ? tMain('main.brief.today.unreachable_since', { since })
          : tMain('main.brief.today.unreachable')
        : [url, url.replace(/^webcal:\/\//i, 'https://')].reduce(
            (m, u) => m.split(u).join('[your Toddle link]'),
            raw
          )
      settings.set('toddle_error', message)
    }
  }

  forgetToddle(): void {
    for (const k of ['toddle_events', 'toddle_fetched', 'toddle_error'])
      this.deps.settings.set(k, null)
  }
}
