// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SubjectsScreen as Screen } from '../../src/renderer/src/subjects/SubjectsScreen'
import { FirstRunContext } from '../../src/renderer/src/first-run/FirstRunContext'
import type { ComponentProps, JSX } from 'react'

/** The screen with grade boundaries switched on, as he has them. */
const SubjectsScreen = (props: ComponentProps<typeof Screen>): JSX.Element => (
  <FirstRunContext.Provider
    value={{
      deadlines: true,
      papers: true,
      boundaries: true,
      resume: true,
      corner: true,
      time: true,
      setTab: async () => undefined,
      startTour: () => undefined
    }}
  >
    <Screen {...props} />
  </FirstRunContext.Provider>
)
import { subjectsList } from './subjects-fixtures'

afterEach(cleanup)

let invoke: ReturnType<typeof vi.fn>
beforeEach(() => {
  invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'profile:get':
        return {
          origin: 'existing',
          programmeKind: null,
          ib: true,
          subjects: [],
          examDate: null,
          persona: null
        }
      case 'subjects:list':
        return subjectsList()
      case 'boundaries:get':
        return [
          {
            subjectId: 'math-aa-hl',
            component: 'overall',
            max: 100,
            lower: [0, 10, 20, 30, 40, 50, 60],
            source: 'May 2026',
            timezone: 2
          }
        ]
      case 'marks:subject':
        return {
          results: [
            {
              id: 2,
              subjectId: 'math-aa-hl',
              source: 'school',
              sourceId: 'S',
              name: 'Unit test',
              date: '2026-11-12',
              got: 30,
              max: 40,
              tAllowed: null,
              tUsed: null,
              calc: null,
              timed: null,
              well: null,
              improve: null,
              topics: []
            },
            {
              id: 1,
              subjectId: 'math-aa-hl',
              source: 'tracker',
              sourceId: 'P1',
              name: 'Paper 1 (20 min)',
              date: '2026-09-01',
              got: 14,
              max: 20,
              tAllowed: 20,
              tUsed: 20,
              calc: 'none',
              timed: true,
              well: null,
              improve: null,
              topics: []
            }
          ],
          assessments: [],
          notes: [
            {
              topicId: 'g_line',
              note: 'Mixes up direction and position.',
              may: 'weak',
              severity: 2,
              suggestion: null
            }
          ]
        }
      case 'marks:topics':
        return [
          {
            topicId: 'g_line',
            percent: 37.5,
            grade: 4,
            trend: 'down',
            attempts: 2,
            struggled: 1,
            gap: true
          }
        ]
      case 'subjects:proficiency':
        return [{ topicId: 'g_line', level: 'shaky', score: 0.38 }]
      case 'marks:recurring':
        return [{ pattern: 'rounding', count: 3, lost: 4, topics: ['g_line'] }]
      case 'marks:delete-result':
        return undefined
      case 'subjects:remove-topic':
        return { ok: false, usedIn: ['1 lesson'] }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

describe('SubjectsScreen', () => {
  it('lists subjects with full names and opens one to show its topics and boundaries', async () => {
    render(<SubjectsScreen />)
    fireEvent.click(
      await screen.findByRole('button', { name: /Mathematics: analysis and approaches HL/ })
    )
    expect(await screen.findByText('Sequences & series')).toBeTruthy()
    expect(screen.getByText('Geometry & trigonometry')).toBeTruthy()
    expect(screen.getByText('Mixes up direction and position.')).toBeTruthy()
    expect(await screen.findByRole('rowheader', { name: /overall/i })).toBeTruthy()
    expect(screen.getByText('Paper 1 (20 min)')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('boundaries:get', { subjectId: 'math-aa-hl' })
  })

  it('marks draft topic lists', async () => {
    render(<SubjectsScreen />)
    fireEvent.click(await screen.findByRole('button', { name: /Physics SL/ }))
    expect(await screen.findByText(/you haven't checked it yet/i)).toBeTruthy()
  })

  it('says what subjects are for and how to add one when there are none', async () => {
    invoke.mockImplementation(async (c: string) => (c === 'subjects:list' ? [] : undefined))
    render(<SubjectsScreen />)
    expect(await screen.findByText(/a subject is a course you study/i)).toBeTruthy()
    expect(screen.getByText(/choose new subject above/i)).toBeTruthy()
    expect(screen.queryByText(/draft/i)).toBeNull()
  })

  it('removing a topic in use shows where it is used', async () => {
    render(<SubjectsScreen />)
    fireEvent.click(
      await screen.findByRole('button', { name: /Mathematics: analysis and approaches HL/ })
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Lines in 3D' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }))
    expect(await screen.findByText(/used in 1 lesson/)).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('subjects:remove-topic', { id: 'g_line' })
  })

  it('a studied topic shows how well it is known and the gap with its button', async () => {
    const onPractise = vi.fn()
    render(<SubjectsScreen onPractise={onPractise} />)
    expect(await screen.findByText('Early rounding')).toBeTruthy()
    fireEvent.click(
      await screen.findByRole('button', { name: /Mathematics: analysis and approaches HL/ })
    )
    const row = (await screen.findByText('Shaky')).closest('.topic-row') as HTMLElement
    expect(row.textContent).toContain('Lines in 3D')
    // Only studied topics get a row of their own; the rest wait in the "All topics" fold.
    expect(document.querySelectorAll('.topic-row')).toHaveLength(1)
    expect(row.textContent).toMatch(/exam-execution gap/i)
    fireEvent.click(within(row).getByRole('button', { name: /Practise under time/ }))
    expect(onPractise).toHaveBeenCalledWith(
      'math-aa-hl',
      'Lines in 3D',
      'Mathematics: analysis and approaches HL'
    )
  })
  it('deleting a teacher-marked paper asks first', async () => {
    render(<SubjectsScreen />)
    fireEvent.click(
      await screen.findByRole('button', { name: /Mathematics: analysis and approaches HL/ })
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Unit test' }))
    expect(invoke).not.toHaveBeenCalledWith('marks:delete-result', { id: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete Unit test' }))
    expect(invoke).toHaveBeenCalledWith('marks:delete-result', { id: 2 })
  })
})

describe('SubjectsScreen: a topic list that never came (0.3.1)', () => {
  it('says so, asks the tutor again, and lets him add the first topic himself', async () => {
    const lost = { ...subjectsList()[0], id: 'film', name: 'Film', draft: true, topics: [] }
    const before = invoke.getMockImplementation()! as (c: string, r: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req: unknown) =>
      channel === 'subjects:list'
        ? [lost]
        : channel === 'subjects:redraft'
          ? { ok: false }
          : before(channel, req)
    )
    render(<SubjectsScreen />)
    fireEvent.click(await screen.findByRole('button', { name: /Film/ }))
    expect(await screen.findByText(/no topics yet/)).toBeTruthy()
    expect(screen.queryByText(/The tutor wrote this topic list/)).toBeNull()
    fireEvent.click(screen.getByText('Ask the tutor again'))
    expect(await screen.findByText(/couldn't draft the list/)).toBeTruthy()
    fireEvent.click(screen.getByText('Add a topic'))
    fireEvent.change(screen.getByLabelText('Topic name'), { target: { value: 'Editing' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add topic' }))
    expect(invoke).toHaveBeenCalledWith('subjects:add-topic', {
      subjectId: 'film',
      area: 'Film',
      name: 'Editing'
    })
  })
})
