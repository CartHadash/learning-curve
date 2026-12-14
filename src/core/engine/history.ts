/**
 * A short digest of his earlier lessons, given to the teacher at the start of a new one, so probing
 * can skip what he has already shown he holds. The knowledge graph (slice 5) will later replace it.
 */
import type { Check, Session } from '../types'

const MAX_CHARS = 3000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "16 Nov 2026", the same on every machine (no locale differences). */
function day(iso: string): string {
  const d = new Date(iso)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

function progress(s: Session): string {
  if (s.phase === 'done') return 'finished'
  if (s.phase === 'probing') return 'stopped while probing'
  if (s.phase === 'planning') return 'stopped at the plan'
  const plan = s.plan ?? []
  const done = plan.filter((n) => n.status === 'done').length
  return `in progress, ${done} of ${plan.length} steps done`
}

function score(checks: Check[]): string | null {
  const graded = checks.filter(
    (c) => c.answer && !c.answer.skipped && c.purpose !== 'predict' && c.kind !== 'question'
  )
  if (!graded.length) return null
  const right = graded.filter((c) => c.verdict === 'correct').length
  return `${right} of ${graded.length} ${graded.length === 1 ? 'check' : 'checks'} right`
}

function entry({ session: s, checks }: { session: Session; checks: Check[] }): string {
  const facts = [progress(s), score(checks)].filter(Boolean).join('; ')
  const lines = [`- ${day(s.updatedAt)}: "${s.goal}" (${facts})`]
  for (const st of s.probe?.strands ?? []) {
    let line = `  ${st.name}: solid on ${st.floor}; shaky at ${st.ceiling}`
    if (st.misconceptions.length) line += `. Misconceptions: ${st.misconceptions.join('; ')}`
    lines.push(line)
  }
  return lines.join('\n')
}

export function buildHistoryDigest(
  lessons: Array<{ session: Session; checks: Check[] }>,
  currentId: string
): string {
  const earlier = lessons
    // Only lessons that got as far as a probe summary say anything about what he holds.
    .filter((l) => l.session.id !== currentId && l.session.probe)
    .sort((a, b) => b.session.updatedAt.localeCompare(a.session.updatedAt))
  if (!earlier.length) return ''

  const head =
    'Earlier lessons, newest first. Use them to skip strands he has already shown he holds and to open probing higher; they are summaries from the time, not proof he still remembers everything.'
  let out = head
  for (const l of earlier) {
    const e = entry(l)
    if (out.length + 2 + e.length > MAX_CHARS) break
    out += `\n\n${e}`
  }
  return out === head ? '' : out
}
