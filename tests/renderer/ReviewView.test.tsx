// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReviewView } from '../../src/renderer/src/practice/ReviewView'
import type { ProblemView } from '../../src/core/practice/types'
import type { SessionView } from '../../src/shared/ipc'

afterEach(cleanup)

// A made-up review of five ideas about vectors.
const problem = (seq: number, o: Partial<ProblemView> = {}): ProblemView => ({
  id: `p${seq}`,
  sessionId: 's',
  seq,
  messageSeq: seq * 2,
  mode: 'recall',
  kind: 'choice',
  prompt: `Question ${seq}`,
  options: ['a', 'b'],
  correctIndex: 0,
  targetIds: [seq],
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

function view(problems: ProblemView[], phase: 'teaching' | 'done' = 'teaching'): SessionView {
  return {
    session: {
      id: 's',
      title: 'Review of 5 fading ideas',
      goal: 'Review of 5 fading ideas',
      phase,
      sdkSessionId: 'sdk',
      probe: null,
      plan: null,
      currentNodeId: null,
      model: 'sonnet',
      effort: 'medium',
      kind: 'practice',
      targets: [1, 2, 3, 4, 5],
      review: true,
      createdAt: '',
      updatedAt: ''
    },
    messages: [
      { id: 'm1', sessionId: 's', seq: 1, role: 'learner', markdown: 'Review', createdAt: '' },
      ...problems.map((p) => ({
        id: `t${p.seq}`,
        sessionId: 's',
        seq: p.messageSeq,
        role: 'teacher' as const,
        markdown: `Before question ${p.seq}`,
        createdAt: ''
      })),
      ...(phase === 'done'
        ? [
            {
              id: 'n',
              sessionId: 's',
              seq: 99,
              role: 'note' as const,
              markdown: 'The dot product is the one to look at again.',
              createdAt: ''
            }
          ]
        : [])
    ],
    checks: [],
    turn: { sessionId: 's', status: 'idle', pendingCheckId: null },
    sideThreads: [],
    demos: [],
    sources: [],
    pageRefs: [],
    graphRun: null,
    problems,
    project: null
  }
}

const mount = (v: SessionView): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string) => (channel === 'sessions:get' ? v : undefined))
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  render(<ReviewView sessionId="s" />)
  return invoke
}

describe('ReviewView', () => {
  it('has one segment per idea and shows only the open question', async () => {
    const { container } = { container: document.body }
    mount(view([ended(1), ended(2, { verdict: 'wrong' }), problem(3)]))
    expect(await screen.findByText('Question 3')).toBeTruthy()
    const segs = [...container.querySelectorAll('.seg')].map((s) => s.getAttribute('data-state'))
    expect(segs).toEqual(['done', 'done', 'current', 'todo', 'todo'])
    expect(screen.getByText('Idea 3 of 5')).toBeTruthy()
    expect(screen.queryByText('Question 1')).toBeNull()
    // Earlier questions stay as lines with their verdicts.
    expect(screen.getByRole('button', { name: /Not quite/ })).toBeTruthy()
  })

  it('offers no hints', async () => {
    mount(view([problem(1)]))
    expect(await screen.findByText('Question 1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Hint' })).toBeNull()
  })

  it('after a verdict, Next moves on', async () => {
    const invoke = mount(view([ended(1)]))
    fireEvent.click(await screen.findByRole('button', { name: 'Next →' }))
    expect(invoke).toHaveBeenCalledWith('practice:next', { sessionId: 's' })
  })

  it('a finished review says how many held, above the closing note', async () => {
    mount(view([ended(1), ended(2), ended(3, { verdict: 'partial' }), ended(4), ended(5)], 'done'))
    expect(await screen.findByText('4 of 5 still solid; 1 comes back in 3 days.')).toBeTruthy()
    expect(screen.getByText('The dot product is the one to look at again.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Next →' })).toBeNull()
  })
})
