// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { PracticeView } from '../../src/renderer/src/practice/PracticeView'
import type { ProblemView } from '../../src/core/practice/types'
import type { SessionView } from '../../src/shared/ipc'

afterEach(cleanup)

const problem = (seq: number, o: Partial<ProblemView> = {}): ProblemView => ({
  id: `p${seq}`,
  sessionId: 's',
  seq,
  messageSeq: seq * 2,
  mode: 'recall',
  kind: 'choice',
  prompt: `Problem ${seq} prompt`,
  options: ['a', 'b'],
  correctIndex: 0,
  targetIds: [1],
  hints: [],
  createdAt: '',
  ...o
})
const ended = (seq: number, o: Partial<ProblemView> = {}): ProblemView =>
  problem(seq, {
    answer: { choiceIndex: 0 },
    verdict: 'right',
    whatWorked: 'Good.',
    modelSolution: 'Sol.',
    endedAt: 'x',
    ...o
  })

function view(
  problems: ProblemView[],
  phase: 'teaching' | 'done' = 'teaching',
  status: 'idle' | 'running' = 'idle'
): SessionView {
  return {
    session: {
      id: 's',
      title: 'Planes and normals',
      goal: 'Planes and normals',
      phase,
      sdkSessionId: 'sdk',
      probe: null,
      plan: null,
      currentNodeId: null,
      model: 'sonnet',
      effort: 'medium',
      kind: 'practice',
      targets: [1],
      createdAt: '',
      updatedAt: ''
    },
    messages: [
      {
        id: 'm1',
        sessionId: 's',
        seq: 1,
        role: 'learner',
        markdown: 'Planes and normals',
        createdAt: ''
      },
      ...problems.map((p) => ({
        id: `t${p.seq}`,
        sessionId: 's',
        seq: p.messageSeq,
        role: 'teacher' as const,
        markdown: `Teacher before ${p.seq}`,
        createdAt: ''
      })),
      ...(phase === 'done'
        ? [
            {
              id: 'n',
              sessionId: 's',
              seq: 99,
              role: 'note' as const,
              markdown: 'You held the normal well.',
              createdAt: ''
            }
          ]
        : [])
    ],
    checks: [],
    turn: { sessionId: 's', status, pendingCheckId: null },
    sideThreads: [],
    demos: [],
    sources: [],
    pageRefs: [],
    graphRun: null,
    problems,
    project: null
  }
}

const mount = (v: SessionView): void => {
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string) => (channel === 'sessions:get' ? v : undefined)),
    on: vi.fn(() => () => undefined)
  }
  render(<PracticeView sessionId="s" />)
}

describe('PracticeView', () => {
  it('the header counts problems and retests owed', async () => {
    mount(view([ended(1), ended(2, { verdict: 'wrong', firstBreak: 'Sign slip.' }), problem(3)]))
    expect(await screen.findByText(/problem 3 of about 8/i)).toBeTruthy()
    expect(screen.getByText(/1 to retest/i)).toBeTruthy()
  })

  it('next problem appears only after a verdict', async () => {
    mount(view([ended(1), problem(2)]))
    await screen.findByText('Problem 2 prompt')
    expect(screen.queryByRole('button', { name: /next problem/i })).toBeNull()
    cleanup()
    mount(view([ended(1), ended(2)]))
    expect(await screen.findByRole('button', { name: /next problem/i })).toBeTruthy()
  })

  it('the summary lists misses in a table', async () => {
    mount(
      view(
        [
          ended(1, { verdict: 'wrong', firstBreak: 'Took 5 as part of n.' }),
          ended(2, { retestOf: 'p1' }),
          ended(3, { verdict: 'partial', firstBreak: 'Forgot the absolute value.' })
        ],
        'done'
      )
    )
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(within(rows[1]).getByText('Took 5 as part of n.')).toBeTruthy()
    expect(within(rows[1]).getByText(/right/i)).toBeTruthy()
    expect(within(rows[2]).getByText(/for next time/i)).toBeTruthy()
  })
})
