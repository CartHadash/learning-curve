// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Sidebar, type Tab } from '../../src/renderer/src/components/Sidebar'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Session } from '../../src/core/types'

// The usage line at the foot asks the main process; nothing reported yet.
beforeEach(() => {
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async () => null),
    on: vi.fn(() => () => undefined)
  }
})

const now = new Date().toISOString()
const sessions = [
  { id: 'a', title: 'Help me with vectors', kind: 'lesson', phase: 'teaching', updatedAt: now },
  { id: 'b', title: 'Networks', kind: 'lesson', phase: 'done', updatedAt: now },
  { id: 'c', title: 'Practice: vectors', kind: 'practice', phase: 'teaching', updatedAt: now }
] as Session[]

type Props = Parameters<typeof Sidebar>[0]
const setup = (
  over: Partial<Props> = {}
): Props & ReturnType<typeof render> & { rail: () => HTMLElement } => {
  const props: Props = {
    tab: 'learn' as Tab | null,
    inboxCount: 0,
    sessions,
    selectedId: null,
    open: false,
    onOpenChange: vi.fn(),
    onTab: vi.fn(),
    onOpenLesson: vi.fn(),
    ...over
  }
  const r = render(<Sidebar {...props} />)
  return { ...props, ...r, rail: () => document.querySelector('aside.rail') as HTMLElement }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Sidebar', () => {
  it('shows the six tabs in order and marks the current one', () => {
    const s = setup({ tab: 'graph' })
    const tabs = [...document.querySelectorAll('button.rail-tab')].map((b) =>
      b.getAttribute('aria-label')
    )
    expect(tabs).toEqual(['Learn', 'Deadlines', 'Graph', 'Papers', 'Subjects', 'Settings'])
    expect(screen.getByRole('button', { name: 'Graph' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Learn' }).getAttribute('aria-current')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Deadlines' }))
    expect(s.onTab).toHaveBeenCalledWith('deadlines')
  })

  it('leaves out the tabs it is told to hide, and the others close up', () => {
    setup({ hidden: ['deadlines', 'papers'] })
    const tabs = [...document.querySelectorAll('button.rail-tab')].map((b) =>
      b.getAttribute('aria-label')
    )
    expect(tabs).toEqual(['Learn', 'Graph', 'Subjects', 'Settings'])
  })

  it('counts new Inbox items on the Settings tab', () => {
    setup({ inboxCount: 2 })
    expect(screen.getByRole('button', { name: 'Settings, 2 new' })).toBeTruthy()
  })

  /** The pointer somewhere in the window, x px from its left edge. */
  const pointerAt = (x: number): void => {
    fireEvent.pointerMove(window, { clientX: x, clientY: 300 })
  }
  const isOut = (s: { rail: () => HTMLElement }): boolean => s.rail().hasAttribute('data-out')

  it('is away with no button for it, and slides out when the pointer reaches the left edge', () => {
    vi.useFakeTimers()
    const s = setup()
    expect(isOut(s)).toBe(false)
    expect(s.rail().hasAttribute('inert')).toBe(true)
    expect(screen.queryByRole('button', { name: /sidebar/i })).toBeNull()
    pointerAt(400)
    expect(isOut(s)).toBe(false)
    pointerAt(6)
    expect(isOut(s)).toBe(true)
    expect(s.rail().hasAttribute('inert')).toBe(false)
    // It stays while the pointer is over where it lies, even before the card has arrived there.
    pointerAt(120)
    act(() => vi.advanceTimersByTime(1000))
    expect(isOut(s)).toBe(true)
    pointerAt(400)
    act(() => vi.advanceTimersByTime(299))
    expect(isOut(s)).toBe(true)
    // Coming back before the delay keeps it out.
    pointerAt(150)
    fireEvent.mouseEnter(s.rail())
    act(() => vi.advanceTimersByTime(400))
    expect(isOut(s)).toBe(true)
    pointerAt(400)
    fireEvent.mouseLeave(s.rail())
    act(() => vi.advanceTimersByTime(300))
    expect(isOut(s)).toBe(false)
    // The pointer leaving the window sends it away too.
    pointerAt(4)
    fireEvent.mouseLeave(document.documentElement)
    act(() => vi.advanceTimersByTime(300))
    expect(isOut(s)).toBe(false)
    // Picking a tab while it is out sends it away at once.
    pointerAt(2)
    fireEvent.click(screen.getByRole('button', { name: 'Papers' }))
    expect(s.onTab).toHaveBeenCalledWith('papers')
    expect(isOut(s)).toBe(false)
  })

  it('goes again when the pointer crosses the edge and moves on, never entering it', () => {
    vi.useFakeTimers()
    const s = setup()
    pointerAt(3)
    pointerAt(500)
    act(() => vi.advanceTimersByTime(300))
    expect(isOut(s)).toBe(false)
  })

  it('has a hint at the left edge that wakes when the pointer is near and goes while it is out', () => {
    const s = setup()
    const hint = document.querySelector('.rail-edge') as HTMLElement
    expect(hint.hasAttribute('data-near')).toBe(false)
    pointerAt(60)
    expect(hint.hasAttribute('data-near')).toBe(true)
    expect(isOut(s)).toBe(false)
    pointerAt(5)
    expect(hint.hasAttribute('data-out')).toBe(true)
  })

  it('held out by the shortcut: the focus goes in, and Esc or a press beside it lets it go', () => {
    const s = setup({ open: true, tab: 'deadlines' })
    expect(isOut(s)).toBe(true)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Deadlines' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(s.onOpenChange).toHaveBeenLastCalledWith(false)
    fireEvent.mouseDown(document.body)
    expect(s.onOpenChange).toHaveBeenCalledTimes(2)
    // A lesson picked from it lets it go as well.
    fireEvent.click(screen.getByText('Networks'))
    expect(s.onOpenLesson).toHaveBeenCalledWith('b')
    expect(s.onOpenChange).toHaveBeenCalledTimes(3)
  })

  it('takes no room on the page: it lies over it, and the page has one full column', () => {
    const read = (file: string): string =>
      readFileSync(join(__dirname, '../../src/renderer/src', file), 'utf8')
    const rail = read('components/sidebar.css').match(/\n\.rail \{[^}]*\}/)![0]
    expect(rail).toMatch(/position: fixed/)
    expect(rail).toMatch(/transform: translateX\(calc\(-100% - 16px\)\)/)
    const app = read('styles/base.css').match(/\n\.app \{[^}]*\}/)![0]
    expect(app).toMatch(/grid-template-columns: minmax\(0, 1fr\);/)
  })

  it('shows the app mark first at the top, beside the name', () => {
    setup()
    const top = document.querySelector('.rail-top') as HTMLElement
    const mark = top.querySelector('svg.app-mark')
    const brand = top.querySelector('.rail-brand')
    expect(mark?.getAttribute('aria-hidden')).toBe('true')
    expect(brand?.textContent).toBe('Learning Curve')
    expect(mark!.compareDocumentPosition(brand!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('goes to the main screen when the mark is pressed, as the Learn tab does', () => {
    const s = setup({ tab: 'graph' })
    fireEvent.click(screen.getByRole('button', { name: 'Learning Curve: go to the main screen' }))
    expect(s.onTab).toHaveBeenCalledWith('learn')
  })

  it('names the search box and each filter on the control itself', () => {
    setup()
    expect(screen.getByRole('searchbox').getAttribute('aria-label')).toBe('Search lessons')
    const group = screen.getByRole('radiogroup', { name: 'Which lessons' })
    expect(
      Array.from(group.querySelectorAll('input')).map((r) => r.getAttribute('aria-label'))
    ).toEqual(['Lesson', 'Practice', 'Project', 'All'])
  })

  it('searches lesson titles and filters by kind', () => {
    const s = setup()
    fireEvent.change(screen.getByLabelText('Search lessons'), { target: { value: 'vectors' } })
    expect(screen.queryByText('Networks')).toBeNull()
    expect(screen.getByText('Help me with vectors')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Practice' }))
    expect(screen.queryByText('Help me with vectors')).toBeNull()
    fireEvent.click(screen.getByText('Practice: vectors'))
    expect(s.onOpenLesson).toHaveBeenCalledWith('c')
  })

  it('lists running Claude jobs with a Stop each, and hides the list when none run', () => {
    const onStopJob = vi.fn()
    const jobs = [{ id: 'j1', job: { kind: 'paper-write' as const, label: 'writing a paper' } }]
    const s = setup({ jobs, onStopJob })
    expect(screen.getByRole('region', { name: 'Agent is working' }).textContent).toContain(
      'writing a paper'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Stop writing a paper' }))
    expect(onStopJob).toHaveBeenCalledWith('j1')
    s.rerender(<Sidebar {...s} jobs={[]} onStopJob={onStopJob} />)
    expect(screen.queryByRole('region', { name: 'Agent is working' })).toBeNull()
  })

  it('shows a reading row with its own Stop button, even with no Claude jobs', () => {
    const onStopReading = vi.fn()
    setup({ reading: 'Reading bio.pdf', onStopReading })
    const region = screen.getByRole('region', { name: 'Agent is working' })
    expect(region.textContent).toContain('Reading bio.pdf')
    fireEvent.click(screen.getByRole('button', { name: 'Stop Reading bio.pdf' }))
    expect(onStopReading).toHaveBeenCalledTimes(1)
  })

  it('puts the reading row after the jobs', () => {
    const jobs = [{ id: 'j1', job: { kind: 'paper-write' as const, label: 'writing a paper' } }]
    setup({ jobs, reading: 'Reading bio.pdf' })
    const rows = document.querySelectorAll('.side-job')
    expect(rows).toHaveLength(2)
    expect(rows[1].textContent).toContain('Reading bio.pdf')
  })

  it('hides the section when nothing is running', () => {
    setup({ jobs: [], reading: null })
    expect(screen.queryByText('Agent is working')).toBeNull()
  })
})
