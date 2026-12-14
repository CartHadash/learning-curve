import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import { graphMapWithAreas } from '../../src/main/graph/graph-map'

let db: Db
let graph: GraphRepo
let lessonId: string

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  lessonId = new SessionsRepo(db).createSession('NumPy', 'sonnet').id
})

const add = (text: string): number =>
  graph.addProposition(text, { kind: 'session', sourceId: lessonId }).id

describe('graphMapWithAreas', () => {
  it('gives each idea its area and tag, with Unsorted last, and dims only clearly overdue ideas', () => {
    const maths = graph.ensureArea('Mathematics')!
    const a = add('A plane is fixed by a point and a normal')
    const b = add('The dot product of perpendicular vectors is zero')
    const old = add('An idea from before areas existed')
    graph.setIdeaFields(a, { areaId: maths, tag: 'vectors' })
    graph.setIdeaFields(b, { areaId: maths })
    const review = db.prepare(
      'INSERT INTO idea_reviews (proposition_id, interval_days, due) VALUES (?, ?, ?)'
    )
    review.run(a, 3, '2026-12-01')
    review.run(b, 3, '2026-12-07')
    const map = graphMapWithAreas({ graph, reviews: new ReviewsRepo(db), today: '2026-12-10' })
    const byId = new Map(map.ideas.map((i) => [i.id, i]))
    expect(byId.get(a)).toMatchObject({
      areaId: String(maths),
      tag: 'vectors',
      fading: true,
      dim: true
    })
    expect(byId.get(b)).toMatchObject({ areaId: String(maths), fading: true, dim: false })
    expect(byId.get(old)).toMatchObject({ areaId: '', tag: null })
    expect(map.areas).toEqual([
      { id: String(maths), name: 'Mathematics', colour: '#A78BFA', count: 2 },
      { id: '', name: 'Unsorted', colour: '', count: 1 }
    ])
    expect(map.subjects).toBeUndefined()
  })

  it('says the last day each idea was learned or reviewed, and which are new since he last looked', () => {
    const a = add('Learned long ago, reviewed recently')
    const b = add('Learned long ago, never reviewed')
    const c = add('Learned after he last opened the graph')
    const set = db.prepare('UPDATE propositions SET created_at = ? WHERE id = ?')
    set.run('2026-11-01T10:00:00.000Z', a)
    set.run('2026-11-02T10:00:00.000Z', b)
    set.run('2026-12-09T10:00:00.000Z', c)
    db.prepare(
      'INSERT INTO idea_reviews (proposition_id, interval_days, due, last_reviewed) VALUES (?, ?, ?, ?)'
    ).run(a, 6, '2026-12-14', '2026-12-08')
    const map = graphMapWithAreas({
      graph,
      reviews: new ReviewsRepo(db),
      today: '2026-12-10',
      seenAt: '2026-12-05T00:00:00.000Z'
    })
    const byId = new Map(map.ideas.map((i) => [i.id, i]))
    expect(byId.get(a)).toMatchObject({ active: '2026-12-08', fresh: false })
    expect(byId.get(b)?.active).toMatch(/^2026-11-0[12]$/)
    expect(byId.get(b)?.fresh).toBe(false)
    expect(byId.get(c)?.fresh).toBe(true)
  })

  it('calls nothing new when he has never opened the graph', () => {
    add('Any idea')
    const map = graphMapWithAreas({ graph, reviews: new ReviewsRepo(db), today: '2026-12-10' })
    expect(map.ideas.every((i) => !i.fresh)).toBe(true)
  })
})
