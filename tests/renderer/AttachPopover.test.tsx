// @vitest-environment jsdom
import { createRef, type RefObject } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AttachPopover } from '../../src/renderer/src/components/AttachPopover'

afterEach(cleanup)

const DAY = 86_400_000
const pdf = (id: number, name: string, ageDays: number, status = 'new'): unknown => ({
  id,
  folder: 'telegram',
  kind: 'pdf',
  subjectId: null,
  status,
  createdAt: Date.now() - ageDays * DAY,
  note: null,
  files: [{ path: `/inbox/${name}`, upload: null, addedAt: 0 }]
})
const photo = (id: number): unknown => ({
  id,
  folder: 'telegram',
  kind: 'photos',
  subjectId: null,
  status: 'new',
  createdAt: Date.now(),
  note: null,
  files: [{ path: '/inbox/a.jpg', upload: '/u/a.jpg', addedAt: 0 }]
})

const Harness = (
  props: Partial<React.ComponentProps<typeof AttachPopover>> & { onPickFiles?: () => void }
): React.ReactElement => {
  const ref = createRef<HTMLButtonElement>() as RefObject<HTMLButtonElement | null>
  return (
    <>
      <button ref={ref}>clip</button>
      <AttachPopover
        anchor={ref}
        open
        prefer="below"
        onPickFiles={vi.fn()}
        onClose={vi.fn()}
        {...props}
      />
    </>
  )
}

const mount = (): ReturnType<typeof vi.fn> => {
  const items = [
    photo(1),
    pdf(2, 'Old notes.pdf', 20),
    ...Array.from({ length: 8 }, (_, i) => pdf(10 + i, `Sheet ${i}.pdf`, i)),
    pdf(30, 'Used.pdf', 1.5, 'used')
  ]
  const invoke = vi.fn(async (channel: string, req?: { id?: number }) => {
    if (channel === 'inbox:list') return { items, pending: [], newCount: 9, papers: [] }
    if (channel === 'inbox:use')
      return (items as Array<{ id: number }>).find((i) => i.id === req?.id)
    if (channel === 'files:pick-sources') return ['/Users/x/Chapter 3.pdf']
    return undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  return invoke
}

describe('AttachPopover', () => {
  it('uses menu-option names for its lines, never the lesson answer classes', async () => {
    mount()
    const { baseElement } = render(<Harness onPickFiles={vi.fn()} onClose={vi.fn()} />)
    await screen.findAllByRole('menuitem', { name: /\.pdf/ })
    expect(baseElement.querySelector('.option-name, .option-note, .option')).toBeNull()
    expect(baseElement.querySelector('.menu-option-name')).not.toBeNull()
    expect(baseElement.querySelector('.menu-option-note')).not.toBeNull()
  })

  it('on home lists up to six recent Inbox files, photos too, newest first, nothing older than 14 days', async () => {
    mount()
    render(<Harness onPickFiles={vi.fn()} onClose={vi.fn()} />)
    await screen.findAllByRole('menuitem', { name: /\.pdf/ })
    const items = screen.getAllByRole('menuitem').slice(0, 6)
    expect(items.map((b) => b.textContent)).toEqual([
      expect.stringContaining('Sheet 0.pdf'),
      expect.stringContaining('1 photo'),
      expect.stringContaining('Sheet 1.pdf'),
      expect.stringContaining('Used.pdf'),
      expect.stringContaining('Sheet 2.pdf'),
      expect.stringContaining('Sheet 3.pdf')
    ])
    expect(screen.queryByText(/Old notes/)).toBeNull()
  })

  it('on home, picking Inbox photos attaches them as lesson files', async () => {
    const invoke = mount()
    const onPickFiles = vi.fn()
    render(<Harness onPickFiles={onPickFiles} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('menuitem', { name: /1 photo/ }))
    await waitFor(() => expect(onPickFiles).toHaveBeenCalledWith(['/inbox/a.jpg']))
    expect(invoke).toHaveBeenCalledWith('inbox:use', { id: 1 })
  })

  it('picking an Inbox PDF marks it used and attaches it', async () => {
    const invoke = mount()
    const onPickFiles = vi.fn()
    render(<Harness onPickFiles={onPickFiles} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole('menuitem', { name: /Sheet 0\.pdf/ }))
    await waitFor(() => expect(onPickFiles).toHaveBeenCalledWith(['/inbox/Sheet 0.pdf']))
    expect(invoke).toHaveBeenCalledWith('inbox:use', { id: 10 })
  })

  it('can still choose a file from the Mac, and Esc closes it', async () => {
    const invoke = mount()
    const onPickFiles = vi.fn()
    const onClose = vi.fn()
    render(<Harness onPickFiles={onPickFiles} onClose={onClose} />)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Choose a file from your Mac…' }))
    await waitFor(() => expect(onPickFiles).toHaveBeenCalledWith(['/Users/x/Chapter 3.pdf']))
    expect(invoke).toHaveBeenCalledWith('files:pick-sources', undefined)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('a second click on the paperclip closes the menu', async () => {
    mount()
    const { NewSessionForm } = await import('../../src/renderer/src/components/NewSessionForm')
    render(<NewSessionForm onCreate={vi.fn()} />)
    const clip = screen.getByRole('button', { name: /Attach/ })
    fireEvent.mouseDown(clip)
    fireEvent.click(clip)
    expect(await screen.findByRole('menu', { name: 'Attach a file' })).toBeTruthy()
    fireEvent.mouseDown(clip)
    fireEvent.click(clip)
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Attach a file' })).toBeNull())
  })

  it('in a lesson with an open check, offers recent Inbox photos first to answer it', async () => {
    const invoke = mount()
    const onPick = vi.fn()
    render(<Harness onPickFiles={vi.fn()} onClose={vi.fn()} photos={{ onPick }} />)
    const photoItem = await screen.findByRole('menuitem', { name: /1 photo/ })
    const all = screen.getAllByRole('menuitem')
    expect(all[0]).toBe(photoItem)
    fireEvent.click(photoItem)
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(['/u/a.jpg']))
    expect(invoke).toHaveBeenCalledWith('inbox:use', { id: 1 })
  })

  it('in a lesson with no open check, says photos answer a check', async () => {
    mount()
    render(<Harness onPickFiles={vi.fn()} onClose={vi.fn()} photos={null} />)
    expect(await screen.findByText(/Photos from your Inbox can answer a question/)).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: /photo/ })).toBeNull()
  })

  it('opens in a menu anchored to the paperclip', async () => {
    mount()
    render(<Harness />)
    const menu = await screen.findByRole('menu', { name: 'Attach a file' })
    expect(menu.closest('.popover')?.parentElement).toBe(document.body)
    expect(menu.closest('.popover')).not.toBeNull()
  })

  it('shows no divider and no heading when there are no recent files', async () => {
    const invoke = mount()
    invoke.mockImplementation(async (channel: string) =>
      channel === 'inbox:list' ? { items: [], pending: [], newCount: 0, papers: [] } : undefined
    )
    render(<Harness />)
    expect(
      await screen.findByRole('menuitem', { name: 'Choose a file from your Mac…' })
    ).toBeTruthy()
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('inbox:list', undefined))
    expect(document.querySelector('.attach-head')).toBeNull()
    expect(document.querySelector('.attach-divider')).toBeNull()
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
  })

  it('puts a divider between recent files and Choose a file', async () => {
    const invoke = mount()
    invoke.mockImplementation(async (channel: string) =>
      channel === 'inbox:list'
        ? { items: [pdf(5, 'One.pdf', 1)], pending: [], newCount: 1, papers: [] }
        : undefined
    )
    render(<Harness />)
    await screen.findByRole('menuitem', { name: /One\.pdf/ })
    const dividers = document.querySelectorAll('.attach-divider')
    expect(dividers).toHaveLength(1)
    const items = screen.getAllByRole('menuitem')
    const d = dividers[0]
    expect(items[0].compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(d.compareDocumentPosition(items[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('in a lesson, the photos note also counts as something above the divider', async () => {
    const invoke = mount()
    invoke.mockImplementation(async () => ({ items: [], pending: [], newCount: 0, papers: [] }))
    render(<Harness photos={null} />)
    await screen.findByText(/Photos from your Inbox can answer a question/)
    expect(document.querySelectorAll('.attach-divider')).toHaveLength(1)
  })

  it('focuses the first item on open and moves with the arrow keys, Home and End', async () => {
    mount()
    render(<Harness />)
    await screen.findByRole('menuitem', { name: /Sheet 0/ })
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole('menuitem')[0]))
    const all = screen.getAllByRole('menuitem')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(all[1])
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(all[all.length - 1])
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(all[all.length - 2])
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(document.activeElement).toBe(all[0])
    expect(all.length).toBeGreaterThan(1)
  })
})
