// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SitPastForm } from '../../src/renderer/src/papers/SitPastForm'

afterEach(cleanup)

describe('SitPastForm', () => {
  it('a double-click on Make the paper makes it once', () => {
    const invoke = vi.fn(() => new Promise(() => undefined))
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(
      <SitPastForm
        pastPaper={{
          id: 3,
          subject: 'Math AA HL',
          paper: 'Paper 1',
          session: 'May 2025',
          marks: 110
        }}
        onOpen={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    const make = screen.getByRole('button', { name: 'Make the paper' })
    fireEvent.click(make)
    fireEvent.click(make)
    expect(invoke).toHaveBeenCalledTimes(1)
  })
})
