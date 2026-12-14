// @vitest-environment jsdom
import { createRef, type RefObject } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Popover } from '../../src/renderer/src/components/menu/Popover'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function setup(
  open = true,
  withRole = true
): {
  anchor: HTMLElement
  onClose: ReturnType<typeof vi.fn>
  rerender: (o: boolean) => void
} {
  const onClose = vi.fn()
  const ref = createRef<HTMLButtonElement>() as RefObject<HTMLButtonElement | null>
  const ui = (o: boolean): React.ReactElement => (
    <>
      <button ref={ref}>pill</button>
      <Popover
        anchor={ref}
        open={o}
        prefer="below"
        onClose={onClose}
        role={withRole ? 'listbox' : undefined}
        label="Model"
      >
        <button>inside</button>
      </Popover>
    </>
  )
  const r = render(ui(open))
  return { anchor: screen.getByText('pill'), onClose, rerender: (o) => r.rerender(ui(o)) }
}

describe('Popover', () => {
  it('renders into the body with the role and label it is given', () => {
    setup()
    const el = screen.getByRole('listbox', { name: 'Model' })
    expect(document.body.contains(el)).toBe(true)
    expect(el.parentElement).toBe(document.body)
    expect(el.style.position).toBe('fixed')
    expect(el.dataset.side).toBe('below')
  })
  it('closes on Escape and gives focus back to the anchor', () => {
    const { anchor, onClose } = setup()
    fireEvent.keyDown(screen.getByText('inside'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(anchor)
  })
  it('closes when the page under it scrolls, but not when its own content scrolls', () => {
    const { onClose } = setup()
    fireEvent.scroll(screen.getByText('inside'))
    expect(onClose).not.toHaveBeenCalled()
    const page = document.createElement('div')
    document.body.appendChild(page)
    fireEvent.scroll(page)
    expect(onClose).toHaveBeenCalledTimes(1)
    page.remove()
  })
  it('closes on a click outside, but not on the anchor or inside itself', () => {
    const { anchor, onClose } = setup()
    fireEvent.mouseDown(anchor)
    fireEvent.mouseDown(screen.getByText('inside'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.mouseDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
  it('closes on window resize', () => {
    const { onClose } = setup()
    fireEvent(window, new Event('resize'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
  it('stays mounted with data-closing while it fades out, then unmounts', () => {
    vi.useFakeTimers()
    const { rerender } = setup()
    rerender(false)
    expect(screen.getByRole('listbox', { hidden: true }).hasAttribute('data-closing')).toBe(true)
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(screen.queryByRole('listbox')).toBeNull()
  })
  it('does not take focus or clicks while it fades out: inert and hidden from assistive tech', () => {
    vi.useFakeTimers()
    const { rerender } = setup()
    rerender(false)
    const el = screen.getByRole('listbox', { hidden: true })
    expect(el.hasAttribute('inert')).toBe(true)
    expect(el.getAttribute('aria-hidden')).toBe('true')
    rerender(true)
    const open = screen.getByRole('listbox')
    expect(open.hasAttribute('inert')).toBe(false)
    expect(open.hasAttribute('aria-hidden')).toBe(false)
  })
  it('unmounts at once under reduced motion', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q }))
    const { rerender } = setup()
    rerender(false)
    expect(screen.queryByRole('listbox', { hidden: true })).toBeNull()
    vi.unstubAllGlobals()
  })
  it('sets aria-label only when it has a role', () => {
    setup(true, false)
    expect(document.body.querySelector('.popover')?.hasAttribute('aria-label')).toBe(false)
  })
  it('tells its owner once it has been placed', () => {
    const onPlaced = vi.fn()
    const ref = createRef<HTMLButtonElement>() as RefObject<HTMLButtonElement | null>
    render(
      <>
        <button ref={ref}>pill</button>
        <Popover anchor={ref} open prefer="below" onClose={vi.fn()} onPlaced={onPlaced} label="x">
          <span>in</span>
        </Popover>
      </>
    )
    expect(onPlaced).toHaveBeenCalledTimes(1)
  })
  it('places itself again when its content changes size', () => {
    const observers: Array<() => void> = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          observers.push(cb)
        }
        observe = vi.fn()
        disconnect = vi.fn()
      }
    )
    const ref = createRef<HTMLButtonElement>() as RefObject<HTMLButtonElement | null>
    render(
      <>
        <button ref={ref}>pill</button>
        <Popover anchor={ref} open prefer="above" onClose={vi.fn()} label="x">
          <span>in</span>
        </Popover>
      </>
    )
    ref.current!.getBoundingClientRect = () =>
      ({ left: 100, top: 500, width: 30, height: 30 }) as DOMRect
    const card = document.body.querySelector('.popover') as HTMLElement
    const h = vi.spyOn(card, 'offsetHeight', 'get')
    h.mockReturnValue(40)
    act(() => observers.forEach((cb) => cb()))
    const first = card.style.top
    h.mockReturnValue(400)
    act(() => observers.forEach((cb) => cb()))
    expect(observers.length).toBeGreaterThan(0)
    expect(card.style.top).not.toBe(first)
    vi.unstubAllGlobals()
  })
})
