// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Slider } from '../../src/renderer/src/components/Slider'

const track = (c: HTMLElement): HTMLElement => c.querySelector('.slider')!
const p = (c: HTMLElement): number => Number(track(c).style.getPropertyValue('--p'))
const at = (c: HTMLElement): number => Number(track(c).style.getPropertyValue('--at'))

describe('Slider (new look, batch 2; plain since his note on 2026-12-11)', () => {
  it('is a plain range input underneath, with whatever it was given', () => {
    const onChange = vi.fn()
    const { container } = render(
      <Slider
        className="mine"
        aria-label="How sure"
        min={0}
        max={100}
        step={10}
        value={70}
        onChange={onChange}
      />
    )
    const input = container.querySelector('input')!
    expect(input.type).toBe('range')
    expect(input.className).toBe('mine')
    expect(input.getAttribute('aria-label')).toBe('How sure')
    expect([input.min, input.max, input.step, input.value]).toEqual(['0', '100', '10', '70'])
    fireEvent.change(input, { target: { value: '80' } })
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('fills as far as its value, from any range, and puts its handle there', () => {
    const a = render(<Slider min={0} max={100} value={70} readOnly />).container
    expect([p(a), at(a)]).toEqual([0.7, 0.7])
    const b = render(<Slider min={-10} max={20} value={5} readOnly />).container
    expect([p(b), at(b)]).toEqual([0.5, 0.5])
    const c = render(<Slider min={0} max={4} value={0} readOnly />).container
    expect([p(c), at(c)]).toEqual([0, 0])
  })

  it('can be told how far the fill reaches: an unanswered bar is empty, its handle in the middle', () => {
    const { container } = render(<Slider min={0} max={100} value={50} fill={0} readOnly />)
    expect(p(container)).toBe(0)
    expect(at(container)).toBe(0.5)
  })

  it('never fills past its ends, and a range with no width is empty', () => {
    const over = render(<Slider min={0} max={10} value={50} readOnly />).container
    expect([p(over), at(over)]).toEqual([1, 1])
    expect(p(render(<Slider min={0} max={10} value={3} fill={-2} readOnly />).container)).toBe(0)
    const none = render(<Slider min={5} max={5} value={5} readOnly />).container
    expect([p(none), at(none)]).toEqual([0, 0])
  })

  it('draws a line, a fill and a handle for the eye only, and no sand', () => {
    const { container } = render(<Slider min={0} max={1} value={0} readOnly />)
    const [rail, input, thumb] = [...track(container).children]
    expect(rail.className).toBe('slider-rail')
    expect(rail.firstElementChild?.className).toBe('slider-fill')
    expect(input.tagName).toBe('INPUT')
    expect(thumb.className).toBe('slider-thumb')
    expect(rail.getAttribute('aria-hidden')).toBe('true')
    expect(thumb.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('.sand')).toBeNull()
  })

  it('held, the handle stays under the pointer; let go, it returns to the step it landed on', () => {
    const { container } = render(
      <Slider aria-label="How sure" min={0} max={100} step={10} value={50} onChange={() => {}} />
    )
    const el = track(container)
    // jsdom lays nothing out: give the line a size (122 wide, with the 22 px handle: 100 to travel).
    el.getBoundingClientRect = () => ({ left: 0, width: 122, top: 0, height: 30 }) as DOMRect
    expect(el.dataset.held).toBeUndefined()
    fireEvent.pointerDown(el, { clientX: 48 })
    expect(el.dataset.held).toBe('true')
    expect(at(container)).toBeCloseTo(0.37)
    expect(p(container)).toBeCloseTo(0.37)
    fireEvent.pointerMove(el, { clientX: 75 })
    expect(at(container)).toBeCloseTo(0.64)
    fireEvent.pointerUp(el)
    expect(el.dataset.held).toBeUndefined()
    expect(at(container)).toBe(0.5)
  })

  it('a disabled slider is not held', () => {
    const { container } = render(
      <Slider aria-label="How sure" min={0} max={100} value={50} disabled onChange={() => {}} />
    )
    const el = track(container)
    el.getBoundingClientRect = () => ({ left: 0, width: 122, top: 0, height: 30 }) as DOMRect
    fireEvent.pointerDown(el, { clientX: 48 })
    expect(el.dataset.held).toBeUndefined()
  })
  it('colours only a confidence bar, with the colour of its value, and follows a held handle', () => {
    const plain = render(<Slider min={0} max={100} value={70} readOnly />).container
    expect(track(plain).dataset.tone).toBeUndefined()
    expect(track(plain).style.getPropertyValue('--tone')).toBe('')
    const sure = render(<Slider tone="confidence" min={0} max={100} value={100} readOnly />)
    expect(track(sure.container).dataset.tone).toBe('confidence')
    expect(track(sure.container).style.getPropertyValue('--tone')).toBe('var(--conf-high)')
    const unsure = render(<Slider tone="confidence" min={0} max={100} value={0} readOnly />)
    expect(track(unsure.container).style.getPropertyValue('--tone')).toBe('var(--conf-low)')
    const bar = track(sure.container)
    Object.defineProperty(bar, 'getBoundingClientRect', {
      value: () => ({ left: 0, width: 122, top: 0, height: 30, right: 122, bottom: 30 })
    })
    fireEvent.pointerDown(bar, { clientX: 61 })
    expect(bar.style.getPropertyValue('--tone')).toBe('var(--conf-mid)')
  })
})
