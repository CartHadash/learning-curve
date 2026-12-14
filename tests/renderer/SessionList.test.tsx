// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SessionList } from '../../src/renderer/src/components/SessionList'
import type { Session } from '../../src/core/types'

afterEach(cleanup)

const long =
  'From the computer science folder "course documents" explain how networks work according to the syllabus'
const sessions = [
  { id: 's1', title: long, kind: 'lesson', phase: 'teaching', updatedAt: new Date().toISOString() },
  { id: 's2', title: 'Vectors', kind: 'lesson', phase: 'done', updatedAt: new Date().toISOString() }
] as Session[]

describe('SessionList', () => {
  it('shows the full title on hover for a long lesson title', () => {
    render(<SessionList sessions={sessions} selectedId={null} onSelect={vi.fn()} />)
    expect(screen.getByRole('button', { name: new RegExp('^From the computer') }).title).toBe(long)
  })

  it("marks a lesson with its subject's colour", () => {
    const { container } = render(
      <SessionList
        sessions={sessions}
        selectedId={null}
        onSelect={vi.fn()}
        colours={{ s1: '#FB923C' }}
      />
    )
    const dots = container.querySelectorAll<HTMLElement>('.session-dot')
    expect(dots).toHaveLength(1)
    expect(dots[0].style.background).toBe('rgb(251, 146, 60)')
  })

  it('writes times in the text face, not mono (final-version design §5.1)', () => {
    const { container } = render(
      <SessionList sessions={sessions} selectedId={null} onSelect={vi.fn()} />
    )
    expect(container.querySelector('.session-meta')!.classList.contains('mono')).toBe(false)
  })

  it('says when a search finds nothing', () => {
    render(<SessionList sessions={sessions} selectedId={null} onSelect={vi.fn()} query="zzz" />)
    expect(screen.getByText(/No lessons match/)).toBeTruthy()
  })

  it('folds archived chats into an Archived row at the bottom', () => {
    const list = [
      ...sessions,
      { ...sessions[1], id: 's3', title: 'Old essay', archivedAt: '2026-12-01' }
    ]
    const { container } = render(
      <SessionList sessions={list} selectedId={null} onSelect={vi.fn()} />
    )
    const fold = container.querySelector('details.session-archived') as HTMLDetailsElement
    expect(fold.open).toBe(false)
    expect(within(fold).getByText('Archived (1)')).toBeTruthy()
    expect(within(fold).getByRole('button', { name: /Old essay/ })).toBeTruthy()
    const groups = container.querySelector('.session-groups') as HTMLElement
    expect(within(groups).getAllByRole('button', { name: /Old essay/ })).toHaveLength(1)
  })

  it('archives a chat from its menu', () => {
    const onArchive = vi.fn()
    render(
      <SessionList
        sessions={sessions}
        selectedId={null}
        onSelect={vi.fn()}
        onArchive={onArchive}
        onDelete={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'More for Vectors' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }))
    expect(onArchive).toHaveBeenCalledWith('s2', true)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('offers Unarchive for an archived chat', () => {
    const onArchive = vi.fn()
    const list = [{ ...sessions[1], archivedAt: '2026-12-01' }]
    render(
      <SessionList
        sessions={list}
        selectedId={null}
        onSelect={vi.fn()}
        onArchive={onArchive}
        onDelete={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'More for Vectors' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unarchive' }))
    expect(onArchive).toHaveBeenCalledWith('s2', false)
  })

  it('asks before deleting, and deletes only on the second press', () => {
    const onDelete = vi.fn()
    render(
      <SessionList
        sessions={sessions}
        selectedId={null}
        onSelect={vi.fn()}
        onArchive={vi.fn()}
        onDelete={onDelete}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'More for Vectors' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete…' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(
      screen.getByText(/Delete this chat and its history\? This can’t be undone\./)
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onDelete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'More for Vectors' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledWith('s2')
  })

  it('opens the same menu on right-click', () => {
    render(
      <SessionList
        sessions={sessions}
        selectedId={null}
        onSelect={vi.fn()}
        onArchive={vi.fn()}
        onDelete={vi.fn()}
      />
    )
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Vectors/ }))
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('opens the Archived row while a search finds chats in it', () => {
    const list = [
      ...sessions,
      { ...sessions[1], id: 's3', title: 'Old essay', archivedAt: '2026-12-01' }
    ]
    const { container } = render(
      <SessionList sessions={list} selectedId={null} onSelect={vi.fn()} query="essay" />
    )
    expect((container.querySelector('details.session-archived') as HTMLDetailsElement).open).toBe(
      true
    )
  })
})
