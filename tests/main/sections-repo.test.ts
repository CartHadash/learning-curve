import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { SectionsRepo } from '../../src/main/db/sections-repo'

let db: Db
let repo: SectionsRepo
let fileId: number

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  fileId = new LibraryRepo(db).upsertFile('', { path: '/made/notes.pdf', size: 1, mtimeMs: 1 })
  repo = new SectionsRepo(db)
})

const SECTIONS = [
  { title: 'Made-up waves', from: 1, to: 2 },
  { title: 'Made-up optics', from: 3, to: 4 }
]

describe('SectionsRepo', () => {
  it('stores sections in order and gives them topics', () => {
    const [a, b] = repo.replace(fileId, 'phys-made-up', SECTIONS)
    repo.setTopics(new Map([[a.id, 'T1']]))
    expect(repo.list(fileId).map((s) => [s.title, s.from, s.to, s.topic])).toEqual([
      ['Made-up waves', 1, 2, 'T1'],
      ['Made-up optics', 3, 4, '']
    ])
    expect(repo.count(fileId)).toBe(2)
    expect(b.subjectId).toBe('phys-made-up')
  })

  it('a re-split keeps topics of the same sections, not after a change of subject', () => {
    const [a] = repo.replace(fileId, 'phys-made-up', SECTIONS)
    repo.setTopics(new Map([[a.id, 'T1']]))
    expect(repo.replace(fileId, 'phys-made-up', SECTIONS)[0].topic).toBe('T1')
    expect(repo.replace(fileId, 'maths-made-up', SECTIONS)[0].topic).toBe('')
  })

  it('finds by subject, topic and title words, those with a topic first', () => {
    const [a, b] = repo.replace(fileId, 'phys-made-up', SECTIONS)
    repo.setTopics(new Map([[b.id, 'T2']]))
    expect(repo.find({ subjectId: 'phys-made-up', limit: 5 }).map((s) => s.id)).toEqual([
      b.id,
      a.id
    ])
    expect(repo.find({ subjectId: 'phys-made-up', topics: ['T2'], limit: 5 })).toHaveLength(1)
    expect(repo.find({ subjectId: null, query: 'WAVES made', limit: 5 }).map((s) => s.id)).toEqual([
      a.id
    ])
    expect(repo.find({ subjectId: 'other-made-up', limit: 5 })).toEqual([])
    expect(repo.find({ subjectId: null, query: '100%', limit: 5 })).toEqual([])
  })
})
