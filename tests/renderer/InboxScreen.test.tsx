// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { InboxScreen } from '../../src/renderer/src/inbox/InboxScreen'
import { subjectsList } from './subjects-fixtures'

afterEach(cleanup)

const listing = (empty = false): unknown => ({
  items: empty
    ? []
    : [
        {
          id: 1,
          folder: '/in',
          kind: 'photos',
          subjectId: 'math-aa-hl',
          status: 'new',
          createdAt: Date.UTC(2026, 10, 18, 9, 30),
          files: [
            { path: '/in/IMG_1.HEIC', upload: '/u/2026-11/a.jpg', addedAt: 1 },
            { path: '/in/IMG_2.HEIC', upload: '/u/2026-11/b.jpg', addedAt: 2 }
          ]
        },
        {
          id: 2,
          folder: '/in',
          kind: 'pdf',
          subjectId: null,
          status: 'new',
          createdAt: Date.UTC(2026, 10, 18, 9, 0),
          files: [{ path: '/in/May 2024 P1.pdf', upload: null, addedAt: 3 }]
        },
        {
          id: 3,
          folder: '/in',
          kind: 'photos',
          subjectId: null,
          status: 'dismissed',
          createdAt: 0,
          files: [{ path: '/in/x.jpg', upload: '/u/x.jpg', addedAt: 0 }]
        }
      ],
  pending: [{ sessionId: 's1', title: 'Planes' }],
  newCount: 2,
  papers: [
    {
      id: 'p1',
      title: 'Vectors paper',
      questions: [
        { id: 'q1', position: 1 },
        { id: 'q2', position: 2 }
      ]
    }
  ]
})

const mount = (empty = false): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string, req?: { id?: number }) => {
    switch (channel) {
      case 'inbox:use':
        return (listing(empty) as { items: Array<{ id: number }> }).items.find(
          (i) => i.id === req?.id
        )
      case 'inbox:list':
        return listing(empty)
      case 'subjects:list':
        return subjectsList()
      case 'inbox:to-paper':
        return { attemptId: 'a1' }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  return invoke
}

const props = {
  onOpenAttempt: vi.fn(),
  onAnswerCheck: vi.fn(),
  onImportPastPaper: vi.fn()
}

describe('InboxScreen without Papers', () => {
  it('offers no paper actions when no paper handlers are given, so nothing is consumed', async () => {
    const invoke = mount()
    render(<InboxScreen onAnswerCheck={vi.fn()} />)
    await screen.findByText('2 photos')
    expect(screen.queryByRole('button', { name: 'Add to past papers' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add to a paper' })).toBeNull()
    // The rest still works.
    expect(screen.getAllByRole('button', { name: 'Filed' }).length).toBeGreaterThan(0)
    expect(invoke).not.toHaveBeenCalledWith('inbox:use', expect.anything())
  })
})

describe('InboxScreen', () => {
  it('lists new items with previews, subject and actions', async () => {
    mount()
    render(<InboxScreen {...props} />)
    const photos = (await screen.findByText('2 photos')).closest('li')!
    expect(within(photos).getAllByRole('img')).toHaveLength(2)
    expect((within(photos).getByLabelText('Subject') as HTMLSelectElement).value).toBe('math-aa-hl')
    expect(within(photos).getByRole('button', { name: 'Add to a paper' })).toBeTruthy()
    expect(within(photos).getByRole('button', { name: /Answer the waiting check/ })).toBeTruthy()
    const pdf = screen.getByText('May 2024 P1.pdf').closest('li')!
    fireEvent.click(within(pdf).getByRole('button', { name: 'Add to past papers' }))
    await waitFor(() => expect(props.onImportPastPaper).toHaveBeenCalledWith('/in/May 2024 P1.pdf'))
    // Dismissed items are out of the way.
    expect(screen.queryByText('x.jpg')).toBeNull()
  })

  it('has no folder watching: no iCloud or watch controls', async () => {
    mount()
    render(<InboxScreen {...props} />)
    await screen.findByText('2 photos')
    expect(screen.queryByRole('button', { name: /Watch it|Create it/ })).toBeNull()
    expect(screen.queryByText(/iCloud|watching/i)).toBeNull()
  })

  it('an empty inbox says where photos come from', async () => {
    mount(true)
    render(<InboxScreen {...props} />)
    expect(
      await screen.findByText(
        'Nothing new. Photos and PDFs you send to your Telegram bot arrive here.'
      )
    ).toBeTruthy()
  })

  it("Add to a paper sends each photo's question", async () => {
    const invoke = mount()
    render(<InboxScreen {...props} />)
    const photos = (await screen.findByText('2 photos')).closest('li')!
    fireEvent.click(within(photos).getByRole('button', { name: 'Add to a paper' }))
    fireEvent.change(screen.getByLabelText('Paper'), { target: { value: 'p1' } })
    fireEvent.change(screen.getByLabelText('Question for photo 2'), { target: { value: 'q2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add the photos' }))
    await waitFor(() => expect(props.onOpenAttempt).toHaveBeenCalledWith('p1', 'a1'))
    expect(invoke).toHaveBeenCalledWith('inbox:to-paper', {
      id: 1,
      paperId: 'p1',
      assign: [
        { upload: '/u/2026-11/a.jpg', questionId: 'q1' },
        { upload: '/u/2026-11/b.jpg', questionId: 'q2' }
      ]
    })
  })
})
