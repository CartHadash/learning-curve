import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { InboxRepo } from '../../src/main/db/inbox-repo'

let inbox: InboxRepo
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  inbox = new InboxRepo(db)
})

describe('InboxRepo', () => {
  it('the store adds files to an existing item, counts new items, and remembers seen paths', () => {
    const id = inbox.addFiles(null, { folder: '/in', kind: 'photos', subjectId: 'math-aa-hl' }, [
      { path: '/in/a.jpg', upload: '/u/a.jpg', at: 1000 }
    ])
    expect(
      inbox.addFiles(id, { folder: '/in', kind: 'photos', subjectId: null }, [
        { path: '/in/b.jpg', upload: '/u/b.jpg', at: 2000 }
      ])
    ).toBe(id)
    const item = inbox.get(id)!
    expect(item).toMatchObject({
      folder: '/in',
      kind: 'photos',
      subjectId: 'math-aa-hl',
      status: 'new'
    })
    expect(item.files.map((f) => f.upload)).toEqual(['/u/a.jpg', '/u/b.jpg'])
    expect(inbox.openPhotoItems()).toEqual([{ id, folder: '/in', lastAt: 2000 }])
    expect(inbox.countNew()).toBe(1)
    inbox.setStatus(id, 'filed')
    expect(inbox.countNew()).toBe(0)
    expect(inbox.openPhotoItems()).toEqual([])
    expect(inbox.list('new')).toHaveLength(0)
    expect(inbox.list('all')).toHaveLength(1)
    inbox.setSubject(id, 'physics-sl')
    expect(inbox.get(id)!.subjectId).toBe('physics-sl')

    expect(() => inbox.setStatus(id, 'nonsense' as never)).toThrow()
  })

  it('knows its own files', () => {
    inbox.addFiles(null, { folder: 'telegram', kind: 'pdf', subjectId: null }, [
      { path: '/made/telegram/notes.pdf', upload: null, at: 1 }
    ])
    expect(inbox.hasFile('/made/telegram/notes.pdf')).toBe(true)
    expect(inbox.hasFile('/made/telegram/other.pdf')).toBe(false)
  })

  it('counts every new item, past the 200 the list shows', () => {
    for (let i = 0; i < 205; i++)
      inbox.addFiles(null, { folder: '/f', kind: 'pdf', subjectId: null }, [
        { path: `/f/${i}.pdf`, upload: null, at: i }
      ])
    expect(inbox.list('new')).toHaveLength(200)
    expect(inbox.countNew()).toBe(205)
  })
})
