// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MathInput } from '../../src/renderer/src/lesson/MathInput'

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
