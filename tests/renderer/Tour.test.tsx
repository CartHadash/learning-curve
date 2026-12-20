// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Tour } from '../../src/renderer/src/tour/Tour'
import { STOPS, type Stop } from '../../src/renderer/src/tour/stops'

type Rect = { x: number; y: number; w: number; h: number }

/** Gives an element a fixed box, as jsdom lays nothing out. */
function stubRect(el: Element, r: Rect): void {
  el.getBoundingClientRect = () =>
    ({
      x: r.x,
      y: r.y,
      left: r.x,
      top: r.y,
      width: r.w,
      height: r.h,
      right: r.x + r.w,
      bottom: r.y + r.h,
      toJSON: () => ({})
    }) as DOMRect
}

const COMPOSER: Rect = { x: 100, y: 200, w: 300, h: 80 }

/** The Tour over the five targets it looks for, each with a box. */
function setup(opts: { motion?: boolean; targets?: string[] } = {}): {
  onStop: ReturnType<typeof vi.fn<(stop: Stop) => void>>
  onEnd: ReturnType<typeof vi.fn<(how: 'done' | 'skip') => void>>
  container: HTMLElement
} {
  const onStop = vi.fn<(stop: Stop) => void>()
  const onEnd = vi.fn<(how: 'done' | 'skip') => void>()
  const targets = opts.targets ?? STOPS.map((s) => s.target)
  const { container } = render(
    <>
      {targets.map((t) => (
        <div key={t} data-tour={t} />
      ))}
      <Tour motion={opts.motion ?? true} onStop={onStop} onEnd={onEnd} />
    </>
  )
  for (const el of container.querySelectorAll('[data-tour]')) stubRect(el, COMPOSER)
  // The next frame: the Tour measures its target.
  act(() => vi.advanceTimersByTime(20))
  return { onStop, onEnd, container }
}

const dialog = (): HTMLElement => screen.getByRole('dialog', { name: 'Tour of Learning Curve' })
const hole = (container: HTMLElement): HTMLElement => {
  const el = container.querySelector<HTMLElement>('.tour-hole')
  expect(el).not.toBeNull()
  return el!
}
const key = (k: string, extra: Partial<KeyboardEventInit> = {}): void => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...extra })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the tour overlay', () => {
  it('walks the stops with Next, Back and the arrow keys, telling the host each stop', () => {
    const { onStop } = setup()
    expect(screen.getByText('1 of 5')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Ask for anything' })).toBeTruthy()
    expect(onStop).toHaveBeenLastCalledWith(STOPS[0])
    // No Back on the first stop.
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^Next/ }))
    expect(screen.getByText('2 of 5')).toBeTruthy()
    expect(onStop).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'lesson' }))
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy()

    key('ArrowLeft')
    expect(screen.getByText('1 of 5')).toBeTruthy()
    expect(onStop).toHaveBeenLastCalledWith(STOPS[0])
    key('ArrowRight')
    expect(screen.getByText('2 of 5')).toBeTruthy()
    key('Enter')
    expect(screen.getByText('3 of 5')).toBeTruthy()
    expect(onStop).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'checks' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('2 of 5')).toBeTruthy()
  })

  it('shows the menus on the first stop as a small table', () => {
    setup()
    const rows = within(dialog()).getAllByRole('row')
    expect(rows.map((r) => r.querySelector('th')?.textContent)).toEqual([
      'Lesson / Practice / Project',
      'Model',
      'Effort',
      'Voice / Shape'
    ])
    expect(rows[1].querySelector('td')?.textContent).toBe('how capable the teacher is')
    fireEvent.click(screen.getByRole('button', { name: /^Next/ }))
    expect(within(dialog()).queryAllByRole('row')).toHaveLength(0)
  })

  it('Esc skips at once, with no closing card', () => {
    const { onEnd } = setup()
    key('Escape')
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onEnd).toHaveBeenCalledWith('skip')
    expect(screen.queryByText("You're ready.")).toBeNull()
    act(() => vi.advanceTimersByTime(3000))
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('once over, it takes no more keys: an arrow in the fade-out neither moves on nor reaches the app', () => {
    const { onEnd, onStop } = setup()
    key('Escape')
    expect(onEnd).toHaveBeenCalledWith('skip')
    onStop.mockClear()
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    try {
      for (const k of ['ArrowRight', 'Enter', 'ArrowLeft']) {
        const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
        act(() => {
          document.body.dispatchEvent(ev)
        })
        expect(ev.defaultPrevented).toBe(true)
      }
      act(() => vi.advanceTimersByTime(20))
      expect(onStop).not.toHaveBeenCalled()
      expect(screen.getByText('1 of 5')).toBeTruthy()
      expect(behind).not.toHaveBeenCalled()
      expect(onEnd).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('keydown', behind)
    }
  })

  it('ignores a held key: a repeating Enter at Done does not skip the closing card', () => {
    const { onEnd } = setup()
    for (let i = 0; i < 4; i++) key('ArrowRight')
    expect(screen.getByText('5 of 5')).toBeTruthy()
    key('Enter')
    expect(screen.getByText("You're ready.")).toBeTruthy()
    // The same Enter, still held, repeats.
    key('Enter', { repeat: true })
    key('Enter', { repeat: true })
    expect(screen.getByText("You're ready.")).toBeTruthy()
    expect(onEnd).not.toHaveBeenCalled()
    // A held arrow does not run through the stops either.
    cleanup()
    setup()
    key('ArrowRight')
    key('ArrowRight', { repeat: true })
    key('ArrowRight', { repeat: true })
    expect(screen.getByText('2 of 5')).toBeTruthy()
  })

  it('the Skip button skips too', () => {
    const { onEnd } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onEnd).toHaveBeenCalledWith('skip')
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('after Done shows the closing card, which ends on a key press', () => {
    const { onEnd, onStop } = setup()
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: /^Next/ }))
    expect(screen.getByText('5 of 5')).toBeTruthy()
    expect(onStop).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'fading' }))
    expect(screen.queryByRole('button', { name: /^Next/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByText("You're ready.")).toBeTruthy()
    expect(
      screen.getByText('The examples are gone. Your own lessons and ideas start here.')
    ).toBeTruthy()
    expect(onEnd).not.toHaveBeenCalled()
    key('x')
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onEnd).toHaveBeenCalledWith('done')
    key('y')
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('the closing card ends on its own after 2.4 s, or on a click', () => {
    const first = setup()
    for (let i = 0; i < 4; i++) key('ArrowRight')
    key('Enter')
    expect(screen.getByText("You're ready.")).toBeTruthy()
    act(() => vi.advanceTimersByTime(2300))
    expect(first.onEnd).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(150))
    expect(first.onEnd).toHaveBeenCalledWith('done')
    expect(first.onEnd).toHaveBeenCalledTimes(1)
    cleanup()

    const second = setup()
    for (let i = 0; i < 5; i++) key('ArrowRight')
    expect(screen.getByText("You're ready.")).toBeTruthy()
    fireEvent.pointerDown(second.container.querySelector('.tour')!)
    expect(second.onEnd).toHaveBeenCalledWith('done')
    act(() => vi.advanceTimersByTime(3000))
    expect(second.onEnd).toHaveBeenCalledTimes(1)
  })

  it('is a labelled modal dialog that holds the focus, starting on Next', () => {
    setup()
    const d = dialog()
    expect(d.getAttribute('aria-modal')).toBe('true')
    const next = within(d).getByRole('button', { name: /^Next/ })
    expect(document.activeElement).toBe(next)
    expect(d.contains(document.activeElement)).toBe(true)
    // Tab cycles within the card: Skip, then Next on stop 1.
    key('Tab')
    expect(document.activeElement).toBe(within(d).getByRole('button', { name: 'Skip' }))
    key('Tab')
    expect(document.activeElement).toBe(next)
    key('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(within(d).getByRole('button', { name: 'Skip' }))
    // Each stop puts the focus back on Next, even when it was on Skip.
    key('ArrowRight')
    expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: /^Next/ }))
  })

  it('cuts the hole round the target, and follows it when the window is resized', () => {
    const { container } = setup()
    const h = hole(container)
    // The composer grown by the start stop's pad of 14.
    expect(h.style.left).toBe('86px')
    expect(h.style.top).toBe('186px')
    expect(h.style.width).toBe('328px')
    expect(h.style.height).toBe('108px')

    stubRect(container.querySelector('[data-tour="composer"]')!, { x: 50, y: 60, w: 400, h: 100 })
    act(() => {
      window.dispatchEvent(new Event('resize'))
      vi.advanceTimersByTime(20)
    })
    expect(h.style.left).toBe('36px')
    expect(h.style.top).toBe('46px')
    expect(h.style.width).toBe('428px')
    expect(h.style.height).toBe('128px')
  })

  it('follows a target that moves without changing size, with no resize or scroll', async () => {
    const { container } = setup()
    const composer = container.querySelector<HTMLElement>('[data-tour="composer"]')!
    // Positioned by style, like the graph's ring: the box follows left/top.
    const boxFromStyle = (): void =>
      stubRect(composer, {
        x: parseFloat(composer.style.left),
        y: parseFloat(composer.style.top),
        w: 300,
        h: 80
      })
    composer.style.left = '100px'
    composer.style.top = '200px'
    boxFromStyle()
    act(() => vi.advanceTimersByTime(20))
    expect(hole(container).style.top).toBe('186px')

    composer.style.left = '500px'
    composer.style.top = '320px'
    boxFromStyle()
    await act(async () => {
      await Promise.resolve()
      vi.advanceTimersByTime(20)
    })
    expect(hole(container).style.left).toBe('486px')
    expect(hole(container).style.top).toBe('306px')
  })

  it('moves the hole to the next stop’s target', () => {
    const { container } = setup()
    stubRect(container.querySelector('[data-tour="steps"]')!, { x: 20, y: 30, w: 500, h: 40 })
    key('ArrowRight')
    act(() => vi.advanceTimersByTime(20))
    const h = hole(container)
    expect(h.style.left).toBe('8px')
    expect(h.style.top).toBe('18px')
    expect(h.style.width).toBe('524px')
    expect(h.style.height).toBe('64px')
  })

  it('scrolls each stop’s target into view once, the least it can', () => {
    const scrolled: Element[] = []
    const scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this)
    })
    const had = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      const { container } = setup()
      const at = (t: string): Element => container.querySelector(`[data-tour="${t}"]`)!
      expect(scrolled).toEqual([at('composer')])
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest', inline: 'nearest' })
      // Measuring again (a resize) does not scroll again.
      act(() => {
        window.dispatchEvent(new Event('resize'))
        vi.advanceTimersByTime(20)
      })
      expect(scrolled).toEqual([at('composer')])
      key('ArrowRight')
      act(() => vi.advanceTimersByTime(20))
      expect(scrolled).toEqual([at('composer'), at('steps')])
      act(() => {
        window.dispatchEvent(new Event('resize'))
        vi.advanceTimersByTime(20)
      })
      expect(scrolled).toEqual([at('composer'), at('steps')])
    } finally {
      if (had) Object.defineProperty(Element.prototype, 'scrollIntoView', had)
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  it('keeps the hole inside the target’s scroll area, so it never covers what is outside it', () => {
    const onStop = vi.fn<(stop: Stop) => void>()
    const { container } = render(
      <>
        <div className="scroller" style={{ overflowY: 'auto' }}>
          <div>
            <div data-tour="composer" />
          </div>
        </div>
        <Tour motion onStop={onStop} onEnd={() => undefined} />
      </>
    )
    // The scroll area ends at y = 300; the target runs on below it.
    stubRect(container.querySelector('.scroller')!, { x: 50, y: 40, w: 700, h: 260 })
    stubRect(container.querySelector('[data-tour="composer"]')!, { x: 100, y: 250, w: 300, h: 200 })
    act(() => vi.advanceTimersByTime(20))
    const h = hole(container)
    // Grown by the pad of 14 sideways and upwards, but cut at the scroll area's bottom edge.
    expect(h.style.left).toBe('86px')
    expect(h.style.top).toBe('236px')
    expect(h.style.width).toBe('328px')
    expect(h.style.height).toBe('64px')
  })

  it('treats the sticky bars pinned over the scroll area as covering it: scrolls past them, and keeps the hole off them', () => {
    const { container } = render(
      <>
        <div className="scroller" style={{ overflowY: 'auto' }}>
          <div className="page">
            <header className="bar-top" style={{ position: 'sticky' }} />
            <div className="column">
              <div data-tour="composer" />
            </div>
            <div className="bar-bottom" style={{ position: 'sticky' }} />
          </div>
        </div>
        <Tour motion onStop={() => undefined} onEnd={() => undefined} />
      </>
    )
    const scroller = container.querySelector<HTMLElement>('.scroller')!
    let scrolledBy = 0
    Object.defineProperty(scroller, 'scrollTop', {
      get: () => scrolledBy,
      set: (v: number) => {
        scrolledBy = v
      }
    })
    stubRect(scroller, { x: 0, y: 0, w: 800, h: 600 })
    stubRect(container.querySelector('.bar-top')!, { x: 0, y: 0, w: 800, h: 80 })
    stubRect(container.querySelector('.bar-bottom')!, { x: 0, y: 500, w: 800, h: 100 })
    // Half hidden behind the bottom bar.
    stubRect(container.querySelector('[data-tour="composer"]')!, { x: 100, y: 450, w: 300, h: 100 })
    act(() => vi.advanceTimersByTime(20))
    // Scrolled just enough for it and its pad of 14 to clear the bottom bar (564 − 500).
    expect(scrolledBy).toBe(64)
    // The boxes are stubbed, so it has not moved: the hole stops at the bottom bar's top edge.
    const h = hole(container)
    expect(h.style.top).toBe('436px')
    expect(h.style.height).toBe('64px')
    // Measuring again does not scroll again.
    act(() => {
      window.dispatchEvent(new Event('resize'))
      vi.advanceTimersByTime(20)
    })
    expect(scrolledBy).toBe(64)
  })

  it('follows the target when its scroll area scrolls', () => {
    const { container } = setup()
    const composer = container.querySelector('[data-tour="composer"]')!
    stubRect(composer, { x: 100, y: 120, w: 300, h: 80 })
    act(() => {
      container.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(20)
    })
    expect(hole(container).style.top).toBe('106px')
  })

  it('waits up to 500 ms for a missing target, then shows the card centred with no hole', () => {
    const { container } = setup({ targets: [] })
    act(() => vi.advanceTimersByTime(300))
    expect(container.querySelector('.tour-hole[data-empty]')).toBeNull()
    act(() => vi.advanceTimersByTime(300))
    expect(container.querySelector('.tour-hole[data-empty]')).not.toBeNull()
    const card = container.querySelector<HTMLElement>('.tour-card')!
    expect(card.hasAttribute('data-placed')).toBe(true)
  })

  it('finds a target that arrives late', () => {
    const { container } = setup({ targets: [] })
    const late = document.createElement('div')
    late.setAttribute('data-tour', 'composer')
    stubRect(late, COMPOSER)
    document.body.appendChild(late)
    act(() => vi.advanceTimersByTime(100))
    expect(hole(container).style.left).toBe('86px')
    expect(hole(container).hasAttribute('data-empty')).toBe(false)
    late.remove()
  })

  it('with motion off, marks itself so nothing glides', () => {
    const { container } = setup({ motion: false })
    expect(container.querySelector('.tour')?.getAttribute('data-motion')).toBe('off')
    cleanup()
    const moving = setup({ motion: true })
    expect(moving.container.querySelector('.tour')?.getAttribute('data-motion')).toBe('on')
  })
})
