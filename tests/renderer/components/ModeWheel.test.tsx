// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { useState, type JSX } from 'react'
import type { StartMode } from '../../../src/core/lesson/lesson-options'

const played = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock('../../../src/renderer/src/sound/useSound', () => ({
  playSound: (name: string) => void played.calls.push(name)
}))
import { ModeWheel } from '../../../src/renderer/src/components/ModeWheel'

let clock = 1000

beforeEach(() => {
  clock = 1000
  played.calls.length = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function Harness({
  start = 'teach',
  seen
}: {
  start?: StartMode
  seen?: StartMode[]
}): JSX.Element {
  const [mode, setMode] = useState<StartMode>(start)
  return (
    <ModeWheel
      value={mode}
      onChange={(m) => {
        seen?.push(m)
        setMode(m)
      }}
    />
  )
}

const wheel = (): HTMLElement => screen.getByRole('spinbutton')
const flick = (el: HTMLElement, n: number, deltaY = 30): void => {
  for (let i = 0; i < n; i++) {
    fireEvent.wheel(el, { deltaY })
    clock += 16
  }
}

describe('ModeWheel', () => {
  it('shows one word, the chosen mode', () => {
    render(<Harness start="practice" />)
    expect(wheel().textContent).toContain('Practice')
    expect(wheel().textContent).not.toContain('Teach')
    expect(wheel().textContent).not.toContain('Project')
  })

  it('stands alone: no dots and no line under the word', () => {
    const { container } = render(<Harness />)
    expect(container.querySelector('.mode-wheel-dots')).toBeNull()
    expect(container.querySelectorAll('i').length).toBe(0)
    expect(container.querySelector('.mode-wheel-word')).not.toBeNull()
  })

  it("a second scroll started while the first one's tail still runs moves again", () => {
    const seen: StartMode[] = []
    render(<Harness seen={seen} />)
    // A flick: ramp up, then a fading tail.
    for (const d of [10, 25, 40, 36, 30, 24, 18, 14, 10, 8, 6, 5]) {
      fireEvent.wheel(wheel(), { deltaY: d })
      clock += 16
    }
    expect(seen).toEqual(['practice'])
    // The tail is still going when the next swipe rises out of it.
    for (const d of [14, 26, 40, 30]) {
      fireEvent.wheel(wheel(), { deltaY: d })
      clock += 16
    }
    expect(seen).toEqual(['practice', 'project'])
  })

  it('wheel down moves teach to practice, and wheel up goes back', () => {
    const seen: StartMode[] = []
    render(<Harness seen={seen} />)
    flick(wheel(), 1)
    expect(seen).toEqual(['practice'])
    clock += 300
    flick(wheel(), 1, -30)
    expect(seen).toEqual(['practice', 'teach'])
  })

  it('a fast flick of 40 wheel events moves exactly one step', () => {
    const seen: StartMode[] = []
    render(<Harness seen={seen} />)
    flick(wheel(), 40)
    expect(seen).toEqual(['practice'])
    expect(wheel().textContent).toContain('Practice')
  })

  it('a second flick after the wheel went quiet moves one more step', () => {
    const seen: StartMode[] = []
    render(<Harness seen={seen} />)
    flick(wheel(), 40)
    clock += 200
    flick(wheel(), 40)
    expect(seen).toEqual(['practice', 'project'])
  })

  it('wheel at project does nothing, and does not wrap', () => {
    const seen: StartMode[] = []
    render(<Harness start="project" seen={seen} />)
    flick(wheel(), 3)
    expect(seen).toEqual([])
    expect(wheel().textContent).toContain('Project')
    // At the top, wheel up does nothing either.
    cleanup()
    render(<Harness seen={seen} />)
    flick(wheel(), 1, -30)
    expect(seen).toEqual([])
  })

  it('click advances, and wraps from project to teach on click only', () => {
    const seen: StartMode[] = []
    render(<Harness seen={seen} />)
    fireEvent.click(wheel())
    fireEvent.click(wheel())
    fireEvent.click(wheel())
    expect(seen).toEqual(['practice', 'project', 'teach'])
  })

  it('ArrowUp and ArrowDown step, and stop at the ends', () => {
    const seen: StartMode[] = []
    render(<Harness seen={seen} />)
    fireEvent.keyDown(wheel(), { key: 'ArrowUp' })
    expect(seen).toEqual([])
    fireEvent.keyDown(wheel(), { key: 'ArrowDown' })
    fireEvent.keyDown(wheel(), { key: 'ArrowDown' })
    fireEvent.keyDown(wheel(), { key: 'ArrowDown' })
    expect(seen).toEqual(['practice', 'project'])
    fireEvent.keyDown(wheel(), { key: 'ArrowUp' })
    expect(seen).toEqual(['practice', 'project', 'practice'])
  })

  it('is a spinbutton that says where it is', () => {
    render(<Harness start="project" />)
    const el = wheel()
    expect(el.getAttribute('aria-valuetext')).toBe('Project, 3 of 3')
    expect(el.getAttribute('aria-valuenow')).toBe('3')
    expect(el.getAttribute('aria-valuemin')).toBe('1')
    expect(el.getAttribute('aria-valuemax')).toBe('3')
    expect(el.getAttribute('aria-label')).toBe('Mode')
    expect(el.tabIndex).toBe(0)
  })

  it('wheel calls preventDefault, so the page does not scroll under the pointer', () => {
    render(<Harness />)
    const first = createEvent.wheel(wheel(), { deltaY: 30 })
    fireEvent(wheel(), first)
    const second = createEvent.wheel(wheel(), { deltaY: 30 })
    fireEvent(wheel(), second)
    const noise = createEvent.wheel(wheel(), { deltaY: 1 })
    fireEvent(wheel(), noise)
    expect(first.defaultPrevented).toBe(true)
    expect(second.defaultPrevented).toBe(true)
    expect(noise.defaultPrevented).toBe(true)
  })

  it('each step plays the knob; the ends make no sound', () => {
    render(<Harness start="project" />)
    flick(wheel(), 1)
    fireEvent.keyDown(wheel(), { key: 'ArrowDown' })
    expect(played.calls).toEqual([])
    fireEvent.keyDown(wheel(), { key: 'ArrowUp' })
    expect(played.calls).toEqual(['knob'])
  })

  it('follows a mode that changed from outside, such as a picked note', () => {
    const { rerender } = render(<ModeWheel value="teach" onChange={() => undefined} />)
    rerender(<ModeWheel value="practice" onChange={() => undefined} />)
    expect(wheel().textContent).toContain('Practice')
  })
})
