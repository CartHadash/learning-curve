/**
 * He confirms a marking: the draft becomes the confirmed marks (with any edits he made), reused
 * past questions are marked done with their scores, and the tracker file is rewritten.
 */
import type { PapersRepo } from '../db/papers-repo'
import { lostTopics, markingTotals } from '../../core/papers/marking'
import type { AttemptRecord } from '../db/marks-repo'
import { localDate } from '../../core/common/dates'
import { tMain } from '../language/i18n'

/** What confirming hands on for his marks; the caller turns the subject name into its id. */
export type ConfirmedAttempt = Omit<AttemptRecord, 'subjectId'> & { subject: string }

export function confirmMarking(
  papers: PapersRepo,
  tracker: { refresh(): { ok: true } | { ok: false; error: string } },
  attemptId: string,
  record?: (r: ConfirmedAttempt) => void
): { lostTopics: string[]; trackerError: string | null } {
  const a = papers.getAttempt(attemptId)
  if (!a?.draft) throw new Error(tMain('main.app.papers.nothing_to_confirm'))
  const draft = a.draft
  const questions = papers.paperQuestions(a.paperId)
  // One unit: the confirmed marks, the past questions done and his record, or none of them.
  papers.transaction(() => {
    papers.setMarks(attemptId, 'confirmed', draft)
    const at = new Date().toISOString()
    for (const q of questions) {
      if (q.pastQuestionId === null) continue
      const score = draft.filter((m) => m.questionId === q.id).reduce((n, m) => n + m.awarded, 0)
      papers.markDone(q.pastQuestionId, score, at)
    }
    if (record) {
      const paper = papers.getPaper(a.paperId)!
      const totals = markingTotals(questions, draft)
      const parts = questions.flatMap((q) =>
        q.parts.map((p) => {
          const m = draft.find((x) => x.questionId === q.id && x.label === p.label)
          return {
            topicId: m?.topicId ?? null,
            awarded: m?.awarded ?? 0,
            marks: p.marks,
            pattern: m?.pattern ?? null
          }
        })
      )
      record({
        attemptId,
        subject: paper.subject,
        name: paper.title,
        date: localDate(new Date(at)),
        got: totals.awarded,
        max: totals.marks,
        tAllowed: paper.minutes,
        tUsed: Math.round(a.secondsUsed / 60),
        calc: paper.calculator ? 'gdc' : 'none',
        timed: a.mode === 'app',
        well: null,
        parts
      })
    }
  })
  const written = tracker.refresh()
  return {
    lostTopics: lostTopics(questions, a.draft),
    trackerError: written.ok ? null : written.error
  }
}
