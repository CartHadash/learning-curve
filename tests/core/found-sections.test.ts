import { describe, expect, it } from 'vitest'
import { formatSections } from '../../src/core/pipeline/found-sections'

describe('formatSections', () => {
  it('one line a section, with what read_pages needs', () => {
    const text = formatSections(
      [
        { fileId: 4, title: 'Made-up waves', from: 2, to: 3, topic: 'T1' },
        { fileId: 9, title: '', from: 1, to: 1, topic: '' }
      ],
      (id) => (id === 4 ? 'made-up notes.pdf' : 'board.jpg')
    )
    expect(text).toBe(
      [
        'Sections of his notes, slides and photos (file number, name, pages: title, topic):',
        'file 4, made-up notes.pdf, pages 2-3: Made-up waves, T1',
        'file 9, board.jpg, page 1: (no title), no topic'
      ].join('\n') +
        '\n\nRead one with read_pages (file number and pages), or look at a photo or page with view_page.'
    )
  })

  it('says so when nothing matches', () => {
    expect(formatSections([], () => '')).toMatch(/No sections .* match/)
  })
})
