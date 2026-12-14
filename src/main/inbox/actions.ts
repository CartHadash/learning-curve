/**
 * What he can do with an inbox item. Photos only ever move as the app's own uploaded copies.
 */
import type { PapersRepo } from '../db/papers-repo'
import type { InboxRepo } from '../db/inbox-repo'
import { tMain } from '../language/i18n'

const MAX_PER_QUESTION = 4

/** Adds an item's photos to a paper he sat on paper, each under the question he picked. Uses the
 * paper's print attempt still being sat, or starts one; the item is then used. */
export function toPaper(
  deps: { papers: PapersRepo; inbox: InboxRepo },
  itemId: number,
  paperId: string,
  assign: Array<{ upload: string; questionId: string }>
): { attemptId: string } {
  const { papers, inbox } = deps
  const item = inbox.get(itemId)
  if (!item) throw new Error(tMain('main.app.inbox.item_gone'))
  const mine = new Set(item.files.map((f) => f.upload).filter((u): u is string => !!u))
  if (!assign.length) throw new Error(tMain('main.app.inbox.choose_question_for_any'))
  if (assign.some((a) => !mine.has(a.upload)))
    throw new Error(tMain('main.app.inbox.photo_not_in_item'))
  const paper = papers.getPaper(paperId)
  if (!paper || paper.status !== 'ready')
    throw new Error(tMain('main.app.inbox.choose_ready_paper'))
  const questions = new Set(papers.paperQuestions(paperId).map((q) => q.id))
  if (assign.some((a) => !questions.has(a.questionId)))
    throw new Error(tMain('main.app.inbox.choose_question_from_paper'))
  const byQuestion: Record<string, string[]> = {}
  for (const a of assign) (byQuestion[a.questionId] ??= []).push(a.upload)
  const open = papers.attemptsFor(paperId).find((a) => a.mode === 'print' && a.status === 'sitting')
  // Check the limit before starting anything, so a refusal leaves no empty attempt behind.
  for (const q of papers.paperQuestions(paperId)) {
    const total = (open?.photos[q.id]?.length ?? 0) + (byQuestion[q.id]?.length ?? 0)
    if (total > MAX_PER_QUESTION)
      throw new Error(
        tMain('main.app.inbox.too_many_photos', {
          max: MAX_PER_QUESTION,
          position: q.position,
          total
        })
      )
  }
  const attempt = open ?? papers.startAttempt(paperId, 'print')
  papers.addAttemptPhotos(attempt.id, byQuestion)
  inbox.setStatus(itemId, 'used')
  return { attemptId: attempt.id }
}
