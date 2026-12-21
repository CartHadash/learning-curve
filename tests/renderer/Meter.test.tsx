// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { Meter } from '../../src/renderer/src/components/Meter'

afterEach(cleanup)

describe('Meter (option row 2026-12-21)', () => {
  it('draws three bars with the first `level` of them on', () => {
    for (const level of [1, 2, 3] as const) {
      const { container, unmount } = render(<Meter level={level} />)
      const bars = container.querySelectorAll('.meter i')
      expect(bars).toHaveLength(3)
      expect([...bars].map((b) => b.hasAttribute('data-on'))).toEqual(
        [0, 1, 2].map((i) => i < level)
      )
      unmount()
    }
  })

  it('is decoration to a screen reader', () => {
    const { container } = render(<Meter level={2} />)
    expect(container.querySelector('.meter')!.getAttribute('aria-hidden')).toBe('true')
  })
})
