// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'

const played = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock('../../src/renderer/src/sound/useSound', () => ({
  playSound: (name: string) => void played.calls.push(name)
}))
import { OptionMenu, type MenuGroup } from '../../src/renderer/src/components/menu/OptionMenu'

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

const groups: MenuGroup[] = [
  {
    label: 'One',
    options: [
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Bravo' },
      { id: 'c', name: 'Charlie', disabled: true }
    ]
  },
  {
    label: 'Two',
    options: [
      { id: 'd', name: 'Delta' },
      { id: 'e', name: 'Echo' }
    ]
  }
]

function setup(
  value = 'b',
  extra: { disabled?: boolean } = {}
): {
  pill: HTMLElement
  onChange: ReturnType<typeof vi.fn>
} {
  const onChange = vi.fn()
  render(<OptionMenu label="Style" value={value} groups={groups} onChange={onChange} {...extra} />)
  return { pill: screen.getByRole('button', { name: /^Style/ }), onChange }
}
const scroll = (el: HTMLElement, deltaY: number): void => {
  fireEvent.wheel(el, { deltaY })
  clock += 16
}

describe('OptionMenu wheel stepping', () => {
  it('wheel down picks the next option, with a knob click', () => {
    const { pill, onChange } = setup()
    scroll(pill, 30)
    expect(onChange).toHaveBeenCalledWith('d')
    expect(played.calls).toEqual(['knob'])
  })

  it('wheel up picks the previous option', () => {
    const { pill, onChange } = setup('b')
    scroll(pill, -30)
    expect(onChange).toHaveBeenCalledWith('a')
  })

  it('skips disabled options', () => {
    // Bravo -> Charlie is disabled, so the next one is Delta (across the group break).
    const { pill, onChange } = setup('b')
    scroll(pill, 30)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('d')
  })

  it('stops at the ends without a sound, and does not wrap', () => {
    const first = setup('a')
    scroll(first.pill, -30)
    expect(first.onChange).not.toHaveBeenCalled()
    cleanup()
    const last = setup('e')
    scroll(last.pill, 30)
    expect(last.onChange).not.toHaveBeenCalled()
    expect(played.calls).toEqual([])
  })

  it('a fast flick moves one step, and a second scroll right after it moves another', () => {
    const { pill, onChange } = setup('a')
    for (let i = 0; i < 30; i++) scroll(pill, 40 - i)
    expect(onChange).toHaveBeenCalledTimes(1)
    // Idle gap over, a deliberate second scroll steps at once.
    clock += 100
    scroll(pill, 30)
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('does nothing while open, and the page still does not scroll', () => {
    const { pill, onChange } = setup()
    fireEvent.click(pill)
    const e = createEvent.wheel(pill, { deltaY: 30 })
    fireEvent(pill, e)
    expect(onChange).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(true)
  })

  it('does nothing when disabled, and leaves the page to scroll', () => {
    const { pill, onChange } = setup('b', { disabled: true })
    const e = createEvent.wheel(pill, { deltaY: 30 })
    fireEvent(pill, e)
    expect(onChange).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(false)
  })

  it('stops the page scrolling under the pointer', () => {
    const { pill } = setup()
    const e = createEvent.wheel(pill, { deltaY: 30 })
    fireEvent(pill, e)
    expect(e.defaultPrevented).toBe(true)
  })

  it('click still opens the menu', () => {
    const { pill } = setup()
    fireEvent.click(pill)
    expect(pill.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('listbox', { name: 'Style' })).toBeTruthy()
  })
})
