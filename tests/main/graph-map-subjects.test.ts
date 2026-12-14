import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { CATALOG } from '../../src/core/subjects/catalog'
import { graphMapWithSubjects } from '../../src/main/graph/graph-map'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'

let db: Db
let graph: GraphRepo
let sessions: SessionsRepo
let subjects: SubjectsRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  sessions = new SessionsRepo(db)
  subjects = new SubjectsRepo(db)
  subjects.seed(CATALOG)
})

describe('graphMapWithSubjects', () => {
  it("gives each idea its lessons' subject, and lists subjects by size with Other last", () => {
    // Made-up lessons and ideas.
    const maths = sessions.createSession('Vectors', 'sonnet')
    const physics = sessions.createSession('Momentum', 'sonnet')
    const untagged = sessions.createSession('Something else', 'sonnet')
    subjects.setTags(maths.id, [{ subjectId: 'math-aa-hl', topicId: null }])
    subjects.setTags(physics.id, [{ subjectId: 'physics-sl', topicId: null }])
    db.prepare(
      "INSERT INTO library_files (id, folder, path, size, mtime_ms, status) VALUES (7, '', '/x/notes.pdf', 1, 1, 'indexed')"
    ).run()
    sessions.addSource(maths.id, 7)
    const a = graph.addProposition('The dot product of perpendicular vectors is zero', {
      kind: 'session',
      sourceId: maths.id
    }).id
    const b = graph.addProposition('Momentum is mass times velocity', {
      kind: 'session',
      sourceId: physics.id
    }).id
    const c = graph.addProposition('A claim from an untagged lesson', {
      kind: 'session',
      sourceId: untagged.id
    }).id
    const d = graph.addProposition('A claim read from the notes file', {
      kind: 'file',
      sourceId: '7'
    }).id

    const map = graphMapWithSubjects({ graph, subjects, sessions })
    const subjectOf = new Map(map.ideas.map((i) => [i.id, i.subjectId]))
    expect(subjectOf.get(a)).toBe('math-aa-hl')
    expect(subjectOf.get(b)).toBe('physics-sl')
    expect(subjectOf.get(c)).toBeNull()
    expect(subjectOf.get(d)).toBe('math-aa-hl')
    expect(map.subjects!.map((s) => [s.id, s.count])).toEqual([
      ['math-aa-hl', 2],
      ['physics-sl', 1],
      ['', 1]
    ])
    expect(map.subjects![0].name).toBe('Mathematics: analysis and approaches HL')
    expect(map.subjects![0].colour).toMatch(/^#/)
    expect(map.subjects!.at(-1)).toMatchObject({ name: 'Other', colour: '' })
  })

  it('an empty graph has no subjects', () => {
    expect(graphMapWithSubjects({ graph, subjects, sessions }).subjects).toEqual([])
  })

  it('marks the ideas that are fading, with the day each is due', () => {
    const s = sessions.createSession('Vectors', 'sonnet')
    const old = graph.addProposition('An old idea', { kind: 'session', sourceId: s.id }).id
    const fresh = graph.addProposition('A fresh idea', { kind: 'session', sourceId: s.id }).id
    const today = graph.addProposition('Due today', { kind: 'session', sourceId: s.id }).id
    db.prepare('UPDATE propositions SET created_at = ? WHERE id = ?').run(
      new Date('2026-12-03T12:00:00').toISOString(),
      today
    )
    db.prepare('UPDATE propositions SET created_at = ? WHERE id = ?').run(
      new Date('2026-11-01T12:00:00').toISOString(),
      old
    )
    db.prepare('UPDATE propositions SET created_at = ? WHERE id = ?').run(
      new Date('2026-12-08T12:00:00').toISOString(),
      fresh
    )
    const map = graphMapWithSubjects({
      graph,
      subjects,
      sessions,
      reviews: new ReviewsRepo(db),
      today: '2026-12-10'
    })
    const byId = new Map(map.ideas.map((i) => [i.id, i]))
    expect(byId.get(old)).toMatchObject({ fading: true, due: '2026-11-08' })
    expect(byId.get(fresh)).toMatchObject({ fading: false, due: '2026-12-15' })
    // Due today counts as fading, as on home.
    expect(byId.get(today)).toMatchObject({ fading: true, due: '2026-12-10' })
  })
})
