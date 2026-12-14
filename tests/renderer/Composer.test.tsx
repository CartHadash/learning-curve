// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Composer } from '../../src/renderer/src/lesson/Composer'

afterEach(cleanup)

const box = (): HTMLTextAreaElement => screen.getByRole('textbox', { name: /message/i })

describe('Composer', () => {
  it('sends trimmed text with Enter and clears the box; Shift+Enter makes a new line', () => {
    const onSend = vi.fn()
    render(<Composer running={false} queued={0} onSend={onSend} onStop={vi.fn()} />)
    fireEvent.change(box(), { target: { value: '  more diagrams please  ' } })
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith('more diagrams please')
    expect(box().value).toBe('')
  })

  it('cannot send an empty message', () => {
    const onSend = vi.fn()
    render(<Composer running={false} queued={0} onSend={onSend} onStop={vi.fn()} />)
    expect((screen.getByRole('button', { name: /send/i }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(onSend).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull()
  })

  it('while Claude answers, still sends (to the queue), shows Stop and how many wait', () => {
    const onSend = vi.fn()
    const onStop = vi.fn()
    render(<Composer running queued={2} onSend={onSend} onStop={onStop} />)
    fireEvent.change(box(), { target: { value: 'wait' } })
    fireEvent.click(screen.getByRole('button', { name: /send/i }))
    expect(onSend).toHaveBeenCalledWith('wait')
    fireEvent.click(screen.getByRole('button', { name: /stop/i }))
    expect(onStop).toHaveBeenCalled()
    expect(screen.getByText(/2 messages will be sent/i)).toBeTruthy()
  })

  it('shows an attach control beside the box when given one', () => {
    render(
      <Composer
        running={false}
        queued={0}
        onSend={vi.fn()}
        onStop={vi.fn()}
        placeholder="Ask about this step…"
        attach={<button>Attach</button>}
      />
    )
    expect(screen.getByPlaceholderText('Ask about this step…')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Attach' })).toBeTruthy()
  })

  it('keeps its tools inside the box, and More opens what it is given (fix run B)', () => {
    render(
      <Composer
        running={false}
        queued={0}
        onSend={vi.fn()}
        onStop={vi.fn()}
        attach={<button>Attach</button>}
        more={<p>tutor settings</p>}
      />
    )
    const tools = document.querySelector('.composer-row .composer-tools')!
    expect(tools.contains(screen.getByRole('button', { name: 'Attach' }))).toBe(true)
    expect(tools.contains(screen.getByRole('button', { name: 'Send' }))).toBe(true)
    const more = screen.getByRole('button', { name: 'More' })
    expect(tools.contains(more)).toBe(true)
    expect(screen.queryByText('tutor settings')).toBeNull()
    fireEvent.click(more)
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('tutor settings')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
  })
})
