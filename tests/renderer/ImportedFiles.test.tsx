// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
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
