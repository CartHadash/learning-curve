// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SubjectsScreen } from '../../src/renderer/src/subjects/SubjectsScreen'
import { FirstRunContext } from '../../src/renderer/src/first-run/FirstRunContext'
import { subjectsList } from './subjects-fixtures'

afterEach(cleanup)

/** `ib` here is the switch: grade boundaries on or off. */
const mount = (ib: boolean): void => {
  const invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'profile:get':
        return {
          origin: ib ? 'existing' : 'setup',
          programmeKind: ib ? null : 'a-level',
          ib,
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
        return { results: [], assessments: [], notes: [] }
      case 'marks:topics':
      case 'marks:recurring':
        return []
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  render(
    <FirstRunContext.Provider
      value={{
        deadlines: true,
        papers: true,
        boundaries: ib,
        resume: true,
        corner: true,
        time: true,
        setTab: async () => undefined,
        startTour: () => undefined
      }}
    >
      <SubjectsScreen />
    </FirstRunContext.Provider>
  )
}

describe('grade boundaries follow their switch in Settings', () => {
  it('hidden while the switch is off', async () => {
    mount(false)
    await screen.findByRole('button', { name: /Mathematics: analysis and approaches HL/ })
    expect(screen.queryByRole('button', { name: 'Import grade boundaries' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Mathematics: analysis and approaches HL/ }))
    await screen.findByText('Sequences & series')
    expect(screen.queryByRole('rowheader', { name: /overall/i })).toBeNull()
    expect(screen.queryByText(/boundaries/i)).toBeNull()
  })

  it("shown on a subject's page once switched on", async () => {
    mount(true)
    fireEvent.click(
      await screen.findByRole('button', { name: /Mathematics: analysis and approaches HL/ })
    )
    expect(await screen.findByRole('rowheader', { name: /overall/i })).toBeTruthy()
  })
})
