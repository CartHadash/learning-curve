// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CardSession } from '../../src/renderer/src/cards/CardSession'
import type { FlashCard, Grade } from '../../src/core/flashcards/cards'
import { localDate } from '../../src/core/common/dates'
import { settle } from './settle'

afterEach(cleanup)

const A: FlashCard = {
  id: 1,
  front: 'What is $x^2$ at 3?',
  cued: true,
  name: 'Squaring',
  text: 'Multiply the number by itself, so it is nine.',
  example: 'Minus three squared is nine too.'
}
const B: FlashCard = {
  id: 2,
  front: 'Views vs copies',
  cued: false,
  name: 'Views vs copies',
  text: 'A slice of a NumPy array shares memory with the array it came from.',
  example: 'Changing b = a[1:3] changes a as well.'
}

/** A day `n` days from today, on his Mac's clock. */
function inDays(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return localDate(d)
}

type GradeReply = { due: string } | null | Promise<{ due: string } | null>

function mount(
  opts: {
    cards?: FlashCard[]
    grade?: (req: { id: number; grade: Grade }) => GradeReply
  } = {}
): { invoke: ReturnType<typeof vi.fn>; onDone: ReturnType<typeof vi.fn> } {
  const cards = opts.cards ?? [A, B]
  const invoke = vi.fn(async (channel: string, req?: unknown) => {
    if (channel === 'cards:list') return cards
    if (channel === 'cards:grade')
      return opts.grade ? opts.grade(req as { id: number; grade: Grade }) : { due: inDays(14) }
    return undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  const onDone = vi.fn()
  render(<CardSession ids={[1, 2]} onDone={onDone} />)
  return { invoke, onDone }
}

/** Finds text, then lets React finish that render (see settle), so keys reach this screen. */
async function shown(...args: Parameters<typeof screen.findByText>): Promise<HTMLElement> {
  const el = await screen.findByText(...args)
  await settle()
  return el
}

const card = (): HTMLElement => document.querySelector('[data-side]') as HTMLElement
const gradeCalls = (invoke: ReturnType<typeof vi.fn>): unknown[][] =>
  invoke.mock.calls.filter((c) => c[0] === 'cards:grade')

/** Space with focus on the page itself (nothing focused). */
function spaceOnBody(): void {
  fireEvent.keyDown(document.body, { key: ' ', code: 'Space' })
}

/**
 * Space on a focused button, as the browser does it: the keydown bubbles to the window, then the
 * browser clicks the button itself (jsdom doesn't, so the click is fired here).
 */
function spaceOnButton(el: HTMLElement): void {
  const goOn = fireEvent.keyDown(el, { key: ' ', code: 'Space' })
  fireEvent.keyUp(el, { key: ' ', code: 'Space' })
  if (goOn) fireEvent.click(el)
}

const key = (k: string, extra: Partial<KeyboardEventInit> = {}): void => {
  fireEvent.keyDown(document.body, { key: k, ...extra })
}

describe('CardSession', () => {
  it("shows the first card's question and no grades yet", async () => {
    const { invoke } = mount()
    expect(await shown('Card 1 of 2')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('cards:list', { ids: [1, 2] })
    expect(card().getAttribute('data-side')).toBe('front')
    expect(document.activeElement).toBe(card())
    expect(card().querySelector('.katex')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Card 1 of 2')
    expect(screen.queryByRole('button', { name: /Missed/ })).toBeNull()
  })

  it('Space turns the card and the grades appear', async () => {
    mount()
    await shown('Card 1 of 2')
    spaceOnBody()
    expect(card().getAttribute('data-side')).toBe('back')
    expect(card().getAttribute('aria-label')).toBe('Show the question')
    expect(screen.getByText(A.text)).toBeTruthy()
    expect(screen.getByText('Squaring')).toBeTruthy()
    expect(screen.getByText('For example')).toBeTruthy()
    const missed = screen.getByRole('button', { name: /Missed/ })
    const partly = screen.getByRole('button', { name: /Partly/ })
    const got = screen.getByRole('button', { name: /Got it/ })
    expect(missed.getAttribute('aria-keyshortcuts')).toBe('1')
    expect(partly.getAttribute('aria-keyshortcuts')).toBe('2')
    expect(got.getAttribute('aria-keyshortcuts')).toBe('3')
  })

  it('Space on the focused card turns it once', async () => {
    mount()
    await shown('Card 1 of 2')
    expect(card().getAttribute('aria-label')).toBe('Show the answer')
    // The page leaves Space on the card to the browser, whose click turns it.
    expect(fireEvent.keyDown(card(), { key: ' ', code: 'Space' })).toBe(true)
    expect(card().getAttribute('data-side')).toBe('front')
    fireEvent.keyUp(card(), { key: ' ', code: 'Space' })
    fireEvent.click(card())
    expect(card().getAttribute('data-side')).toBe('back')
    spaceOnButton(card())
    expect(card().getAttribute('data-side')).toBe('front')
  })

  it('1 does nothing before the back is shown', async () => {
    const { invoke } = mount()
    await shown('Card 1 of 2')
    key('1')
    await act(async () => undefined)
    expect(gradeCalls(invoke)).toHaveLength(0)
    expect(screen.getByText('Card 1 of 2')).toBeTruthy()
  })

  it('1, 2 and 3 are left alone while ⌘, Ctrl or Option is held', async () => {
    const { invoke } = mount()
    await shown('Card 1 of 2')
    spaceOnBody()
    key('1', { metaKey: true })
    key('2', { ctrlKey: true })
    key('3', { altKey: true })
    await act(async () => undefined)
    expect(gradeCalls(invoke)).toHaveLength(0)
    expect(screen.getByText('Card 1 of 2')).toBeTruthy()
  })

  it('a grade saves and the next card comes', async () => {
    const { invoke } = mount()
    await shown('Card 1 of 2')
    spaceOnBody()
    key('3')
    expect(await shown('Card 2 of 2')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('cards:grade', { id: 1, grade: 'got' })
    expect(card().getAttribute('data-side')).toBe('front')
    expect(card().textContent).toContain('Views vs copies')
    expect(document.activeElement).toBe(card())
  })

  it('one grade per card, however fast he presses', async () => {
    let release: (v: { due: string }) => void = () => undefined
    const { invoke } = mount({
      grade: () => new Promise<{ due: string }>((r) => (release = r))
    })
    await shown('Card 1 of 2')
    spaceOnBody()
    key('3')
    key('3')
    expect(gradeCalls(invoke)).toHaveLength(1)
    await act(async () => release({ due: inDays(14) }))
    expect(await shown('Card 2 of 2')).toBeTruthy()
    expect(gradeCalls(invoke)).toHaveLength(1)
  })

  it('Space on a focused button presses that button', async () => {
    const { onDone } = mount()
    await shown('Card 1 of 2')
    const end = screen.getByRole('button', { name: 'End' })
    end.focus()
    spaceOnButton(end)
    expect(onDone).toHaveBeenCalled()
  })

  it('the summary says how many he got and what comes back soon', async () => {
    const { onDone } = mount({
      grade: ({ grade }) => ({ due: inDays(grade === 'got' ? 14 : 3) })
    })
    await shown('Card 1 of 2')
    spaceOnBody()
    key('3')
    await shown('Card 2 of 2')
    spaceOnBody()
    key('1')
    expect(await shown('You got 1 of 2.')).toBeTruthy()
    expect(screen.getByText('Coming back soon')).toBeTruthy()
    expect(screen.getByText('Views vs copies')).toBeTruthy()
    expect(screen.getByText('in 3 days')).toBeTruthy()
    const done = screen.getByRole('button', { name: 'Done' })
    expect(document.activeElement).toBe(done)
    fireEvent.click(done)
    expect(onDone).toHaveBeenCalled()
  })

  it('a vanished idea moves on', async () => {
    mount({ grade: ({ id }) => (id === 1 ? null : { due: inDays(3) }) })
    await shown('Card 1 of 2')
    spaceOnBody()
    key('3')
    expect(await shown('Card 2 of 2')).toBeTruthy()
    spaceOnBody()
    key('1')
    expect(await shown('You got 0 of 1.')).toBeTruthy()
  })

  it('a failed save stays on the card', async () => {
    mount({ grade: () => Promise.reject(new Error('disk full')) })
    await shown('Card 1 of 2')
    spaceOnBody()
    const got = screen.getByRole('button', { name: /Got it/ })
    got.focus()
    fireEvent.click(got)
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your answer wasn’t saved. Try again.'
    )
    expect(screen.getByText('Card 1 of 2')).toBeTruthy()
    expect(card().getAttribute('data-side')).toBe('back')
    expect(document.activeElement).toBe(got)
  })

  it('Esc with nothing graded leaves at once', async () => {
    const { onDone } = mount()
    await shown('Card 1 of 2')
    key('Escape')
    expect(onDone).toHaveBeenCalled()
    expect(screen.queryByText(/You got/)).toBeNull()
  })

  it('End after a grade shows the summary', async () => {
    const { onDone } = mount()
    await shown('Card 1 of 2')
    spaceOnBody()
    key('2')
    await shown('Card 2 of 2')
    fireEvent.click(screen.getByRole('button', { name: 'End' }))
    expect(screen.getByText('You got 0 of 1.')).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Done' }))
  })

  it('no cards', async () => {
    const { onDone } = mount({ cards: [] })
    expect(
      await shown(
        'There are no cards to flip here yet. Each idea gets its card a little while after the lesson that taught it.'
      )
    ).toBeTruthy()
    const done = screen.getByRole('button', { name: 'Done' })
    expect(document.activeElement).toBe(done)
    fireEvent.click(done)
    expect(onDone).toHaveBeenCalled()
  })

  it('asks for every fading card when no ids are given, and a failed load can be retried', async () => {
    let fail = true
    const invoke = vi.fn(async (channel: string) => {
      if (channel !== 'cards:list') return undefined
      if (fail) throw new Error('db locked')
      return [A]
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<CardSession onDone={vi.fn()} />)
    expect(await shown('Your cards couldn’t be loaded.')).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('cards:list', {})
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await shown('Card 1 of 1')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(card()))
  })

  it('a card saved a moment ago is never graded again, by a quick press or a held key', async () => {
    let release: (v: { due: string }) => void = () => undefined
    const { invoke } = mount({
      grade: () => new Promise<{ due: string }>((r) => (release = r))
    })
    await shown('Card 1 of 2')
    spaceOnBody()
    key('3')
    expect(gradeCalls(invoke)).toHaveLength(1)
    // The save comes back and "3" is pressed again before the next card is on screen: the
    // listener still holds the last render's handler, which knows only card 1.
    await act(async () => {
      release({ due: inDays(14) })
      for (let i = 0; i < 10; i++) await Promise.resolve()
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }))
    })
    expect(await shown('Card 2 of 2')).toBeTruthy()
    expect(gradeCalls(invoke)).toEqual([['cards:grade', { id: 1, grade: 'got' }]])
    // Card 2: nothing until its back is shown, and a held key (repeat) grades nothing.
    key('3')
    spaceOnBody()
    key('1', { repeat: true })
    await act(async () => undefined)
    expect(gradeCalls(invoke)).toHaveLength(1)
    key('1')
    expect(gradeCalls(invoke)).toEqual([
      ['cards:grade', { id: 1, grade: 'got' }],
      ['cards:grade', { id: 2, grade: 'missed' }]
    ])
  })

  it('keys are left alone while a modal is open, even with focus on the page', async () => {
    const { invoke, onDone } = mount()
    await shown('Card 1 of 2')
    spaceOnBody()
    const sheet = document.createElement('div')
    sheet.setAttribute('role', 'dialog')
    sheet.setAttribute('aria-modal', 'true')
    document.body.appendChild(sheet)
    try {
      card().blur()
      spaceOnBody()
      key('3')
      key('Escape')
      await act(async () => undefined)
      expect(card().getAttribute('data-side')).toBe('back')
      expect(gradeCalls(invoke)).toHaveLength(0)
      expect(onDone).not.toHaveBeenCalled()
    } finally {
      sheet.remove()
    }
  })

  it('a retry that fails again puts focus back on Try again', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'cards:list') throw new Error('db locked')
      return undefined
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<CardSession onDone={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    // The study clock asks for its state too; only the cards are counted.
    await waitFor(() =>
      expect(invoke.mock.calls.filter(([c]) => c === 'cards:list')).toHaveLength(2)
    )
    const retry = await screen.findByRole('button', { name: 'Try again' })
    await waitFor(() => expect(document.activeElement).toBe(retry))
  })

  it('a held Enter on the card does not turn it back and forth', async () => {
    mount()
    await shown('Card 1 of 2')
    expect(fireEvent.keyDown(card(), { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(card(), { key: 'Enter', repeat: true })).toBe(false)
  })

  it('says the face now shown each time the card turns', async () => {
    mount()
    await shown('Card 1 of 2')
    const live = document.querySelector('[aria-live="polite"]') as HTMLElement
    expect(live.className).toContain('visually-hidden')
    spaceOnBody()
    expect(live.textContent).toBe(`Squaring. ${A.text} For example: ${A.example}`)
    spaceOnBody()
    expect(live.textContent).toMatch(/^What is x\s*2 at 3\?$/)
  })
})
