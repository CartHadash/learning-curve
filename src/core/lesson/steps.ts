/**
 * A lesson as steps (final-version design §6): finding out what he knows, then one step per plan
 * node, then the recap. Built from what is already stored — every teaching check carries the plan
 * node it tests — so lessons from before this view group the same way. Pure, for tests.
 */
import type { Check, Message, Phase, PlanNode } from '../types'

export interface LessonStep {
  /** 'start', a plan node id, or 'end'. */
  key: string
  title: string
  /** 1-based position in the plan (null for start, end and nodes no longer in the plan). */
  index: number | null
  status: 'done' | 'current' | 'todo'
  /** The seqs of its messages, in order. */
  seqs: number[]
}

const START_TITLE = 'Finding out what you know'
const END_TITLE = 'What you now understand'
const UNKNOWN_TITLE = 'More on this'

export function lessonSteps(input: {
  messages: Message[]
  checks: Check[]
  plan: PlanNode[] | null
  phase: Phase
  /**
   * Steps already given to replies without a check (the screen remembers them while a reply is
   * written), so a reply never moves when the plan changes under it.
   */
  pinned?: ReadonlyMap<number, string>
}): { steps: LessonStep[]; latest: string | null } {
  const plan = input.plan ?? []
  const nodeOf = new Map<number, string>()
  for (const c of input.checks)
    if (c.nodeId && !nodeOf.has(c.messageSeq)) nodeOf.set(c.messageSeq, c.nodeId)

  const seqsByKey = new Map<string, number[]>()
  const add = (key: string, seq: number): void => {
    const list = seqsByKey.get(key)
    if (list) list.push(seq)
    else seqsByKey.set(key, [seq])
  }

  const planCurrent = plan.find((p) => p.status === 'current')?.id ?? null
  // A reply after the last checked one is still being written: it belongs where the plan is now.
  const lastChecked = Math.max(0, ...nodeOf.keys())
  let teaching = false
  let current: string | null = null
  let latest: string | null = null

  const ordered = [...input.messages].sort((a, b) => a.seq - b.seq)
  const lastTeacher = Math.max(0, ...ordered.filter((m) => m.role === 'teacher').map((m) => m.seq))

  // A reply and its check can be saved as two messages: the words, then an empty message that
  // holds the check. The words belong to that check's step. And the first words of the teaching,
  // when they have no check of their own, belong to the first step that was checked: without
  // this a lesson opened again put them under the step he is on now (fix run A, 2026-12-13).
  const checkAfter = new Map<number, string>()
  let firstChecked: string | null = null
  ordered.forEach((m, i) => {
    const node = nodeOf.get(m.seq)
    if (!node) return
    firstChecked ??= node
    const before = ordered[i - 1]
    if (!m.markdown.trim() && before?.role === 'teacher' && !nodeOf.has(before.seq))
      checkAfter.set(before.seq, node)
  })
  const firstNode = firstChecked ?? planCurrent ?? plan[0]?.id ?? UNKNOWN_TITLE

  for (const m of ordered) {
    if (m.role === 'divider') {
      if (m.markdown.trim() === 'teaching') teaching = true
      continue
    }
    let key: string
    if (m.role === 'note') key = 'end'
    else if (!teaching) key = 'start'
    else if (m.role === 'teacher') {
      const checked = nodeOf.get(m.seq)
      const pin = input.pinned?.get(m.seq)
      const after = m.seq > lastChecked
      key =
        checked ??
        pin ??
        checkAfter.get(m.seq) ??
        // The finished lesson's last words go with the recap.
        (after && input.phase === 'done'
          ? 'end'
          : // A reply still being written belongs where the plan is now; an earlier one without
            // a check (the sentence about his answer) stays with the step before.
            after && m.seq === lastTeacher && planCurrent
            ? planCurrent
            : (current ?? firstNode))
    } else key = current ?? firstNode
    if (teaching && m.role !== 'note') current = key
    add(key, m.seq)
    latest = key
  }

  const steps: LessonStep[] = []
  const start = seqsByKey.get('start')
  if (start || !teaching)
    steps.push({
      key: 'start',
      title: START_TITLE,
      index: null,
      status: teaching || input.phase === 'done' ? 'done' : 'current',
      seqs: start ?? []
    })

  // Plan steps and any from an older plan, in the order they happened; the current step, if it
  // has nothing yet, comes last.
  const position = new Map(plan.map((p, i) => [p.id, i]))
  const middle: LessonStep[] = []
  for (const [key, seqs] of seqsByKey) {
    if (key === 'start' || key === 'end') continue
    const i = position.get(key)
    const p = i === undefined ? null : plan[i]
    middle.push(
      p
        ? { key, title: p.title, index: (i as number) + 1, status: p.status, seqs }
        : { key, title: UNKNOWN_TITLE, index: null, status: 'done', seqs }
    )
  }
  middle.sort((a, b) => a.seqs[0] - b.seqs[0])
  steps.push(...middle)
  const cur = planCurrent ? plan[position.get(planCurrent) as number] : undefined
  if (teaching && cur && !seqsByKey.has(cur.id))
    steps.push({
      key: cur.id,
      title: cur.title,
      index: (position.get(cur.id) as number) + 1,
      status: cur.status,
      seqs: []
    })

  const end = seqsByKey.get('end')
  if (end) steps.push({ key: 'end', title: END_TITLE, index: null, status: 'done', seqs: end })

  return { steps, latest: latest ?? (steps.length ? steps[0].key : null) }
}
