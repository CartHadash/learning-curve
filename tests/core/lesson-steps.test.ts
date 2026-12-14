import { describe, expect, it } from 'vitest'
import { lessonSteps } from '../../src/core/lesson/steps'
import type { Check, Message, MessageRole, PlanNode } from '../../src/core/types'

// A made-up lesson on quadratics.
let seq = 0
const msg = (role: MessageRole, markdown = `${role} ${seq + 1}`): Message => ({
  id: `m${++seq}`,
  sessionId: 's',
  seq,
  role,
  markdown,
  createdAt: ''
})
const check = (messageSeq: number, nodeId?: string, answered = true): Check => ({
  id: `c${messageSeq}`,
  sessionId: 's',
  messageSeq,
  kind: 'choice',
  nodeId,
  prompt: 'Q',
  ...(answered ? { answer: { choiceIndex: 0 }, verdict: 'correct' } : {}),
  createdAt: ''
})
const plan = (current: string): PlanNode[] =>
  ['n1', 'n2', 'n3'].map((id) => ({
    id,
    title: { n1: 'What a quadratic looks like', n2: 'The vertex', n3: 'Roots' }[id]!,
    dependsOn: [],
    status: id === current ? 'current' : id < current ? 'done' : 'todo'
  }))

function lesson(): { messages: Message[]; checks: Check[] } {
  seq = 0
  const goal = msg('learner', 'Teach me quadratics')
  const probe = msg('teacher', 'What do you know?')
  const answer = msg('learner', 'A little')
  msg('divider', 'planning')
  const planMsg = msg('teacher', 'Here is the plan')
  msg('divider', 'teaching')
  const t1 = msg('teacher', 'A quadratic is…') // n1, answered wrong
  const t2 = msg('teacher', 'Let me put it another way…') // n1 again: the repair
  const free = msg('learner', 'Why U-shaped?')
  const t3 = msg('teacher', 'Because… and on to the vertex') // n2
  void goal
  void answer
  void planMsg
  void free
  return {
    messages: [],
    checks: [check(probe.seq), check(t1.seq, 'n1'), check(t2.seq, 'n1'), check(t3.seq, 'n2', false)]
  }
}

describe('lessonSteps', () => {
  it('groups probing and planning, then each plan step, every message exactly once', () => {
    const { checks } = lesson()
    const messages = Array.from({ length: seq }, (_, i) => i + 1).map((s): Message => ({
      id: `m${s}`,
      sessionId: 's',
      seq: s,
      role: ([4, 6].includes(s)
        ? 'divider'
        : [1, 3, 9].includes(s)
          ? 'learner'
          : 'teacher') as MessageRole,
      markdown: s === 4 ? 'planning' : s === 6 ? 'teaching' : '',
      createdAt: ''
    }))
    const { steps, latest } = lessonSteps({ messages, checks, plan: plan('n2'), phase: 'teaching' })
    expect(steps.map((s) => [s.key, s.seqs])).toEqual([
      ['start', [1, 2, 3, 5]],
      ['n1', [7, 8, 9]],
      ['n2', [10]]
    ])
    expect(steps.map((s) => s.status)).toEqual(['done', 'done', 'current'])
    expect(steps[1]).toMatchObject({ title: 'What a quadratic looks like', index: 1 })
    expect(latest).toBe('n2')
    // Every message except the two dividers is in exactly one step.
    const all = steps.flatMap((s) => s.seqs).sort((a, b) => a - b)
    expect(all).toEqual([1, 2, 3, 5, 7, 8, 9, 10])
  })

  it('a teacher message without a check joins the step before it', () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'step one'),
      msg('teacher', 'a follow-up with no question')
    ]
    const { steps } = lessonSteps({
      messages,
      checks: [check(3, 'n1')],
      plan: plan('n1'),
      phase: 'teaching'
    })
    expect(steps.find((s) => s.key === 'n1')!.seqs).toEqual([3, 4])
  })

  it('a lesson still probing has only the start step, current', () => {
    seq = 0
    const messages = [msg('learner', 'goal'), msg('teacher', 'What do you know?')]
    const { steps, latest } = lessonSteps({ messages, checks: [], plan: null, phase: 'probing' })
    expect(steps).toEqual([
      {
        key: 'start',
        title: 'Finding out what you know',
        index: null,
        status: 'current',
        seqs: [1, 2]
      }
    ])
    expect(latest).toBe('start')
  })

  it('the recap ends the lesson as its own step', () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'step one'),
      msg('note', 'What you now understand…')
    ]
    const done = plan('n1').map((p) => ({ ...p, status: 'done' as const }))
    const { steps, latest } = lessonSteps({
      messages,
      checks: [check(3, 'n1')],
      plan: done,
      phase: 'done'
    })
    expect(steps.map((s) => s.key)).toEqual(['start', 'n1', 'end'])
    expect(steps.at(-1)).toMatchObject({
      title: 'What you now understand',
      status: 'done',
      seqs: [4]
    })
    expect(latest).toBe('end')
  })

  it('the first teaching message without a check goes to the current step', () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'Let us start')
    ]
    const { steps } = lessonSteps({ messages, checks: [], plan: plan('n2'), phase: 'teaching' })
    expect(steps.find((s) => s.key === 'n2')!.seqs).toEqual([3])
  })

  it('a step missing from the plan (after a re-plan) still shows, where it happened', () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'x'),
      msg('teacher', 'y')
    ]
    const { steps } = lessonSteps({
      messages,
      checks: [check(3, 'gone'), check(4, 'n1')],
      plan: plan('n1'),
      phase: 'teaching'
    })
    expect(steps.map((s) => s.key)).toEqual(['start', 'gone', 'n1'])
    expect(steps[1]).toMatchObject({ title: 'More on this', index: null })
  })

  it('a reply still being written (no check yet) goes to the step the plan has moved to', () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'step one'),
      msg('teacher', 'Right. Now the vertex…')
    ]
    const { steps, latest } = lessonSteps({
      messages,
      checks: [check(3, 'n1')],
      plan: plan('n2'),
      phase: 'teaching'
    })
    expect(steps.find((s) => s.key === 'n1')!.seqs).toEqual([3])
    expect(steps.find((s) => s.key === 'n2')!.seqs).toEqual([4])
    expect(latest).toBe('n2')
  })

  it('going back to an earlier step keeps every step, in the order they happened', () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'one'),
      msg('teacher', 'two'),
      msg('teacher', 'three'),
      msg('teacher', 'back to one')
    ]
    const { steps, latest } = lessonSteps({
      messages,
      checks: [check(3, 'n1'), check(4, 'n2'), check(5, 'n3'), check(6, 'n1', false)],
      plan: plan('n1'),
      phase: 'teaching'
    })
    expect(steps.map((s) => [s.key, s.seqs])).toEqual([
      ['start', [1]],
      ['n1', [3, 6]],
      ['n2', [4]],
      ['n3', [5]]
    ])
    expect(latest).toBe('n1')
  })

  it("a finished lesson's last reply belongs to the end, with the recap", () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'step one'),
      msg('teacher', 'Well done: you can now sketch any quadratic.'),
      msg('note', 'What you now understand…')
    ]
    const { steps } = lessonSteps({
      messages,
      checks: [check(3, 'n1')],
      plan: plan('n1').map((p) => ({ ...p, status: 'done' as const })),
      phase: 'done'
    })
    expect(steps.find((s) => s.key === 'n1')!.seqs).toEqual([3])
    expect(steps.at(-1)).toMatchObject({ key: 'end', seqs: [4, 5] })
  })

  it('words saved apart from their check go with that check, also when the lesson is opened again', () => {
    // The shape of a real lesson: each explanation is one message, its check an empty one after.
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'Step one, explained'),
      msg('teacher', ''),
      msg('teacher', 'Step two, explained'),
      msg('teacher', ''),
      msg('teacher', 'Step three, explained'),
      msg('teacher', '')
    ]
    const { steps } = lessonSteps({
      messages,
      checks: [check(4, 'n1'), check(6, 'n2'), check(8, 'n3', false)],
      plan: plan('n3'),
      phase: 'teaching'
    })
    expect(steps.slice(1).map((s) => [s.key, s.seqs])).toEqual([
      ['n1', [3, 4]],
      ['n2', [5, 6]],
      ['n3', [7, 8]]
    ])
  })

  it('the sentence about his answer stays with the step it was about', () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'step one'),
      msg('teacher', 'Right, that is it.'),
      msg('teacher', 'Now the vertex…')
    ]
    const { steps } = lessonSteps({
      messages,
      checks: [check(3, 'n1'), check(5, 'n2', false)],
      plan: plan('n2'),
      phase: 'teaching'
    })
    expect(steps.find((s) => s.key === 'n1')!.seqs).toEqual([3, 4])
    expect(steps.find((s) => s.key === 'n2')!.seqs).toEqual([5])
  })

  it('a reply keeps the step it started in while it is written', () => {
    seq = 0
    const messages = [
      msg('learner', 'goal'),
      msg('divider', 'teaching'),
      msg('teacher', 'step one'),
      msg('teacher', 'Right, that is it.')
    ]
    const { steps } = lessonSteps({
      messages,
      checks: [check(3, 'n1')],
      plan: plan('n2'),
      phase: 'teaching',
      pinned: new Map([[4, 'n1']])
    })
    expect(steps.find((s) => s.key === 'n1')!.seqs).toEqual([3, 4])
  })
})
