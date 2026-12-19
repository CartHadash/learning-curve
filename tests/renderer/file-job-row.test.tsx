// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { FileJobRow, type FileJobItem } from '../../src/renderer/src/papers/FileJobRow'

let invoke: ReturnType<typeof vi.fn>
afterEach(cleanup)
beforeEach(() => {
  invoke = vi.fn(async () => undefined)
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

const SUBJECTS = [
  { id: 'made-up-a', name: 'Made-up subject A' },
  { id: 'made-up-b', name: 'Made-up subject B' }
]

function job(over: Partial<FileJobItem> = {}): FileJobItem {
  return {
    fileId: 7,
    subjectId: 'made-up-a',
    kind: 'bank',
    kindChosen: false,
    stage: 'read',
    done: 0,
    total: 0,
    error: null,
    schemeFileId: null,
    pastPaperId: null,
    unsplitPages: [],
    unlabelled: 0,
    estimate: null,
    labelledBy: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    name: 'Made-up pack.pdf',
    pages: 40,
    subjectName: 'Made-up subject A',
    questions: 0,
    sections: 0,
    addedAt: '',
    missing: false,
    ...over
  }
}

const show = (j: FileJobItem): void => {
  render(<FileJobRow job={j} subjects={SUBJECTS} />)
}

describe('FileJobRow', () => {
  it('shows a line for each stage', () => {
    show(job({ stage: 'read' }))
    expect(screen.getByText('Made-up pack.pdf')).toBeTruthy()
    expect(screen.getByText(/reading the file/i)).toBeTruthy()
    cleanup()
    show(job({ stage: 'split', done: 12, total: 40 }))
    expect(screen.getByText(/splitting into questions, page 12 of 40/i)).toBeTruthy()
    cleanup()
    show(job({ stage: 'label', done: 3, total: 30, questions: 30 }))
    expect(screen.getByText(/sorting 30 questions by topic/i)).toBeTruthy()
    cleanup()
    show(job({ stage: 'kind', error: 'no-subject', subjectId: null }))
    expect(screen.getByText(/choose its subject/i)).toBeTruthy()
    cleanup()
    show(job({ stage: 'done', questions: 30, schemeFileId: 9, unsplitPages: [4, 9] }))
    expect(screen.getByText(/30 questions, paired with its markscheme/i)).toBeTruthy()
    expect(screen.getByText(/2 pages could not be split/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /show pages/i }))
    expect(screen.getByText(/pages 4, 9/i)).toBeTruthy()
  })

  it('a done row says which model gave the topics', () => {
    show(job({ stage: 'done', kind: 'bank', questions: 12, labelledBy: 'apple' }))
    expect(screen.getByText(/topics by apple's model on this mac/i)).toBeTruthy()
    cleanup()
    show(job({ stage: 'done', kind: 'bank', questions: 12, labelledBy: 'paid' }))
    expect(screen.getByText(/topics by your ai model/i)).toBeTruthy()
  })

  it('waiting shows the estimate, and the button calls pipeline:approve', () => {
    show(job({ stage: 'waiting', questions: 740, estimate: { requests: 2, chars: 9000 } }))
    expect(screen.getByText(/740 questions found/i)).toBeTruthy()
    expect(screen.getByText(/about 2 short requests to the AI model/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /sort them/i }))
    expect(invoke).toHaveBeenCalledWith('pipeline:approve', { fileId: 7 })
  })

  it('changing the kind or subject calls pipeline:set', () => {
    show(job({ stage: 'done', questions: 3 }))
    fireEvent.change(screen.getByLabelText(/kind of file/i), { target: { value: 'paper' } })
    expect(invoke).toHaveBeenCalledWith('pipeline:set', { fileId: 7, kind: 'paper' })
    fireEvent.change(screen.getByLabelText(/^subject$/i), { target: { value: 'made-up-b' } })
    expect(invoke).toHaveBeenCalledWith('pipeline:set', { fileId: 7, subjectId: 'made-up-b' })
  })

  it('a stopped stage offers Try again through pipeline:retry', () => {
    show(job({ stage: 'label', error: 'Made-up network trouble.' }))
    expect(screen.getByText('Made-up network trouble.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(invoke).toHaveBeenCalledWith('pipeline:retry', { fileId: 7 })
  })

  it('notes, slides and photos say how many sections they became', () => {
    show(job({ kind: 'other', stage: 'label', sections: 4 }))
    expect(screen.getByText(/sorting 4 sections by topic/i)).toBeTruthy()
    cleanup()
    show(job({ kind: 'other', stage: 'done', sections: 4, unlabelled: 1, labelledBy: 'apple' }))
    expect(
      screen.getByText(
        "4 sections, ready for your lessons. 1 has no topic yet. Topics by Apple's model on this Mac."
      )
    ).toBeTruthy()
    cleanup()
    show(job({ kind: 'other', stage: 'done', sections: 2, unlabelled: 2, subjectId: null }))
    expect(screen.getByText(/choose its subject to sort them by topic/i)).toBeTruthy()
  })
})
