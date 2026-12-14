// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { UsageRing } from '../../src/renderer/src/components/UsageRing'
import { LessonOptionsPicker } from '../../src/renderer/src/components/LessonOptionsPicker'

afterEach(cleanup)

const stub = (usage: unknown): void => {
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string) => (channel === 'usage:get' ? usage : undefined)),
    on: vi.fn(() => () => undefined)
  }
}
const weekly = (percent: number): unknown => ({
  windows: { seven_day: { status: 'allowed', window: 'seven_day', percent } },
  last: 'seven_day'
})

describe('UsageRing', () => {
  it('fills from empty to the figure through style, so the change can settle', async () => {
    const frames: FrameRequestCallback[] = []
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb)
      return frames.length
    })
    stub(weekly(50))
    const { container } = render(<UsageRing />)
    await screen.findByRole('img')
    const fill = container.querySelector<SVGCircleElement>('.usage-ring-fill')!
    expect(fill.getAttribute('stroke-dasharray')).toBeNull()
    expect(fill.style.strokeDasharray.startsWith('0 ')).toBe(true)
    // Frames run as they are asked for: the move to the figure may be asked for a little later.
    await waitFor(() => {
      frames.splice(0).forEach((f) => f(0))
      expect(parseFloat(fill.style.strokeDasharray)).toBeCloseTo(Math.PI * 5.5, 3)
    })
    raf.mockRestore()
  })

  it('shows how much of the weekly limit is used, with the figure on hover', async () => {
    stub(weekly(42))
    render(<UsageRing />)
    const ring = await screen.findByRole('img', { name: 'Weekly limit 42%' })
    expect(ring.getAttribute('title')).toBe('Weekly limit 42%')
    expect(ring.getAttribute('data-level')).toBe('normal')
  })

  it('warns near the limit', async () => {
    stub(weekly(91))
    render(<UsageRing />)
    expect((await screen.findByRole('img')).getAttribute('data-level')).toBe('high')
  })

  it('shows nothing until Claude has reported a weekly figure', async () => {
    stub({ windows: { five_hour: { status: 'allowed', window: 'five_hour', percent: 40 } } })
    const { container } = render(<UsageRing />)
    await new Promise((r) => setTimeout(r, 20))
    expect(container.innerHTML).toBe('')
  })

  it('asks again when the AI changes, so it hides for another provider', async () => {
    let update: ((u: { kind: string }) => void) | null = null
    const invoke = vi.fn(async (channel: string) =>
      channel === 'usage:get' ? weekly(42) : undefined
    )
    ;(window as unknown as { lc: unknown }).lc = {
      invoke,
      on: vi.fn((_event: string, cb: (u: { kind: string }) => void) => {
        update = cb
        return () => undefined
      })
    }
    render(<UsageRing />)
    await screen.findByRole('img')
    const asked = (): number => invoke.mock.calls.filter((c) => c[0] === 'usage:get').length
    expect(asked()).toBe(1)
    act(() => update!({ kind: 'ai' }))
    await waitFor(() => expect(asked()).toBe(2))
  })

  it('sits next to the model picker', async () => {
    stub(weekly(42))
    render(
      <LessonOptionsPicker
        value={{ model: 'sonnet', effort: 'high' } as never}
        onChange={vi.fn()}
      />
    )
    const model = screen.getByRole('button', { name: /^Model/ })
    const ring = await screen.findByRole('img', { name: 'Weekly limit 42%' })
    expect(model.nextElementSibling).toBe(ring)
  })
})
