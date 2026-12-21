// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type JSX } from 'react'
import { NewSessionForm } from '../../src/renderer/src/components/NewSessionForm'
import { FirstRunContext } from '../../src/renderer/src/first-run/FirstRunContext'
import type { Session } from '../../src/core/types'
import { clearDraft } from '../../src/renderer/src/components/new-chat-draft'

afterEach(cleanup)
beforeEach(clearDraft)

beforeEach(() => {
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string) =>
      channel === 'lesson-options:defaults'
        ? { model: 'opus', effort: 'medium' }
        : channel === 'personas:list'
          ? {
              defaultId: 'exam-coach|balanced',
              practiceDefaultId: 'examiner|calm',
              entries: [
                { id: 'guided', name: 'Guided', description: 'd', builtIn: true },
                { id: 'exam-coach', name: 'Exam coach', description: 'd', builtIn: true }
              ],
              shapes: [{ id: 'balanced', name: 'Balanced', description: 'd' }],
              markers: [
                { id: 'coach', name: 'Coach', description: 'd' },
                { id: 'examiner', name: 'Examiner', description: 'd' }
              ],
              paces: [{ id: 'calm', name: 'Calm', description: 'd' }],
              roles: [
                { id: 'mentor', name: 'Mentor', description: 'd' },
                { id: 'supervisor', name: 'Supervisor', description: 'd' }
              ],
              projectDefaultId: 'role:supervisor'
            }
          : channel === 'graph:list'
            ? {
                items: [
                  {
                    id: 7,
                    text: 'The normal of ax+by+cz=d is (a,b,c)',
                    createdAt: '',
                    updatedAt: '',
                    from: []
                  },
                  { id: 8, text: 'Distance is |AP·n|/|n|', createdAt: '', updatedAt: '', from: [] }
                ],
                total: 2
              }
            : []
    ),
    on: vi.fn(() => () => undefined)
  }
})

const lesson: Session = {
  id: 's1',
  title: 'Distance from a point to a plane',
  goal: 'Distance from a point to a plane',
  phase: 'teaching',
  sdkSessionId: 'sdk',
  probe: null,
  plan: [
    { id: 'n1', title: 'Normals', dependsOn: [], status: 'done' },
    { id: 'n2', title: 'Projection', dependsOn: ['n1'], status: 'current' }
  ],
  currentNodeId: 'n2',
  model: 'sonnet',
  effort: 'high',
  kind: 'lesson',
  targets: [],
  createdAt: '',
  updatedAt: ''
}

function chooseEffort(name: string): void {
  fireEvent.click(screen.getByRole('button', { name: /^effort/i }))
  fireEvent.click(screen.getByRole('option', { name: new RegExp(name) }))
}

describe('NewSessionForm', () => {
  it('starts from his last model and effort, and sends them with the goal', async () => {
    const onCreate = vi.fn(async () => undefined)
    render(<NewSessionForm onCreate={onCreate} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^model: opus/i })).toBeTruthy())
    chooseEffort('Low effort')
    fireEvent.change(screen.getByLabelText(/lesson goal/i), { target: { value: 'Vectors' } })
    fireEvent.click(screen.getByRole('button', { name: /start lesson/i }))
    expect(onCreate).toHaveBeenCalledWith('Vectors', [], { model: 'opus', effort: 'low' })
  })

  it('shows the mode as one word that a screen reader can read and step', () => {
    render(<NewSessionForm onCreate={vi.fn()} />)
    const wheel = screen.getByRole('spinbutton', { name: 'Mode' })
    expect(wheel.getAttribute('aria-valuetext')).toBe('Lesson, 1 of 3')
    expect(wheel.textContent).toBe('Lesson')
  })

  it('is only the question, the box and its quiet lines: no Today card, resume card or graph', async () => {
    render(<NewSessionForm onCreate={vi.fn()} resume={lesson} onResume={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 'What do you want to learn?' })).toBeTruthy()
    // The box itself is empty: no words in grey (his note, 2026-12-13).
    expect(screen.getByRole('textbox', { name: 'Lesson goal' }).hasAttribute('placeholder')).toBe(
      false
    )
    expect(screen.getByRole('button', { name: /^Continue/ })).toBeTruthy()
    expect(screen.queryByText(/Pick up where you left off/)).toBeNull()
    expect(screen.queryByRole('region', { name: 'Today' })).toBeNull()
    expect(document.querySelector('.home-graph')).toBeNull()
  })

  it('leaves the Continue line out when it is switched off in Settings', () => {
    const shown = {
      deadlines: true,
      papers: true,
      boundaries: false,
      resume: false,
      corner: true,
      time: true,
      setTab: async () => undefined,
      startTour: () => undefined
    }
    render(
      <FirstRunContext.Provider value={shown}>
        <NewSessionForm onCreate={vi.fn()} resume={lesson} onResume={vi.fn()} />
      </FirstRunContext.Provider>
    )
    expect(screen.queryByRole('button', { name: /^Continue/ })).toBeNull()
  })

  it('the paperclip opens the attach menu', async () => {
    render(<NewSessionForm onCreate={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Attach/ }))
    expect(await screen.findByRole('menu', { name: 'Attach a file' })).toBeTruthy()
  })

  it('practice mode sends kind practice with the topic and chosen ideas', async () => {
    const onCreate = vi.fn(async () => undefined)
    render(<NewSessionForm onCreate={onCreate} />)
    fireEvent.click(screen.getByRole('spinbutton'))
    fireEvent.change(screen.getByLabelText(/what to practise/i), { target: { value: 'Planes' } })
    fireEvent.click(screen.getByRole('button', { name: /choose ideas from your graph/i }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /the normal of/i }))
    fireEvent.click(screen.getByRole('button', { name: /^done$/i }))
    fireEvent.click(screen.getByRole('button', { name: /start practice/i }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith('Planes', [], expect.anything(), { targets: [7] })
    )
  })

  it('project mode asks what to build and starts a project, with its files', async () => {
    const onCreate = vi.fn(async () => undefined)
    render(<NewSessionForm onCreate={onCreate} />)
    const wheel = screen.getByRole('spinbutton')
    fireEvent.keyDown(wheel, { key: 'ArrowDown' })
    fireEvent.keyDown(wheel, { key: 'ArrowDown' })
    expect(screen.getByRole('heading', { name: 'What do you want to build?' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/what to build/i), {
      target: { value: 'A weather log' }
    })
    fireEvent.click(screen.getByRole('button', { name: /start project/i }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith('A weather log', [], expect.anything(), undefined, true)
    )
  })

  it('project mode shows its role and no lesson shape (project roles 2026-12-21)', async () => {
    render(<NewSessionForm onCreate={vi.fn()} />)
    const wheel = screen.getByRole('spinbutton')
    fireEvent.keyDown(wheel, { key: 'ArrowDown' })
    fireEvent.keyDown(wheel, { key: 'ArrowDown' })
    expect((await screen.findByRole('button', { name: /^role/i })).textContent).toContain(
      'Supervisor'
    )
    expect(screen.queryByRole('button', { name: /^shape/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^voice/i })).toBeNull()
  })

  it('practice mode has its own question', () => {
    render(<NewSessionForm onCreate={vi.fn()} />)
    fireEvent.click(screen.getByRole('spinbutton'))
    expect(screen.getByRole('heading', { name: 'What do you want to practise?' })).toBeTruthy()
  })

  it('the mode he left on is remembered in the unsent draft', () => {
    const { unmount } = render(<NewSessionForm onCreate={vi.fn()} />)
    fireEvent.click(screen.getByRole('spinbutton'))
    fireEvent.click(screen.getByRole('spinbutton'))
    fireEvent.change(screen.getByLabelText(/what to build/i), { target: { value: 'A kite' } })
    unmount()
    render(<NewSessionForm onCreate={vi.fn()} />)
    expect(screen.getByRole('spinbutton').getAttribute('aria-valuetext')).toBe('Project, 3 of 3')
  })

  it('practice can start from ideas alone', async () => {
    const onCreate = vi.fn(async () => undefined)
    render(<NewSessionForm onCreate={onCreate} />)
    fireEvent.click(screen.getByRole('spinbutton'))
    expect(
      (screen.getByRole('button', { name: /start practice/i }) as HTMLButtonElement).disabled
    ).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /choose ideas from your graph/i }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /distance is/i }))
    fireEvent.click(screen.getByRole('button', { name: /^done$/i }))
    fireEvent.click(screen.getByRole('button', { name: /start practice/i }))
    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith('', [], expect.anything(), { targets: [8] })
    )
  })

  it('starts in practice when asked, even if he last taught', async () => {
    render(<NewSessionForm onCreate={vi.fn()} initialMode="practice" />)
    await waitFor(() =>
      expect(screen.getByRole('spinbutton').getAttribute('aria-valuetext')).toBe('Practice, 2 of 3')
    )
  })

  it('puts the cursor in the goal box when asked to', () => {
    const { rerender } = render(<NewSessionForm onCreate={vi.fn()} focusSignal={0} />)
    rerender(<NewSessionForm onCreate={vi.fn()} focusSignal={1} />)
    expect(document.activeElement).toBe(screen.getByLabelText('Lesson goal'))
  })
})

describe('NewSessionForm draft', () => {
  const goal = (): HTMLTextAreaElement =>
    screen.getByLabelText('Lesson goal') as HTMLTextAreaElement

  it('keeps the unsent text and files after leaving home and coming back', async () => {
    ;(window.lc.invoke as ReturnType<typeof vi.fn>).mockImplementation(async (channel: string) =>
      channel === 'files:pick-sources'
        ? ['/Users/him/Desktop/loops.py']
        : channel === 'lesson-options:defaults'
          ? { model: 'opus', effort: 'medium' }
          : []
    )
    const first = render(<NewSessionForm onCreate={vi.fn()} />)
    fireEvent.change(goal(), { target: { value: 'Why does my loop never stop?' } })
    fireEvent.click(screen.getByRole('button', { name: /Attach/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /choose a file/i }))
    expect(await screen.findByText('loops.py')).toBeTruthy()
    first.unmount()
    render(<NewSessionForm onCreate={vi.fn()} />)
    expect(goal().value).toBe('Why does my loop never stop?')
    expect(screen.getByText('loops.py')).toBeTruthy()
  })

  it('keeps the effort he chose over his saved defaults', async () => {
    const first = render(<NewSessionForm onCreate={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^model: opus/i })).toBeTruthy())
    chooseEffort('Low effort')
    fireEvent.change(goal(), { target: { value: 'Vectors' } })
    first.unmount()
    render(<NewSessionForm onCreate={vi.fn()} />)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByRole('button', { name: /^effort: low effort/i })).toBeTruthy()
  })

  it('sending empties the draft', async () => {
    const onCreate = vi.fn(async () => undefined)
    const first = render(<NewSessionForm onCreate={onCreate} />)
    fireEvent.change(goal(), { target: { value: 'Vectors' } })
    fireEvent.click(screen.getByRole('button', { name: /start lesson/i }))
    await waitFor(() => expect(onCreate).toHaveBeenCalled())
    await waitFor(() => expect(goal().value).toBe(''))
    first.unmount()
    render(<NewSessionForm onCreate={onCreate} />)
    expect(goal().value).toBe('')
  })

  it("the sidebar's Practice still switches a teaching draft to practice", async () => {
    const first = render(<NewSessionForm onCreate={vi.fn()} />)
    fireEvent.change(goal(), { target: { value: 'Planes' } })
    first.unmount()
    render(<NewSessionForm onCreate={vi.fn()} initialMode="practice" focusSignal={2} />)
    await waitFor(() =>
      expect(screen.getByRole('spinbutton').getAttribute('aria-valuetext')).toBe('Practice, 2 of 3')
    )
    expect((screen.getByLabelText(/what to practise/i) as HTMLTextAreaElement).value).toBe('Planes')
  })

  it('sending clears the draft even though the lesson opens at once', async () => {
    // Like App: starting a lesson swaps home for the lesson before onCreate resolves.
    function Host(): JSX.Element {
      const [home, setHome] = useState(true)
      return home ? (
        <NewSessionForm onCreate={async () => setHome(false)} />
      ) : (
        <button onClick={() => setHome(true)}>New lesson</button>
      )
    }
    render(<Host />)
    fireEvent.change(goal(), { target: { value: 'Vectors' } })
    fireEvent.click(screen.getByRole('button', { name: /start lesson/i }))
    fireEvent.click(await screen.findByRole('button', { name: 'New lesson' }))
    expect(goal().value).toBe('')
  })
})

describe('NewSessionForm: persona (tutor personas 2026-12-03)', () => {
  it('starts at his default persona, for teaching and for practice', async () => {
    render(<NewSessionForm onCreate={vi.fn(async () => undefined)} />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^voice: exam coach/i })).toBeTruthy()
    )
  })
})
