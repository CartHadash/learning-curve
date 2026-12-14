/**
 * Suggestions for today (spec §5.7, final-version design §5.7): deadlines due within a week, then
 * exam-execution gaps, then weak topics, then learning tracks he has been using, at most three.
 * Worked out from his data alone, with no model call.
 */
import { dueDay } from '../common/dates'
import { tEn, type TFunction } from '../../shared/i18n'

export const MAX_SUGGESTIONS = 3
const DEADLINE_DAYS = 7

export type RecAction =
  | { type: 'lesson'; goal: string }
  | { type: 'paper'; subjectId: string; subjectName: string; topic: string }
  | { type: 'practice'; goal: string }
  | { type: 'open'; sessionId: string }

export interface Rec {
  kind: 'deadline' | 'gap' | 'weak' | 'track'
  title: string
  why: string
  action: RecAction
}

export interface RecommendInput {
  today: string
  deadlines: Array<{ uid: string; title: string; due: string; subjectName: string | null }>
  gaps: Array<{
    subjectId: string
    subjectName: string
    topicId: string
    topicName: string
    percent: number | null
  }>
  weak: Array<{
    subjectId: string
    topicId: string
    topicName: string
    percent: number | null
    trend: 'up' | 'down' | 'flat' | null
    flagged: boolean
  }>
  tracks: Array<{ sessionId: string; title: string; trackName: string }>
}

const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${dueDay(to)}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

function dueIn(today: string, due: string, t: TFunction): string {
  const d = daysBetween(today, due)
  if (d <= 0) return t('main.app.today_plan.due_today')
  if (d === 1) return t('main.app.today_plan.due_tomorrow')
  return t('main.app.today_plan.due_in_days', { count: d })
}

type Trend = RecommendInput['weak'][number]['trend']

/** The reason line for a weak topic: one whole sentence per case, so Russian reads naturally. */
function weakWhy(percent: number | null, trend: Trend, flagged: boolean, t: TFunction): string {
  if (percent === null)
    return flagged
      ? t('main.app.today_plan.weak_flagged')
      : t('main.app.today_plan.weak_needs_work')
  const p = { percent: Math.round(percent) }
  if (trend === 'down')
    return flagged
      ? t('main.app.today_plan.weak_falling_flagged', p)
      : t('main.app.today_plan.weak_falling', p)
  if (trend === 'up')
    return flagged
      ? t('main.app.today_plan.weak_rising_flagged', p)
      : t('main.app.today_plan.weak_rising', p)
  return flagged
    ? t('main.app.today_plan.weak_percent_flagged', p)
    : t('main.app.today_plan.weak_percent', p)
}

/** The day's suggestions; `t` writes the reasons and goals he reads (English by default). */
export function recommend(input: RecommendInput, t: TFunction = tEn): { plan: Rec[] } {
  const candidates: Rec[] = []
  const seen = new Set<string>()

  for (const d of input.deadlines) {
    const days = daysBetween(input.today, d.due)
    if (days < 0 || days > DEADLINE_DAYS) continue
    candidates.push({
      kind: 'deadline',
      title: d.title,
      why: d.subjectName
        ? t('main.app.today_plan.due_with_subject', {
            due: dueIn(input.today, d.due, t),
            subject: d.subjectName
          })
        : dueIn(input.today, d.due, t),
      action: {
        type: 'lesson',
        goal: d.subjectName
          ? t('main.app.today_plan.deadline_goal_subject', {
              title: d.title,
              subject: d.subjectName
            })
          : t('main.app.today_plan.deadline_goal', { title: d.title })
      }
    })
  }

  for (const g of input.gaps) {
    if (seen.has(g.topicId)) continue
    seen.add(g.topicId)
    candidates.push({
      kind: 'gap',
      title: g.topicName,
      why:
        g.percent === null
          ? t('main.app.today_plan.gap_struggled')
          : t('main.app.today_plan.gap_percent', { percent: Math.round(g.percent) }),
      action: {
        type: 'paper',
        subjectId: g.subjectId,
        subjectName: g.subjectName,
        topic: g.topicName
      }
    })
  }

  for (const w of input.weak) {
    if (seen.has(w.topicId)) continue
    seen.add(w.topicId)
    candidates.push({
      kind: 'weak',
      title: w.topicName,
      why: weakWhy(w.percent, w.trend, w.flagged, t),
      action: {
        type: 'practice',
        goal: t('main.app.today_plan.practise_goal', { topic: w.topicName })
      }
    })
  }

  for (const tr of input.tracks)
    candidates.push({
      kind: 'track',
      title: tr.title,
      why: t('main.app.today_plan.track', { track: tr.trackName }),
      action: { type: 'open', sessionId: tr.sessionId }
    })

  return { plan: candidates.slice(0, MAX_SUGGESTIONS) }
}
