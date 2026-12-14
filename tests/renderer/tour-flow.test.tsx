// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { JSX } from 'react'
import App from '../../src/renderer/src/App'

// The first-time tour wired into the app (first-time experience design 2026-12-05, §1).

vi.mock('../../src/renderer/src/deadlines/DeadlinesScreen', () => ({
  DeadlinesScreen: (): JSX.Element => <h1>Deadlines screen</h1>
}))

vi.mock('../../src/renderer/src/lesson/LessonView', () => ({
  LessonView: (): JSX.Element => <h1>Lesson screen</h1>
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

let tour: boolean
let extras: boolean
let appearance: { notes: boolean; motion: boolean; topics: null; theme: string }
let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  tour = true
  extras = true
  appearance = { notes: true, motion: true, topics: null, theme: 'system' }
  invoke = vi.fn(async (channel: string, req?: unknown) => {
    switch (channel) {
      case 'setup:status':
        return { show: false, sessionId: null }
      case 'firstrun:get':
        return { tour, deadlines: extras, papers: extras }
      case 'firstrun:tour-done':
        tour = false
        return undefined
      case 'sessions:list':
        return []
      case 'sessions:colours':
        return {}
      case 'claude:status':
        return { status: { installed: true, loggedIn: true }, message: null }
      case 'lesson-options:defaults':
        return { model: 'sonnet', effort: 'high' }
      case 'deadlines:list':
        return []
      case 'inbox:list':
        return { items: [], pending: [], newCount: 0, papers: [] }
      case 'review:status':
        return { count: 0, minutes: 0 }
      case 'appearance:get':
        return appearance
      case 'appearance:set':
        appearance = { ...appearance, ...(req as Partial<typeof appearance>) }
        return appearance
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

const dialog = (): Promise<HTMLElement> =>
  screen.findByRole('dialog', { name: 'Tour of Learning Curve' }, { timeout: 4000 })
const next = (): void => {
  fireEvent.click(screen.getByRole('button', { name: /^Next/ }))
}
const tourDone = (): unknown[][] => invoke.mock.calls.filter(([c]) => c === 'firstrun:tour-done')
/** The tab the sidebar marks as active (the sidebar is inert during the tour, so not by role). */
const activeTab = (): string | null =>
  document.querySelector('button.rail-tab[aria-current="page"]')?.getAttribute('aria-label') ?? null

describe('the tour after setup', () => {
  it('runs when the app is told to, starting at 1 of 5 round the message box and its menus', async () => {
    render(<App />)
    const card = await dialog()
    expect(within(card).getByText('1 of 5')).toBeTruthy()
    const composer = document.querySelector('[data-tour="composer"]')
    expect(composer).not.toBeNull()
    // The spotlit element holds both the message box and its option pills.
    expect(composer!.querySelector('textarea.goal-input')).not.toBeNull()
    expect(composer!.querySelector('.lesson-options')).not.toBeNull()
    expect(composer!.querySelector('.mode-switch')).not.toBeNull()
  })

  it('does not mark the tour as seen when it shows, only when it is skipped (once)', async () => {
    render(<App />)
    await dialog()
    expect(tourDone()).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(tourDone()).toHaveLength(1)
  })

  it('after Skip the start screen is live again with the cursor in the message box', async () => {
    render(<App />)
    await dialog()
    next()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const box = screen.getByLabelText('Lesson goal')
    await waitFor(() => expect(document.activeElement).toBe(box))
    expect(document.querySelector('main')!.hasAttribute('inert')).toBe(false)
    // The sidebar is away again (it was held out for the tour).
    expect(document.querySelector('.rail')!.hasAttribute('data-out')).toBe(false)
    expect(document.querySelector('[data-tour-stage]')).toBeNull()
  })

  it('shows the example lesson for the lesson stops and the example graph for the graph stops', async () => {
    render(<App />)
    await dialog()
    expect(activeTab()).toBe('Learn')
    next()
    await waitFor(() => expect(document.querySelector('[data-tour-stage="lesson"]')).not.toBeNull())
    expect(screen.queryByLabelText('Lesson goal')).toBeNull()
    expect(activeTab()).toBe('Learn')
    next()
    expect(screen.getByText('3 of 5')).toBeTruthy()
    expect(document.querySelector('[data-tour-stage="lesson"]')).not.toBeNull()
    next()
    expect(screen.getByText('4 of 5')).toBeTruthy()
    await waitFor(() => expect(document.querySelector('[data-tour-stage="graph"]')).not.toBeNull())
    expect(document.querySelector('[data-tour-stage="lesson"]')).toBeNull()
    expect(activeTab()).toBe('Graph')
    // Back to the start: the live start screen again.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('1 of 5')).toBeTruthy()
    await waitFor(() => expect(screen.getByLabelText('Lesson goal')).toBeTruthy())
    expect(document.querySelector('[data-tour-stage]')).toBeNull()
  })

  it('lays the graph stage out as the real Graph tab: the same page wrapper straight in the main column', async () => {
    render(<App />)
    await dialog()
    for (let i = 0; i < 3; i++) next()
    await waitFor(() => expect(document.querySelector('[data-tour-stage="graph"]')).not.toBeNull())
    const stage = document.querySelector('[data-tour-stage="graph"]')!
    expect(stage.parentElement?.tagName).toBe('MAIN')
    expect(stage.classList.contains('graph-page')).toBe(true)
    // The real page's chain: .graph-page > .graph-screen > .graph-body.graph-body-map > .graph-map-wrap
    const screenEl = stage.firstElementChild!
    expect(screenEl.className).toBe('graph-screen')
    const body = screenEl.querySelector(':scope > .graph-body.graph-body-map')
    expect(body).not.toBeNull()
    expect(body!.querySelector(':scope > .graph-map-wrap[data-tour="map"]')).not.toBeNull()
    // The overlay's host is the only other thing in the app's grid, and it draws no box (see
    // tour-styles.test): the stage gets the whole height, as the Graph tab does.
    expect(document.querySelector('.app > .tour-host')).not.toBeNull()
  })

  it('keeps everything behind the card out of reach while it runs', async () => {
    render(<App />)
    await dialog()
    expect(document.querySelector('main')!.hasAttribute('inert')).toBe(true)
    expect(document.querySelector('.rail')!.hasAttribute('inert')).toBe(true)
  })

  it('suspends the app shortcuts: ⌘N and ⌘2 change nothing during the tour', async () => {
    render(<App />)
    await dialog()
    next()
    await waitFor(() => expect(document.querySelector('[data-tour-stage="lesson"]')).not.toBeNull())
    fireEvent.keyDown(window, { key: 'n', metaKey: true })
    fireEvent.keyDown(window, { key: '2', metaKey: true })
    // Still the tour, on the same stop, over the same stage.
    expect(screen.getByRole('dialog', { name: 'Tour of Learning Curve' })).toBeTruthy()
    expect(screen.getByText('2 of 5')).toBeTruthy()
    expect(document.querySelector('[data-tour-stage="lesson"]')).not.toBeNull()
    expect(screen.queryByLabelText('Lesson goal')).toBeNull()
    // No new lesson and no panel.
    expect(invoke).not.toHaveBeenCalledWith('sessions:create', expect.anything())
    expect(screen.queryByText('Deadlines screen')).toBeNull()
    expect(activeTab()).toBe('Learn')
  })

  it('ends after the closing card with the flag set and the cursor in the message box', async () => {
    render(<App />)
    await dialog()
    for (let i = 0; i < 4; i++) next()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(tourDone()).toHaveLength(0)
    // Any key ends the closing card.
    fireEvent.keyDown(document.activeElement ?? window, { key: 'a' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(tourDone()).toHaveLength(1)
    const box = screen.getByLabelText('Lesson goal')
    await waitFor(() => expect(document.activeElement).toBe(box))
  })

  it('with motion, the overlay fades out before it goes, then the box takes the cursor', async () => {
    document.documentElement.style.setProperty('--dur-pop-out', '150ms')
    try {
      render(<App />)
      await dialog()
      // Motion counts once the setting has been read.
      await waitFor(() =>
        expect(document.querySelector('.tour')!.getAttribute('data-motion')).toBe('on')
      )
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
      expect(tourDone()).toHaveLength(1)
      // Still there, fading, with the app behind it not yet reachable.
      expect(document.querySelector('.tour-host[data-leaving]')).not.toBeNull()
      expect(document.querySelector('main')!.hasAttribute('inert')).toBe(true)
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(document.querySelector('main')!.hasAttribute('inert')).toBe(false)
      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Lesson goal')))
      expect(tourDone()).toHaveLength(1)
    } finally {
      document.documentElement.style.removeProperty('--dur-pop-out')
    }
  })

  it('a key pressed while the overlay fades after Skip changes nothing: the start screen is back', async () => {
    document.documentElement.style.setProperty('--dur-pop-out', '150ms')
    try {
      render(<App />)
      await dialog()
      await waitFor(() =>
        expect(document.querySelector('.tour')!.getAttribute('data-motion')).toBe('on')
      )
      fireEvent.keyDown(window, { key: 'Escape' })
      // Inside the fade: the tour is still mounted, but over.
      expect(document.querySelector('.tour-host[data-leaving]')).not.toBeNull()
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      fireEvent.keyDown(window, { key: 'Enter' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(document.querySelector('[data-tour-stage]')).toBeNull()
      expect(screen.getByLabelText('Lesson goal')).toBeTruthy()
      expect(tourDone()).toHaveLength(1)
    } finally {
      document.documentElement.style.removeProperty('--dur-pop-out')
    }
  })

  it('holds the sidebar out for the tour, and lets it go again after', async () => {
    render(<App />)
    await dialog()
    const rail = document.querySelector('aside.rail')!
    expect(rail.hasAttribute('data-out')).toBe(true)
    // It is there to be pointed at, not used.
    expect(rail.hasAttribute('inert')).toBe(true)
    next()
    expect(screen.getByText('2 of 5')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(rail.hasAttribute('data-out')).toBe(false)
  })

  it('with Motion off, the tour does not move from the first frame on', async () => {
    appearance = { ...appearance, motion: false }
    render(<App />)
    await dialog()
    const still = (): void => {
      expect(document.querySelector('.tour')!.getAttribute('data-motion')).toBe('off')
      expect(document.querySelector('[data-pulse]')).toBeNull()
      expect(document.querySelector('.tour-screen')).toBeNull()
    }
    // Before the setting has been read, and after.
    still()
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('appearance:get', undefined))
    await new Promise((r) => setTimeout(r, 20))
    still()
    next()
    await waitFor(() => expect(document.querySelector('[data-tour-stage="lesson"]')).not.toBeNull())
    expect(document.querySelector('[data-tour-stage="lesson"]')!.getAttribute('data-motion')).toBe(
      'off'
    )
  })

  it('logs a tour flag that could not be stored, instead of dropping it silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'firstrun:tour-done') throw new Error('disk full')
      if (channel === 'setup:status') return { show: false, sessionId: null }
      if (channel === 'firstrun:get') return { tour: true, deadlines: true, papers: true }
      if (channel === 'sessions:list') return []
      return undefined
    })
    render(<App />)
    await dialog()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(warn).toHaveBeenCalled())
    warn.mockRestore()
  })
})

describe('the tour from Settings', () => {
  it('does not run on its own once seen; Show the tour again runs it from 1 of 5', async () => {
    tour = false
    render(<App />)
    await screen.findByRole('button', { name: /^Settings/ }, { timeout: 4000 })
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('firstrun:get', undefined))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Settings/ }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show the tour again' }, { timeout: 4000 })
    )
    const card = await dialog()
    expect(within(card).getByText('1 of 5')).toBeTruthy()
    // Settings closed, the start screen shows behind the card.
    expect(document.querySelector('[data-tour="composer"]')).not.toBeNull()
    expect(activeTab()).toBe('Learn')
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(tourDone()).toHaveLength(1)
  })

  it('follows Motion turned off in Settings › Appearance just before', async () => {
    tour = false
    render(<App />)
    await screen.findByRole('button', { name: /^Settings/ }, { timeout: 4000 })
    // The app has read Motion as on.
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('appearance:get', undefined))
    fireEvent.click(screen.getByRole('button', { name: /^Settings/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Appearance' }, { timeout: 4000 }))
    fireEvent.click(await screen.findByRole('switch', { name: 'Let them move' }, { timeout: 4000 }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('appearance:set', { motion: false }))
    fireEvent.click(await screen.findByRole('button', { name: 'General' }, { timeout: 4000 }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show the tour again' }, { timeout: 4000 })
    )
    await dialog()
    await waitFor(() =>
      expect(document.querySelector('.tour')!.getAttribute('data-motion')).toBe('off')
    )
    expect(document.querySelector('[data-pulse]')).toBeNull()
    expect(document.querySelector('.tour-screen')).toBeNull()
  })
})
