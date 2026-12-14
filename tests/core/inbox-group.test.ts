import { describe, expect, it } from 'vitest'
import { groupNew, isInboxFile } from '../../src/core/inbox/group'

const MIN = 60_000

describe('inbox grouping', () => {
  it('knows photos and PDFs', () => {
    expect(isInboxFile('IMG_0001.HEIC')).toBe('photo')
    expect(isInboxFile('scan.jpeg')).toBe('photo')
    expect(isInboxFile('Paper 1.pdf')).toBe('pdf')
    expect(isInboxFile('notes.docx')).toBeNull()
    expect(isInboxFile('.hidden.jpg')).toBeNull()
  })

  it('groupNew joins photos within two minutes, splits later ones, and keeps PDFs apart', () => {
    const groups = groupNew(
      [
        { path: '/in/b.jpg', folder: '/in', at: 10 * MIN + 30_000 },
        { path: '/in/a.jpg', folder: '/in', at: 10 * MIN },
        { path: '/in/c.jpg', folder: '/in', at: 15 * MIN },
        { path: '/in/p.pdf', folder: '/in', at: 15 * MIN },
        { path: '/other/d.jpg', folder: '/other', at: 9 * MIN }
      ],
      [{ id: 7, folder: '/other', lastAt: 8 * MIN }]
    )
    expect(groups).toEqual([
      { itemId: 7, folder: '/other', kind: 'photos', paths: ['/other/d.jpg'] },
      { itemId: null, folder: '/in', kind: 'photos', paths: ['/in/a.jpg', '/in/b.jpg'] },
      { itemId: null, folder: '/in', kind: 'photos', paths: ['/in/c.jpg'] },
      { itemId: null, folder: '/in', kind: 'pdf', paths: ['/in/p.pdf'] }
    ])
  })
})
