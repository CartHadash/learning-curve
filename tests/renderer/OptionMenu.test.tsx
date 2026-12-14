// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { OptionMenu, type MenuGroup } from '../../src/renderer/src/components/menu/OptionMenu'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const groups: MenuGroup[] = [
  {
    label: 'Explain',
    options: [
      { id: 'a', name: 'Alpha', usage: 1 },
      { id: 'b', name: 'Bravo', note: 'Second', usage: 2 },
      { id: 'c', name: 'Charlie', disabled: true }
    ]
  },
  {
    label: 'Quiz',
    options: [
      { id: 'd', name: 'Delta' },
      { id: 'e', name: 'Echo' },
      { id: 'f', name: 'Foxtrot' }
    ]
  }
]

function setup(extra: { disabled?: boolean } = {}): {
  pill: HTMLElement
  onChange: ReturnType<typeof vi.fn>
} {
  const onChange = vi.fn()
  render(<OptionMenu label="Style" value="b" groups={groups} onChange={onChange} {...extra} />)
  return { pill: screen.getByRole('button', { name: 'Style: Bravo' }), onChange }
}
const listbox = (): HTMLElement => screen.getByRole('listbox', { name: 'Style' })
const activeName = (): string | null => {
  const id = listbox().getAttribute('aria-activedescendant')
  return id ? (document.getElementById(id)?.textContent ?? null) : null
}

describe('OptionMenu', () => {
  it('uses menu-option class names only, so the lesson multiple-choice rules never match it', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Style: Bravo' }))
    const popover = listbox().closest('.popover') as HTMLElement
    const classes = new Set(
      [popover, ...Array.from(popover.querySelectorAll('*'))].flatMap((e) =>
        Array.from(e.classList)
      )
    )
    expect(Array.from(classes).filter((c) => /^option(-|$)/.test(c))).toEqual([])
    for (const c of [
      'menu-option',
      'menu-option-check',
      'menu-option-body',
      'menu-option-name',
      'menu-option-note',
      'menu-option-heading',
      'menu-option-list',
      'menu-option-glide',
      'menu-option-group'
    ])
      expect(classes.has(c), c).toBe(true)
    expect(popover.classList.contains('menu-options')).toBe(true)
  })

  it('names the pill with the label and the chosen value, so a screen reader hears the choice', () => {
    const { pill } = setup()
    expect(pill.getAttribute('aria-label')).toBe('Style: Bravo')
  })

  it('gives focus back to the pill when Tab closes the menu', () => {
    const { pill } = setup()
    fireEvent.click(pill)
    fireEvent.keyDown(listbox(), { key: 'Tab' })
    expect(pill.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(pill)
  })

  it('shows the chosen name on a pill that says it opens a listbox', () => {
    const { pill } = setup()
    expect(pill.textContent).toContain('Bravo')
    expect(pill.getAttribute('aria-haspopup')).toBe('listbox')
    expect(pill.getAttribute('aria-expanded')).toBe('false')
  })

  it.each([
    ['click', (el: HTMLElement) => fireEvent.click(el)],
    ['Enter', (el: HTMLElement) => fireEvent.keyDown(el, { key: 'Enter' })],
    ['Space', (el: HTMLElement) => fireEvent.keyDown(el, { key: ' ' })],
    ['ArrowDown', (el: HTMLElement) => fireEvent.keyDown(el, { key: 'ArrowDown' })]
  ])('opens on %s, with the chosen option active', (_n, act1) => {
    const { pill } = setup()
    act1(pill)
    expect(pill.getAttribute('aria-expanded')).toBe('true')
    const id = listbox().getAttribute('aria-activedescendant')!
    expect(document.getElementById(id)?.textContent).toContain('Bravo')
    const selected = screen.getAllByRole('option', { selected: true })
    expect(selected).toHaveLength(1)
    expect(selected[0].id).toBe(id)
  })

  it('moves with ArrowUp/ArrowDown and Home/End, skipping disabled options', () => {
    const { pill } = setup()
    fireEvent.click(pill)
    fireEvent.keyDown(listbox(), { key: 'ArrowDown' })
    expect(activeName()).toContain('Delta')
    fireEvent.keyDown(listbox(), { key: 'ArrowUp' })
    expect(activeName()).toContain('Bravo')
    fireEvent.keyDown(listbox(), { key: 'End' })
    expect(activeName()).toContain('Foxtrot')
    fireEvent.keyDown(listbox(), { key: 'Home' })
    expect(activeName()).toContain('Alpha')
  })

  it('jumps to an option by typing the start of its name', () => {
    vi.useFakeTimers()
    const { pill } = setup()
    fireEvent.click(pill)
    fireEvent.keyDown(listbox(), { key: 'd' })
    fireEvent.keyDown(listbox(), { key: 'e' })
    expect(activeName()).toContain('Delta')
    act(() => {
      vi.advanceTimersByTime(600)
    })
    fireEvent.keyDown(listbox(), { key: 'e' })
    expect(activeName()).toContain('Echo')
  })

  it('picks with Enter or a click, closes, and reports the id', () => {
    vi.useFakeTimers()
    const { pill, onChange } = setup()
    fireEvent.click(pill)
    fireEvent.keyDown(listbox(), { key: 'ArrowDown' })
    fireEvent.keyDown(listbox(), { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith('d')
    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.queryByRole('listbox', { hidden: true })).toBeNull()
    expect(document.activeElement).toBe(pill)

    fireEvent.click(pill)
    fireEvent.click(screen.getByRole('option', { name: /Echo/ }))
    expect(onChange).toHaveBeenLastCalledWith('e')
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('never picks a disabled option', () => {
    const { pill, onChange } = setup()
    fireEvent.click(pill)
    fireEvent.click(screen.getByRole('option', { name: /Charlie/ }))
    expect(onChange).not.toHaveBeenCalled()
    expect(pill.getAttribute('aria-expanded')).toBe('true')
  })

  it('closes on Escape without changing the value, calling close once', () => {
    const { pill, onChange } = setup()
    fireEvent.click(pill)
    fireEvent.keyDown(listbox(), { key: 'Escape' })
    expect(onChange).not.toHaveBeenCalled()
    expect(pill.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(pill)
  })

  it('shows group headings and usage ticks', () => {
    const { pill } = setup()
    fireEvent.click(pill)
    expect(screen.getByRole('group', { name: 'Explain' })).toBeTruthy()
    const bravo = screen.getByRole('option', { name: /Bravo/ })
    expect(bravo.querySelector('.usage-ticks[data-level="2"]')).not.toBeNull()
    expect(within(bravo).getByText('Second')).toBeTruthy()
  })

  it('does not open when disabled', () => {
    const { pill } = setup({ disabled: true })
    fireEvent.click(pill)
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})
