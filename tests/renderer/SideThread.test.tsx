// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SideThread } from '../../src/renderer/src/lesson/SideThread'
import type { SideThread as Thread } from '../../src/core/types'

afterEach(cleanup)

const thread: Thread = {
  id: 't1',
  sessionId: 's',
  anchorSeq: 3,
  quote: 'the drop runs along the normal',
  createdAt: '',
  exchanges: [
    {
      id: 'e1',
      threadId: 't1',
      seq: 1,
      question: 'Why the normal?',
      answer: 'Because it is **perpendicular**.',
      status: 'done',
      createdAt: ''
    }
  ]
}

describe('SideThread', () => {
  it('shows the passage, the exchange, and sends a follow-up', () => {
    const onAsk = vi.fn()
    render(<SideThread quote={thread.quote} thread={thread} onAsk={onAsk} onClose={vi.fn()} />)
    expect(screen.getByText(/the drop runs along the normal/)).toBeTruthy()
    expect(screen.getByText('Why the normal?')).toBeTruthy()
    expect(screen.getByText('perpendicular').tagName).toBe('STRONG')
    const box = screen.getByRole('textbox', { name: /ask about this passage/i })
    fireEvent.change(box, { target: { value: 'And then?' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onAsk).toHaveBeenCalledWith('And then?')
  })

  it('a new thread starts with just the passage and the box', () => {
    render(<SideThread quote="shadow on n" onAsk={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByText(/shadow on n/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: /ask about this passage/i })).toBeTruthy()
  })
})
