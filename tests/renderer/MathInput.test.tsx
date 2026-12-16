// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MathInput } from '../../src/renderer/src/lesson/MathInput'
import { vectorTab } from '../../src/renderer/src/lesson/mathKeyboard'
import type { TFunction } from '../../src/shared/i18n'

afterEach(cleanup)

describe('MathInput', () => {
  it('gives the typed maths to its owner as LaTeX', async () => {
    const onChange = vi.fn()
    const { container } = render(
      <MathInput value="" onChange={onChange} load={async () => undefined} />
    )
    const field = await waitFor(
      () => {
        const f = container.querySelector('math-field') as (HTMLElement & { value: string }) | null
        if (!f) throw new Error('not yet')
        return f
        // A busy machine (the whole suite, or the app running) can take over a second here.
      },
      { timeout: 5000 }
    )
    expect(field.getAttribute('aria-label')).toBe('Your answer')
    // The field listens, and is set to its owner's value, from effects that React runs a moment
    // after it appears (later on a busy machine): the typing is done again until they have run.
    await waitFor(() => {
      field.value = '\\frac{1}{2}'
      fireEvent(field, new Event('input', { bubbles: true }))
      expect(onChange).toHaveBeenCalledWith('\\frac{1}{2}')
    })
  })

  it('puts the matrix and the vectors on the on-screen keyboard, with no menu and no captions', async () => {
    const keyboard: { layouts: readonly unknown[] } = { layouts: ['default'] }
    ;(window as { mathVirtualKeyboard?: unknown }).mathVirtualKeyboard = keyboard
    try {
      const { container } = render(
        <MathInput value="" onChange={() => {}} load={async () => undefined} />
      )
      await waitFor(() => expect(keyboard.layouts).toHaveLength(5), { timeout: 5000 })
      expect(keyboard.layouts.slice(0, 4)).toEqual(['numeric', 'symbols', 'alphabetic', 'greek'])
      const field = container.querySelector('math-field') as { menuItems?: unknown[] } | null
      expect(field?.menuItems).toEqual([])
      expect(container.querySelector('.math-shape-hint')).toBeNull()
      expect(screen.queryByText(/Shift\+Enter/)).toBeNull()
      expect(screen.queryByText(/Option\+Space/)).toBeNull()
    } finally {
      delete (window as { mathVirtualKeyboard?: unknown }).mathVirtualKeyboard
    }
  })

  it('makes a keyboard tab with the matrix, column vector and vector arrow, in his words', () => {
    const words: Record<string, string> = {
      'lesson.answer_input.shape_matrix': 'Matrix',
      'lesson.answer_input.shape_column': 'Column vector',
      'lesson.answer_input.shape_arrow': 'Vector arrow',
      'lesson.answer_input.vectors_tab': 'Matrix & vectors'
    }
    const tab = vectorTab(((k: string) => words[k] ?? k) as unknown as TFunction)
    const keys = tab.rows.flat().filter((k) => typeof k !== 'string')
    const tip = (part: string): string[] =>
      keys.filter((k) => k.latex?.includes(part)).map((k) => k.tooltip ?? '')
    expect(tip('&#?')).toEqual(['Matrix', 'Matrix'])
    expect(tip('pmatrix}#?\\\\#?')).toEqual(['Column vector', 'Column vector'])
    expect(tip('\\vec{')).toEqual(['Vector arrow'])
    expect(tab.tooltip).toBe('Matrix &amp; vectors')
    expect(keys.map((k) => k.command).filter(Boolean)).toEqual(['addRowAfter', 'addColumnAfter'])
  })

  it('falls back to a plain LaTeX box if the maths editor cannot load', async () => {
    const onChange = vi.fn()
    render(
      <MathInput
        value=""
        onChange={onChange}
        load={async () => {
          throw new Error('no')
        }}
      />
    )
    const box = await screen.findByRole('textbox', { name: 'Your answer' })
    fireEvent.change(box, { target: { value: '2x+3' } })
    expect(onChange).toHaveBeenCalledWith('2x+3')
  })
})
