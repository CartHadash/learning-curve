// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import App from '../../src/renderer/src/App'
import { clearDraft } from '../../src/renderer/src/components/new-chat-draft'
import { settle } from './settle'

afterEach(cleanup)
// A draft typed on home in one test must not show up in the next.
beforeEach(clearDraft)

// Made-up data only.
const now = new Date().toISOString()
const lesson = {
  id: 's1',
  title: 'Where a line meets a plane',
  goal: 'planes',
  phase: 'teaching',
  kind: 'lesson',
  targets: [],
  plan: null,
  probe: null,
  currentNodeId: null,
  model: 'sonnet',
  effort: 'high',
  createdAt: now,
  updatedAt: now
}
const ideas = [
  { id: 1, text: 'A line is a point and a direction', createdAt: '', updatedAt: '', from: [] },
  { id: 2, text: 'The normal of a plane', createdAt: '', updatedAt: '', from: [] }
]
let invoke: ReturnType<typeof vi.fn>
let notice: string | null = null
let reviewStatus = { count: 0, minutes: 0 }
let startFails = false
let started: Array<typeof lesson & { review?: boolean }> = []
const card = (id: number, front: string): Record<string, unknown> => ({
  id,
  front,
  cued: true,
  name: null,
  text: `The answer to card ${id}`,
  example: null
})
let cards = [card(1, 'What fixes a line in space?')]

beforeEach(() => {
  started = []
  reviewStatus = { count: 0, minutes: 0 }
  cards = [card(1, 'What fixes a line in space?')]
  invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'cards:list':
        return cards
      case 'cards:grade':
        return { due: '2026-12-09' }
      case 'sessions:list':
        return [...started, lesson]
      case 'sessions:colours':
        return {}
      case 'sessions:create':
        return { ...lesson, id: 'p1', kind: 'practice', title: 'Practice' }
      case 'claude:status':
        return { status: { installed: true, loggedIn: true }, message: null }
      case 'inbox:list':
        return { items: [] }
      case 'lesson-options:defaults':
        return { model: 'sonnet', effort: 'high' }
      case 'graph:list':
        return { items: ideas, total: 2 }
      case 'graph:chains':
        return [
          {
            key: 'session:s1',
            label: 'Where a line meets a plane',
            newest: '2026-12-01T10:00:00.000Z',
            ideas: 2,
            chains: [],
            alone: ideas.map(({ id, text }) => ({ id, name: null, text }))
          }
        ]
      case 'graph:map':
        return {
          ideas: ideas.map((i) => ({ ...i, group: 'session:s1', sources: ['session:s1'] })),
          links: [],
          groups: [{ key: 'session:s1', label: 'Where a line meets a plane', count: 2 }],
          total: 2
        }
      case 'graph:auto':
        return true
      case 'graph:runs':
        return []
      case 'graph:earlier':
        return 0
      case 'claude:jobs':
        return []
      case 'deadlines:list':
        return []
      case 'review:status':
        return reviewStatus
      case 'review:start': {
        if (startFails) throw new Error('Nothing is fading right now.')
        const r = {
          ...lesson,
          id: 'r1',
          kind: 'practice',
          review: true,
          title: 'Review of 5 fading ideas'
        }
        started.push(r)
        return r
      }
      case 'claude:leftovers': {
        // Like the main process: the notice is given once, then null.
        const n = notice
        notice = null
        return n
      }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

const openGraph = async (): Promise<HTMLElement> => {
  fireEvent.click(await screen.findByRole('button', { name: 'Graph' }))
  await waitFor(() => expect(document.querySelector('.graph-page')).toBeTruthy())
  return document.querySelector('.graph-page') as HTMLElement
}

describe('App', () => {
  it('the Settings tab opens on General, and Deadlines opens Connections', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
    const list = await screen.findByRole('navigation', { name: 'Settings' })
    expect(within(list).getByRole('button', { name: 'General' }).getAttribute('aria-current')).toBe(
      'page'
    )
    // Picking a section keeps the list on screen (no remount), so keyboard focus stays in it.
    fireEvent.click(within(list).getByRole('button', { name: 'Personas' }))
    expect(list.isConnected).toBe(true)
    expect(
      within(list).getByRole('button', { name: 'Personas' }).getAttribute('aria-current')
    ).toBe('page')
    const rail = document.querySelector('aside.rail') as HTMLElement
    fireEvent.click(within(rail).getByRole('button', { name: 'Deadlines' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open Settings' }))
    const again = await screen.findByRole('navigation', { name: 'Settings' })
    expect(
      within(again).getByRole('button', { name: 'Connections' }).getAttribute('aria-current')
    ).toBe('page')
    expect(
      within(rail).getByRole('button', { name: 'Settings' }).getAttribute('aria-current')
    ).toBe('page')
  })

  it('the graph is a tab beside the sidebar, not a window over it', async () => {
    render(<App />)
    const tab = await openGraph()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(tab.closest('main')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Graph' }).getAttribute('aria-current')).toBe('page')
    expect(screen.queryByRole('button', { name: /Close your graph/ })).toBeNull()
  })

  it('Esc in the graph search clears it, and the graph stays open', async () => {
    render(<App />)
    await openGraph()
    const search = screen.getByLabelText('Search your ideas') as HTMLInputElement
    search.focus()
    fireEvent.change(search, { target: { value: 'planes' } })
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search.value).toBe('')
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(document.querySelector('.graph-page')).toBeTruthy()
  })

  it('Practise on the Chains tab closes the graph and starts one practice session', async () => {
    render(<App />)
    await openGraph()
    fireEvent.click(screen.getByRole('tab', { name: 'Trails' }))
    const page = document.querySelector('.graph-page') as HTMLElement
    fireEvent.click(await within(page).findByRole('button', { name: /Where a line meets a plane/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(await screen.findByLabelText('Select A line is a point and a direction'))
    fireEvent.click(screen.getByRole('button', { name: 'Practise' }))
    await waitFor(() => expect(document.querySelector('.graph-page')).toBeNull())
    expect(invoke.mock.calls.filter(([c]) => c === 'sessions:create')).toHaveLength(1)
  })

  it('starts on Learn, and each tab opens its screen', async () => {
    render(<App />)
    const learn = await screen.findByRole('button', { name: 'Learn' })
    expect(learn.getAttribute('aria-current')).toBe('page')
    fireEvent.click(screen.getByRole('button', { name: 'Deadlines' }))
    expect(await screen.findByRole('heading', { name: 'Deadlines' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Deadlines' }).getAttribute('aria-current')).toBe(
      'page'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Papers' }))
    expect(screen.getByRole('button', { name: 'Papers' }).getAttribute('aria-current')).toBe('page')
  })

  it('Learn from another screen puts the cursor in the goal box', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Papers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Learn' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Lesson goal')))
  })

  it('⌘2 opens Deadlines, and ⌘\\ brings the sidebar out and sends it away', async () => {
    render(<App />)
    await screen.findByRole('button', { name: 'Learn' }, { timeout: 4000 })
    await settle()
    fireEvent.keyDown(window, { key: '2', metaKey: true })
    expect(
      await screen.findByRole('heading', { name: 'Deadlines' }, { timeout: 4000 })
    ).toBeTruthy()
    // ⌘\ brings the sidebar out and holds it; the same keys send it away again.
    const rail = (): Element => document.querySelector('aside.rail')!
    expect(rail().hasAttribute('data-out')).toBe(false)
    await settle()
    fireEvent.keyDown(window, { key: '\\', metaKey: true })
    await waitFor(() => expect(rail().hasAttribute('data-out')).toBe(true), { timeout: 4000 })
    await settle()
    fireEvent.keyDown(window, { key: '\\', metaKey: true })
    await waitFor(() => expect(rail().hasAttribute('data-out')).toBe(false), { timeout: 4000 })
  })

  it('shows the launch notice once, and it can be dismissed', async () => {
    notice = 'Claude was still working from last time (writing a paper). It has been stopped.'
    // StrictMode runs start-up effects twice, as the development build does.
    render(
      <StrictMode>
        <App />
      </StrictMode>
    )
    expect(await screen.findByText(/still working from last time/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(/still working from last time/)).toBeNull()
  })

  /** The start screen's corner mark: a press opens the panel with the week and the review. */
  const openCorner = async (): Promise<void> => {
    fireEvent.click(await screen.findByRole('button', { name: 'Your week' }))
  }

  it('offers a review on home when ideas are fading, and starts it', async () => {
    reviewStatus = { count: 7, minutes: 5 }
    render(<App />)
    await openCorner()
    const line = await screen.findByRole('button', { name: /^Review/ })
    expect(line.textContent).toContain('7 fading ideas')
    expect(line.textContent).toContain('about 5 min')
    fireEvent.click(line)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('review:start', {}))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('turn:start', { sessionId: 'r1' }))
    // A review opens in the review screen, not the practice one.
    expect(await screen.findByText('Opening the review…')).toBeTruthy()
    reviewStatus = { count: 0, minutes: 0 }
  })

  it('the Review line catches up when he comes back to the window, and after a failed start', async () => {
    reviewStatus = { count: 2, minutes: 2 }
    render(<App />)
    await openCorner()
    expect(await screen.findByRole('button', { name: /^Review/ })).toBeTruthy()
    // He deleted the fading ideas elsewhere (or a day went by): focusing the window rechecks.
    reviewStatus = { count: 0, minutes: 0 }
    fireEvent.focus(window)
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Review/ })).toBeNull())
    reviewStatus = { count: 1, minutes: 1 }
    fireEvent.focus(window)
    const line = await screen.findByRole('button', { name: /^Review/ })
    // Starting fails (nothing is fading any more): the line rechecks instead of doing nothing.
    reviewStatus = { count: 0, minutes: 0 }
    startFails = true
    fireEvent.click(line)
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Review/ })).toBeNull())
    startFails = false
  })

  it('the Review line rechecks after the Graph tab, where ideas get deleted', async () => {
    reviewStatus = { count: 1, minutes: 1 }
    render(<App />)
    // The mark's dot is lit while ideas are fading.
    await waitFor(() => expect(document.querySelector('.home-mark[data-waiting]')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Graph' }))
    reviewStatus = { count: 0, minutes: 0 }
    fireEvent.click(await screen.findByRole('button', { name: 'Learn' }))
    await waitFor(() => expect(document.querySelector('.home-mark[data-waiting]')).toBeNull())
  })

  it('Flip cards on home opens a session of the fading cards, Learn still lit', async () => {
    reviewStatus = { count: 6, minutes: 5 }
    render(<App />)
    await openCorner()
    fireEvent.click(await screen.findByRole('button', { name: 'Flip cards' }))
    expect(await screen.findByText('Card 1 of 1')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('cards:list', {})
    expect(screen.getByRole('button', { name: 'Learn' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-current')).toBeNull()
  })

  it('Done goes home, asks for the review count again, and focus lands on the corner mark', async () => {
    reviewStatus = { count: 6, minutes: 5 }
    render(<App />)
    await openCorner()
    fireEvent.click(await screen.findByRole('button', { name: 'Flip cards' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Show the answer' }))
    const asked = invoke.mock.calls.filter(([c]) => c === 'review:status').length
    reviewStatus = { count: 5, minutes: 4 }
    fireEvent.click(screen.getByRole('button', { name: /Got it/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    const mark = await screen.findByRole('button', { name: 'Your week' })
    expect(invoke.mock.calls.filter(([c]) => c === 'review:status').length).toBeGreaterThan(asked)
    expect(screen.getByLabelText('Lesson goal')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(mark))
    fireEvent.click(mark)
    expect(await screen.findByText('5 fading ideas')).toBeTruthy()
  })

  it('with nothing fading after the session, Done puts the cursor in the goal box', async () => {
    reviewStatus = { count: 1, minutes: 1 }
    render(<App />)
    await openCorner()
    fireEvent.click(await screen.findByRole('button', { name: 'Flip cards' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Show the answer' }))
    reviewStatus = { count: 0, minutes: 0 }
    fireEvent.click(screen.getByRole('button', { name: /Got it/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Lesson goal')))
    expect(screen.queryByRole('button', { name: 'Flip cards' })).toBeNull()
  })

  it('Flip from the graph lights Graph, and leaving goes back to the graph on the same idea', async () => {
    render(<App />)
    await openGraph()
    fireEvent.click(
      await screen.findByRole('button', { name: 'A line is a point and a direction' })
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Flip 1 card' }))
    expect(await screen.findByText('Card 1 of 1')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('cards:list', { ids: [1] })
    expect(document.querySelector('.graph-page')).toBeNull()
    expect(screen.getByRole('button', { name: 'Graph' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-current')).toBeNull()
    // Nothing graded: Esc leaves at once, back to the graph with the idea still picked.
    await settle()
    fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('.graph-page')).toBeTruthy())
    const flip = await screen.findByRole('button', { name: 'Flip 1 card' })
    await waitFor(() => expect(document.activeElement).toBe(flip))
  })

  it('one Esc in a session opened from the graph acts on the session only', async () => {
    cards = [card(1, 'What fixes a line in space?'), card(2, 'What is a normal?')]
    render(<App />)
    await openGraph()
    fireEvent.change(screen.getByLabelText('Search your ideas'), { target: { value: 'line' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Flip 2 cards' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Show the answer' }))
    fireEvent.click(screen.getByRole('button', { name: /Got it/ }))
    expect(await screen.findByText('Card 2 of 2')).toBeTruthy()
    // No graph is mounted behind the session, so nothing else hears this Esc.
    expect(document.querySelector('.graph-page')).toBeNull()
    await settle()
    fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })
    expect(await screen.findByText('You got 1 of 1.')).toBeTruthy()
    expect(document.querySelector('.graph-page')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(document.querySelector('.graph-page')).toBeTruthy())
    // The search is not kept: the graph opens as it was opened.
    expect((screen.getByLabelText('Search your ideas') as HTMLInputElement).value).toBe('')
  })

  it('Flashcards from Chains comes back to Chains with the ticks kept and focus on Flashcards', async () => {
    render(<App />)
    await openGraph()
    fireEvent.click(screen.getByRole('tab', { name: 'Trails' }))
    const page = document.querySelector('.graph-page') as HTMLElement
    fireEvent.click(await within(page).findByRole('button', { name: /Where a line meets a plane/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(await screen.findByLabelText('Select A line is a point and a direction'))
    fireEvent.click(screen.getByRole('button', { name: 'Flashcards' }))
    expect(await screen.findByText('Card 1 of 1')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('cards:list', { ids: [1] })
    await settle()
    fireEvent.keyDown(document.activeElement ?? window, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('.graph-page')).toBeTruthy())
    expect((await screen.findByRole('tab', { name: 'Trails' })).getAttribute('aria-selected')).toBe(
      'true'
    )
    const bar = await screen.findByRole('region', { name: 'Select' })
    expect(within(bar).getByText('1 idea selected')).toBeTruthy()
    await waitFor(() =>
      expect(document.activeElement).toBe(within(bar).getByRole('button', { name: 'Flashcards' }))
    )
    expect(screen.queryByRole('button', { name: /^Flip/ })).toBeNull()
  })
})
