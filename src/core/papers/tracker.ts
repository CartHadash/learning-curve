/**
 * The past papers tracker: a Markdown file he can open anywhere, with a table per past paper of
 * which questions he has done and how they went, and a line per subject on overall progress.
 */
import type { PastPaper, PastQuestion } from './types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const day = (iso: string): string => {
  const d = new Date(iso)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}
/** Pipes and line breaks would break a Markdown table cell. */
const cell = (s: string): string => s.replace(/\|/g, '/').replace(/\s+/g, ' ').trim()

export function trackerMarkdown(papers: PastPaper[], questions: PastQuestion[], now: Date): string {
  const out = [
    '# Past papers tracker',
    '',
    `Kept up to date by Learning Curve; edits here are overwritten. Last updated ${day(now.toISOString())}.`,
    ''
  ]
  const subjects = [...new Set(papers.map((p) => p.subject))].sort((a, b) => a.localeCompare(b))
  for (const subject of subjects) {
    const own = papers.filter((p) => p.subject === subject)
    const qs = questions.filter((q) => own.some((p) => p.id === q.pastPaperId))
    const done = qs.filter((q) => q.doneAt)
    const got = done.reduce((n, q) => n + (q.score ?? 0), 0)
    const of = done.reduce((n, q) => n + q.marks, 0)
    out.push(`## ${subject}`, '')
    out.push(
      done.length && of
        ? `${done.length} of ${qs.length} questions done, ${Math.round((got / of) * 100)}% of their marks.`
        : `${done.length} of ${qs.length} questions done.`,
      ''
    )
    for (const p of own) {
      out.push(`### ${cell(p.paper)}, ${cell(p.session)}`, '')
      out.push(
        '| Question | Topic | Marks | Done | Score | Date |',
        '| --- | --- | --- | --- | --- | --- |'
      )
      for (const q of qs.filter((x) => x.pastPaperId === p.id))
        out.push(
          `| ${cell(q.number)}${q.needsCheck ? ` (check pages ${q.pages[0]}–${q.pages[1]})` : ''} | ${cell(q.topic)} | ${q.marks} | ${q.doneAt ? '✓' : ''} | ${q.doneAt ? `${q.score ?? 0}/${q.marks}` : ''} | ${q.doneAt ? day(q.doneAt) : ''} |`
        )
      out.push('')
    }
  }
  if (!subjects.length) out.push('No past papers added yet.', '')
  return out.join('\n')
}
