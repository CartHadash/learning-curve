// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ImportedFiles } from '../../src/renderer/src/library/ImportedFiles'
import { importStatus } from '../../src/renderer/src/library/import-status'

afterEach(cleanup)

// Made-up files only.
const job = (over: Record<string, unknown>): Record<string, unknown> => ({
  fileId: 1,
  name: 'Vectors notes.pdf',
  subjectId: 'math',
  subjectName: 'Math AA HL',
  stage: 'done',
  error: null,
  missing: false,
  addedAt: '2026-12-10T12:00:00.000Z',
  ...over
})

const mount = (jobs: unknown[]): void => {
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async () => jobs),
    on: vi.fn(() => () => undefined)
  }
}

describe('ImportedFiles', () => {
  it('lists name, subject, date added and status in a table', async () => {
    mount([
      job({}),
      job({ fileId: 2, name: 'Old scan.jpg', subjectName: null, missing: true, stage: 'done' })
    ])
    render(<ImportedFiles />)
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(rows[1].textContent).toContain('Vectors notes.pdf')
    expect(rows[1].textContent).toContain('Math AA HL')
    expect(rows[1].textContent).toContain('Dec')
    expect(rows[1].textContent).toContain('Ready')
    expect(rows[2].textContent).toContain('Not chosen yet')
    expect(rows[2].textContent).toContain('Original file not found')
  })

  it('shows nothing when no file was added', async () => {
    mount([])
    const { container } = render(<ImportedFiles />)
    await Promise.resolve()
    expect(container.textContent).toBe('')
  })

  it('says missing before anything else, then failed, waiting, ready and working', () => {
    expect(importStatus({ missing: true, stage: 'done', error: null })).toBe('missing')
    expect(importStatus({ missing: false, stage: 'failed', error: 'x' })).toBe('failed')
    expect(importStatus({ missing: false, stage: 'split', error: 'no-subject' })).toBe('waiting')
    expect(importStatus({ missing: false, stage: 'done', error: null })).toBe('ready')
    expect(importStatus({ missing: false, stage: 'read', error: null })).toBe('working')
  })
})

describe('ImportedFiles: removing a file', () => {
  const mountWith = (jobs: unknown[]): ReturnType<typeof vi.fn> => {
    const invoke = vi.fn(async (channel: string) =>
      channel === 'pipeline:list' ? jobs : undefined
    )
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    return invoke
  }

  it('asks once, says the file on the Mac stays, and removes only after he agrees', async () => {
    const invoke = mountWith([job({})])
    render(<ImportedFiles />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove Vectors notes.pdf from the library' })
    )
    expect(
      screen.getByText('Remove Vectors notes.pdf from the library? The file on your Mac stays.')
    ).toBeTruthy()
    expect(invoke).not.toHaveBeenCalledWith('pipeline:remove', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Vectors notes.pdf from the library' })
    )
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('pipeline:remove', { fileId: 1 }))
    // The list is read again afterwards.
    await waitFor(() =>
      expect(invoke.mock.calls.filter((c) => c[0] === 'pipeline:list').length).toBeGreaterThan(1)
    )
  })

  it('a file marked missing can be removed too, and one still being read cannot', async () => {
    mountWith([
      job({ fileId: 2, name: 'Gone.pdf', missing: true }),
      job({ fileId: 3, name: 'Busy.pdf', stage: 'split' })
    ])
    render(<ImportedFiles />)
    const gone = await screen.findByRole('button', { name: 'Remove Gone.pdf from the library' })
    expect((gone as HTMLButtonElement).disabled).toBe(false)
    const busy = screen.getByRole('button', { name: 'Remove Busy.pdf from the library' })
    expect((busy as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows why when the removal is refused', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'pipeline:list') return [job({})]
      throw new Error("Error invoking remote method 'pipeline:remove': Error: Still being read.")
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<ImportedFiles />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove Vectors notes.pdf from the library' })
    )
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Still being read.')
  })
})
