// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { PapersScreen } from '../../src/renderer/src/papers/PapersScreen'

afterEach(cleanup)

describe('PapersScreen', () => {
  it('lists past papers in a table with done counts', async () => {
    ;(window as unknown as { lc: unknown }).lc = {
      invoke: vi.fn(async () => ({
        papers: [],
        pastPapers: [
          {
            id: 1,
            fileId: 1,
            name: 'May23 P1.pdf',
            subject: 'Math AA HL',
            paper: 'Paper 1',
            session: 'May 2023 TZ1',
            markschemeFileId: null,
            status: 'done',
            error: null,
            createdAt: '',
            questions: 12,
            done: 5,
            toCheck: 2
          }
        ],
        trackerFolder: '/Users/x/IB',
        subjects: ['Math AA HL']
      })),
      on: vi.fn(() => () => undefined)
    }
    render(<PapersScreen onOpenPaper={vi.fn()} />)
    // The examples wait behind a fold; a paper with marks to approve is the one line on top.
    const fold = (await screen.findByText('Example papers')).closest('details')!
    expect(fold.open).toBe(false)
    expect(screen.queryByText(/Import grade boundaries|Tracker export/i)).toBeNull()
    const table = await screen.findByRole('table', { hidden: true })
    const row = within(table).getAllByRole('row')[1]
    expect(within(row).getByText('May 2023 TZ1')).toBeTruthy()
    expect(within(row).getByText(/5 of 12/)).toBeTruthy()
    expect(within(row).getByText(/2 to check/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /open tracker/i, hidden: true })).toBeTruthy()
  })

  it('says plainly when the tracker could not be written', async () => {
    ;(window as unknown as { lc: unknown }).lc = {
      invoke: vi.fn(async () => ({
        papers: [],
        pastPapers: [],
        trackerFolder: '/Volumes/USB',
        trackerError:
          "The tracker's folder (/Volumes/USB) is missing. Choose another folder for it.",
        subjects: []
      })),
      on: vi.fn(() => () => undefined)
    }
    render(<PapersScreen onOpenPaper={vi.fn()} />)
    expect(await screen.findByText(/is missing\. choose another folder/i)).toBeTruthy()
  })
})
