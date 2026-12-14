/**
 * The shape of a practice session, worked out from the problems so far: one or two warm-up
 * recall problems, mixed problems up to the target, then a retest of every miss, partial and
 * problem that needed a key-step hint, then finish. The model is told the stage in each turn's
 * header, and the runner refuses to finish while retests are owed.
 */
import type { Session } from '../types'
import type { Problem, ProblemView } from './types'

export const PRACTICE_TARGET = 8
const WARM_UP = 2
/** A hint at this level or above gave the key step away, so the problem is retested. */
const RETEST_HINT = 3

export function toView(p: Problem): ProblemView {
  if (p.endedAt) return { ...p }
  const { modelSolution: _hidden, ...rest } = p
  void _hidden
  return rest
}

const maxHint = (p: Problem): number => Math.max(0, ...p.hints.map((h) => h.level))

/** Problems that must be tried again before the session ends. */
export function owedRetests(problems: Problem[]): Problem[] {
  const retested = new Set(problems.map((p) => p.retestOf).filter(Boolean))
  return problems.filter(
    (p) =>
      p.endedAt &&
      !p.retestOf &&
      !retested.has(p.id) &&
      p.verdict !== 'skipped' &&
      (p.verdict === 'wrong' || p.verdict === 'partial' || maxHint(p) >= RETEST_HINT)
  )
}

export type PracticeStage = 'warm-up' | 'mixed' | 'retest' | 'review' | 'finish'

/**
 * Where a session is. A review (final-version design §8) asks one problem per idea and then
 * finishes; its misses come back through the review schedule instead of a retest.
 */
export function practiceStage(problems: Problem[], review?: { targets: number }): PracticeStage {
  if (review) {
    const ended = problems.filter((p) => p.endedAt).length
    return ended >= review.targets ? 'finish' : 'review'
  }
  if (problems.length < WARM_UP) return 'warm-up'
  const fresh = problems.filter((p) => !p.retestOf && p.endedAt).length
  if (fresh < PRACTICE_TARGET) return 'mixed'
  if (owedRetests(problems).length) return 'retest'
  return 'finish'
}

const cut = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

/** The facts the model needs at the start of each practice turn. */
export function practiceHeader(
  session: Session,
  problems: Problem[],
  targets: Array<{ id: number; text: string }>
): string {
  const open = problems.find((p) => !p.endedAt)
  if (session.review) {
    const stage = practiceStage(problems, { targets: targets.length })
    const ended = problems.filter((p) => p.endedAt).length
    const lines = [
      '[Review]',
      `Stage: ${stage}`,
      `Reviewed so far: ${ended} of ${targets.length}${open ? ` (problem ${open.seq} is open)` : ''}`,
      'Ideas to review, one short problem each, in this order:',
      ...targets.map((t) => `${t.id}: ${t.text}`)
    ]
    const last = [...problems].reverse().find((p) => p.verdict)
    if (last) lines.push(`Last verdict: ${last.verdict} (problem ${last.seq})`)
    return lines.join('\n')
  }
  const stage = practiceStage(problems)
  const lines = [
    '[Practice]',
    `Topic: ${session.goal}`,
    `Stage: ${stage} (about ${PRACTICE_TARGET} problems, then retests)`,
    `Problems so far: ${problems.length}${open ? ` (problem ${open.seq} is open)` : ''}`
  ]
  if (targets.length) {
    lines.push('Ideas to practise:')
    for (const t of targets) lines.push(`${t.id}: ${t.text}`)
  }
  const owed = owedRetests(problems)
  if (owed.length) {
    lines.push('Still to retest:')
    for (const p of owed) {
      const why =
        p.verdict === 'wrong'
          ? 'missed'
          : p.verdict === 'partial'
            ? 'partly right'
            : 'needed a big hint'
      lines.push(`problem ${p.seq} (${why}): ${cut(p.prompt, 80)}`)
    }
  }
  const last = [...problems].reverse().find((p) => p.verdict)
  if (last) lines.push(`Last verdict: ${last.verdict} (problem ${last.seq})`)
  return lines.join('\n')
}
