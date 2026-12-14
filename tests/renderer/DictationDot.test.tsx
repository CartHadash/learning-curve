// @vitest-environment jsdom
import type { JSX } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { DictationDot } from '../../src/renderer/src/dictation/DictationDot'

function Boxes({ first = true }: { first?: boolean }): JSX.Element {
  return (
    <>
      {first && (
        <span className="dictate-wrap" data-box="answer">
          <textarea aria-label="answer" />
          <DictationDot text="" onText={() => undefined} corner />
        </span>
      )}
      <div className="composer-row" data-box="message">
        <textarea aria-label="message" />
        <DictationDot text="" onText={() => undefined} />
      </div>
    </>
  )
}

afterEach(cleanup)

const boxWithDot = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('.dictate-dot')].map(
    (dot) => dot.closest<HTMLElement>('[data-box]')!.dataset.box!
  )

describe('DictationDot: one dot on a screen with several boxes', () => {
  it('sits in the last box, moves to the box he puts the cursor in, and comes back when that box goes', () => {
    const { container, rerender } = render(<Boxes />)
    expect(boxWithDot(container)).toEqual(['message'])
    fireEvent.focusIn(container.querySelector('[aria-label="answer"]')!)
    expect(boxWithDot(container)).toEqual(['answer'])
    rerender(<Boxes first={false} />)
    expect(boxWithDot(container)).toEqual(['message'])
  })
})

describe('DictationDot: alive (fix run B)', () => {
  it('a press is remembered where it landed, and lets one wave go; the keyboard presses the middle', async () => {
    // No microphone and no app behind the test: the press fails quietly, as it does without leave.
    vi.stubGlobal('lc', {
      invoke: vi.fn().mockResolvedValue(undefined),
      on: vi.fn(() => () => undefined)
    })
    const { container } = render(<Boxes first={false} />)
    const dot = container.querySelector<HTMLElement>('.dictate-dot')!
    expect(dot.querySelector('.dictate-wave')).toBeNull()
    fireEvent.pointerDown(dot, { clientX: 12, clientY: 9 })
    expect(dot.style.getPropertyValue('--press-x')).toBe('12.0px')
    expect(dot.style.getPropertyValue('--press-y')).toBe('9.0px')
    await act(async () => {
      fireEvent.click(dot, { detail: 1 })
    })
    expect(dot.querySelectorAll('.dictate-wave')).toHaveLength(1)
    // Enter or Space: a click with no pointer, so the middle (jsdom measures every box as 0).
    await act(async () => {
      fireEvent.click(dot, { detail: 0 })
    })
    expect(dot.style.getPropertyValue('--press-x')).toBe('0.0px')
    expect(dot.querySelectorAll('.dictate-wave')).toHaveLength(1)
    vi.unstubAllGlobals()
  })
})
