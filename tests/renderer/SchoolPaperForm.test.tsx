// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SchoolPaperForm } from '../../src/renderer/src/papers/SchoolPaperForm'
import { subjectsList } from './subjects-fixtures'

afterEach(cleanup)

describe('SchoolPaperForm', () => {
  it('sends the mark and the struggled topics', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'subjects:list') return subjectsList()
      if (channel === 'marks:add-school') return { id: 7 }
      return undefined
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    const onDone = vi.fn()
    render(<SchoolPaperForm onDone={onDone} onCancel={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Subject'), { target: { value: 'math-aa-hl' } })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Unit test: vectors' } })
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-12' } })
    fireEvent.change(screen.getByLabelText('Your mark'), { target: { value: '31' } })
    fireEvent.change(screen.getByLabelText('Out of'), { target: { value: '40' } })
    fireEvent.click(screen.getByLabelText('Lines in 3D'))
    fireEvent.click(screen.getByRole('button', { name: 'Save the paper' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(invoke).toHaveBeenCalledWith('marks:add-school', {
      subjectId: 'math-aa-hl',
      name: 'Unit test: vectors',
      date: '2026-11-12',
      got: 31,
      max: 40,
      struggled: ['g_line'],
      note: null
    })
  })
})
