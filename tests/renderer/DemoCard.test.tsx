// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DemoCard } from '../../src/renderer/src/lesson/DemoCard'
import type { Demo } from '../../src/core/types'
import { APPEARANCE_CHANGED } from '../../src/renderer/src/home/useAppearance'
import { FIRST_OPEN_CHOICE, PRESETS, SAND_AMOUNTS } from '../../src/shared/look'

afterEach(cleanup)

const demo: Demo = {
  id: 'd1',
  sessionId: 's',
  messageSeq: 2,
  shownSeq: 2,
  title: 'Gradient descent',
  brief: 'b',
  status: 'pending',
  createdAt: ''
}

describe('DemoCard', () => {
  it('says it is being built', () => {
    render(<DemoCard demo={demo} />)
    expect(screen.getByText('Gradient descent')).toBeTruthy()
    expect(screen.getByText(/being built/i)).toBeTruthy()
  })

  it('shows a finished demo in a sandboxed frame from its own address', () => {
    render(<DemoCard demo={{ ...demo, status: 'done' }} />)
    const frame = screen.getByTitle('Gradient descent') as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('lc-demo://d1/')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
  })

  it('opens the visual over the whole window and Esc closes it', () => {
    render(<DemoCard demo={{ ...demo, status: 'done' }} />)
    fireEvent.click(screen.getByRole('button', { name: /whole window/i }))
    expect(screen.getByRole('dialog', { name: 'Gradient descent' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('tells an open visual when "Your look" changes, in numbers and names only', () => {
    render(<DemoCard demo={{ ...demo, status: 'done' }} />)
    const frame = screen.getByTitle('Gradient descent') as HTMLIFrameElement
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined)
    const look = { ...FIRST_OPEN_CHOICE, gradient: 'dusk' as const, sand: 'less' as const }
    window.dispatchEvent(new CustomEvent(APPEARANCE_CHANGED, { detail: { look } }))
    expect(post).toHaveBeenCalledWith(
      { type: 'lc-look', look: { ...PRESETS.dusk, text: 'golos', sand: SAND_AMOUNTS.less } },
      '*'
    )
    // A change with no look in it says nothing.
    window.dispatchEvent(new CustomEvent(APPEARANCE_CHANGED, { detail: null }))
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('explains a failure plainly', () => {
    render(<DemoCard demo={{ ...demo, status: 'error', error: 'This demo could not be built.' }} />)
    expect(screen.getByText(/could not be built/i)).toBeTruthy()
    expect(screen.queryByTitle('Gradient descent')).toBeNull()
  })

  it('has the height its page asks for, within limits', () => {
    const onResize = vi.fn()
    render(<DemoCard demo={{ ...demo, status: 'done' }} onResize={onResize} />)
    const frame = screen.getByTitle('Gradient descent') as HTMLIFrameElement
    const says = (data: unknown, source: unknown = frame.contentWindow): number => {
      act(() => {
        window.dispatchEvent(new MessageEvent('message', { data, source: source as Window }))
      })
      return parseInt(frame.style.height)
    }
    const height = (h: unknown): object => ({ type: 'lc-visual-height', height: h })
    expect(parseInt(frame.style.height)).toBe(460)
    expect(says(height(500))).toBe(502) // with its border
    expect(onResize).toHaveBeenCalledTimes(1)
    expect(says(height(50))).toBe(242)
    expect(says(height(5000))).toBe(762)
    // Anyone else, or anything else, changes nothing.
    expect(says(height(300), window)).toBe(762)
    for (const bad of [height(NaN), height('300'), height(Infinity), { height: 300 }, null, 'x'])
      expect(says(bad)).toBe(762)
  })

  it('a failed one can be tried again, once at a time', () => {
    const invoke = vi.fn(async () => undefined)
    ;(window as unknown as { lc: unknown }).lc = { invoke }
    const failed: Demo = { ...demo, status: 'error', error: 'No.' }
    const { rerender } = render(<DemoCard demo={failed} />)
    const again = (): HTMLButtonElement => screen.getByRole('button', { name: 'Try again' })
    fireEvent.click(again())
    fireEvent.click(again())
    expect(invoke.mock.calls).toEqual([['demo:retry', { id: 'd1' }]])
    rerender(<DemoCard demo={demo} />)
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<DemoCard demo={failed} />)
    expect(again().disabled).toBe(false)
  })

  it('passes on what he did in it, heard only from its own frame, and then says so quietly', () => {
    const invoke = vi.fn(async () => true)
    ;(window as unknown as { lc: unknown }).lc = { invoke }
    render(<DemoCard demo={{ ...demo, status: 'done' }} />)
    const frame = screen.getByTitle('Gradient descent') as HTMLIFrameElement
    const post = (data: unknown, source: unknown = frame.contentWindow): void =>
      act(() => {
        window.dispatchEvent(new MessageEvent('message', { data, source: source as Window }))
      })
    const told = { type: 'lc-visual-activity', run: 'r1', activity: { replays: 1 } }
    expect(screen.queryByText(/can see what you tried/)).toBeNull()
    post(told, window) // not its frame
    post({ type: 'lc-visual-activity', run: 'r1', activity: { replays: 0 } }) // nothing done
    post({ type: 'lc-visual-height', height: 300 })
    expect(invoke).not.toHaveBeenCalled()
    post(told)
    expect(invoke.mock.calls).toEqual([['demo:activity', { id: 'd1', message: told }]])
    expect(
      screen.getByText('Your tutor can see what you tried here. None of it is graded.')
    ).toBeTruthy()
  })

  it('says so from the start when he tried something in it before', () => {
    render(<DemoCard demo={{ ...demo, status: 'done', tried: true }} />)
    expect(screen.getByText(/can see what you tried/)).toBeTruthy()
  })
})
