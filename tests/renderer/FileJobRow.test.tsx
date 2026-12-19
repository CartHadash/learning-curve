// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { FileJobRow, type FileJobItem } from '../../src/renderer/src/papers/FileJobRow'

afterEach(cleanup)

// A made-up slide deck being read from its pictures.
const job: FileJobItem = {
  fileId: 1,
  subjectId: 'made-up',
  kind: 'other',
  kindChosen: false,
  stage: 'pictures',
  done: 40,
  total: 143,
  error: null,
  schemeFileId: null,
  pastPaperId: null,
  unsplitPages: [],
  unlabelled: 0,
  estimate: null,
  labelledBy: null,
  updatedAt: '',
  name: 'Made-up slides.pdf',
  pages: 143,
  subjectName: 'Made-up subject',
  questions: 0,
  sections: 0,
  addedAt: '',
  missing: false
}

describe('FileJobRow', () => {
  it('shows how far the slides are read from their pictures', () => {
    ;(window as unknown as { lc: unknown }).lc = {
      invoke: vi.fn(),
      on: vi.fn(() => () => undefined)
    }
    render(
      <ul>
        <FileJobRow job={job} subjects={[{ id: 'made-up', name: 'Made-up subject' }]} />
      </ul>
    )
    expect(screen.getByText('Reading the slides, 40 of 143')).toBeTruthy()
  })
})
